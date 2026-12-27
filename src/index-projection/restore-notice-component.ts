import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';

import { ComponentEx } from '@mnaoumov/obsidian-lib/components/component-ex';

import type { IndexProjectionComponent } from './index-projection-component.ts';

interface RestoreNoticeComponentConstructorParams {
  readonly indexProjectionComponent: IndexProjectionComponent;
  readonly pluginNoticeComponent: PluginNoticeComponent;
}

export class RestoreNoticeComponent extends ComponentEx {
  private readonly indexProjectionComponent: IndexProjectionComponent;
  private readonly pluginNoticeComponent: PluginNoticeComponent;

  public constructor(params: RestoreNoticeComponentConstructorParams) {
    super();
    this.indexProjectionComponent = params.indexProjectionComponent;
    this.pluginNoticeComponent = params.pluginNoticeComponent;
  }

  public override onunload(): void {
    super.onunload();

    // This component is added after `IndexProjectionComponent`, so it unloads FIRST
    // (children unload in reverse add order). That is exactly why the on-disable
    // restore is driven from here — the projection is still loaded, so its in-memory
    // snapshots are intact and the index can be restored synchronously. When the
    // restore succeeds there is nothing to reload, so the notice is suppressed.
    if (this.indexProjectionComponent.restoreHiddenFilesOnUnload() || (this.indexProjectionComponent.getHiddenCount() === 0)) {
      return;
    }

    // The library keeps a permanent notice alive past unload and dismisses it when the plugin is re-enabled.
    this.pluginNoticeComponent.showNotice(
      'The file tree is not fully restored to the original state. Reload the app to restore it, or enable the plugin again.',
      {
        buttons: [{
          onClick: (): void => {
            this.reloadApp();
          },
          text: 'Reload'
        }],
        isPermanent: true
      }
    );
  }

  private reloadApp(): void {
    // eslint-disable-next-line obsidian-dev-toolkit/prefer-active-window -- reloading the app means reloading the main window; a pop-out's reload would leave the file tree as it is.
    window.location.reload();
  }
}
