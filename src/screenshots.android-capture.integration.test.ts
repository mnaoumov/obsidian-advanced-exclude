/**
 * @file
 *
 * Produces the mobile screenshots the community-store listing needs,
 * driving a staged vault in Obsidian Mobile on a real Android
 * emulator and writing images/screenshots/screenshot-mobile-N.png.
 *
 * The mobile counterpart of the desktop capture suite, and it inherits the same
 * two-run structure: one fresh vault per frame. See the desktop suite for the
 * full reasoning.
 *
 * There is no mobile equivalent of the desktop viewport override, so the AVD is
 * built at exactly 900x1600. Its one-time provisioning is described beside
 * `SCREENSHOT_AVD_NAME` in `scripts/vitest-config.ts`.
 */

import {
  mkdirSync,
  writeFileSync
} from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import {
  captureObsidianScreenshot,
  evalInObsidian,
  labelScreenshot,
  readPngDimensions
} from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  beforeAll,
  describe,
  expect,
  it
} from 'vitest';

import type { PluginSettingsComponent } from './settings/plugin-settings-component.ts';

interface PluginWithSettingsComponent {
  readonly pluginSettingsComponent: PluginSettingsComponent;
}

const PLUGIN_ID = 'advanced-exclude';

const WIDTH_IN_PIXELS = 900;
const HEIGHT_IN_PIXELS = 1600;

/**
 * Base font size for the mobile shots, below the 16px default so the whole tree
 * fits a 450dp screen.
 */
const MOBILE_FONT_SIZE_IN_PIXELS = 13;

/**
 * The folder the ignore rules hide.
 */
const IGNORED_FOLDER = 'archive';

/**
 * Which of the two frames this run takes. `rules` saves the ignore rules into the
 * plugin settings after the notes are staged; the plugin is already running by then
 * and applies the save at once.
 */
const SHOULD_IGNORE = process.env['SCREENSHOT_IGNORE_RULES'] === 'rules';

const IMAGES_DIRECTORY = join(process.cwd(), 'images', 'screenshots');

beforeAll(async () => {
  const vault = getTemporaryVault();

  vault.populate({
    [`${IGNORED_FOLDER}/2019 notes.md`]: '# 2019 notes\n',
    [`${IGNORED_FOLDER}/2020 notes.md`]: '# 2020 notes\n',
    [`${IGNORED_FOLDER}/old drafts/scratch.md`]: '# Scratch\n',
    'Projects/Alpha.md': '# Alpha\n',
    'Projects/Beta.md': '# Beta\n',
    'Reading list.md': '# Reading list\n'
  });
  await vault.syncToDevice();

  await evalInObsidian({
    async callback({ app, fontSizeInPixels, ignoreRules, lib: { useVaultConfig, waitUntil }, pluginId }) {
      // A closure runs inside ONE Appium execute/sync call, which WebDriver caps
      // around 30s, so every wait in here stays comfortably under it.
      const SETTLE_TIMEOUT_IN_MILLISECONDS = 15_000;
      const SETTLE_DELAY_IN_MILLISECONDS = 1000;

      // Saved with the settings tab closed, so the plugin applies the rules at once.
      const plugin = app.plugins.getPlugin(pluginId) as null | PluginWithSettingsComponent;
      await plugin?.pluginSettingsComponent.editAndSave((settings) => {
        settings.ignorePatterns = ignoreRules;
      });

      app.changeTheme('obsidian');

      // Never restored: each run takes one frame in a fresh vault, and the held `vault.reloadConfig` keeps a
      // late reload from undoing the font size before the shot.
      await useVaultConfig({ values: { baseFontSize: fontSizeInPixels } });
      app.updateFontSize();

      // The file explorer IS the subject here, so it is the one thing that must
      // be open — the opposite of most of these suites, which collapse it.
      app.workspace.leftSplit.expand();
      const fileExplorerLeaf = app.workspace.getLeavesOfType('file-explorer')[0];
      if (fileExplorerLeaf) {
        await app.workspace.revealLeaf(fileExplorerLeaf);
      }

      await waitUntil({
        message: 'the file explorer to list the staged files',
        predicate: () => document.querySelectorAll('.nav-files-container .nav-file').length > 0,
        timeoutInMilliseconds: SETTLE_TIMEOUT_IN_MILLISECONDS
      });

      await sleep(SETTLE_DELAY_IN_MILLISECONDS);
    },
    input: { fontSizeInPixels: MOBILE_FONT_SIZE_IN_PIXELS, ignoreRules: SHOULD_IGNORE ? buildIgnoreRules() : '', pluginId: PLUGIN_ID },
    vaultPath: vaultPath()
  });
});

describe('mobile store screenshots', () => {
  it('takes the frame this run stages', async () => {
    const names = await readExplorer();

    if (SHOULD_IGNORE) {
      expect(names).not.toContain(IGNORED_FOLDER);
      await shoot(2, 'One gitignore line later, they are not there at all');
      return;
    }

    // A before-shot is only safe BECAUSE of the caption. A listing carousel
    // shows screenshots one at a time, so an unlabelled one reads as a picture
    // of what the plugin does, not of what it fixes.
    expect(names).toContain(IGNORED_FOLDER);
    await shoot(1, 'Excluded files still sit in your file explorer');
  });
});

/**
 * Builds the ignore rules the second run stages.
 *
 * Written the way a real one is — a comment, a folder, a glob — so what is shown
 * is the gitignore syntax the README promises rather than a single bare line.
 *
 * @returns The file's content.
 */
function buildIgnoreRules(): string {
  return '# Anything in here is treated as though it is not in the vault\n'
    + `${IGNORED_FOLDER}/\n`
    + '\n'
    + '# Scratch files, wherever they are\n'
    + '**/*.tmp.md\n';
}

/**
 * Reads what the file explorer is currently showing.
 *
 * @returns The names on screen, joined.
 */
async function readExplorer(): Promise<string> {
  return await evalInObsidian({
    async callback({ lib: { waitUntil } }) {
      const RENDER_TIMEOUT_IN_MILLISECONDS = 20_000;
      const SETTLE_DELAY_IN_MILLISECONDS = 1500;

      await waitUntil({
        message: 'the file explorer to render',
        predicate: () => document.querySelectorAll('.nav-files-container .nav-file').length > 0,
        timeoutInMilliseconds: RENDER_TIMEOUT_IN_MILLISECONDS
      });

      await sleep(SETTLE_DELAY_IN_MILLISECONDS);

      return [...document.querySelectorAll('.nav-files-container .nav-file-title-content, .nav-files-container .nav-folder-title-content')]
        .map((entry) => entry.textContent)
        .join(' | ');
    },
    vaultPath: vaultPath()
  });
}

/**
 * Captures the window, captions it, and writes it as
 * `images/screenshots/screenshot-mobile-<index>.png`.
 *
 * @param index - The 1-based listing position.
 * @param caption - The caption drawn across the bottom of the frame.
 */
async function shoot(index: number, caption: string): Promise<void> {
  const captured = await captureObsidianScreenshot({ vaultPath: vaultPath() });

  // The AVD is 900x1600, so the device frame IS the store size. Asserting it
  // here is what keeps that true: run this against any other AVD and it fails
  // loudly instead of quietly shipping an off-spec image.
  expect(readPngDimensions(captured)).toStrictEqual({
    heightInPixels: HEIGHT_IN_PIXELS,
    widthInPixels: WIDTH_IN_PIXELS
  });

  const labeled = await labelScreenshot(captured, { text: caption });

  mkdirSync(IMAGES_DIRECTORY, { recursive: true });
  writeFileSync(join(IMAGES_DIRECTORY, `screenshot-mobile-${String(index)}.png`), labeled);
}

function vaultPath(): string {
  return getTemporaryVault().path;
}
