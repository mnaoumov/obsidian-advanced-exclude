import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import type { DataAdapterEx } from '@obsidian-typings/obsidian-public-latest';
import type { App } from 'obsidian';

import { ComponentEx } from '@mnaoumov/obsidian-lib/components/component-ex';
import { CallbackLayoutReadyComponent } from '@mnaoumov/obsidian-lib/components/layout-ready-component';
import { CallbackMetadataCacheReadyComponent } from '@mnaoumov/obsidian-lib/components/metadata-cache-ready-component';
import { isFolder } from '@mnaoumov/obsidian-lib/file-system';
import { requestAnimationFrameAsync } from '@mnaoumov/typescript-lib/async';
import { noop } from '@mnaoumov/typescript-lib/function';
import { getDataAdapterEx } from '@obsidian-typings/obsidian-public-latest/implementations';

import type { HiddenTree } from '../explain/excluded-now.ts';
import type { VaultLoadPatchComponent } from '../patches/vault-load-patch-component.ts';
import type { IgnorePatternsComponent } from '../patterns/ignore-patterns-component.ts';
import type { PluginSettingsComponent } from '../settings/plugin-settings-component.ts';
import type { ManualIndexHider } from './manual-index-hider.ts';
import type { UpdateProgressNoticeComponent } from './update-progress-notice-component.ts';
import type {
  VaultModelEntry,
  VaultModelRecomputeAllOptions,
  VisibilityChange
} from './vault-model.ts';
import type { VaultPathStore } from './vault-path-store.ts';

import { suspendFileRecoveryCreateSnapshots } from '../bulk-index-update/file-recovery-suspension.ts';
import { skipFolderListings } from '../bulk-index-update/folder-listing-suspension.ts';
import { suspendRelatedLinksUpdates } from '../bulk-index-update/related-links-batch.ts';
import { ROOT_PATH } from '../constants.ts';
import { ExcludeMode } from '../settings/plugin-settings.ts';
import { refreshLinkViews } from './refresh-link-views.ts';
import { computeUniverseSignature } from './universe-signature.ts';
import { VaultModel } from './vault-model.ts';

/**
 * Message shown in the progress notice while the projection updates the tree.
 */
const UPDATE_PROGRESS_MESSAGE = 'Updating file tree…';

/**
 * Minimum wall-clock gap between progress-bar updates and cooperative yields
 * during the apply phase.
 *
 * The yield cadence is time-based, not per-N-items: each `await
 * requestAnimationFrameAsync()` costs roughly one frame (~16 ms), so yielding on a
 * fixed item count made the apply loop's wall-clock scale with the item count
 * rather than the work — a whole-vault hide of ~90k paths at the old every-20-items
 * cadence spent ~4,500 frame-waits (~72 s) yielding, while the real index work was
 * well under a second. Yielding only once this many milliseconds have elapsed keeps
 * the bar responsive (~20 repaints/s) while making the yield overhead a function of
 * elapsed time, not vault size.
 */
const APPLY_YIELD_INTERVAL_IN_MILLISECONDS = 50;

/**
 * How long a yield waits in a hidden window, where no animation frame ever fires. There is no
 * progress bar to repaint, so the wait only has to return to the event loop.
 */
const HIDDEN_WINDOW_YIELD_IN_MILLISECONDS = 1;

/**
 * How many same-depth paths a show handles at once. Their disk `stat`s (the stale-snapshot check)
 * and `reconcileFile` re-reads run concurrently instead of one awaited round trip per path, which
 * on a 91k-node real vault was most of a 30k-file re-show.
 */
const SHOW_CHUNK_SIZE = 200;

interface ApplyProgress {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- Projection progress advances as entries are processed.
  processed: number;
  readonly total: number;
}

interface IndexProjectionComponentConstructorParams {
  readonly addToFilesPane: (this: void, normalizedPath: string) => void;
  readonly app: App;
  readonly deleteFromFilesPane: (this: void, normalizedPath: string) => void;
  readonly ignorePatternsComponent: IgnorePatternsComponent;
  readonly manualIndexHider: ManualIndexHider;
  readonly pluginNoticeComponent: PluginNoticeComponent;
  readonly pluginSettingsComponent: PluginSettingsComponent;
  /**
   * Holds back the file explorer's whole-tree re-sort until the returned function runs.
   */
  readonly suspendFilesPaneSort: (this: void) => () => void;
  readonly updateProgressNotice: UpdateProgressNoticeComponent;
  readonly vaultLoadPatch: VaultLoadPatchComponent;
  readonly vaultPathStore: VaultPathStore;
}

interface IndexProjectionComponentRecordCreateParams {
  readonly isFolderPath: boolean;
  readonly normalizedPath: string;
}

/**
 * Projects the {@link VaultModel}'s visibility onto Obsidian's index.
 *
 * Instead of re-reconciling the whole vault, it snapshots Obsidian's already
 * loaded tree into the model and removes only the hidden set. In `Full` mode it
 * removes files from the index via {@link ManualIndexHider} — a direct mutation
 * that fires **no** vault/metadataCache events, so a bulk hide no longer triggers
 * Obsidian's per-file `removeFile` cascade (the source of the multi-minute freeze
 * and the Sync data-loss hazard); the file explorer is driven explicitly. In
 * `FilesPane` mode it only removes items from the explorer pane.
 */
export class IndexProjectionComponent extends ComponentEx {
  /**
   * Whether the projection is currently applying. The adapter patch checks this to
   * skip recording a concurrent real deletion as the projection's own work.
   */
  public get isApplyingProjection(): boolean {
    return this.applyingProjectionDepth > 0;
  }

  private readonly addToFilesPane: (normalizedPath: string) => void;
  private readonly app: App;
  // The exclude mode the last projection ran under, or `null` before the first one; see `projectionMode`.
  private appliedExcludeMode: ExcludeMode | null = null;
  private applyingProjectionDepth = 0;
  // Nesting depth of `beginBulkIndexUpdate`: only the outermost scope suspends and resumes, so a
  // superseding update that overlaps the one it aborts shares a single suspension.
  private bulkIndexUpdateDepth = 0;
  private readonly deleteFromFilesPane: (normalizedPath: string) => void;
  // Set once the fast-enable path applied the persisted hide directly (no full model
  // build). Suppresses the `onLayoutReady` re-`update()` that would otherwise trigger a
  // whole-vault `applyFull` and undo the win; cleared when a full build supersedes it.
  private fastEnableApplied = false;
  private hasBuiltModel = false;
  // Guards `restoreHiddenFilesOnUnload` so the on-disable restore runs at most once
  // (it is invoked by both `RestoreNoticeComponent.onunload` and this component's own
  // `onunload` fallback — see `restoreHiddenFilesOnUnload`).
  private hasRestoredOnUnload = false;
  private readonly ignorePatternsComponent: IgnorePatternsComponent;
  // Set once Obsidian starts quitting: an unload during app shutdown must not spend
  // time restoring the index/explorer (both are being torn down). See the `'quit'`
  // registration in `onloadAsync` and the guard in `restoreHiddenFilesOnUnload`.
  private isQuitting = false;
  // Timestamp of the last cooperative yield during an apply phase; drives the
  // time-based yield cadence in `reportApplyProgress` (see APPLY_YIELD_INTERVAL_IN_MILLISECONDS).
  private lastApplyYieldInMilliseconds = 0;
  private readonly manualIndexHider: ManualIndexHider;
  // Set while a delta is mid-flight: a superseded/aborted delta leaves the model's
  // visibility ahead of Obsidian (the recompute mutated the model but the apply was
  // skipped), so the next update must do a full reconcile instead of a stale delta.
  private needsFullProjection = false;
  private readonly pluginNoticeComponent: PluginNoticeComponent;
  private readonly pluginSettingsComponent: PluginSettingsComponent;
  private resumeBulkIndexUpdate: () => void = noop;
  private readonly suspendFilesPaneSort: () => () => void;
  private updateAbortController: AbortController | null = null;
  private readonly updateProgressNotice: UpdateProgressNoticeComponent;
  private readonly vaultLoadPatch: VaultLoadPatchComponent;
  private readonly vaultModel: VaultModel;
  private readonly vaultPathStore: VaultPathStore;
  // Whether the plugin loaded into a session whose layout was already ready (an enable from the
  // settings, not app startup); see `onLayoutReady`.
  private wasEnabledAfterLayoutReady = false;

  private get excludeMode(): ExcludeMode {
    return this.pluginSettingsComponent.effectiveSettings.excludeMode;
  }

  /**
   * The mode the current hidden set was hidden under: undoing a hide must use the mode that did it, which differs from
   * {@link excludeMode} between a mode change in the settings and the projection that applies it.
   */
  private get projectionMode(): ExcludeMode {
    return this.appliedExcludeMode ?? this.excludeMode;
  }

  public constructor(params: IndexProjectionComponentConstructorParams) {
    super();
    this.app = params.app;
    this.ignorePatternsComponent = params.ignorePatternsComponent;
    this.pluginNoticeComponent = params.pluginNoticeComponent;
    this.pluginSettingsComponent = params.pluginSettingsComponent;
    this.vaultLoadPatch = params.vaultLoadPatch;
    this.vaultPathStore = params.vaultPathStore;
    this.addToFilesPane = params.addToFilesPane;
    this.deleteFromFilesPane = params.deleteFromFilesPane;
    this.manualIndexHider = params.manualIndexHider;
    this.suspendFilesPaneSort = params.suspendFilesPaneSort;
    this.updateProgressNotice = params.updateProgressNotice;
    this.vaultModel = new VaultModel(
      // Soft mode hides nothing from the index or the explorer: SoftExcludePatchComponent applies it.
      (normalizedPath, isFolderPath) => this.excludeMode !== ExcludeMode.Soft && params.ignorePatternsComponent.isIgnored({ isFolder: isFolderPath, normalizedPath }),
      () => this.pluginSettingsComponent.effectiveSettings.shouldHideEmptyFolders
    );
  }

  /**
   * Applies the delta produced by an incremental model recompute: shows nodes that
   * flipped visible and hides nodes that flipped hidden.
   *
   * Shows run first, shallowest-first, so a folder is recreated before any file it
   * must contain. Hides run after, deepest-first: each hidden path is removed from
   * the explorer (while it is still in the index), then the whole hidden set is
   * removed from the index in one batched, event-free pass.
   */
  public async applyDelta(changes: readonly VisibilityChange[], abortSignal?: AbortSignal): Promise<void> {
    this.lastApplyYieldInMilliseconds = performance.now();
    const shows = changes.filter((change) => change.isVisible).sort((a, b) => pathDepth(a.path) - pathDepth(b.path));
    const hides = changes.filter((change) => !change.isVisible).sort((a, b) => pathDepth(b.path) - pathDepth(a.path));
    const progress: ApplyProgress = { processed: 0, total: shows.length + hides.length };

    if (!await this.showEntries(shows, progress, abortSignal)) {
      return;
    }

    const hiddenPaths: string[] = [];
    for (const change of hides) {
      if (abortSignal?.aborted) {
        return;
      }
      this.deleteFromFilesPane(change.path);
      hiddenPaths.push(change.path);
      progress.processed++;
      await this.reportApplyProgress(progress);
    }
    this.hideFromIndex(hiddenPaths);
  }

  /**
   * Rebuilds the model from the persisted path set merged with Obsidian's loaded
   * tree, removes the hidden set, and re-adds any visible path missing from the
   * index (e.g. one hidden by a prior session before a disable/enable).
   */
  public async applyFull(abortSignal?: AbortSignal): Promise<void> {
    // A full build replaces any fast-enable seed, so the `onLayoutReady` guard no
    // longer applies.
    this.fastEnableApplied = false;
    if (!await this.rebuildModel(abortSignal)) {
      return;
    }
    this.lastApplyYieldInMilliseconds = performance.now();
    const targets = this.vaultModel.getPathsByVisibility(false).sort((a, b) => pathDepth(b.path) - pathDepth(a.path));
    const missing = this.getMissingVisiblePaths().sort((a, b) => pathDepth(a.path) - pathDepth(b.path));
    const progress: ApplyProgress = { processed: 0, total: targets.length + missing.length };

    const hiddenPaths: string[] = [];
    for (const target of targets) {
      if (abortSignal?.aborted) {
        return;
      }
      this.deleteFromFilesPane(target.path);
      hiddenPaths.push(target.path);
      progress.processed++;
      await this.reportApplyProgress(progress);
    }
    this.hideFromIndex(hiddenPaths);

    await this.showEntries(missing, progress, abortSignal);
  }

  /**
   * Number of paths the projection currently hides (used to decide whether an
   * unload restore is cheap enough to do inline).
   */
  public getHiddenCount(): number {
    return this.vaultModel.getPathsByVisibility(false).length;
  }

  /**
   * The model's hidden set as a tree, read by the settings tab's `What is excluded now` list. In `Full` mode the hidden
   * files are gone from `app.vault`, so the model is the only place that still knows them.
   */
  public getHiddenTree(): HiddenTree {
    return this.vaultModel;
  }

  public onLayoutReady(): void {
    // At startup the load-time projection runs before Obsidian builds the file explorer, so
    // its `FilesPane` hides all no-op'd and the explorer then lists every loaded file (#13).
    this.reapplyToFilesPane();
    // The fast-enable path already applied the persisted hide; a full `update()` here
    // would trigger a whole-vault `applyFull` and undo the win.
    // Enabled after layout ready (mid-session): the load-time projection already saw the whole
    // loaded vault, so a second whole-vault projection here would only repeat it — on a 91k-node
    // real vault that doubled a re-enable and raced the first one.
    if (this.fastEnableApplied || this.wasEnabledAfterLayoutReady || this.vaultLoadPatch.wasVaultLoadCalled) {
      return;
    }

    // The vault loaded before the plugin did, so the load-time projection may have seen it
    // half-indexed; project once more on the settled vault. Soft mode hides nothing here, so the
    // user has nothing to wait for and gets no notice.
    this.addChild(
      new CallbackMetadataCacheReadyComponent(this.app, this.update.bind(this), {
        pluginNoticeComponent: this.pluginNoticeComponent,
        shouldShowIndexingNotice: (): boolean => this.excludeMode !== ExcludeMode.Soft
      })
    );
  }

  public override async onloadAsync(): Promise<void> {
    // A disable during app shutdown must skip the restore (see `restoreHiddenFilesOnUnload`):
    // The index and file explorer are being torn down, so re-inserting the hidden set is
    // wasted work. `'quit'` fires before the teardown, so the flag is set in time.
    this.registerEvent(this.app.workspace.on('quit', () => {
      this.isQuitting = true;
    }));
    // A window reload unloads no plugin, so without this the old document's connection stays open
    // until that dead context is collected, and blocks the new document's `deleteDatabase`.
    this.registerDomEvent(window, 'pagehide', () => {
      this.vaultPathStore.close();
    });
    this.wasEnabledAfterLayoutReady = this.app.workspace.layoutReady;
    // Own an abort controller for the whole enable up front so an `onunload` during the
    // fast-enable check (its `await` on the persisted store) still aborts the enable —
    // otherwise `update()` would set the controller too late and hide into a torn-down
    // component. `update()` replaces it with its own on the fall-back path.
    const abortController = new AbortController();
    this.updateAbortController = abortController;
    // Fast path: on a warm re-enable with an unchanged config and file universe,
    // re-hide the persisted set directly and defer the whole-vault build. Falls back
    // to the proven full `update()` when not eligible.
    const didFastEnable = await this.tryFastEnable(abortController.signal);
    if (abortController.signal.aborted) {
      return;
    }
    if (!didFastEnable) {
      await this.update();
    }
    this.addChild(new CallbackLayoutReadyComponent(this.app, this.onLayoutReady.bind(this)));
  }

  public override onunload(): void {
    this.updateAbortController?.abort();
    // Defensive fallback: `RestoreNoticeComponent.onunload` (which unloads first, being added
    // later) normally drives the restore before this runs, so this is a no-op then. It stays
    // here so the index is still restored if the child add-order ever changes.
    this.restoreHiddenFilesOnUnload();
    this.vaultPathStore.close();
    super.onunload();
  }

  /**
   * In `FilesPane` mode, removes the model's hidden set from the file explorer again.
   *
   * The explorer fills itself from the whole loaded vault when it is built, so a hide issued
   * before it existed is lost: at startup (the load-time projection precedes the explorer),
   * and whenever a deferred explorer leaf is first revealed or a new explorer is opened. The
   * model needs no rebuild — `recordCreate` keeps it current through the vault load.
   */
  public reapplyToFilesPane(): void {
    if (this.projectionMode !== ExcludeMode.FilesPane) {
      return;
    }
    const targets = this.vaultModel.getPathsByVisibility(false).sort((a, b) => pathDepth(b.path) - pathDepth(a.path));
    const endBulkIndexUpdate = this.beginBulkIndexUpdate();
    for (const target of targets) {
      this.deleteFromFilesPane(target.path);
    }
    endBulkIndexUpdate();
  }

  /**
   * Records a path created on disk into the shadow model, so a later config
   * change accounts for it. The live visibility of the path is handled by the
   * adapter patch; this only keeps the model in sync.
   */
  public recordCreate(params: IndexProjectionComponentRecordCreateParams): void {
    const { isFolderPath, normalizedPath } = params;
    this.vaultModel.setPath({ isFolder: isFolderPath, normalizedPath });
  }

  /**
   * Records a path deleted on disk into the shadow model.
   */
  public recordDelete(normalizedPath: string): void {
    this.vaultModel.deletePath(normalizedPath);
  }

  /**
   * Restores the index on disable so the file tree returns to its original state
   * without an app reload or a re-index — the fix for the "vault session
   * interrupted" complaint (issue #10).
   *
   * Every path hidden this session carries an in-memory {@link ManualIndexHider}
   * snapshot, so `show` restores it verbatim and synchronously (no `stat` /
   * `reconcileFile`), which is what makes this safe to run in the synchronous
   * `onunload`. Idempotent (guarded by {@link hasRestoredOnUnload}) because it is
   * invoked from both `RestoreNoticeComponent.onunload` (which unloads first and so
   * actually performs the restore in time) and this component's own `onunload`
   * fallback.
   *
   * Returns whether the index is fully restored — `true` unless a path the model
   * still considers hidden had no snapshot (e.g. one hidden by a prior session and
   * never loaded, hence never in the index this session). The notice falls back to
   * its "Reload the app" message only when this returns `false`.
   */
  public restoreHiddenFilesOnUnload(): boolean {
    if (this.hasRestoredOnUnload) {
      return true;
    }
    this.hasRestoredOnUnload = true;

    // On app shutdown the index and explorer are being destroyed — restoring is
    // wasted work, and driving the tearing-down explorer could throw.
    // `FilesPane` mode never mutates the index (`hideFromIndex` is a no-op), so there
    // is nothing to restore and no reload is ever needed.
    if (this.isQuitting || this.projectionMode !== ExcludeMode.Full) {
      return true;
    }

    const hidden = this.vaultModel.getPathsByVisibility(false);
    const withoutSnapshot = new Set(this.manualIndexHider.show(hidden.map((entry) => entry.path)));
    // Show shallowest-first so a folder is re-inserted into the explorer before any
    // file it must contain.
    const restored = hidden
      .filter((entry) => !withoutSnapshot.has(entry.path))
      .sort((a, b) => pathDepth(a.path) - pathDepth(b.path));
    const endBulkIndexUpdate = this.beginBulkIndexUpdate();
    for (const entry of restored) {
      this.addToFilesPane(entry.path);
    }
    endBulkIndexUpdate();
    refreshLinkViews(this.app);
    return withoutSnapshot.size === 0;
  }

  /**
   * Refreshes the projection, aborting any in-flight one.
   *
   * The first call builds the model from Obsidian's loaded tree and removes the
   * hidden set. Later calls (e.g. after a pattern change) re-evaluate the
   * persistent model and apply only the delta — so a file that became visible is
   * re-added even though it is no longer in Obsidian's filtered index.
   */
  public async update(): Promise<void> {
    this.updateAbortController?.abort();
    const abortController = new AbortController();
    this.updateAbortController = abortController;
    const abortSignal = abortController.signal;
    this.beginProjection();
    const endBulkIndexUpdate = this.beginBulkIndexUpdate();
    this.updateProgressNotice.start(UPDATE_PROGRESS_MESSAGE);
    try {
      // Let the notice (and its indeterminate bar) paint before the first synchronous
      // slice of recompute/apply work. `start()` only inserts the DOM; without this yield
      // the browser would not paint it until the first internal yield (after a recompute
      // chunk or `rebuildModel`'s node-build), so on a large vault the bar would appear
      // late — the very "looks frozen / nothing happening" perception this guards against.
      // An abort during this yield needs no check here: `recomputeAll`/`applyFull` short-
      // circuit on the signal, and the post-phase `aborted` checks below still bail.
      await waitForPaint();
      if (!await this.undoAppliedModeOnModeChange(abortSignal)) {
        return;
      }
      if (!this.hasBuiltModel || this.needsFullProjection) {
        this.hasBuiltModel = true;
        // Pessimistic for the same reason as the delta branch below, and for a sharper
        // failure: `applyFull` rebuilds the model BEFORE it touches the index, so an abort
        // between the two leaves the model already marking the new hidden set while the
        // index still holds it. Without this the superseding update would see a built model
        // and no pending full, take the delta path, find nothing changed (the model is
        // already up to date) and leave the file visible forever.
        this.needsFullProjection = true;
        await this.applyFull(abortSignal);
      } else {
        // Pessimistic: assume this delta will be superseded, so a concurrent/next
        // update reconciles fully (a superseded delta leaves the model ahead of
        // Obsidian). Cleared below only once we finish without an abort.
        this.needsFullProjection = true;
        const changes = await this.vaultModel.recomputeAll(this.createRecomputeOptions(abortSignal));
        if (abortSignal.aborted) {
          return;
        }
        await this.applyDelta(changes, abortSignal);
        // Persist the post-change hidden set so a later reload (which does not re-scan disk) can reconstruct and re-show it.
        this.persistHiddenSet();
      }

      if (abortSignal.aborted) {
        return;
      }
      this.needsFullProjection = false;
      // In Soft mode the projection changed what isUserIgnored answers, which these views read too.
      if (this.projectionMode !== ExcludeMode.FilesPane) {
        refreshLinkViews(this.app);
      }
    } finally {
      endBulkIndexUpdate();
      this.endProjection();
      // Only the current update owns the notice/controller: a superseding update
      // already replaced them, so a superseded run must not hide the new notice.
      if (this.updateAbortController === abortController) {
        this.updateProgressNotice.finish();
        this.updateAbortController = null;
      }
    }
  }

  /**
   * Batches the per-path side effects Obsidian runs for every explorer and index change, until
   * the returned function runs: the explorer's whole-tree re-sort (see
   * `FileTreeComponent.suspendSort`) and the vault-wide related-links pass of each re-added file
   * (see `suspendRelatedLinksUpdates`). Each runs once at the end instead of once per path or per
   * paint frame. `File recovery`'s snapshot of each re-added note is skipped outright (see
   * `suspendFileRecoveryCreateSnapshots`). Nested scopes share the outermost one. Call the returned
   * function exactly once.
   */
  private beginBulkIndexUpdate(): () => void {
    if (this.bulkIndexUpdateDepth === 0) {
      const resumeFilesPaneSort = this.suspendFilesPaneSort();
      const resumeRelatedLinksUpdates = suspendRelatedLinksUpdates(this.app);
      const resumeFileRecoverySnapshots = suspendFileRecoveryCreateSnapshots(this.app);
      this.resumeBulkIndexUpdate = (): void => {
        resumeFileRecoverySnapshots();
        resumeRelatedLinksUpdates();
        resumeFilesPaneSort();
      };
    }
    this.bulkIndexUpdateDepth++;
    return () => {
      this.bulkIndexUpdateDepth--;
      if (this.bulkIndexUpdateDepth !== 0) {
        return;
      }

      this.resumeBulkIndexUpdate();
      this.resumeBulkIndexUpdate = noop;
    };
  }

  private beginProjection(): void {
    this.applyingProjectionDepth++;
  }

  /**
   * A stable, order-independent signature of the whole loaded-file universe
   * (`hidden ∪ loaded`, deduplicated) used to guard the fast-enable path: it detects
   * files created/deleted on disk while the plugin was disabled, which the ignore
   * fingerprint cannot. Computed identically at persist time and at enable time
   * (see {@link computeUniverseSignature}).
   */
  private computeUniverseSignature(hiddenEntries: readonly VaultModelEntry[]): string {
    const paths: string[] = [];
    // eslint-disable-next-line obsidian-dev-toolkit/no-vault-walk-before-metadata-cache-ready -- The projection must hide ignored files before the metadata cache indexes them; this walk reads paths only, never getFileCache().
    for (const file of this.app.vault.getAllLoadedFiles()) {
      if (file.path !== ROOT_PATH) {
        paths.push(file.path);
      }
    }
    for (const entry of hiddenEntries) {
      paths.push(entry.path);
    }
    return computeUniverseSignature(paths);
  }

  private createRecomputeOptions(abortSignal?: AbortSignal): VaultModelRecomputeAllOptions {
    const options: VaultModelRecomputeAllOptions = {
      onProgress: (processed, total) => {
        this.updateProgressNotice.report({ processed, total });
      },
      // Yield aligned to a paint frame so the progress bar actually repaints
      // between chunks.
      yieldFunction: waitForPaint
    };
    return abortSignal ? { ...options, abortSignal } : options;
  }

  private endProjection(): void {
    this.applyingProjectionDepth--;
  }

  /**
   * In `Full` mode, the visible paths the model knows about that Obsidian's index
   * no longer holds (e.g. files a prior session hid before a disable/enable) and
   * must be re-added. Empty in `FilesPane` mode.
   */
  private getMissingVisiblePaths(): VaultModelEntry[] {
    if (this.projectionMode !== ExcludeMode.Full) {
      return [];
    }
    // eslint-disable-next-line obsidian-dev-toolkit/no-vault-walk-before-metadata-cache-ready -- The projection must hide ignored files before the metadata cache indexes them; this walk reads paths only, never getFileCache().
    const loadedPaths = new Set(this.app.vault.getAllLoadedFiles().map((file) => file.path));
    return this.vaultModel.getPathsByVisibility(true).filter((entry) => !loadedPaths.has(entry.path));
  }

  /**
   * In `Full` mode, removes the whole hidden set from Obsidian's index in one
   * batched, event-free pass (snapshotting each path so it can be restored without
   * a re-parse). No-op in `FilesPane` mode, where hiding is purely the explorer.
   */
  private hideFromIndex(normalizedPaths: readonly string[]): void {
    if (this.projectionMode === ExcludeMode.Full && normalizedPaths.length > 0) {
      this.manualIndexHider.hide(normalizedPaths);
    }
  }

  /**
   * If a file's snapshot is stale — its `mtime`/`size` on disk no longer match what was
   * captured when it was hidden (it was edited on disk while hidden) — discards the snapshot
   * so the show falls through to a `reconcileFile` re-parse with fresh content instead of
   * restoring the stale cache. The common case (file untouched while hidden) keeps its
   * snapshot and restores instantly.
   */
  private async invalidateStaleSnapshot(adapter: DataAdapterEx, entry: VaultModelEntry): Promise<void> {
    if (entry.isFolder || !this.manualIndexHider.hasSnapshot(entry.path)) {
      return;
    }
    const snapshotStat = this.manualIndexHider.getSnapshotStat(entry.path);
    if (!snapshotStat) {
      return;
    }
    const diskStat = await adapter.stat(entry.path);
    if (diskStat && (diskStat.mtime !== snapshotStat.mtime || diskStat.size !== snapshotStat.size)) {
      this.manualIndexHider.dropStaleSnapshot(entry.path);
    }
  }

  /**
   * Persists the current hidden set plus its universe signature. Persisting only the
   * hidden set (merged with Obsidian's loaded tree on the next build) reconstructs the
   * full tree without storing all ~90k paths; the signature lets the next enable verify
   * the vault is unchanged before taking the fast path.
   */
  private persistHiddenSet(): void {
    const hidden = this.vaultModel.getPathsByVisibility(false);
    this.vaultPathStore.save(hidden, this.computeUniverseSignature(hidden));
  }

  /**
   * Rebuilds the model from the persisted path set merged with Obsidian's loaded tree, and
   * persists the result. Returns `false`, persisting nothing, when aborted.
   *
   * The model is shared by every update, and a superseded update keeps running until its next
   * abort check. Before these checks an aborted update resumed from its `await`s and rebuilt the
   * model under the live update mid-recompute: the live update then read every node at its
   * not-yet-recomputed default (hidden), hid the whole vault, and the aborted one persisted that
   * partial model as the hidden set the next fast enable would trust. A mid-session enable
   * reached it, because two updates fire there.
   */
  private async rebuildModel(abortSignal?: AbortSignal): Promise<boolean> {
    // A full recompute evaluates every node's ignore verdict, so warm the persisted
    // verdict cache first (deferred off the fast-enable path). A no-op after a config
    // reset, whose recompute is intentionally cold.
    await this.ignorePatternsComponent.ensureVerdictsLoaded();
    const byPath = new Map<string, VaultModelEntry>();
    // The model's own hidden paths come first, because neither source below can supply them: in
    // `Full` mode a hidden path never enters Obsidian's index, and the store only holds what an
    // earlier projection persisted. A path recorded since then (`recordCreate`) would otherwise be
    // dropped from the rebuilt universe — and a folder whose only child is dropped reads as
    // GENUINELY empty, so `shouldHideEmptyFolders` would keep the emptied chain visible.
    for (const entry of this.vaultModel.getPathsByVisibility(false)) {
      byPath.set(entry.path, entry);
    }
    const stored = await this.vaultPathStore.load();
    if (abortSignal?.aborted) {
      return false;
    }
    for (const entry of stored.entries) {
      byPath.set(entry.path, entry);
    }
    // eslint-disable-next-line obsidian-dev-toolkit/no-vault-walk-before-metadata-cache-ready -- The projection must hide ignored files before the metadata cache indexes them; this walk reads paths only, never getFileCache().
    for (const file of this.app.vault.getAllLoadedFiles()) {
      if (file.path === ROOT_PATH) {
        continue;
      }
      byPath.set(file.path, { isFolder: isFolder(file), path: file.path });
    }
    await this.vaultModel.rebuild([...byPath.values()], this.createRecomputeOptions(abortSignal));
    if (abortSignal?.aborted) {
      return false;
    }
    this.persistHiddenSet();
    return true;
  }

  private async reportApplyProgress(progress: Readonly<ApplyProgress>): Promise<void> {
    const { processed, total } = progress;
    // Time-based cadence: yield only once APPLY_YIELD_INTERVAL_IN_MILLISECONDS have
    // elapsed since the last yield (always at completion). A per-item-count cadence
    // made the loop's wall-clock scale with the item count — each yield is ~one frame,
    // so ~90k items / 20 ≈ 4,500 frames ≈ 72 s of pure yielding for <1 s of real work.
    if (processed !== total && performance.now() - this.lastApplyYieldInMilliseconds < APPLY_YIELD_INTERVAL_IN_MILLISECONDS) {
      return;
    }
    this.updateProgressNotice.report({ processed, total });
    // Yield to a paint frame so the apply loop returns to the event loop and the
    // progress bar repaints — otherwise the UI freezes for the whole apply.
    await waitForPaint();
    // Stamp after the wait, so the interval measures work only. Stamped before it, a wait longer
    // than the interval made every following item yield again.
    this.lastApplyYieldInMilliseconds = performance.now();
  }

  /**
   * Shows one chunk of same-depth paths. In `Full` mode a path hidden this session is restored
   * from its snapshot (no re-parse) and driven into the explorer; a path with no snapshot (hidden
   * by a prior session and never loaded) is re-parsed via `reconcileFile`, which fires its own
   * create event that updates the explorer. The chunk's disk `stat`s and re-parses run
   * concurrently. In `FilesPane` mode the show is purely the explorer.
   */
  private async showChunk(adapter: DataAdapterEx, chunk: readonly VaultModelEntry[]): Promise<void> {
    if (this.projectionMode !== ExcludeMode.Full) {
      for (const entry of chunk) {
        this.addToFilesPane(entry.path);
      }
      return;
    }
    await Promise.all(chunk.map(async (entry) => {
      await this.invalidateStaleSnapshot(adapter, entry);
    }));
    const withoutSnapshot = new Set(this.manualIndexHider.show(chunk.map((entry) => entry.path)));
    const reParsedPaths: string[] = [];
    for (const entry of chunk) {
      if (!withoutSnapshot.has(entry.path)) {
        this.addToFilesPane(entry.path);
        continue;
      }
      // The prior session's hide removed the path from `vault.fileMap`/`metadataCache`
      // but left the adapter's own stat record intact, so `reconcileFile` would compare
      // disk against that stale record, see no change, and re-add nothing. Drop the
      // record first so `reconcileFile` treats the still-on-disk file as new.
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- invalidate the adapter's stale stat record so the re-parse re-adds the file.
      delete adapter.files[entry.path];
      reParsedPaths.push(entry.path);
    }
    await Promise.all(reParsedPaths.map(async (path) => {
      await adapter.reconcileFile(path, path);
    }));
  }

  /**
   * Shows `entries`, which must be sorted shallowest-first, in chunks of same-depth paths, so a
   * folder exists before any file it must contain while the paths of one depth are handled
   * concurrently. Returns `false` when aborted.
   */
  private async showEntries(entries: readonly VaultModelEntry[], progress: ApplyProgress, abortSignal?: AbortSignal): Promise<boolean> {
    const adapter = getDataAdapterEx(this.app);
    // Each re-parsed folder's subtree is shown by the chunks below; see `skipFolderListings`.
    const resumeFolderListings = this.projectionMode === ExcludeMode.Full
      ? skipFolderListings(adapter, new Set(entries.filter((entry) => entry.isFolder).map((entry) => entry.path)))
      : noop;
    try {
      for (const chunk of chunkByDepth(entries, SHOW_CHUNK_SIZE)) {
        if (abortSignal?.aborted) {
          return false;
        }
        await this.showChunk(adapter, chunk);
        progress.processed += chunk.length;
        await this.reportApplyProgress(progress);
      }
      return true;
    } finally {
      resumeFolderListings();
    }
  }

  /**
   * Fast enable: on a warm re-enable whose ignore config **and** file universe are
   * unchanged, re-hide the persisted set directly instead of rebuilding and
   * recomputing the whole ~90k model. Seeds the model with just the persisted hidden
   * set (so `getPathsByVisibility(false)` — hence a later disable-restore — still sees
   * it), then hides those paths from the index in one batched pass. The full model
   * build and verdict-cache warm-up are deferred to the next config change (which
   * takes the `!hasBuiltModel` → `applyFull` branch).
   *
   * Returns whether the fast path was taken. Ineligible — and the caller falls back to
   * the proven full `update()` — when not in `Full` mode, the config fingerprint
   * changed, nothing was ever persisted (no signature), or the universe signature does not
   * match (files changed on disk while disabled, or a cold start where the vault is not yet
   * loaded so the signature cannot match). An EMPTY persisted hidden set is eligible: with
   * the config and universe unchanged there is simply nothing to hide, and rebuilding the
   * whole model to find that out cost ~6 s on a 91k-node real vault.
   */
  private async tryFastEnable(abortSignal: AbortSignal): Promise<boolean> {
    if (this.excludeMode !== ExcludeMode.Full || !this.ignorePatternsComponent.isConfigUnchanged()) {
      return false;
    }

    const stored = await this.vaultPathStore.load();
    // A disable during the `load()` above unloaded the component; do not mutate the index.
    if (abortSignal.aborted || stored.universeSignature === null || (this.computeUniverseSignature(stored.entries) !== stored.universeSignature)) {
      return false;
    }

    this.beginProjection();
    const endBulkIndexUpdate = this.beginBulkIndexUpdate();
    try {
      this.vaultModel.seedHidden(stored.entries);
      const targets = [...stored.entries].sort((a, b) => pathDepth(b.path) - pathDepth(a.path));
      const hiddenPaths: string[] = [];
      for (const target of targets) {
        this.deleteFromFilesPane(target.path);
        hiddenPaths.push(target.path);
      }
      this.hideFromIndex(hiddenPaths);
      refreshLinkViews(this.app);
    } finally {
      endBulkIndexUpdate();
      this.endProjection();
    }

    this.appliedExcludeMode = ExcludeMode.Full;
    this.fastEnableApplied = true;
    return true;
  }

  /**
   * When the exclude mode changed since the last projection, shows what that projection hid, the way its mode hid it,
   * and leaves the rest to a full projection under the new mode. Without it a switch away from `Full` left the hidden
   * files out of the index until a restart: the model's verdicts are the same in every mode but `Soft`, so the delta
   * path found nothing to show. Returns `false` when aborted.
   */
  private async undoAppliedModeOnModeChange(abortSignal: AbortSignal): Promise<boolean> {
    const targetMode = this.excludeMode;
    if (this.appliedExcludeMode !== null && this.appliedExcludeMode !== targetMode) {
      const hidden = this.vaultModel.getPathsByVisibility(false).sort((a, b) => pathDepth(a.path) - pathDepth(b.path));
      this.lastApplyYieldInMilliseconds = performance.now();
      if (!await this.showEntries(hidden, { processed: 0, total: hidden.length }, abortSignal)) {
        return false;
      }
      this.needsFullProjection = true;
    }
    this.appliedExcludeMode = targetMode;
    return true;
  }
}

/**
 * Splits `entries` (sorted by depth) into chunks of at most `chunkSize` paths that all share one depth.
 */
function chunkByDepth(entries: readonly VaultModelEntry[], chunkSize: number): VaultModelEntry[][] {
  const chunks: VaultModelEntry[][] = [];
  let chunk: VaultModelEntry[] = [];
  let chunkDepth = 0;
  for (const entry of entries) {
    const depth = pathDepth(entry.path);
    if (chunk.length > 0 && (depth !== chunkDepth || chunk.length === chunkSize)) {
      chunks.push(chunk);
      chunk = [];
    }
    chunkDepth = depth;
    chunk.push(entry);
  }
  if (chunk.length > 0) {
    chunks.push(chunk);
  }
  return chunks;
}

function pathDepth(normalizedPath: string): number {
  let count = 1;
  for (const char of normalizedPath) {
    if (char === '/') {
      count++;
    }
  }
  return count;
}

/**
 * Waits for the next paint frame. A hidden window gets no frames, so there it only returns to the event loop. A window
 * that reports itself visible but gets no frames falls back to `requestAnimationFrameAsync`'s own timeout.
 */
async function waitForPaint(): Promise<void> {
  // eslint-disable-next-line obsidian-dev-toolkit/prefer-active-window -- the main window, whose frames `requestAnimationFrameAsync` waits for.
  await (window.document.visibilityState === 'hidden'
    ? requestAnimationFrameAsync(HIDDEN_WINDOW_YIELD_IN_MILLISECONDS)
    : requestAnimationFrameAsync());
}
