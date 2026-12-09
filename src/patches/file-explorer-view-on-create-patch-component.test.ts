import type {
  WorkspaceLeaf as ObsidianWorkspaceLeaf,
  TAbstractFile
} from 'obsidian';

import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { ViewType } from '@obsidian-typings/obsidian-public-latest/implementations';
import {
  View,
  Workspace
} from 'obsidian';
import {
  App,
  WorkspaceLeaf
} from 'obsidian-test-mocks/obsidian';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { IgnorePatternsComponent } from '../patterns/ignore-patterns-component.ts';
import type { PluginSettingsComponent } from '../settings/plugin-settings-component.ts';

import {
  ExcludeMode,
  PluginSettings
} from '../settings/plugin-settings.ts';
import { FileExplorerViewOnCreatePatchComponent } from './file-explorer-view-on-create-patch-component.ts';

class MockFileExplorerView extends View {
  public fileItems = {};

  public override getDisplayText(): string {
    return 'MockFileExplorerView';
  }

  public override getViewType(): string {
    return ViewType.FileExplorer;
  }

  public onCreate(_file: TAbstractFile): void {
    // Original implementation
  }
}

// Return-value stub of an obsidian-lib utility — the test controls what counts as a folder.
vi.mock('@mnaoumov/obsidian-lib/file-system', () => ({
  isFolder: vi.fn().mockReturnValue(false)
}));

describe('FileExplorerViewOnCreatePatchComponent', () => {
  let app: App;
  let settings: PluginSettings;
  let ignorePatternsComponent: IgnorePatternsComponent;
  let pluginSettingsComponent: PluginSettingsComponent;
  let triggerWorkspaceLayoutReady: (() => void) | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    app = App.createConfigured__();
    triggerWorkspaceLayoutReady = undefined;
    app.asOriginalType__().workspace.getLeavesOfType = vi.fn().mockReturnValue([]);
    // The core file explorer is registered, so a loaded leaf of its type holds the real view.
    app.asOriginalType__().viewRegistry.getViewCreatorByType = vi.fn().mockReturnValue(vi.fn());
    app.asOriginalType__().workspace.onLayoutReady = vi.fn((callback: () => void) => {
      triggerWorkspaceLayoutReady = callback;
    });
    settings = new PluginSettings();

    ignorePatternsComponent = strictProxy<IgnorePatternsComponent>({
      isIgnored: vi.fn().mockReturnValue(false)
    });
    pluginSettingsComponent = strictProxy<PluginSettingsComponent>({
      effectiveSettings: settings
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function createComponent(): FileExplorerViewOnCreatePatchComponent {
    return new FileExplorerViewOnCreatePatchComponent({
      app: app.asOriginalType__(),
      ignorePatternsComponent,
      pluginSettingsComponent
    });
  }

  /*
   * Drives the real layout-ready lifecycle: `load()` eager-loads the real
   * `CallbackLayoutReadyComponent` child (which registers `workspace.onLayoutReady`);
   * firing that callback and flushing the `setTimeout(…, 0)` runs the component's
   * real `onLayoutReady`. `invokeAsyncSafely` calls its function synchronously, so
   * the patch is registered by the time `runAllTimers` returns.
   */
  function loadAndFireLayoutReady(component: FileExplorerViewOnCreatePatchComponent): void {
    component.load();
    triggerWorkspaceLayoutReady?.();
    vi.runAllTimers();
  }

  function useFileExplorerView(view: View): void {
    // A deferred leaf holds a placeholder view, modelled here as a view that is not a `MockFileExplorerView`.
    vi.mocked(app.asOriginalType__().workspace.getLeavesOfType).mockReturnValue(
      castTo<ReturnType<Workspace['getLeavesOfType']>>([strictProxy<ObsidianWorkspaceLeaf>({ isDeferred: !(view instanceof MockFileExplorerView), view })])
    );
  }

  describe('onload', () => {
    it('should add CallbackLayoutReadyComponent as child', () => {
      const component = createComponent();
      const addChildSpy = vi.spyOn(component, 'addChild');

      component.load();

      expect(addChildSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('onLayoutReady', () => {
    it('should not register patch when no file explorer view exists', () => {
      const component = createComponent();
      const registerMethodPatchSpy = vi.spyOn(component, 'registerMethodPatch');

      loadAndFireLayoutReady(component);

      expect(registerMethodPatchSpy).not.toHaveBeenCalled();
    });

    it('should not register patch while the file explorer view is still deferred', () => {
      useFileExplorerView(strictProxy<View>({}));

      const component = createComponent();
      const registerMethodPatchSpy = vi.spyOn(component, 'registerMethodPatch');

      loadAndFireLayoutReady(component);

      expect(registerMethodPatchSpy).not.toHaveBeenCalled();
    });

    it('should register the patch once a deferred file explorer view is built', () => {
      useFileExplorerView(strictProxy<View>({}));

      const component = createComponent();
      const registerMethodPatchSpy = vi.spyOn(component, 'registerMethodPatch');

      loadAndFireLayoutReady(component);
      app.asOriginalType__().workspace.trigger('layout-change');
      expect(registerMethodPatchSpy).not.toHaveBeenCalled();

      useFileExplorerView(new MockFileExplorerView(WorkspaceLeaf.create2__(app).asOriginalType3__()));
      app.asOriginalType__().workspace.trigger('layout-change');
      app.asOriginalType__().workspace.trigger('layout-change');

      expect(registerMethodPatchSpy).toHaveBeenCalledOnce();
    });

    it('should register onCreate patch when file explorer view exists', () => {
      useFileExplorerView(new MockFileExplorerView(WorkspaceLeaf.create2__(app).asOriginalType3__()));

      const component = createComponent();
      const registerMethodPatchSpy = vi.spyOn(component, 'registerMethodPatch');

      loadAndFireLayoutReady(component);

      expect(registerMethodPatchSpy).toHaveBeenCalledOnce();
    });
  });

  describe('onCreate', () => {
    function setupOnCreateTest(): MockFileExplorerView {
      const mockView = new MockFileExplorerView(WorkspaceLeaf.create2__(app).asOriginalType3__());
      useFileExplorerView(mockView);
      return mockView;
    }

    it('should call next when excludeMode is not FilesPane', () => {
      settings.excludeMode = ExcludeMode.Full;

      const mockView = setupOnCreateTest();
      const onCreateSpy = vi.spyOn(MockFileExplorerView.prototype, 'onCreate');

      const component = createComponent();
      loadAndFireLayoutReady(component);

      const file = strictProxy<TAbstractFile>({ path: 'test/file.md' });
      mockView.onCreate(file);

      // In non-FilesPane mode, the original next should be called.
      expect(onCreateSpy).toHaveBeenCalledWith(file);
      onCreateSpy.mockRestore();
    });

    it('should call next when file is not ignored in FilesPane mode', () => {
      settings.excludeMode = ExcludeMode.FilesPane;
      vi.mocked(ignorePatternsComponent.isIgnored).mockReturnValue(false);

      const mockView = setupOnCreateTest();
      const onCreateSpy = vi.spyOn(MockFileExplorerView.prototype, 'onCreate');

      const component = createComponent();
      loadAndFireLayoutReady(component);

      const file = strictProxy<TAbstractFile>({ path: 'test/file.md' });
      mockView.onCreate(file);

      expect(onCreateSpy).toHaveBeenCalledWith(file);
      onCreateSpy.mockRestore();
    });

    it('should not call next when file is ignored in FilesPane mode', () => {
      settings.excludeMode = ExcludeMode.FilesPane;
      vi.mocked(ignorePatternsComponent.isIgnored).mockReturnValue(true);

      const mockView = setupOnCreateTest();
      const onCreateSpy = vi.spyOn(MockFileExplorerView.prototype, 'onCreate');

      const component = createComponent();
      loadAndFireLayoutReady(component);

      const file = strictProxy<TAbstractFile>({ path: 'ignored/file.md' });
      mockView.onCreate(file);

      // Original onCreate should NOT be called when file is ignored.
      expect(onCreateSpy).not.toHaveBeenCalled();
      onCreateSpy.mockRestore();
    });
  });
});
