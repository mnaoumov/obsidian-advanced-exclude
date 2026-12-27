import type {
  PluginNoticeComponent,
  PluginNoticeComponentShowNoticeOptions
} from '@mnaoumov/obsidian-lib/components/plugin-notice-component';

import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { Notice } from 'obsidian';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { IndexProjectionComponent } from './index-projection-component.ts';

import { RestoreNoticeComponent } from './restore-notice-component.ts';

// Return value captured via showNoticeMock.mock.calls.
const showNoticeMock = vi.fn((message: DocumentFragment | string, _options?: PluginNoticeComponentShowNoticeOptions): Notice => new Notice(message, 0));

// The restore normally runs (and succeeds) first, suppressing the notice; the notice
// path is only reached when it reports the index NOT fully restored, so these notice
// tests default `wasRestored` to false. A dedicated test covers the restore-succeeds path.
function createComponent(hiddenCount: number, wasRestored = false): RestoreNoticeComponent {
  const indexProjectionComponent = strictProxy<IndexProjectionComponent>({
    getHiddenCount: vi.fn().mockReturnValue(hiddenCount),
    restoreHiddenFilesOnUnload: vi.fn().mockReturnValue(wasRestored)
  });
  const pluginNoticeComponent = strictProxy<PluginNoticeComponent>({ showNotice: showNoticeMock });
  return new RestoreNoticeComponent({ indexProjectionComponent, pluginNoticeComponent });
}

describe('RestoreNoticeComponent', () => {
  beforeEach(() => {
    showNoticeMock.mockClear();
  });

  it('should show a permanent reload notice on unload when files were hidden', () => {
    const component = createComponent(5);
    component.load();
    component.unload();

    expect(showNoticeMock).toHaveBeenCalledTimes(1);
    expect(showNoticeMock).toHaveBeenCalledWith(expect.any(String), { buttons: expect.any(Array) as unknown, isPermanent: true });

    expect(showNoticeMock.mock.calls[0]?.[0]).toBe(
      'The file tree is not fully restored to the original state. Reload the app to restore it, or enable the plugin again.'
    );
    expect(showNoticeMock.mock.calls[0]?.[1]?.buttons?.map((button) => button.text)).toStrictEqual(['Reload']);
  });

  it('should do nothing on unload when nothing was hidden', () => {
    const component = createComponent(0);
    component.load();
    component.unload();

    expect(showNoticeMock).not.toHaveBeenCalled();
  });

  it('should suppress the notice on unload when the restore fully succeeds', () => {
    // Even though the model still reports hidden paths, a successful in-place restore
    // means no reload is needed, so the notice must not appear.
    const component = createComponent(5, true);
    component.load();
    component.unload();

    expect(showNoticeMock).not.toHaveBeenCalled();
  });

  it('should reload the app when the notice Reload button is clicked', async () => {
    const reloadSpy = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { reload: reloadSpy },
      writable: true
    });

    try {
      const component = createComponent(5);
      component.load();
      component.unload();

      await showNoticeMock.mock.calls[0]?.[1]?.buttons?.[0]?.onClick();

      expect(reloadSpy).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: originalLocation,
        writable: true
      });
    }
  });
});
