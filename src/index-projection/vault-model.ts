import { ensureNonNullable } from '@mnaoumov/typescript-lib/type-guards';

import { ROOT_PATH } from '../constants.ts';

/**
 * Predicate matching the matcher in `IgnorePatternsComponent.isIgnored`.
 */
export type IsIgnoredFunction = (normalizedPath: string, isFolder: boolean) => boolean;

/**
 * An entry used to seed the model: a vault-relative normalized path and whether
 * it is a folder.
 */
export interface VaultModelEntry {
  readonly isFolder: boolean;
  readonly path: string;
}

/**
 * Options for {@link VaultModel.recomputeAll} / {@link VaultModel.rebuild}.
 *
 * A full recompute evaluates every node (~90k on a large vault), which would
 * block the main thread for ~1 s. Supplying `yieldFunction` makes the work cooperative:
 * the model yields to the event loop every {@link RECOMPUTE_YIELD_CHUNK_SIZE}
 * nodes so the UI stays responsive and a progress indicator can repaint.
 */
export interface VaultModelRecomputeAllOptions {
  /**
   * Aborts the recompute between chunks. Only honored together with `yieldFunction`.
   */
  readonly abortSignal?: AbortSignal;

  /**
   * Reports progress as `processed` of `total` node-visits (two visits per node:
   * one to evaluate its ignore verdict, one to compute its visibility).
   */
  readonly onProgress?: (this: void, processed: number, total: number) => void;

  /**
   * Awaited every {@link RECOMPUTE_YIELD_CHUNK_SIZE} nodes to yield the main
   * thread. Omit for a straight-through synchronous-style run (used by tests and
   * benchmarks).
   */
  readonly yieldFunction?: (this: void) => Promise<void>;
}

/**
 * A visibility flip produced by an incremental recompute. `isVisible` is the new
 * value after the change.
 */
export interface VisibilityChange {
  readonly isFolder: boolean;
  readonly isVisible: boolean;
  readonly path: string;
}

/**
 * Options for {@link VaultModel.rebuild}; identical to {@link VaultModelRecomputeAllOptions}.
 */
type VaultModelRebuildOptions = VaultModelRecomputeAllOptions;

/**
 * Number of node-visits between cooperative yields in {@link VaultModel.recomputeAll}.
 */
const RECOMPUTE_YIELD_CHUNK_SIZE = 5000;

/**
 * `recomputeAll` visits each node twice: once to evaluate its ignore verdict and
 * once to compute its visibility. Used to size the progress total.
 */
const RECOMPUTE_VISITS_PER_NODE = 2;

interface VaultModelEnsureNodeParams {
  readonly isFolder: boolean;
  readonly normalizedPath: string;
}

interface VaultModelNode {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- The shadow tree updates this node state as vault visibility changes.
  children: Map<string, VaultModelNode> | null;
  readonly isFolder: boolean;
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- The shadow tree updates this node state as vault visibility changes.
  isIgnoredSelf: boolean;
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- The shadow tree updates this node state as vault visibility changes.
  isVisible: boolean;
  readonly parent: null | VaultModelNode;
  readonly path: string;
}

interface VaultModelSetPathParams {
  readonly isFolder: boolean;
  readonly normalizedPath: string;
}

/**
 * In-memory unfiltered shadow tree of the vault plus a derived visibility state.
 *
 * Visibility is computed bottom-up so that `.gitignore` negation is honored:
 * - a file is visible iff it is not ignored;
 * - a folder is visible iff it is not ignored OR it has any visible descendant.
 *
 * The second clause is why a folder whose own path tests ignored can still be
 * visible — it must remain in the tree to keep a re-included descendant
 * reachable.
 *
 * When `shouldHideEmptyFolders` returns `true`, the folder clause tightens: a
 * folder that is *emptied by exclusion* — it has children but none are visible —
 * is also hidden, even if the folder's own path is not ignored. A genuinely
 * empty folder (no children on disk) stays visible. Because visibility is
 * computed bottom-up, this cascades: once the last visible leaf is hidden, the
 * whole ancestor folder chain collapses (e.g. hiding `a/b/c/leaf.md` hides `c`,
 * `b`, and `a`).
 */
export class VaultModel {
  private readonly isIgnored: IsIgnoredFunction;
  private readonly nodes = new Map<string, VaultModelNode>();
  private readonly root: VaultModelNode;
  private readonly shouldHideEmptyFolders: () => boolean;

  public constructor(isIgnored: IsIgnoredFunction, shouldHideEmptyFolders: () => boolean = () => false) {
    this.isIgnored = isIgnored;
    this.shouldHideEmptyFolders = shouldHideEmptyFolders;
    this.root = {
      children: new Map(),
      isFolder: true,
      isIgnoredSelf: false,
      isVisible: true,
      parent: null,
      path: ROOT_PATH
    };
    this.nodes.set(ROOT_PATH, this.root);
  }

  /**
   * Returns how many paths the subtree of a path holds, the path included, or `0` for an unknown path.
   */
  public countSubtree(normalizedPath: string): number {
    const node = this.nodes.get(normalizedPath);
    if (!node) {
      return 0;
    }
    let count = 0;
    const stack = [node];
    for (let current = stack.pop(); current; current = stack.pop()) {
      count++;
      stack.push(...(current.children?.values() ?? []));
    }
    return count;
  }

  /**
   * Removes a path and its entire subtree from the model, then recomputes the
   * ancestor chain (a folder may flip hidden once it loses its last visible
   * child). Returns the visibility flips among the surviving ancestors.
   */
  public deletePath(normalizedPath: string): VisibilityChange[] {
    const node = this.nodes.get(normalizedPath);
    if (!node || node === this.root) {
      return [];
    }

    this.removeSubtree(node);
    node.parent?.children?.delete(normalizedPath);

    return this.propagateFrom(node.parent);
  }

  /**
   * Returns the hidden children of a folder, or nothing for a file or an unknown path.
   */
  public getHiddenChildren(normalizedPath: string): VaultModelEntry[] {
    const result: VaultModelEntry[] = [];
    for (const child of this.nodes.get(normalizedPath)?.children?.values() ?? []) {
      if (!child.isVisible) {
        result.push({ isFolder: child.isFolder, path: child.path });
      }
    }
    return result;
  }

  /**
   * Returns the minimal set of hidden nodes to remove from Obsidian's index: a
   * hidden node whose parent is still visible. Removing such a node cascades to
   * its descendants, so descendants of a hidden node are omitted.
   */
  public getHideRoots(): VaultModelEntry[] {
    const result: VaultModelEntry[] = [];
    for (const node of this.nodes.values()) {
      if (node === this.root || node.isVisible) {
        continue;
      }
      if (node.parent?.isVisible) {
        result.push({ isFolder: node.isFolder, path: node.path });
      }
    }
    return result;
  }

  /**
   * Returns every known path whose current visibility matches `isVisible`.
   */
  public getPathsByVisibility(isVisible: boolean): VaultModelEntry[] {
    const result: VaultModelEntry[] = [];
    for (const node of this.nodes.values()) {
      if (node === this.root) {
        continue;
      }
      if (node.isVisible === isVisible) {
        result.push({ isFolder: node.isFolder, path: node.path });
      }
    }
    return result;
  }

  /**
   * Returns whether the parent of `normalizedPath` is currently visible. A hidden
   * node whose parent is visible is a hide-root: in `Full` mode removing it via
   * `reconcileDeletion` cascades its whole subtree, so descendants need no
   * separate removal. Returns `null` if the path is unknown.
   */
  public isParentVisible(normalizedPath: string): boolean | null {
    const node = this.nodes.get(normalizedPath);
    return node ? node.parent?.isVisible ?? true : null;
  }

  /**
   * Returns the current visibility of a path, or `null` if unknown.
   */
  public isVisible(normalizedPath: string): boolean | null {
    return this.nodes.get(normalizedPath)?.isVisible ?? null;
  }

  /**
   * Clears the model and rebuilds it from `entries`, then computes visibility
   * for the whole tree. Yields cooperatively when `options.yieldFunction` is supplied
   * (see {@link VaultModelRecomputeAllOptions}).
   */
  public async rebuild(entries: readonly VaultModelEntry[], options?: VaultModelRebuildOptions): Promise<VisibilityChange[]> {
    this.nodes.clear();
    this.root.children = new Map();
    this.root.isVisible = true;
    this.nodes.set(ROOT_PATH, this.root);

    for (const entry of entries) {
      this.ensureNode({ isFolder: entry.isFolder, normalizedPath: entry.path });
    }

    return this.recomputeAll(options);
  }

  /**
   * Re-evaluates the ignore verdict and visibility for every node (used after a
   * config / pattern change). Processes deepest nodes first so a folder sees its
   * children's final visibility. Returns the visibility flips.
   *
   * Cooperative: with `options.yieldFunction` it yields to the event loop every
   * {@link RECOMPUTE_YIELD_CHUNK_SIZE} nodes so the UI stays responsive. If
   * aborted between chunks it returns the flips collected so far (the caller
   * discards them, since a superseding recompute will redo the whole tree).
   */
  public async recomputeAll(options?: VaultModelRecomputeAllOptions): Promise<VisibilityChange[]> {
    const sorted = [...this.nodes.values()].sort((a, b) => depth(b.path) - depth(a.path));
    const total = sorted.length * RECOMPUTE_VISITS_PER_NODE;
    const changes: VisibilityChange[] = [];
    let processed = 0;

    for (const node of sorted) {
      this.evaluateIgnored(node);
      processed++;
      // `await` is reached only on a chunk boundary (and only with a `yieldFunction`),
      // so a small model — or any caller without `yieldFunction` — runs straight through
      // without suspending per node.
      if (processed % RECOMPUTE_YIELD_CHUNK_SIZE !== 0) {
        continue;
      }

      options?.onProgress?.(processed, total);
      if (options?.yieldFunction && await hasAbortedAfterYield(options)) {
        return changes;
      }
    }

    for (const node of sorted) {
      const wasVisible = node.isVisible;
      node.isVisible = this.computeVisible(node);
      if (node.isVisible !== wasVisible && node !== this.root) {
        changes.push({ isFolder: node.isFolder, isVisible: node.isVisible, path: node.path });
      }
      processed++;
      if (processed % RECOMPUTE_YIELD_CHUNK_SIZE !== 0) {
        continue;
      }

      options?.onProgress?.(processed, total);
      if (options?.yieldFunction && await hasAbortedAfterYield(options)) {
        return changes;
      }
    }

    options?.onProgress?.(total, total);
    return changes;
  }

  /**
   * Re-evaluates a single path's ignore verdict and visibility, propagating any
   * flip up the ancestor chain until it stabilizes. Returns the flips.
   */
  public recomputeFrom(normalizedPath: string): VisibilityChange[] {
    const node = this.nodes.get(normalizedPath);
    if (!node) {
      return [];
    }
    this.evaluateIgnored(node);
    return this.propagateFrom(node);
  }

  /**
   * Seeds the model directly from an already-known hidden set, **without** a
   * whole-vault {@link recomputeAll}. Inserts each hidden entry (creating any
   * missing ancestor folders) and then marks exactly the given paths hidden — the
   * auto-created ancestors stay visible, reproducing the visibility a prior full
   * recompute persisted.
   *
   * Used by the fast-enable path: the ~42 persisted hidden paths are the only
   * nodes that matter for a re-hide, and `getPathsByVisibility(false)` must return
   * them so a later disable-restore ({@link IndexProjectionComponent.restoreHiddenFilesOnUnload})
   * can re-insert them. Cost is O(hidden set), not O(~90k). Node `isIgnoredSelf`
   * is left unevaluated (it is only read by a recompute, and the next config
   * change does a full {@link rebuild} that clears and re-evaluates the tree).
   */
  public seedHidden(entries: readonly VaultModelEntry[]): void {
    this.nodes.clear();
    this.root.children = new Map();
    this.root.isVisible = true;
    this.nodes.set(ROOT_PATH, this.root);

    const hiddenPaths = new Set(entries.map((entry) => entry.path));
    for (const entry of entries) {
      this.ensureNode({ isFolder: entry.isFolder, normalizedPath: entry.path });
    }
    for (const node of this.nodes.values()) {
      if (node === this.root) {
        continue;
      }
      node.isVisible = !hiddenPaths.has(node.path);
    }
  }

  /**
   * Inserts or updates a path (creating any missing ancestor folders), evaluates
   * its ignore verdict, and propagates visibility up the ancestor chain. Returns
   * the visibility flips.
   */
  public setPath(params: VaultModelSetPathParams): VisibilityChange[] {
    const { isFolder, normalizedPath } = params;
    const node = this.ensureNode({ isFolder, normalizedPath });
    this.evaluateIgnored(node);
    return this.propagateFrom(node);
  }

  private computeVisible(node: VaultModelNode): boolean {
    if (node === this.root) {
      return true;
    }
    if (!node.isFolder) {
      return !node.isIgnoredSelf;
    }
    const children = ensureNonNullable(node.children);
    // An ignored folder stays visible only through a visible child. A non-ignored folder emptied by
    // exclusion (has children but none visible) collapses only when the setting is on; a genuinely
    // empty folder (no children on disk) always stays visible.
    return node.isIgnoredSelf
      ? this.hasVisibleChild(children)
      : !this.shouldHideEmptyFolders() || children.size === 0 || this.hasVisibleChild(children);
  }

  private ensureNode(params: VaultModelEnsureNodeParams): VaultModelNode {
    const { isFolder, normalizedPath } = params;
    const existing = this.nodes.get(normalizedPath);
    if (existing) {
      return existing;
    }

    const parentPath = getParentPath(normalizedPath);
    const parent = this.ensureNode({ isFolder: true, normalizedPath: parentPath });

    const node: VaultModelNode = {
      children: isFolder ? new Map() : null,
      isFolder,
      isIgnoredSelf: false,
      isVisible: false,
      parent,
      path: normalizedPath
    };
    this.nodes.set(normalizedPath, node);
    parent.children?.set(normalizedPath, node);
    return node;
  }

  private evaluateIgnored(node: VaultModelNode): void {
    node.isIgnoredSelf = node !== this.root && this.isIgnored(node.path, node.isFolder);
  }

  private hasVisibleChild(children: Map<string, VaultModelNode>): boolean {
    for (const child of children.values()) {
      if (child.isVisible) {
        return true;
      }
    }
    return false;
  }

  private propagateFrom(start: null | VaultModelNode): VisibilityChange[] {
    const changes: VisibilityChange[] = [];
    let current = start;
    while (current) {
      const isNewVisible = this.computeVisible(current);
      if (isNewVisible === current.isVisible) {
        break;
      }
      current.isVisible = isNewVisible;
      changes.push({ isFolder: current.isFolder, isVisible: isNewVisible, path: current.path });
      current = current.parent;
    }
    return changes;
  }

  private removeSubtree(node: VaultModelNode): void {
    for (const child of node.children?.values() ?? []) {
      this.removeSubtree(child);
    }
    this.nodes.delete(node.path);
  }
}

function depth(normalizedPath: string): number {
  if (normalizedPath === ROOT_PATH) {
    return 0;
  }
  let count = 1;
  for (const char of normalizedPath) {
    if (char === '/') {
      count++;
    }
  }
  return count;
}

function getParentPath(normalizedPath: string): string {
  const lastSlashIndex = normalizedPath.lastIndexOf('/');
  return lastSlashIndex === -1 ? ROOT_PATH : normalizedPath.slice(0, lastSlashIndex);
}

/**
 * Yields the main thread via `options.yieldFunction`, then reports whether the
 * recompute was aborted during the yield (so the caller should stop).
 */
async function hasAbortedAfterYield(options: VaultModelRecomputeAllOptions): Promise<boolean> {
  await options.yieldFunction?.();
  return options.abortSignal?.aborted ?? false;
}
