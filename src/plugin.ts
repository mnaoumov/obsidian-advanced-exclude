import { OpenBugReportCommandHandler } from '@mnaoumov/obsidian-lib/command-handlers/open-bug-report-command-handler';
import { OpenDemoVaultCommandHandler } from '@mnaoumov/obsidian-lib/command-handlers/open-demo-vault-command-handler';
import { OpenSettingsCommandHandler } from '@mnaoumov/obsidian-lib/command-handlers/open-settings-command-handler';
import { PluginSettingsTabComponent } from '@mnaoumov/obsidian-lib/components/plugin-settings-tab-component';
import { PluginDataHandler } from '@mnaoumov/obsidian-lib/data-handler';
import { PluginBase } from '@mnaoumov/obsidian-lib/plugin/plugin';
import { PluginEventSourceImpl } from '@mnaoumov/obsidian-lib/plugin/plugin-event-source';

import type { ExcludedNowReport } from './explain/excluded-now.ts';
import type { PathExplanation } from './explain/path-explanation.ts';

import { collectExcludedNow } from './explain/excluded-now.ts';
import { PathExplainer } from './explain/path-explainer.ts';
import { ExcludeMenuComponent } from './files-pane/exclude-menu-component.ts';
import { ExplainMenuComponent } from './files-pane/explain-menu-component.ts';
import { FileTreeComponent } from './files-pane/file-tree-component.ts';
import { IndexProjectionComponent } from './index-projection/index-projection-component.ts';
import { ManualIndexHider } from './index-projection/manual-index-hider.ts';
import { RestoreNoticeComponent } from './index-projection/restore-notice-component.ts';
import { UpdateProgressNoticeComponent } from './index-projection/update-progress-notice-component.ts';
import { IndexedDatabaseVaultPathStore } from './index-projection/vault-path-store.ts';
import { AdapterPatchComponent } from './patches/adapter-patch-component.ts';
import { FileExplorerViewOnCreatePatchComponent } from './patches/file-explorer-view-on-create-patch-component.ts';
import { MetadataCacheInitializePatchComponent } from './patches/metadata-cache-initialize-patch-component.ts';
import { MetadataCacheSaveFileCachePatchComponent } from './patches/metadata-cache-save-file-cache-patch-component.ts';
import { VaultLoadPatchComponent } from './patches/vault-load-patch-component.ts';
import { IgnorePatternsComponent } from './patterns/ignore-patterns-component.ts';
import { ProfileSwitcherComponent } from './profiles/profile-switcher-component.ts';
import { SwitchProfileCommandHandler } from './profiles/switch-profile-command-handler.ts';
import { UseBaseSettingsCommandHandler } from './profiles/use-base-settings-command-handler.ts';
import { PublishCompatibilityWarningComponent } from './publish-compatibility-warning-component.ts';
import { PluginSettingsComponent } from './settings/plugin-settings-component.ts';
import { PluginSettingsTab } from './settings/plugin-settings-tab.ts';
import { FeatureEntryPatchComponent } from './soft-exclude/feature-entry-patch-component.ts';
import { SoftExcludePatchComponent } from './soft-exclude/soft-exclude-patch-component.ts';
import { SuggestionRemovalComponent } from './soft-exclude/suggestion-removal-component.ts';

export class Plugin extends PluginBase {
  protected override async onloadImpl(): Promise<void> {
    const pluginSettingsComponent = this.addChild(
      new PluginSettingsComponent({
        app: this.app,
        dataHandler: new PluginDataHandler(this),
        pluginEventSource: new PluginEventSourceImpl(this)
      })
    );
    this.pluginSettingsComponent = pluginSettingsComponent;
    const vaultLoadPatch = this.addChild(new VaultLoadPatchComponent(this.app));
    this.addChild(new MetadataCacheInitializePatchComponent(this.app));

    // A child is loaded as it is added, so a component's async load tail runs
    // in parallel with the components added after it instead of before them. IgnorePatternsComponent reads
    // the settings while it loads — `loadFingerprint` fingerprints on `shouldIncludeGitIgnorePatterns` and
    // the stored patterns — so without this wait it would fingerprint against the defaults and persist a
    // default-derived state over the stored one.
    await pluginSettingsComponent.loadWithPromises();

    const ignorePatternsComponent: IgnorePatternsComponent = this.addChild(
      new IgnorePatternsComponent({
        app: this.app,
        // Closes over `pluginSettingsTab`, created further down: it is only called from a `saveSettings` handler,
        // and nothing saves the settings before the tab exists.
        isSettingsTabOpen: (): boolean => pluginSettingsTab.isOpen,
        onUpdateFileTree: (): Promise<void> => indexProjectionComponent.update(),
        pluginNoticeComponent: this.pluginNoticeComponent,
        pluginSettingsComponent
      })
    );

    // Added only once `indexProjectionComponent` exists: its layout-change handler calls into it, and an
    // event during the awaits below would otherwise reach the `const` before it is initialized.
    const fileTreeComponent = new FileTreeComponent({
      app: this.app,
      onFileExplorerViewBuilt: (): void => {
        indexProjectionComponent.reapplyToFilesPane();
      }
    });

    const updateProgressNotice = this.addChild(new UpdateProgressNoticeComponent(this.pluginNoticeComponent));

    // IndexProjectionComponent recomputes the model as it loads, and that reaches into the ignore
    // patterns component's verdict database, which `loadFingerprint` only opens partway through its own
    // async load. Without this wait the projection loads first and throws "database is not set", which
    // fails the whole plugin load. `onUpdateFileTree` below closes over `indexProjectionComponent` but is
    // only called from `onLayoutReady`/`processConfigChanges`, so awaiting here cannot reach it early.
    await ignorePatternsComponent.loadWithPromises();

    const manualIndexHider = new ManualIndexHider(this.app);
    this.addChild(new MetadataCacheSaveFileCachePatchComponent({ app: this.app, manualIndexHider }));

    const indexProjectionComponent = this.addChild(
      new IndexProjectionComponent({
        addToFilesPane: fileTreeComponent.addToFilesPane.bind(fileTreeComponent),
        app: this.app,
        deleteFromFilesPane: fileTreeComponent.deleteFromFilesPane.bind(fileTreeComponent),
        ignorePatternsComponent,
        manualIndexHider,
        pluginSettingsComponent,
        suspendFilesPaneSort: fileTreeComponent.suspendSort.bind(fileTreeComponent),
        updateProgressNotice,
        vaultLoadPatch,
        vaultPathStore: new IndexedDatabaseVaultPathStore(this.app.appId)
      })
    );
    this.addChild(fileTreeComponent);

    const pluginSettingsTab = new PluginSettingsTab({
      collectExcludedNow: (): Promise<ExcludedNowReport> =>
        collectExcludedNow({
          excludeMode: pluginSettingsComponent.effectiveSettings.excludeMode,
          findExcludingLine: (entry) => ignorePatternsComponent.findExcludingLine({ isFolder: entry.isFolder, normalizedPath: entry.path }),
          hiddenTree: indexProjectionComponent.getHiddenTree()
        }),
      // Closes over `pathExplainer`, created further down: it is only called when the user explains a path in the tab.
      explainTypedPath: (typedPath: string): Promise<null | PathExplanation> => pathExplainer.explainTypedPath(typedPath),
      ignorePatternsComponent,
      plugin: this,
      pluginSettingsComponent
    });
    // An open tab shows `.obsidianignore` as it was when the tab rendered, so an edit made elsewhere re-renders it.
    this.register(ignorePatternsComponent.onLocalPatternsChange(() => {
      if (pluginSettingsTab.isOpen) {
        pluginSettingsTab.refresh();
      }
    }));

    this.addChild(
      new PluginSettingsTabComponent({
        gitHubRepo: 'mnaoumov/obsidian-advanced-exclude',
        plugin: this,
        pluginSettingsTab
      })
    );

    this.addChild(
      new FileExplorerViewOnCreatePatchComponent({
        app: this.app,
        ignorePatternsComponent,
        pluginSettingsComponent
      })
    );

    this.addChild(
      new AdapterPatchComponent({
        app: this.app,
        fileTreeComponent,
        ignorePatternsComponent,
        indexProjectionComponent,
        pluginSettingsComponent
      })
    );

    const softExcludePatchComponent = this.addChild(
      new SoftExcludePatchComponent({
        app: this.app,
        ignorePatternsComponent,
        pluginSettingsComponent
      })
    );

    this.addChild(
      new FeatureEntryPatchComponent({
        app: this.app,
        getFeatureScopedApp: softExcludePatchComponent.getFeatureScopedApp.bind(softExcludePatchComponent),
        pluginSettingsComponent
      })
    );

    this.addChild(
      new SuggestionRemovalComponent({
        app: this.app,
        isSoftExcluded: softExcludePatchComponent.isSoftExcluded.bind(softExcludePatchComponent),
        pluginSettingsComponent
      })
    );

    this.addChild(
      new RestoreNoticeComponent({
        indexProjectionComponent,
        pluginNoticeComponent: this.pluginNoticeComponent
      })
    );

    this.addChild(
      new PublishCompatibilityWarningComponent({
        app: this.app,
        ignorePatternsComponent,
        pluginId: this.manifest.id,
        pluginNoticeComponent: this.pluginNoticeComponent,
        pluginSettingsComponent
      })
    );

    this.addChild(
      new ExcludeMenuComponent({
        app: this.app,
        ignorePatternsComponent,
        pluginNoticeComponent: this.pluginNoticeComponent,
        pluginSettingsComponent
      })
    );

    const pathExplainer = new PathExplainer({
      app: this.app,
      ignorePatternsComponent,
      pluginSettingsComponent,
      softExcludePatchComponent
    });
    this.addChild(
      new ExplainMenuComponent({
        app: this.app,
        pathExplainer,
        pluginNoticeComponent: this.pluginNoticeComponent
      })
    );

    this.addChild(
      new ProfileSwitcherComponent({
        addStatusBarItem: (): HTMLElement => this.addStatusBarItem(),
        pluginSettingsComponent
      })
    );

    await this.commandHandlerComponent.registerCommandHandlers(() => [
      new OpenSettingsCommandHandler({
        app: this.app,
        settingTab: pluginSettingsTab
      }),
      new OpenBugReportCommandHandler({
        app: this.app,
        gitHubRepo: 'mnaoumov/obsidian-advanced-exclude',
        pluginId: this.manifest.id
      }),
      new OpenDemoVaultCommandHandler({
        app: this.app,
        pluginId: this.manifest.id,
        pluginNoticeComponent: this.pluginNoticeComponent,
        pluginVersion: this.manifest.version
      }),
      new SwitchProfileCommandHandler({
        app: this.app,
        pluginSettingsComponent
      }),
      new UseBaseSettingsCommandHandler({ pluginSettingsComponent })
    ]);
  }
}
