import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it
} from 'vitest';

import type { PluginSettingsComponent } from '../settings/plugin-settings-component.ts';

import { ExcludeMode } from '../settings/plugin-settings.ts';

const PLUGIN_ID = 'advanced-exclude';
const SETTLE_DELAY_IN_MS = 3000;
const FOLDER = 'excluded-now-test';
const FILES = [
  'excluded-now-test/Archive/a.md',
  'excluded-now-test/Archive/b.md',
  'excluded-now-test/Archive/Sub/c.md',
  'excluded-now-test/x.log',
  'excluded-now-test/note.md'
];
const PATTERNS = '/excluded-now-test/Archive/\n*.log\n';

interface PluginWithSettingsComponent {
  readonly pluginSettingsComponent: PluginSettingsComponent;
}

async function resetVault(): Promise<void> {
  await evalInObsidian({
    async callback({ app, FOLDER: folder, PLUGIN_ID: pluginId, SETTLE_DELAY_IN_MS: settleDelay }) {
      // Back to the default settings, so nothing leaks into the suites sharing this vault.
      app.setting.close();
      await app.plugins.disablePluginAndSave(pluginId);
      try {
        await app.vault.adapter.remove(`${app.vault.configDir}/plugins/${pluginId}/data.json`);
      } catch {
        // Ignore
      }
      try {
        await app.vault.adapter.rmdir(folder, true);
      } catch {
        // Ignore
      }
      await app.plugins.enablePluginAndSave(pluginId);
      await sleep(settleDelay);
    },
    input: {
      FOLDER,
      PLUGIN_ID,
      SETTLE_DELAY_IN_MS
    },
    vaultPath: getTemporaryVault().path
  });
}

beforeEach(resetVault);
afterEach(resetVault);

interface ExcludedNowResult {
  readonly error: null | string;
  readonly groups: readonly string[];
  readonly isInVault: boolean;
  readonly samples: readonly string[];
  readonly summary: string;
}

describe('What is excluded now', () => {
  it('lists the Full mode hidden set from the model, grouped by line, after Show is pressed', async () => {
    const result = await evalInObsidian({
      async callback({
        app,
        EXCLUDE_MODE: excludeMode,
        FILES: files,
        FOLDER: folder,
        PATTERNS: patterns,
        PLUGIN_ID: pluginId,
        SETTLE_DELAY_IN_MS: settleDelay
      }): Promise<ExcludedNowResult> {
        const empty = { groups: [], isInVault: false, samples: [], summary: '' };
        await app.vault.adapter.mkdir(`${folder}/Archive/Sub`);
        for (const file of files) {
          await app.vault.adapter.write(file, file);
        }
        await sleep(settleDelay);

        const plugin = app.plugins.getPlugin(pluginId) as null | PluginWithSettingsComponent;
        if (!plugin) {
          return { ...empty, error: 'Plugin is not loaded' };
        }
        await plugin.pluginSettingsComponent.editAndSave((settings) => {
          settings.excludeMode = excludeMode;
          settings.ignorePatterns = patterns;
        });
        await sleep(settleDelay);

        const settingTab = app.setting.pluginTabs.find((tab) => tab.id === pluginId);
        if (!settingTab) {
          return { ...empty, error: 'Settings tab not found' };
        }
        app.setting.open();
        app.setting.openTabById(pluginId);
        const resultEl = settingTab.containerEl.querySelector('.advanced-exclude-excluded-now');
        if (!resultEl) {
          return { ...empty, error: 'No excluded-now row' };
        }
        if (resultEl.childElementCount !== 0) {
          return { ...empty, error: 'The list was read before Show was pressed' };
        }
        const showButton = [...settingTab.containerEl.querySelectorAll('button')].find((button) => button.textContent === 'Show');
        if (!showButton) {
          return { ...empty, error: 'No Show button' };
        }
        showButton.click();
        await sleep(500);

        const groupEls = [...resultEl.querySelectorAll('details')];
        const firstGroupEl = groupEls[0];
        if (firstGroupEl) {
          firstGroupEl.open = true;
          await sleep(100);
        }
        return {
          error: null,
          groups: groupEls.map((el) => el.querySelector('summary')?.textContent ?? ''),
          // Full mode removes the hidden files from the vault, so the list cannot have read them from there.
          isInVault: app.vault.getAbstractFileByPath(`${folder}/Archive/a.md`) !== null,
          samples: [...(firstGroupEl?.querySelectorAll('li') ?? [])].map((el) => el.textContent),
          summary: resultEl.querySelector('.advanced-exclude-excluded-now-summary')?.textContent ?? ''
        };
      },
      input: {
        EXCLUDE_MODE: ExcludeMode.Full,
        FILES,
        FOLDER,
        PATTERNS,
        PLUGIN_ID,
        SETTLE_DELAY_IN_MS
      },
      vaultPath: getTemporaryVault().path
    });

    expect(result.error).toBeNull();
    expect(result.isInVault).toBe(false);
    expect(result.summary).toBe('6 paths hidden from the whole app, by 2 groups:');
    expect(result.groups).toStrictEqual([
      `5 paths: /${FOLDER}/Archive/, line 1 of the global patterns.`,
      '1 path: *.log, line 2 of the global patterns.'
    ]);
    expect(result.samples).toStrictEqual([`${FOLDER}/Archive/ and 4 paths inside`]);
  });
});
