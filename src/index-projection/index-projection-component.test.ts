import type {
  PluginNoticeComponent,
  PluginNoticeComponentDelayedNotice
} from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import type {
  BacklinkView,
  DataAdapterEx,
  GraphView,
  LocalGraphView,
  OutgoingLinkView
} from '@obsidian-typings/obsidian-public-latest';
import type {
  App,
  EventRef,
  TAbstractFile,
  TFile,
  WorkspaceLeaf
} from 'obsidian';
import type { Mock } from 'vitest';

import { isFolder } from '@mnaoumov/obsidian-lib/file-system';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import {
  getDataAdapterEx,
  ViewType
} from '@obsidian-typings/obsidian-public-latest/implementations';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { VaultLoadPatchComponent } from '../patches/vault-load-patch-component.ts';
import type { IgnorePatternsComponent } from '../patterns/ignore-patterns-component.ts';
import type { PluginSettingsComponent } from '../settings/plugin-settings-component.ts';
import type {
  ManualIndexHider,
  SnapshotStat
} from './manual-index-hider.ts';
import type { UpdateProgressNoticeComponent } from './update-progress-notice-component.ts';
import type { VaultModel } from './vault-model.ts';

import { suspendFileRecoveryCreateSnapshots } from '../bulk-index-update/file-recovery-suspension.ts';
import { skipFolderListings } from '../bulk-index-update/folder-listing-suspension.ts';
import { suspendRelatedLinksUpdates } from '../bulk-index-update/related-links-batch.ts';
import { ExcludeMode } from '../settings/plugin-settings.ts';
import { IndexProjectionComponent } from './index-projection-component.ts';
import { computeUniverseSignature } from './universe-signature.ts';

vi.mock('../bulk-index-update/file-recovery-suspension.ts', () => ({
  suspendFileRecoveryCreateSnapshots: vi.fn()
}));

vi.mock('../bulk-index-update/folder-listing-suspension.ts', () => ({
  skipFolderListings: vi.fn()
}));

vi.mock('../bulk-index-update/related-links-batch.ts', () => ({
  suspendRelatedLinksUpdates: vi.fn()
}));

vi.mock('@obsidian-typings/obsidian-public-latest/implementations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@obsidian-typings/obsidian-public-latest/implementations')>()),
  getDataAdapterEx: vi.fn()
}));

vi.mock('@mnaoumov/obsidian-lib/file-system', () => ({
  isFolder: vi.fn()
}));

vi.mock('@mnaoumov/obsidian-lib/metadata-cache', () => ({
  ensureMetadataCacheReady: vi.fn().mockResolvedValue(undefined)
}));

const mockGetDataAdapterEx = vi.mocked(getDataAdapterEx);
const isFolderMock = vi.mocked(isFolder);
const mockSkipFolderListings = vi.mocked(skipFolderListings);
const mockSuspendFileRecoveryCreateSnapshots = vi.mocked(suspendFileRecoveryCreateSnapshots);
const mockSuspendRelatedLinksUpdates = vi.mocked(suspendRelatedLinksUpdates);

// The disk stat a fresh (non-stale) snapshot matches: getSnapshotStat and adapter.stat
// both return this by default, so the staleness check finds the snapshot up to date.
const FRESH_STAT = { mtime: 1000, size: 50 };

/*
 * A case that projects thousands of files does real work per file, so on a loaded machine it
 * outruns vitest's 5 s default. Size its timeout from the file count, as the scale suites do.
 */
const BASE_TIMEOUT_IN_MS = 5000;
const PER_FILE_TIMEOUT_IN_MS = 5;

function timeoutForFileCount(fileCount: number): number {
  return BASE_TIMEOUT_IN_MS + fileCount * PER_FILE_TIMEOUT_IN_MS;
}

const LINK_VIEW_REFRESH_FILE_COUNT = 5000;

interface IsIgnoredParams {
  readonly normalizedPath: string;
}

interface MockAdapter {
  readonly files: DataAdapterEx['files'];
  readonly reconcileFile: ReturnType<typeof vi.fn>;
  readonly stat: ReturnType<typeof vi.fn>;
}

interface MockEntry {
  readonly isFolderFlag: boolean;
  readonly path: string;
}

interface MockManualIndexHider {
  readonly dropStaleSnapshot: Mock<(normalizedPath: string) => void>;
  readonly getSnapshotStat: Mock<(normalizedPath: string) => null | SnapshotStat>;
  readonly hasSnapshot: Mock<(normalizedPath: string) => boolean>;
  readonly hide: Mock<(normalizedPaths: readonly string[]) => void>;
  readonly show: Mock<(normalizedPaths: readonly string[]) => string[]>;
}

interface MutableEffectiveSettings {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- The test switches the exclude mode under a running component.
  excludeMode: ExcludeMode;
}

interface SetupParams {
  readonly configUnchanged?: boolean;
  readonly entries: readonly MockEntry[];
  readonly excludeMode?: ExcludeMode;
  readonly isIgnored: (normalizedPath: string) => boolean;
  readonly persistedEntries?: readonly MockEntry[];
  readonly persistedUniverseSignature?: null | string;
  readonly shouldHideEmptyFolders?: boolean;
  readonly wasLayoutReadyAtLoad?: boolean;
  readonly wasVaultLoadCalled?: boolean;
}

interface SetupResult {
  readonly addToFilesPane: Mock<(normalizedPath: string) => void>;
  readonly app: App;
  readonly closeVaultPathStore: Mock;
  readonly component: IndexProjectionComponent;
  readonly deleteFromFilesPane: Mock<(normalizedPath: string) => void>;
  readonly fireQuit: () => void;
  readonly fireWorkspaceLayoutReady: () => void;
  readonly manualIndexHider: MockManualIndexHider;
  readonly mockAdapter: MockAdapter;
  readonly resumeFileRecoverySnapshots: Mock<() => void>;
  readonly resumeFilesPaneSort: Mock<() => void>;
  readonly resumeFolderListings: Mock<() => void>;
  readonly resumeRelatedLinksUpdates: Mock<() => void>;
  readonly save: ReturnType<typeof vi.fn>;
  readonly showNoticeAfterDelay: Mock<PluginNoticeComponent['showNoticeAfterDelay']>;
  readonly suspendFilesPaneSort: Mock<() => () => void>;
}

interface TestableIndexProjectionComponent {
  readonly pluginSettingsComponent: TestablePluginSettingsComponent;
  readonly vaultModel: VaultModel;
}

interface TestablePluginSettingsComponent {
  readonly effectiveSettings: MutableEffectiveSettings;
}

/**
 * The paths passed to the single batched `manualIndexHider.hide` call, sorted so
 * assertions do not depend on the deepest-first traversal order.
 */
function hiddenPaths(manualIndexHider: MockManualIndexHider): string[] {
  expect(manualIndexHider.hide).toHaveBeenCalledTimes(1);
  const [paths] = manualIndexHider.hide.mock.calls[0] as [readonly string[]];
  return [...paths].sort();
}

function setup(params: SetupParams): SetupResult {
  const {
    configUnchanged = false,
    entries,
    excludeMode = ExcludeMode.Full,
    isIgnored,
    persistedEntries = [],
    persistedUniverseSignature = null,
    shouldHideEmptyFolders = false,
    wasLayoutReadyAtLoad = false,
    wasVaultLoadCalled = false
  } = params;

  // Mirror the real adapter: its internal stat record lists every path on disk —
  // the loaded entries plus any persisted (prior-session-hidden, still-on-disk) paths.
  const files: DataAdapterEx['files'] = {};
  for (const entry of [...entries, ...persistedEntries]) {
    files[entry.path] = strictProxy<DataAdapterEx['files'][string]>({});
  }
  const mockAdapter: MockAdapter = {
    files,
    reconcileFile: vi.fn().mockResolvedValue(undefined),
    stat: vi.fn().mockResolvedValue(FRESH_STAT)
  };
  const dataAdapterEx = strictProxy<DataAdapterEx>({});
  Object.assign(dataAdapterEx, mockAdapter);
  mockGetDataAdapterEx.mockReturnValue(dataAdapterEx);

  const loadedFiles = entries.map((entry) => strictProxy<TAbstractFile>({ path: entry.path }));
  const flagByPath = new Map(entries.map((entry) => [entry.path, entry.isFolderFlag]));
  isFolderMock.mockImplementation((file) => flagByPath.get((file as TAbstractFile).path) ?? false);

  let isWorkspaceLayoutReady = false;
  let workspaceLayoutReadyCallback: (() => void) | undefined;
  let workspaceQuitCallback: (() => void) | undefined;
  const app = strictProxy<App>({
    vault: {
      getAllLoadedFiles: vi.fn().mockReturnValue(loadedFiles)
    },
    workspace: {
      getLeavesOfType: vi.fn<(viewType: string) => WorkspaceLeaf[]>().mockReturnValue([]),
      layoutReady: wasLayoutReadyAtLoad,
      // Capture the `'quit'` handler so tests can simulate app shutdown; the returned
      // `EventRef` stub has no `e`, so `registerEvent`'s unload cleanup is a safe no-op.
      on: castTo<App['workspace']['on']>(vi.fn((name: string, callback: () => void) => {
        if (name === 'quit') {
          workspaceQuitCallback = callback;
        }
        // A plain stub (not a strictProxy): `registerEvent`'s unload cleanup reads
        // `ref.e?.offref`, and a strictProxy would throw on the unmocked `e` read.
        return castTo<EventRef>({});
      })),
      onLayoutReady: vi.fn((callback: () => void) => {
        // As in Obsidian, a callback added once the layout is ready runs at once.
        if (isWorkspaceLayoutReady) {
          callback();
          return;
        }
        workspaceLayoutReadyCallback = callback;
      })
    }
  });

  const ignorePatternsComponent = strictProxy<IgnorePatternsComponent>({
    ensureVerdictsLoaded: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    isConfigUnchanged: vi.fn<() => boolean>().mockReturnValue(configUnchanged),
    isIgnored: vi.fn((ignoreQuery: IsIgnoredParams) => isIgnored(ignoreQuery.normalizedPath))
  });

  const pluginSettingsComponent = strictProxy<PluginSettingsComponent>({
    effectiveSettings: { excludeMode, shouldHideEmptyFolders }
  });

  const vaultLoadPatch = strictProxy<VaultLoadPatchComponent>({ wasVaultLoadCalled });

  const persisted = persistedEntries.map((entry) => ({ isFolder: entry.isFolderFlag, path: entry.path }));
  const save = vi.fn();
  const vaultPathStore = {
    close: vi.fn(),
    load: vi.fn().mockResolvedValue({ entries: persisted, universeSignature: persistedUniverseSignature }),
    save
  };

  const addToFilesPane = vi.fn<(normalizedPath: string) => void>();
  const resumeFileRecoverySnapshots = vi.fn<() => void>();
  mockSuspendFileRecoveryCreateSnapshots.mockReset().mockReturnValue(resumeFileRecoverySnapshots);
  const resumeFolderListings = vi.fn<() => void>();
  mockSkipFolderListings.mockReset().mockReturnValue(resumeFolderListings);
  const resumeRelatedLinksUpdates = vi.fn<() => void>();
  mockSuspendRelatedLinksUpdates.mockReset().mockReturnValue(resumeRelatedLinksUpdates);
  const resumeFilesPaneSort = vi.fn<() => void>();
  const suspendFilesPaneSort = vi.fn<() => () => void>(() => resumeFilesPaneSort);
  const deleteFromFilesPane = vi.fn<(normalizedPath: string) => void>();

  // Snapshot-backed restore is the default (show finds a snapshot, returns no
  // re-parse paths); tests that exercise the re-parse fallback override `show`.
  // The default snapshot is fresh: getSnapshotStat matches the adapter's disk stat,
  // so the staleness check leaves the snapshot in place.
  const manualIndexHider: MockManualIndexHider = {
    dropStaleSnapshot: vi.fn<(normalizedPath: string) => void>(),
    getSnapshotStat: vi.fn<(normalizedPath: string) => null | SnapshotStat>().mockReturnValue(FRESH_STAT),
    hasSnapshot: vi.fn<(normalizedPath: string) => boolean>().mockReturnValue(true),
    hide: vi.fn<(normalizedPaths: readonly string[]) => void>(),
    show: vi.fn<(normalizedPaths: readonly string[]) => string[]>().mockReturnValue([])
  };

  const updateProgressNotice = strictProxy<UpdateProgressNoticeComponent>({
    finish: vi.fn(),
    report: vi.fn(),
    start: vi.fn()
  });

  const showNoticeAfterDelay = vi.fn<PluginNoticeComponent['showNoticeAfterDelay']>(() => strictProxy<PluginNoticeComponentDelayedNotice>({ dispose: vi.fn() }));

  const component = new IndexProjectionComponent({
    addToFilesPane,
    app,
    deleteFromFilesPane,
    ignorePatternsComponent,
    manualIndexHider: strictProxy<ManualIndexHider>({
      dropStaleSnapshot: manualIndexHider.dropStaleSnapshot,
      getSnapshotStat: manualIndexHider.getSnapshotStat,
      hasSnapshot: manualIndexHider.hasSnapshot,
      hide: manualIndexHider.hide,
      show: manualIndexHider.show
    }),
    pluginNoticeComponent: strictProxy<PluginNoticeComponent>({ showNoticeAfterDelay }),
    pluginSettingsComponent,
    suspendFilesPaneSort,
    updateProgressNotice,
    vaultLoadPatch,
    vaultPathStore
  });

  return { addToFilesPane, app, closeVaultPathStore: vaultPathStore.close, component, deleteFromFilesPane, fireQuit, fireWorkspaceLayoutReady, manualIndexHider, mockAdapter, resumeFileRecoverySnapshots, resumeFilesPaneSort, resumeFolderListings, resumeRelatedLinksUpdates, save, showNoticeAfterDelay, suspendFilesPaneSort };

  function fireWorkspaceLayoutReady(): void {
    isWorkspaceLayoutReady = true;
    workspaceLayoutReadyCallback?.();
  }

  function fireQuit(): void {
    workspaceQuitCallback?.();
  }
}

describe('IndexProjectionComponent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('applyFull (Full mode)', () => {
    it('removes the whole hidden subtree from the index in one batched call and drives the explorer', async () => {
      const { component, deleteFromFilesPane, manualIndexHider } = setup({
        entries: [
          { isFolderFlag: true, path: '/' },
          { isFolderFlag: true, path: 'a' },
          { isFolderFlag: false, path: 'a/x.md' },
          { isFolderFlag: false, path: 'a/y.md' },
          { isFolderFlag: false, path: 'b.md' }
        ],
        isIgnored: (path) => path === 'a' || path.startsWith('a/')
      });

      await component.applyFull();

      expect(hiddenPaths(manualIndexHider)).toEqual(['a', 'a/x.md', 'a/y.md']);
      expect(deleteFromFilesPane.mock.calls.map((call) => call[0]).sort()).toEqual(['a', 'a/x.md', 'a/y.md']);
      expect(castTo<TestableIndexProjectionComponent>(component).vaultModel.isVisible('a/x.md')).not.toBeNull();
    });

    it('removes an individually-ignored file from a visible folder', async () => {
      const { component, deleteFromFilesPane, manualIndexHider } = setup({
        entries: [
          { isFolderFlag: true, path: 'a' },
          { isFolderFlag: false, path: 'a/keep.md' },
          { isFolderFlag: false, path: 'a/drop.md' }
        ],
        isIgnored: (path) => path === 'a/drop.md'
      });

      await component.applyFull();

      expect(hiddenPaths(manualIndexHider)).toEqual(['a/drop.md']);
      expect(deleteFromFilesPane).toHaveBeenCalledExactlyOnceWith('a/drop.md');
    });

    it('removes nothing when nothing is ignored', async () => {
      const { component, deleteFromFilesPane, manualIndexHider } = setup({
        entries: [{ isFolderFlag: false, path: 'a.md' }],
        isIgnored: () => false
      });

      await component.applyFull();

      expect(manualIndexHider.hide).not.toHaveBeenCalled();
      expect(deleteFromFilesPane).not.toHaveBeenCalled();
    });
  });

  describe('applyFull persisted restore', () => {
    it('re-adds a persisted file that is now visible but missing from the index via a re-parse', async () => {
      const { component, manualIndexHider, mockAdapter, save } = setup({
        entries: [
          { isFolderFlag: false, path: 'alpha.md' },
          { isFolderFlag: false, path: 'gamma.md' }
        ],
        // Beta was hidden by a prior session: persisted, not in the loaded index.
        isIgnored: (path) => path === 'gamma.md',
        persistedEntries: [{ isFolderFlag: false, path: 'beta.md' }]
      });
      // Beta has no in-session snapshot, so the show falls back to a re-parse.
      manualIndexHider.show.mockReturnValue(['beta.md']);

      await component.applyFull();

      expect(hiddenPaths(manualIndexHider)).toEqual(['gamma.md']);
      expect(mockAdapter.reconcileFile).toHaveBeenCalledWith('beta.md', 'beta.md');
      expect(save).toHaveBeenCalled();
    });

    it('invalidates the adapter stat record before the re-parse so a snapshot-less file is re-added', async () => {
      const { component, manualIndexHider, mockAdapter } = setup({
        entries: [{ isFolderFlag: false, path: 'alpha.md' }],
        isIgnored: () => false,
        persistedEntries: [{ isFolderFlag: false, path: 'beta.md' }]
      });
      manualIndexHider.show.mockReturnValue(['beta.md']);
      // The adapter still holds a stale record for beta from the prior-session hide;
      // Without dropping it first, `reconcileFile` would see no change and re-add nothing.
      expect('beta.md' in mockAdapter.files).toBe(true);

      await component.applyFull();

      expect(mockAdapter.reconcileFile).toHaveBeenCalledWith('beta.md', 'beta.md');
      // The stale record was dropped so the re-parse treats the on-disk file as new.
      expect('beta.md' in mockAdapter.files).toBe(false);
    });

    it('re-parses with File recovery create snapshots suspended, and resumes them afterwards', async () => {
      const { app, component, manualIndexHider, mockAdapter, resumeFileRecoverySnapshots } = setup({
        entries: [{ isFolderFlag: false, path: 'alpha.md' }],
        isIgnored: () => false,
        persistedEntries: [{ isFolderFlag: false, path: 'beta.md' }]
      });
      manualIndexHider.show.mockReturnValue(['beta.md']);

      await component.update();

      expect(mockSuspendFileRecoveryCreateSnapshots).toHaveBeenCalledExactlyOnceWith(app);
      expect(resumeFileRecoverySnapshots).toHaveBeenCalledTimes(1);
      const [suspendOrder] = mockSuspendFileRecoveryCreateSnapshots.mock.invocationCallOrder;
      const [reParseOrder] = mockAdapter.reconcileFile.mock.invocationCallOrder;
      const [resumeOrder = 0] = resumeFileRecoverySnapshots.mock.invocationCallOrder;
      expect(suspendOrder).toBeLessThan(reParseOrder ?? 0);
      expect(reParseOrder).toBeLessThan(resumeOrder);
    });

    it('skips the adapter listing of each re-shown folder until the re-show ends', async () => {
      const { component, manualIndexHider, mockAdapter, resumeFolderListings } = setup({
        entries: [{ isFolderFlag: false, path: 'alpha.md' }],
        isIgnored: () => false,
        persistedEntries: [
          { isFolderFlag: true, path: 'gone' },
          { isFolderFlag: false, path: 'gone/deep.md' }
        ]
      });
      manualIndexHider.show.mockImplementation((paths: readonly string[]) => [...paths]);

      await component.applyFull();

      expect(mockSkipFolderListings).toHaveBeenCalledExactlyOnceWith(mockGetDataAdapterEx.mock.results[0]?.value, new Set(['gone']));
      expect(resumeFolderListings).toHaveBeenCalledTimes(1);
      const [skipOrder] = mockSkipFolderListings.mock.invocationCallOrder;
      const reParseOrders = mockAdapter.reconcileFile.mock.invocationCallOrder;
      const [resumeOrder = 0] = resumeFolderListings.mock.invocationCallOrder;
      expect(skipOrder).toBeLessThan(reParseOrders[0] ?? 0);
      expect(reParseOrders.at(-1)).toBeLessThan(resumeOrder);
    });
  });

  describe('applyFull (FilesPane mode)', () => {
    it('removes every hidden node from the files pane and touches neither the index nor the adapter', async () => {
      const { component, deleteFromFilesPane, manualIndexHider, mockAdapter } = setup({
        entries: [
          { isFolderFlag: true, path: 'a' },
          { isFolderFlag: false, path: 'a/keep.md' },
          { isFolderFlag: false, path: 'a/drop.md' }
        ],
        excludeMode: ExcludeMode.FilesPane,
        isIgnored: (path) => path === 'a/drop.md'
      });

      await component.applyFull();

      expect(deleteFromFilesPane).toHaveBeenCalledExactlyOnceWith('a/drop.md');
      expect(manualIndexHider.hide).not.toHaveBeenCalled();
      expect(mockAdapter.reconcileFile).not.toHaveBeenCalled();
    });
  });

  describe('applyDelta', () => {
    it('hides nodes that flipped hidden and shows nodes that flipped visible', async () => {
      const { addToFilesPane, component, deleteFromFilesPane, manualIndexHider } = setup({
        entries: [{ isFolderFlag: false, path: 'a.md' }],
        isIgnored: () => false
      });

      await component.applyDelta([
        { isFolder: false, isVisible: false, path: 'gone.md' },
        { isFolder: false, isVisible: true, path: 'back.md' }
      ]);

      expect(deleteFromFilesPane).toHaveBeenCalledExactlyOnceWith('gone.md');
      expect(hiddenPaths(manualIndexHider)).toEqual(['gone.md']);
      // Back.md restores from its snapshot, so the explorer is driven directly.
      expect(addToFilesPane).toHaveBeenCalledExactlyOnceWith('back.md');
    });

    it('re-parses a shown file that has no snapshot', async () => {
      const { addToFilesPane, component, manualIndexHider, mockAdapter } = setup({
        entries: [{ isFolderFlag: false, path: 'a.md' }],
        isIgnored: () => false
      });
      manualIndexHider.show.mockReturnValue(['back.md']);

      await component.applyDelta([{ isFolder: false, isVisible: true, path: 'back.md' }]);

      expect(mockAdapter.reconcileFile).toHaveBeenCalledExactlyOnceWith('back.md', 'back.md');
      expect(addToFilesPane).not.toHaveBeenCalled();
    });

    it('keeps progressing when no paint frame arrives in a window that reports itself visible', async () => {
      const { component, deleteFromFilesPane, manualIndexHider } = setup({
        entries: [{ isFolderFlag: false, path: 'a.md' }],
        isIgnored: () => false
      });
      // requestAnimationFrame never fires its callback, so the projection must fall back to the timeout to keep going.
      const requestAnimationFrameSpy = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(0);

      try {
        await component.applyDelta([{ isFolder: false, isVisible: false, path: 'gone.md' }]);
      } finally {
        requestAnimationFrameSpy.mockRestore();
      }

      expect(deleteFromFilesPane).toHaveBeenCalledExactlyOnceWith('gone.md');
      expect(hiddenPaths(manualIndexHider)).toEqual(['gone.md']);
    });

    it('measures the yield interval from the end of the wait, so a slow wait does not make every item yield', async () => {
      const ITEM_COUNT = 20;
      const ITEM_WORK_IN_MILLISECONDS = 10;
      const WAIT_IN_MILLISECONDS = 100;
      // 200 ms of work at one yield per 50 ms.
      const EXPECTED_YIELD_COUNT = 4;
      const { component, deleteFromFilesPane } = setup({
        entries: [{ isFolderFlag: false, path: 'a.md' }],
        isIgnored: () => false
      });
      let now = 0;
      const performanceNowSpy = vi.spyOn(performance, 'now').mockImplementation(() => now);
      const requestAnimationFrameSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
        now += WAIT_IN_MILLISECONDS;
        callback(now);
        return 0;
      });
      deleteFromFilesPane.mockImplementation(() => {
        now += ITEM_WORK_IN_MILLISECONDS;
      });

      try {
        await component.applyDelta(Array.from({ length: ITEM_COUNT }, (_, index) => ({ isFolder: false, isVisible: false, path: `gone${String(index)}.md` })));
        expect(requestAnimationFrameSpy).toHaveBeenCalledTimes(EXPECTED_YIELD_COUNT);
      } finally {
        requestAnimationFrameSpy.mockRestore();
        performanceNowSpy.mockRestore();
      }
    });

    it('does not wait for the paint fallback in a hidden window', async () => {
      const HIDDEN_WAIT_IN_MILLISECONDS = 1;
      const { component, manualIndexHider } = setup({
        entries: [{ isFolderFlag: false, path: 'a.md' }],
        isIgnored: () => false
      });
      const visibilityStateSpy = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      const requestAnimationFrameSpy = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(0);
      vi.useFakeTimers();

      try {
        const applyPromise = component.applyDelta([{ isFolder: false, isVisible: false, path: 'gone.md' }]);
        await vi.advanceTimersByTimeAsync(HIDDEN_WAIT_IN_MILLISECONDS);
        expect(hiddenPaths(manualIndexHider)).toEqual(['gone.md']);
        await applyPromise;
      } finally {
        vi.useRealTimers();
        requestAnimationFrameSpy.mockRestore();
        visibilityStateSpy.mockRestore();
      }
    });

    it('routes flips through the files pane in FilesPane mode', async () => {
      const { addToFilesPane, component, deleteFromFilesPane, manualIndexHider } = setup({
        entries: [{ isFolderFlag: false, path: 'a.md' }],
        excludeMode: ExcludeMode.FilesPane,
        isIgnored: () => false
      });

      await component.applyDelta([
        { isFolder: false, isVisible: false, path: 'gone.md' },
        { isFolder: false, isVisible: true, path: 'back.md' }
      ]);

      expect(deleteFromFilesPane).toHaveBeenCalledExactlyOnceWith('gone.md');
      expect(addToFilesPane).toHaveBeenCalledExactlyOnceWith('back.md');
      expect(manualIndexHider.hide).not.toHaveBeenCalled();
      expect(manualIndexHider.show).not.toHaveBeenCalled();
      expect(mockSkipFolderListings).not.toHaveBeenCalled();
    });
  });

  describe('stale snapshot invalidation (Full mode show)', () => {
    function showBack(): ReturnType<typeof setup> {
      return setup({ entries: [{ isFolderFlag: false, path: 'a.md' }], isIgnored: () => false });
    }

    it('restores from the snapshot when the file is unchanged on disk', async () => {
      const { addToFilesPane, component, manualIndexHider, mockAdapter } = showBack();

      await component.applyDelta([{ isFolder: false, isVisible: true, path: 'back.md' }]);

      expect(mockAdapter.stat).toHaveBeenCalledExactlyOnceWith('back.md');
      expect(manualIndexHider.dropStaleSnapshot).not.toHaveBeenCalled();
      expect(addToFilesPane).toHaveBeenCalledExactlyOnceWith('back.md');
    });

    it('drops the snapshot and re-parses when the mtime changed while hidden', async () => {
      const { component, manualIndexHider, mockAdapter } = showBack();
      mockAdapter.stat.mockResolvedValue({ mtime: 2000, size: 50 });
      manualIndexHider.show.mockReturnValue(['back.md']);

      await component.applyDelta([{ isFolder: false, isVisible: true, path: 'back.md' }]);

      expect(manualIndexHider.dropStaleSnapshot).toHaveBeenCalledExactlyOnceWith('back.md');
      expect(mockAdapter.reconcileFile).toHaveBeenCalledExactlyOnceWith('back.md', 'back.md');
    });

    it('drops the snapshot when only the size changed while hidden', async () => {
      const { component, manualIndexHider, mockAdapter } = showBack();
      mockAdapter.stat.mockResolvedValue({ mtime: 1000, size: 99 });
      manualIndexHider.show.mockReturnValue(['back.md']);

      await component.applyDelta([{ isFolder: false, isVisible: true, path: 'back.md' }]);

      expect(manualIndexHider.dropStaleSnapshot).toHaveBeenCalledExactlyOnceWith('back.md');
    });

    it('does not stat or drop when the path is a folder', async () => {
      const { addToFilesPane, component, manualIndexHider, mockAdapter } = showBack();

      await component.applyDelta([{ isFolder: true, isVisible: true, path: 'folder' }]);

      expect(mockAdapter.stat).not.toHaveBeenCalled();
      expect(manualIndexHider.hasSnapshot).not.toHaveBeenCalled();
      expect(addToFilesPane).toHaveBeenCalledExactlyOnceWith('folder');
    });

    it('does not stat when no snapshot is held (prior-session hide)', async () => {
      const { component, manualIndexHider, mockAdapter } = showBack();
      manualIndexHider.hasSnapshot.mockReturnValue(false);

      await component.applyDelta([{ isFolder: false, isVisible: true, path: 'back.md' }]);

      expect(manualIndexHider.getSnapshotStat).not.toHaveBeenCalled();
      expect(mockAdapter.stat).not.toHaveBeenCalled();
    });

    it('does not stat when the snapshot carries no captured stat', async () => {
      const { component, manualIndexHider, mockAdapter } = showBack();
      manualIndexHider.getSnapshotStat.mockReturnValue(null);

      await component.applyDelta([{ isFolder: false, isVisible: true, path: 'back.md' }]);

      expect(mockAdapter.stat).not.toHaveBeenCalled();
      expect(manualIndexHider.dropStaleSnapshot).not.toHaveBeenCalled();
    });

    it('keeps the snapshot when the file is gone from disk (stat returns null)', async () => {
      const { addToFilesPane, component, manualIndexHider, mockAdapter } = showBack();
      mockAdapter.stat.mockResolvedValue(null);

      await component.applyDelta([{ isFolder: false, isVisible: true, path: 'back.md' }]);

      expect(manualIndexHider.dropStaleSnapshot).not.toHaveBeenCalled();
      expect(addToFilesPane).toHaveBeenCalledExactlyOnceWith('back.md');
    });
  });

  describe('link view refresh (Full mode)', () => {
    it(`redraws each open graph once for a projection hiding ${String(LINK_VIEW_REFRESH_FILE_COUNT)} files`, async () => {
      const { app, component } = setup({
        entries: Array.from({ length: LINK_VIEW_REFRESH_FILE_COUNT }, (_, index) => ({ isFolderFlag: false, path: `hidden-${String(index)}.md` })),
        isIgnored: () => true
      });
      const graph = strictProxy<GraphView>({ dataEngine: strictProxy<GraphView['dataEngine']>({}), update: vi.fn() });
      const localGraph = strictProxy<LocalGraphView>({ engine: strictProxy<LocalGraphView['engine']>({}), update: vi.fn() });
      vi.mocked(app.workspace.getLeavesOfType).mockImplementation((viewType) => {
        if (viewType === 'graph') {
          return [strictProxy<WorkspaceLeaf>({ view: graph })];
        }
        return viewType === ViewType.LocalGraph ? [strictProxy<WorkspaceLeaf>({ view: localGraph })] : [];
      });

      await component.update();

      expect(graph.update).toHaveBeenCalledExactlyOnceWith();
      expect(localGraph.update).toHaveBeenCalledExactlyOnceWith();
    }, timeoutForFileCount(LINK_VIEW_REFRESH_FILE_COUNT));

    function backlinkLeaf(backlink: BacklinkView['backlink']): WorkspaceLeaf {
      return strictProxy<WorkspaceLeaf>({ view: strictProxy<BacklinkView>({ backlink }) });
    }

    function outgoingLinkLeaf(outgoingLink: OutgoingLinkView['outgoingLink']): WorkspaceLeaf {
      return strictProxy<WorkspaceLeaf>({ view: strictProxy<OutgoingLinkView>({ outgoingLink }) });
    }

    function deferredLeaf(): WorkspaceLeaf {
      return strictProxy<WorkspaceLeaf>({ view: strictProxy<BacklinkView>({}) });
    }

    it('recomputes the open Backlinks and Outgoing Links views after a projection', async () => {
      const { app, component } = setup({ entries: [{ isFolderFlag: false, path: 'a.md' }], isIgnored: () => false });
      const staleFile = strictProxy<TFile>({});
      const backlink = strictProxy<BacklinkView['backlink']>({ backlinkFile: staleFile, unlinkedFile: staleFile, update: vi.fn() });
      const outgoingLink = strictProxy<OutgoingLinkView['outgoingLink']>({ outgoingFile: staleFile, unlinkedFile: staleFile, update: vi.fn() });
      vi.mocked(app.workspace.getLeavesOfType).mockImplementation((viewType) => {
        if (viewType === 'backlink') {
          return [backlinkLeaf(backlink)];
        }
        return viewType === 'outgoing-link' ? [outgoingLinkLeaf(outgoingLink)] : [];
      });

      await component.update();

      expect(backlink.update).toHaveBeenCalledTimes(1);
      expect(backlink.backlinkFile).toBeNull();
      expect(backlink.unlinkedFile).toBeNull();
      expect(outgoingLink.update).toHaveBeenCalledTimes(1);
      expect(outgoingLink.outgoingFile).toBeNull();
      expect(outgoingLink.unlinkedFile).toBeNull();
    });

    it('skips a deferred link view, which has no component yet', async () => {
      const { app, component } = setup({ entries: [{ isFolderFlag: false, path: 'a.md' }], isIgnored: () => false });
      vi.mocked(app.workspace.getLeavesOfType).mockReturnValue([deferredLeaf()]);

      await expect(component.update()).resolves.toBeUndefined();
    });

    it('does not touch link views in FilesPane mode', async () => {
      const { app, component } = setup({
        entries: [{ isFolderFlag: false, path: 'a.md' }],
        excludeMode: ExcludeMode.FilesPane,
        isIgnored: () => false
      });

      await component.update();

      expect(app.workspace.getLeavesOfType).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('rebuilds the model and projects the hidden set', async () => {
      const { component, deleteFromFilesPane, manualIndexHider } = setup({
        entries: [{ isFolderFlag: false, path: 'drop.md' }],
        isIgnored: (path) => path === 'drop.md'
      });

      await component.update();

      expect(hiddenPaths(manualIndexHider)).toEqual(['drop.md']);
      expect(deleteFromFilesPane).toHaveBeenCalledExactlyOnceWith('drop.md');
    });

    it('keeps a path recorded since the last projection, so its folder is not read as genuinely empty', async () => {
      // The regression: a file excluded in `Full` mode never enters Obsidian's index, and the store
      // only holds what an earlier projection persisted — so a file created AFTER enable lives only
      // in the model. A rebuild that reads just those two sources dropped it, `charlie` then looked
      // like a folder with no children on disk, and `shouldHideEmptyFolders` left the emptied
      // `alpha/bravo/charlie` chain visible in the File Explorer.
      const { component, deleteFromFilesPane } = setup({
        entries: [
          { isFolderFlag: true, path: 'alpha' },
          { isFolderFlag: true, path: 'alpha/bravo' },
          { isFolderFlag: true, path: 'alpha/bravo/charlie' },
          { isFolderFlag: true, path: 'delta' }
        ],
        isIgnored: (path) => path === 'alpha/bravo/charlie/hidden.md',
        shouldHideEmptyFolders: true
      });

      // Created on disk after enable: the adapter patch hides it live and records it here only.
      component.recordCreate({ isFolderPath: false, normalizedPath: 'alpha/bravo/charlie/hidden.md' });
      await component.update();

      const model = castTo<TestableIndexProjectionComponent>(component).vaultModel;
      expect(model.isVisible('alpha/bravo/charlie/hidden.md')).toBe(false);
      // The whole emptied chain collapses...
      expect(model.isVisible('alpha/bravo/charlie')).toBe(false);
      expect(model.isVisible('alpha/bravo')).toBe(false);
      expect(model.isVisible('alpha')).toBe(false);
      // ...while a genuinely empty folder stays.
      expect(model.isVisible('delta')).toBe(true);
      expect(deleteFromFilesPane).toHaveBeenCalledWith('alpha');
    });

    it('still projects when a superseding update aborts the first model-building one', async () => {
      const { component, manualIndexHider } = setup({
        entries: [{ isFolderFlag: false, path: 'drop.md' }],
        isIgnored: (path) => path === 'drop.md'
      });

      // Both calls are the first (model-building) projection, and the second aborts the
      // first before it reaches the index. The first has already rebuilt the model, so a
      // delta over it would find nothing left to do — the superseding update must redo the
      // full projection instead, or the ignored file stays in the index forever.
      const firstUpdate = component.update();
      const secondUpdate = component.update();
      await Promise.all([firstUpdate, secondUpdate]);

      expect(hiddenPaths(manualIndexHider)).toEqual(['drop.md']);
    });

    it('skips applying the delta when superseded mid-recompute', async () => {
      const ignored = new Set<string>();
      const { component, manualIndexHider } = setup({
        entries: [
          { isFolderFlag: true, path: 'a' },
          { isFolderFlag: false, path: 'a/x.md' }
        ],
        isIgnored: (path) => ignored.has(path) || [...ignored].some((prefix) => path.startsWith(`${prefix}/`))
      });

      // Build the model first so a later update takes the incremental delta path.
      await component.update();
      manualIndexHider.hide.mockClear();

      ignored.add('a');
      // Two deltas in flight: the second aborts the first after its recompute, so the
      // first returns without applying — only the second hides the subtree.
      const firstUpdate = component.update();
      const secondUpdate = component.update();
      await Promise.all([firstUpdate, secondUpdate]);

      expect(hiddenPaths(manualIndexHider)).toEqual(['a', 'a/x.md']);
    });

    it('hides the whole newly-ignored subtree in one batched, event-free call', async () => {
      const ignored = new Set<string>();
      const { component, deleteFromFilesPane, manualIndexHider } = setup({
        entries: [
          { isFolderFlag: true, path: 'a' },
          { isFolderFlag: false, path: 'a/x.md' },
          { isFolderFlag: false, path: 'a/y.md' }
        ],
        isIgnored: (path) => ignored.has(path) || [...ignored].some((prefix) => path.startsWith(`${prefix}/`))
      });

      await component.update();
      manualIndexHider.hide.mockClear();
      deleteFromFilesPane.mockClear();

      ignored.add('a');
      await component.update();

      // The whole subtree flips hidden; every path is removed (no cascade to rely on).
      expect(hiddenPaths(manualIndexHider)).toEqual(['a', 'a/x.md', 'a/y.md']);
      expect(deleteFromFilesPane.mock.calls.map((call) => call[0]).sort()).toEqual(['a', 'a/x.md', 'a/y.md']);
    });

    it('shows a re-included subtree parent-first so folders exist before their files', async () => {
      const ignored = new Set<string>(['a', 'a/x.md']);
      const { addToFilesPane, component } = setup({
        entries: [
          { isFolderFlag: true, path: 'a' },
          { isFolderFlag: false, path: 'a/x.md' }
        ],
        isIgnored: (path) => ignored.has(path)
      });

      await component.update();
      addToFilesPane.mockClear();

      ignored.clear();
      await component.update();

      expect(addToFilesPane).toHaveBeenNthCalledWith(1, 'a');
      expect(addToFilesPane).toHaveBeenNthCalledWith(2, 'a/x.md');
    });

    it('re-shows files that became visible and hides newly-ignored ones on a later update', async () => {
      const ignored = new Set<string>(['drop.md']);
      const { addToFilesPane, component, deleteFromFilesPane, manualIndexHider } = setup({
        entries: [
          { isFolderFlag: false, path: 'drop.md' },
          { isFolderFlag: false, path: 'keep.md' }
        ],
        isIgnored: (path) => ignored.has(path)
      });

      await component.update();
      manualIndexHider.hide.mockClear();
      addToFilesPane.mockClear();
      deleteFromFilesPane.mockClear();

      ignored.delete('drop.md');
      ignored.add('keep.md');
      await component.update();

      expect(addToFilesPane).toHaveBeenCalledExactlyOnceWith('drop.md');
      expect(hiddenPaths(manualIndexHider)).toEqual(['keep.md']);
      expect(deleteFromFilesPane).toHaveBeenCalledExactlyOnceWith('keep.md');
    });
  });

  describe('exclude mode change', () => {
    function setExcludeMode(component: IndexProjectionComponent, excludeMode: ExcludeMode): void {
      castTo<TestableIndexProjectionComponent>(component).pluginSettingsComponent.effectiveSettings.excludeMode = excludeMode;
    }

    it('re-adds what Full mode hid and hides nothing in Soft mode', async () => {
      const { addToFilesPane, app, component, manualIndexHider } = setup({
        entries: [
          { isFolderFlag: false, path: 'drop.md' },
          { isFolderFlag: false, path: 'keep.md' }
        ],
        isIgnored: (path) => path === 'drop.md'
      });
      await component.update();
      manualIndexHider.hide.mockClear();
      vi.mocked(app.workspace.getLeavesOfType).mockClear();

      setExcludeMode(component, ExcludeMode.Soft);
      await component.update();

      expect(manualIndexHider.show).toHaveBeenCalledWith(['drop.md']);
      expect(addToFilesPane).toHaveBeenCalledExactlyOnceWith('drop.md');
      expect(manualIndexHider.hide).not.toHaveBeenCalled();
      expect(component.getHiddenCount()).toBe(0);
      // Soft mode changed what `isUserIgnored` answers, so the link views redraw.
      expect(app.workspace.getLeavesOfType).toHaveBeenCalled();
    });

    it('re-adds what Full mode hid to the index before Files pane mode hides it from the explorer only', async () => {
      const { addToFilesPane, component, deleteFromFilesPane, manualIndexHider } = setup({
        entries: [{ isFolderFlag: false, path: 'drop.md' }],
        isIgnored: (path) => path === 'drop.md'
      });
      await component.update();
      manualIndexHider.hide.mockClear();
      deleteFromFilesPane.mockClear();

      setExcludeMode(component, ExcludeMode.FilesPane);
      await component.update();

      expect(manualIndexHider.show).toHaveBeenCalledWith(['drop.md']);
      expect(addToFilesPane).toHaveBeenCalledWith('drop.md');
      expect(deleteFromFilesPane).toHaveBeenCalledExactlyOnceWith('drop.md');
      expect(manualIndexHider.hide).not.toHaveBeenCalled();
    });

    it('re-adds a hidden folder before the hidden files under it', async () => {
      const { component, manualIndexHider } = setup({
        entries: [
          { isFolderFlag: true, path: 'dir' },
          { isFolderFlag: false, path: 'dir/note.md' },
          { isFolderFlag: false, path: 'top.md' }
        ],
        isIgnored: (path) => path === 'dir/note.md' || path === 'top.md'
      });
      await component.update();

      setExcludeMode(component, ExcludeMode.Soft);
      await component.update();

      const shownPaths = manualIndexHider.show.mock.calls.flatMap(([paths]) => paths);
      expect(shownPaths.indexOf('top.md')).toBeLessThan(shownPaths.indexOf('dir/note.md'));
      expect(component.getHiddenCount()).toBe(0);
    });

    it('hides from the index again when switching back from Soft mode to Full mode', async () => {
      const { component, manualIndexHider } = setup({
        entries: [{ isFolderFlag: false, path: 'drop.md' }],
        excludeMode: ExcludeMode.Soft,
        isIgnored: (path) => path === 'drop.md'
      });
      await component.update();
      expect(manualIndexHider.hide).not.toHaveBeenCalled();

      setExcludeMode(component, ExcludeMode.Full);
      await component.update();

      expect(manualIndexHider.show).not.toHaveBeenCalled();
      expect(hiddenPaths(manualIndexHider)).toEqual(['drop.md']);
    });

    it('leaves the switch to the superseding update when aborted while showing', async () => {
      const { component, manualIndexHider } = setup({
        entries: [{ isFolderFlag: false, path: 'drop.md' }],
        isIgnored: (path) => path === 'drop.md'
      });
      await component.update();

      setExcludeMode(component, ExcludeMode.Soft);
      const firstUpdate = component.update();
      const secondUpdate = component.update();
      await Promise.all([firstUpdate, secondUpdate]);

      expect(manualIndexHider.show).toHaveBeenCalledExactlyOnceWith(['drop.md']);
      expect(component.getHiddenCount()).toBe(0);
    });
  });

  describe('isApplyingProjection', () => {
    it('is true while applying and false before and after', async () => {
      let observedDuringHide: boolean | undefined;
      const { component, manualIndexHider } = setup({
        entries: [{ isFolderFlag: false, path: 'drop.md' }],
        isIgnored: (path) => path === 'drop.md'
      });
      manualIndexHider.hide.mockImplementation(() => {
        observedDuringHide = component.isApplyingProjection;
      });

      expect(component.isApplyingProjection).toBe(false);
      await component.update();

      expect(observedDuringHide).toBe(true);
      expect(component.isApplyingProjection).toBe(false);
    });
  });

  describe('applyDelta abort', () => {
    it('does nothing when the abort signal is already aborted', async () => {
      const { component, manualIndexHider } = setup({
        entries: [{ isFolderFlag: false, path: 'a.md' }],
        isIgnored: () => false
      });

      const controller = new AbortController();
      controller.abort();
      await component.applyDelta([{ isFolder: false, isVisible: false, path: 'gone.md' }], controller.signal);

      expect(manualIndexHider.hide).not.toHaveBeenCalled();
    });

    it('shows nothing when the abort signal is already aborted', async () => {
      const { addToFilesPane, component, manualIndexHider } = setup({
        entries: [{ isFolderFlag: false, path: 'a.md' }],
        isIgnored: () => false
      });

      const controller = new AbortController();
      controller.abort();
      await component.applyDelta([{ isFolder: false, isVisible: true, path: 'back.md' }], controller.signal);

      expect(manualIndexHider.show).not.toHaveBeenCalled();
      expect(addToFilesPane).not.toHaveBeenCalled();
    });
  });

  describe('applyFull abort', () => {
    it('does nothing when the abort signal is already aborted', async () => {
      const { component, manualIndexHider } = setup({
        entries: [{ isFolderFlag: false, path: 'drop.md' }],
        isIgnored: (path) => path === 'drop.md'
      });

      const controller = new AbortController();
      controller.abort();
      await component.applyFull(controller.signal);

      expect(manualIndexHider.hide).not.toHaveBeenCalled();
    });

    it('stops the re-add pass when the abort signal is already aborted', async () => {
      const { component, mockAdapter } = setup({
        entries: [{ isFolderFlag: false, path: 'alpha.md' }],
        // Nothing ignored, so the hide loop is empty and the abort is hit in the re-add pass.
        isIgnored: () => false,
        persistedEntries: [{ isFolderFlag: false, path: 'beta.md' }]
      });

      const controller = new AbortController();
      controller.abort();
      await component.applyFull(controller.signal);

      expect(mockAdapter.reconcileFile).not.toHaveBeenCalled();
    });

    it('re-adds missing paths shallowest-first, so a folder exists before its file', async () => {
      const { component, manualIndexHider, mockAdapter } = setup({
        entries: [{ isFolderFlag: false, path: 'alpha.md' }],
        isIgnored: () => false,
        persistedEntries: [
          { isFolderFlag: false, path: 'gone/deep.md' },
          { isFolderFlag: true, path: 'gone' }
        ]
      });
      // Hidden by a prior session: no in-session snapshot, so each show falls back to a re-parse.
      manualIndexHider.show.mockImplementation((paths: readonly string[]) => [...paths]);

      await component.applyFull();

      expect(mockAdapter.reconcileFile.mock.calls.map(([path]) => path as string)).toEqual(['gone', 'gone/deep.md']);
    });

    it('re-adds more same-depth paths than one chunk holds', async () => {
      const persistedEntries = Array.from({ length: 250 }, (_, index) => ({ isFolderFlag: false, path: `missing-${String(index)}.md` }));
      const { component, manualIndexHider, mockAdapter } = setup({
        entries: [{ isFolderFlag: false, path: 'alpha.md' }],
        isIgnored: () => false,
        persistedEntries
      });
      manualIndexHider.show.mockImplementation((paths: readonly string[]) => [...paths]);

      await component.applyFull();

      expect(mockAdapter.reconcileFile).toHaveBeenCalledTimes(persistedEntries.length);
    });

    it('stops the hide pass, hiding nothing, when aborted part-way through it', async () => {
      const controller = new AbortController();
      const { component, deleteFromFilesPane, manualIndexHider } = setup({
        entries: [
          { isFolderFlag: false, path: 'one.md' },
          { isFolderFlag: false, path: 'two.md' }
        ],
        isIgnored: () => true
      });
      deleteFromFilesPane.mockImplementationOnce(() => {
        controller.abort();
      });

      await component.applyFull(controller.signal);

      expect(deleteFromFilesPane).toHaveBeenCalledOnce();
      expect(manualIndexHider.hide).not.toHaveBeenCalled();
    });

    it('persists and hides nothing when aborted while the model rebuilds', async () => {
      // A superseded update must not leave its half-recomputed model behind: every node it did not
      // reach still reads hidden, and persisting that would poison the next fast enable.
      const controller = new AbortController();
      const { component, manualIndexHider, save } = setup({
        entries: [{ isFolderFlag: false, path: 'drop.md' }],
        isIgnored: () => {
          controller.abort();
          return false;
        }
      });

      await component.applyFull(controller.signal);

      expect(save).not.toHaveBeenCalled();
      expect(manualIndexHider.hide).not.toHaveBeenCalled();
    });
  });

  describe('lifecycle', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('projects on load', async () => {
      const { component, manualIndexHider } = setup({
        entries: [{ isFolderFlag: false, path: 'drop.md' }],
        isIgnored: (path) => path === 'drop.md'
      });

      // The apply phase yields a (faked) macrotask between chunks, so advance timers
      // to let the load-time projection finish.
      const loadPromise = component.loadWithPromises();
      await vi.runAllTimersAsync();
      await loadPromise;

      expect(manualIndexHider.hide).toHaveBeenCalledWith(['drop.md']);
    });

    it('projects on layout ready when the vault load was not intercepted', async () => {
      const ignored = new Set<string>();
      const { component, fireWorkspaceLayoutReady, manualIndexHider } = setup({
        entries: [{ isFolderFlag: false, path: 'drop.md' }],
        isIgnored: (path) => ignored.has(path),
        wasVaultLoadCalled: false
      });

      // Loading runs the onloadAsync projection (nothing ignored yet, so no hide) and
      // registers the real layout-ready child; clear so the assertion only sees the
      // layout-ready projection. The projection yields a (faked) paint frame, so advance
      // timers to let load finish.
      const loadPromise = component.loadWithPromises();
      await vi.runAllTimersAsync();
      await loadPromise;
      manualIndexHider.hide.mockClear();

      // Flip the file hidden, then fire layout ready: since the vault load was not
      // intercepted, onLayoutReady runs a second projection that hides it.
      ignored.add('drop.md');
      fireWorkspaceLayoutReady();
      await vi.runAllTimersAsync();

      expect(manualIndexHider.hide).toHaveBeenCalledWith(['drop.md']);
    });

    it('skips projecting on layout ready when enabled mid-session, after the layout was ready', async () => {
      const ignored = new Set<string>();
      const { component, fireWorkspaceLayoutReady, manualIndexHider } = setup({
        entries: [{ isFolderFlag: false, path: 'drop.md' }],
        isIgnored: (path) => ignored.has(path),
        wasLayoutReadyAtLoad: true,
        wasVaultLoadCalled: false
      });

      const loadPromise = component.loadWithPromises();
      await vi.runAllTimersAsync();
      await loadPromise;
      manualIndexHider.hide.mockClear();

      // The load-time projection already saw the whole loaded vault, so layout ready must not
      // start a second, racing whole-vault projection.
      ignored.add('drop.md');
      fireWorkspaceLayoutReady();
      await vi.runAllTimersAsync();

      expect(manualIndexHider.hide).not.toHaveBeenCalled();
    });

    it('skips projecting on layout ready when the vault load was intercepted', async () => {
      const ignored = new Set<string>();
      const { component, fireWorkspaceLayoutReady, manualIndexHider, showNoticeAfterDelay } = setup({
        entries: [{ isFolderFlag: false, path: 'drop.md' }],
        isIgnored: (path) => ignored.has(path),
        wasVaultLoadCalled: true
      });

      // The projection yields a (faked) paint frame, so advance timers to let load finish.
      const loadPromise = component.loadWithPromises();
      await vi.runAllTimersAsync();
      await loadPromise;
      manualIndexHider.hide.mockClear();

      // Flip the file hidden, but since the vault load was intercepted, onLayoutReady
      // skips its projection entirely — no hide happens despite the flip.
      ignored.add('drop.md');
      fireWorkspaceLayoutReady();
      await vi.runAllTimersAsync();

      expect(manualIndexHider.hide).not.toHaveBeenCalled();
      expect(showNoticeAfterDelay).not.toHaveBeenCalled();
    });

    it.each([
      { excludeMode: ExcludeMode.Full, expectedNoticeCount: 1 },
      { excludeMode: ExcludeMode.FilesPane, expectedNoticeCount: 1 },
      { excludeMode: ExcludeMode.Soft, expectedNoticeCount: 0 }
    ])('starts $expectedNoticeCount indexing notice(s) for the layout-ready projection in $excludeMode mode', async ({ excludeMode, expectedNoticeCount }) => {
      const { component, fireWorkspaceLayoutReady, showNoticeAfterDelay } = setup({
        entries: [{ isFolderFlag: false, path: 'drop.md' }],
        excludeMode,
        isIgnored: (path) => path === 'drop.md',
        wasVaultLoadCalled: false
      });

      const loadPromise = component.loadWithPromises();
      await vi.runAllTimersAsync();
      await loadPromise;
      fireWorkspaceLayoutReady();
      await vi.runAllTimersAsync();

      expect(showNoticeAfterDelay).toHaveBeenCalledTimes(expectedNoticeCount);
    });
  });

  describe('reapplyToFilesPane', () => {
    it('re-hides the hidden set from the explorer deepest first in FilesPane mode', async () => {
      const { component, deleteFromFilesPane } = setup({
        entries: [
          { isFolderFlag: true, path: 'a' },
          { isFolderFlag: false, path: 'a/x.md' },
          { isFolderFlag: false, path: 'b.md' }
        ],
        excludeMode: ExcludeMode.FilesPane,
        isIgnored: (path) => path === 'a' || path.startsWith('a/')
      });
      await component.applyFull();
      deleteFromFilesPane.mockClear();

      component.reapplyToFilesPane();

      expect(deleteFromFilesPane.mock.calls.map((call) => call[0])).toEqual(['a/x.md', 'a']);
    });

    it('does nothing in Full mode', async () => {
      const { component, deleteFromFilesPane } = setup({
        entries: [{ isFolderFlag: false, path: 'drop.md' }],
        isIgnored: (path) => path === 'drop.md'
      });
      await component.applyFull();
      deleteFromFilesPane.mockClear();

      component.reapplyToFilesPane();

      expect(deleteFromFilesPane).not.toHaveBeenCalled();
    });

    it('runs on layout ready even when the vault load was intercepted (startup)', async () => {
      vi.useFakeTimers();
      try {
        const { component, deleteFromFilesPane, fireWorkspaceLayoutReady } = setup({
          entries: [{ isFolderFlag: false, path: 'drop.md' }],
          excludeMode: ExcludeMode.FilesPane,
          isIgnored: (path) => path === 'drop.md',
          wasVaultLoadCalled: true
        });
        const loadPromise = component.loadWithPromises();
        await vi.runAllTimersAsync();
        await loadPromise;
        deleteFromFilesPane.mockClear();

        fireWorkspaceLayoutReady();
        await vi.runAllTimersAsync();

        expect(deleteFromFilesPane).toHaveBeenCalledExactlyOnceWith('drop.md');
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('onunload', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('is a no-op when no update is in flight, apart from releasing the path store', async () => {
      const { closeVaultPathStore, component } = setup({
        entries: [{ isFolderFlag: false, path: 'a.md' }],
        isIgnored: () => false
      });

      // Load fully (no update is left in flight), then unload runs the real onunload.
      // The projection yields a (faked) paint frame, so advance timers to let load finish.
      const loadPromise = component.loadWithPromises();
      await vi.runAllTimersAsync();
      await loadPromise;

      expect(() => {
        component.unload();
      }).not.toThrow();
      expect(closeVaultPathStore).toHaveBeenCalledOnce();
    });

    it('releases the path store when the window unloads, before any plugin unload', async () => {
      const { closeVaultPathStore, component } = setup({
        entries: [{ isFolderFlag: false, path: 'a.md' }],
        isIgnored: () => false
      });
      const loadPromise = component.loadWithPromises();
      await vi.runAllTimersAsync();
      await loadPromise;

      window.dispatchEvent(new Event('pagehide'));

      expect(closeVaultPathStore).toHaveBeenCalledOnce();
      component.unload();
    });

    it('aborts an in-flight update', async () => {
      const { component, manualIndexHider } = setup({
        entries: [{ isFolderFlag: false, path: 'drop.md' }],
        isIgnored: (path) => path === 'drop.md'
      });

      // The load-time projection is in flight (parked on the initial paint yield / async
      // model rebuild); unload aborts it before it hides.
      const loadPromise = component.loadWithPromises();
      component.unload();
      await vi.runAllTimersAsync();
      await loadPromise;

      expect(manualIndexHider.hide).not.toHaveBeenCalled();
    });
  });

  describe('getHiddenCount', () => {
    it('returns the number of hidden paths', async () => {
      const { component } = setup({
        entries: [
          { isFolderFlag: false, path: 'drop.md' },
          { isFolderFlag: false, path: 'keep.md' }
        ],
        isIgnored: (path) => path === 'drop.md'
      });

      await component.applyFull();

      expect(component.getHiddenCount()).toBe(1);
    });
  });

  describe('getHiddenTree', () => {
    it('reads the hidden set from the model, where Full mode keeps what it removed from the vault', async () => {
      const { component } = setup({
        entries: [
          { isFolderFlag: false, path: 'drop.md' },
          { isFolderFlag: false, path: 'keep.md' }
        ],
        isIgnored: (path) => path === 'drop.md'
      });

      await component.applyFull();

      expect(component.getHiddenTree().getHideRoots()).toEqual([{ isFolder: false, path: 'drop.md' }]);
    });
  });

  describe('fast enable', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    // The universe signature the component computes on enable, over `loaded ∪ hidden`.
    function matchingSignature(loaded: readonly MockEntry[], hidden: readonly MockEntry[]): string {
      return computeUniverseSignature([...loaded.map((entry) => entry.path), ...hidden.map((entry) => entry.path)]);
    }

    async function runLoad(component: IndexProjectionComponent): Promise<void> {
      const loadPromise = component.loadWithPromises();
      await vi.runAllTimersAsync();
      await loadPromise;
    }

    it('re-hides the persisted set directly without a full recompute', async () => {
      const loaded: MockEntry[] = [
        { isFolderFlag: false, path: 'a.md' },
        { isFolderFlag: false, path: 'junk.tmp' }
      ];
      const hidden: MockEntry[] = [{ isFolderFlag: false, path: 'junk.tmp' }];
      const { component, deleteFromFilesPane, manualIndexHider, save } = setup({
        configUnchanged: true,
        entries: loaded,
        // Never consulted on the fast path (no recompute).
        isIgnored: () => false,
        persistedEntries: hidden,
        persistedUniverseSignature: matchingSignature(loaded, hidden)
      });

      await runLoad(component);

      expect(manualIndexHider.hide).toHaveBeenCalledExactlyOnceWith(['junk.tmp']);
      expect(deleteFromFilesPane).toHaveBeenCalledWith('junk.tmp');
      // The fast path seeds only the hidden set, so the model never holds the whole vault…
      const model = castTo<TestableIndexProjectionComponent>(component).vaultModel;
      expect(model.getPathsByVisibility(false)).toEqual([{ isFolder: false, path: 'junk.tmp' }]);
      expect(model.isVisible('a.md')).toBeNull();
      // …and it does not persist (nothing was recomputed).
      expect(save).not.toHaveBeenCalled();
    });

    it('re-hides the deepest persisted paths first', async () => {
      const loaded: MockEntry[] = [
        { isFolderFlag: false, path: 'a.md' },
        { isFolderFlag: true, path: 'nested' },
        { isFolderFlag: false, path: 'nested/deep.tmp' }
      ];
      const hidden: MockEntry[] = [
        { isFolderFlag: true, path: 'nested' },
        { isFolderFlag: false, path: 'nested/deep.tmp' }
      ];
      const { component, deleteFromFilesPane, manualIndexHider } = setup({
        configUnchanged: true,
        entries: loaded,
        isIgnored: () => false,
        persistedEntries: hidden,
        persistedUniverseSignature: matchingSignature(loaded, hidden)
      });

      await runLoad(component);

      // A child has to leave the Files pane before its folder does, so the fast path sorts by depth.
      expect(deleteFromFilesPane.mock.calls.map((call) => call[0])).toEqual(['nested/deep.tmp', 'nested']);
      expect(manualIndexHider.hide).toHaveBeenCalledExactlyOnceWith(['nested/deep.tmp', 'nested']);
    });

    it('does not touch the index when a disable lands while the persisted set is loading', async () => {
      const loaded: MockEntry[] = [
        { isFolderFlag: false, path: 'a.md' },
        { isFolderFlag: false, path: 'junk.tmp' }
      ];
      const hidden: MockEntry[] = [{ isFolderFlag: false, path: 'junk.tmp' }];
      const { component, manualIndexHider, save } = setup({
        configUnchanged: true,
        entries: loaded,
        isIgnored: () => false,
        persistedEntries: hidden,
        persistedUniverseSignature: matchingSignature(loaded, hidden)
      });

      // Unloading before the store's promise settles aborts the signal the fast path checks
      // right after the `await`, so it must bail out instead of mutating the index.
      const loadPromise = component.loadWithPromises();
      component.unload();
      await vi.runAllTimersAsync();
      await loadPromise;

      expect(manualIndexHider.hide).not.toHaveBeenCalled();
      expect(save).not.toHaveBeenCalled();
    });

    it('does not re-project on layout ready after a fast enable', async () => {
      const loaded: MockEntry[] = [
        { isFolderFlag: false, path: 'a.md' },
        { isFolderFlag: false, path: 'junk.tmp' }
      ];
      const hidden: MockEntry[] = [{ isFolderFlag: false, path: 'junk.tmp' }];
      const { component, fireWorkspaceLayoutReady, manualIndexHider } = setup({
        configUnchanged: true,
        entries: loaded,
        isIgnored: () => false,
        persistedEntries: hidden,
        persistedUniverseSignature: matchingSignature(loaded, hidden),
        wasVaultLoadCalled: false
      });

      await runLoad(component);
      manualIndexHider.hide.mockClear();

      fireWorkspaceLayoutReady();
      await vi.runAllTimersAsync();

      expect(manualIndexHider.hide).not.toHaveBeenCalled();
    });

    it('restores the fast-hidden set from snapshots on disable', async () => {
      const loaded: MockEntry[] = [
        { isFolderFlag: false, path: 'a.md' },
        { isFolderFlag: false, path: 'junk.tmp' }
      ];
      const hidden: MockEntry[] = [{ isFolderFlag: false, path: 'junk.tmp' }];
      const { addToFilesPane, component, manualIndexHider } = setup({
        configUnchanged: true,
        entries: loaded,
        isIgnored: () => false,
        persistedEntries: hidden,
        persistedUniverseSignature: matchingSignature(loaded, hidden)
      });

      await runLoad(component);

      expect(component.restoreHiddenFilesOnUnload()).toBe(true);
      expect(manualIndexHider.show).toHaveBeenCalledWith(['junk.tmp']);
      expect(addToFilesPane).toHaveBeenCalledWith('junk.tmp');
    });

    it('falls back to a full projection when the universe signature does not match', async () => {
      const loaded: MockEntry[] = [
        { isFolderFlag: false, path: 'a.md' },
        { isFolderFlag: false, path: 'junk.tmp' }
      ];
      const { component, manualIndexHider, save } = setup({
        configUnchanged: true,
        entries: loaded,
        isIgnored: (path) => path === 'junk.tmp',
        persistedEntries: [{ isFolderFlag: false, path: 'junk.tmp' }],
        persistedUniverseSignature: 'stale:signature'
      });

      await runLoad(component);

      // The proven full path ran: it recomputed and persisted.
      expect(save).toHaveBeenCalled();
      expect(manualIndexHider.hide).toHaveBeenCalledWith(['junk.tmp']);
    });

    it('falls back to a full projection when the config fingerprint changed', async () => {
      const loaded: MockEntry[] = [{ isFolderFlag: false, path: 'junk.tmp' }];
      const hidden: MockEntry[] = [{ isFolderFlag: false, path: 'junk.tmp' }];
      const { component, save } = setup({
        configUnchanged: false,
        entries: loaded,
        isIgnored: (path) => path === 'junk.tmp',
        persistedEntries: hidden,
        persistedUniverseSignature: matchingSignature(loaded, hidden)
      });

      await runLoad(component);

      expect(save).toHaveBeenCalled();
    });

    it('falls back to a full projection for a legacy record with no signature', async () => {
      const { component, save } = setup({
        configUnchanged: true,
        entries: [{ isFolderFlag: false, path: 'junk.tmp' }],
        isIgnored: (path) => path === 'junk.tmp',
        persistedEntries: [{ isFolderFlag: false, path: 'junk.tmp' }],
        persistedUniverseSignature: null
      });

      await runLoad(component);

      expect(save).toHaveBeenCalled();
    });

    it('does not fast-enable in FilesPane mode', async () => {
      const loaded: MockEntry[] = [{ isFolderFlag: false, path: 'junk.tmp' }];
      const hidden: MockEntry[] = [{ isFolderFlag: false, path: 'junk.tmp' }];
      const { component, manualIndexHider, save } = setup({
        configUnchanged: true,
        entries: loaded,
        excludeMode: ExcludeMode.FilesPane,
        isIgnored: (path) => path === 'junk.tmp',
        persistedEntries: hidden,
        persistedUniverseSignature: matchingSignature(loaded, hidden)
      });

      await runLoad(component);

      // The full path ran (persisted); FilesPane never mutates the index.
      expect(save).toHaveBeenCalled();
      expect(manualIndexHider.hide).not.toHaveBeenCalled();
    });

    it('fast-enables an empty persisted hidden set and builds the model only on the next update', async () => {
      const { component, manualIndexHider, save } = setup({
        configUnchanged: true,
        entries: [{ isFolderFlag: false, path: 'a.md' }],
        isIgnored: () => false,
        persistedEntries: [],
        persistedUniverseSignature: matchingSignature([{ isFolderFlag: false, path: 'a.md' }], [])
      });

      await runLoad(component);

      // Config and universe unchanged with nothing hidden: there is nothing to do, so no
      // whole-vault rebuild runs (it cost ~6 s on a 91k-node real vault) and nothing persists.
      expect(manualIndexHider.hide).not.toHaveBeenCalled();
      expect(save).not.toHaveBeenCalled();

      // The next config change still builds the full model, and hides nothing.
      const updatePromise = component.update();
      await vi.runAllTimersAsync();
      await updatePromise;
      expect(save).toHaveBeenCalled();
      expect(component.getHiddenCount()).toBe(0);
      expect(manualIndexHider.hide).not.toHaveBeenCalled();
    });
  });

  describe('restoreHiddenFilesOnUnload', () => {
    it('restores the hidden set from snapshots and drives the explorer shallowest-first (Full mode)', async () => {
      const { addToFilesPane, component, manualIndexHider } = setup({
        entries: [
          { isFolderFlag: true, path: 'a' },
          { isFolderFlag: false, path: 'a/x.md' }
        ],
        isIgnored: (path) => path === 'a' || path.startsWith('a/')
      });
      await component.applyFull();
      addToFilesPane.mockClear();

      const isRestored = component.restoreHiddenFilesOnUnload();

      expect(isRestored).toBe(true);
      expect(manualIndexHider.show).toHaveBeenCalledWith(expect.arrayContaining(['a', 'a/x.md']));
      // Shallowest-first: the folder is re-inserted before the file it contains.
      expect(addToFilesPane.mock.calls.map((call) => call[0])).toEqual(['a', 'a/x.md']);
    });

    it('reports an incomplete restore when a hidden path has no snapshot', async () => {
      const { addToFilesPane, component, manualIndexHider } = setup({
        entries: [
          { isFolderFlag: true, path: 'a' },
          { isFolderFlag: false, path: 'a/x.md' }
        ],
        isIgnored: (path) => path === 'a' || path.startsWith('a/')
      });
      await component.applyFull();
      addToFilesPane.mockClear();
      // A path with no snapshot (e.g. a prior-session hide never loaded) cannot be
      // restored synchronously, so the tree is not fully back and the notice must show.
      manualIndexHider.show.mockReturnValue(['a/x.md']);

      const isRestored = component.restoreHiddenFilesOnUnload();

      expect(isRestored).toBe(false);
      // Only the snapshot-backed path is re-added to the explorer.
      expect(addToFilesPane.mock.calls.map((call) => call[0])).toEqual(['a']);
    });

    it('does nothing and reports restored in FilesPane mode (the index was never mutated)', async () => {
      const { addToFilesPane, component, manualIndexHider } = setup({
        entries: [
          { isFolderFlag: true, path: 'a' },
          { isFolderFlag: false, path: 'a/x.md' }
        ],
        excludeMode: ExcludeMode.FilesPane,
        isIgnored: (path) => path === 'a' || path.startsWith('a/')
      });
      await component.applyFull();
      addToFilesPane.mockClear();

      const isRestored = component.restoreHiddenFilesOnUnload();

      expect(isRestored).toBe(true);
      expect(manualIndexHider.show).not.toHaveBeenCalled();
      expect(addToFilesPane).not.toHaveBeenCalled();
    });

    it('is idempotent — a second call restores nothing', async () => {
      const { component, manualIndexHider } = setup({
        entries: [{ isFolderFlag: false, path: 'drop.md' }],
        isIgnored: (path) => path === 'drop.md'
      });
      await component.applyFull();

      expect(component.restoreHiddenFilesOnUnload()).toBe(true);
      expect(component.restoreHiddenFilesOnUnload()).toBe(true);
      expect(manualIndexHider.show).toHaveBeenCalledTimes(1);
    });

    describe('app shutdown', () => {
      beforeEach(() => {
        vi.useFakeTimers();
      });

      afterEach(() => {
        vi.useRealTimers();
      });

      it('skips the restore during app quit (index/explorer are being torn down)', async () => {
        const { component, fireQuit, manualIndexHider } = setup({
          entries: [{ isFolderFlag: false, path: 'drop.md' }],
          isIgnored: (path) => path === 'drop.md'
        });

        // Load so onloadAsync registers the `'quit'` handler; advance the (faked) paint
        // frame so the load-time projection finishes and hides the file.
        const loadPromise = component.loadWithPromises();
        await vi.runAllTimersAsync();
        await loadPromise;
        manualIndexHider.show.mockClear();

        fireQuit();
        const isRestored = component.restoreHiddenFilesOnUnload();

        expect(isRestored).toBe(true);
        expect(manualIndexHider.show).not.toHaveBeenCalled();
      });
    });
  });

  describe('recordCreate / recordDelete', () => {
    it('records a created path into the model and removes it on delete', () => {
      const { component } = setup({
        entries: [{ isFolderFlag: false, path: 'a.md' }],
        isIgnored: () => false
      });

      component.recordCreate({ isFolderPath: false, normalizedPath: 'new/file.md' });
      expect(castTo<TestableIndexProjectionComponent>(component).vaultModel.isVisible('new/file.md')).not.toBeNull();

      component.recordDelete('new/file.md');
      expect(castTo<TestableIndexProjectionComponent>(component).vaultModel.isVisible('new/file.md')).toBeNull();
    });
  });
});
