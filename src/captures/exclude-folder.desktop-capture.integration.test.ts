/**
 * @file
 *
 * Records the README's hero film: a folder right-clicked in the Files pane, `Exclude` chosen, and the folder
 * gone from the Files pane and from the quick switcher, with the gitignore line written for the user.
 *
 * It writes PNG frames and a manifest into `demo-films/exclude-folder/` through `startFilm()`, and
 * `npm run capture:films` then encodes them into `images/films/` with `encode-demo-films`. The frames are
 * ignored by git; the GIF, the MP4 and the poster are committed.
 *
 * **The film ends on the frame it began with**, so the GIF does not jump when it repeats: the last step
 * clears the ignore patterns, expands the folder again and shoots. `encode-demo-films --loop=fail` refuses
 * the film otherwise.
 *
 * Excluded from `npm run test:integration` by its file name, and routed by file to the
 * `capture-films:desktop` project in `scripts/vitest-config.ts`.
 */

import { startFilm } from '@mnaoumov/obsidian-dev-toolkit/demo-films/film-recorder';
import { join } from 'node:path';
import process from 'node:process';
import {
  applyObsidianTheme,
  captureObsidianScreenshot,
  evalInObsidian,
  pollInObsidian,
  readPngDimensions
} from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  beforeAll,
  describe,
  expect,
  it
} from 'vitest';

import type { PluginSettingsComponent } from '../settings/plugin-settings-component.ts';

interface CollapsibleFileItem {
  readonly setCollapsed: (isCollapsed: boolean) => void;
}

interface PluginWithSettingsComponent {
  readonly pluginSettingsComponent: PluginSettingsComponent;
}

interface RealMenuItem {
  readonly callback?: () => void;
  readonly dom: HTMLElement;
  readonly titleEl: HTMLElement;
}

const PLUGIN_ID = 'advanced-exclude';

/**
 * The README film shape: 1200x720 CSS pixels, shown at width 600.
 */
const WIDTH_IN_PIXELS = 1200;
const HEIGHT_IN_PIXELS = 720;

const FILMS_DIRECTORY = join(process.cwd(), 'demo-films');
const FILM_NAME = 'exclude-folder';

const IGNORED_FOLDER = 'Archive';
const NOTE_PATH = 'Plan.md';
const NOTE_CONTENT = 'Next steps for the garden project.\n\n- Order the seeds\n- Fix the fence\n- Ask about the water tank\n';
const SWITCHER_QUERY = '2019';

const MENU_SELECTOR = '.menu';
const PROMPT_SELECTOR = '.prompt';
const FOLDER_TITLE_SELECTOR = '.nav-folder-title';

/**
 * A render settle: a poll can say the state behind a frame has arrived, never that its pixels have.
 */
const SETTLE_DELAY_IN_MILLISECONDS = 900;

const WAIT_TIMEOUT_IN_MILLISECONDS = 60_000;

beforeAll(async () => {
  const vault = getTemporaryVault();

  vault.populate({
    [`${IGNORED_FOLDER}/2019 notes.md`]: '# 2019 notes\n',
    [`${IGNORED_FOLDER}/2020 notes.md`]: '# 2020 notes\n',
    [`${IGNORED_FOLDER}/Old drafts.md`]: '# Old drafts\n',
    [NOTE_PATH]: NOTE_CONTENT,
    'Projects/Alpha.md': '# Alpha\n',
    'Projects/Beta.md': '# Beta\n',
    'Reading list.md': '# Reading list\n'
  });
  await vault.syncToDevice();

  await applyObsidianTheme({ theme: 'dark', vaultPath: vaultPath() });

  await pollInObsidian({
    input: { notePath: NOTE_PATH },
    poll({ app, notePath }): boolean {
      return app.vault.getFileByPath('Projects/Beta.md') !== null && app.workspace.getActiveFile()?.path === notePath;
    },
    async start({ app, notePath }): Promise<void> {
      // The Files pane is the subject, so it is open; the right sidebar gives its room to the note.
      app.workspace.rightSplit.collapse();
      app.workspace.leftSplit.expand();
      const fileExplorerLeaf = app.workspace.getLeavesOfType('file-explorer')[0];
      if (fileExplorerLeaf) {
        await app.workspace.revealLeaf(fileExplorerLeaf);
      }
      const note = app.vault.getFileByPath(notePath);
      if (note) {
        await app.workspace.getLeaf(false).openFile(note, { active: true, state: { mode: 'source' } });
      }
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the staged vault never became readable',
    until: (isReady: boolean): boolean => isReady,
    vaultPath: vaultPath()
  });
});

describe('desktop demo film', () => {
  it('exclude-folder - exclude a folder from the Files pane menu', async () => {
    await resetPatterns();

    const film = await startFilm({ filmsFolder: FILMS_DIRECTORY, name: FILM_NAME, theme: 'dark' });

    await film.shot(await shoot(), { caption: 'An old folder clutters the Files pane', hold: 1.5 });

    await openFolderMenu();
    await film.shot(await shoot(), { caption: 'Right-click it and choose Exclude', hold: 1.5 });

    await clickExclude();
    await film.shot(await shoot(), { caption: 'Gone: the gitignore line is written for you', hold: 1.5 });

    await searchInSwitcher();
    await film.shot(await shoot(), { caption: 'Gone from the quick switcher too', hold: 1.5 });

    await resetPatterns();
    await film.shot(await shoot(), { caption: 'An old folder clutters the Files pane', hold: 0.5 });

    const manifest = await film.finish();
    expect(manifest.frames).toHaveLength(5);
  });
});

/**
 * Clicks the `Exclude` item of the open menu, and waits until the folder has left the Files pane.
 */
async function clickExclude(): Promise<void> {
  await evalInObsidian({
    callback({ menuSelector }): void {
      const item = [...document.querySelectorAll<HTMLElement>(`${menuSelector} .menu-item`)]
        .find((element) => element.textContent === 'Exclude');
      if (!item) {
        throw new Error('The menu has no Exclude item.');
      }
      item.click();
    },
    input: { menuSelector: MENU_SELECTOR },
    vaultPath: vaultPath()
  });

  await pollInObsidian({
    input: { folder: IGNORED_FOLDER, folderTitleSelector: FOLDER_TITLE_SELECTOR, menuSelector: MENU_SELECTOR },
    poll({ app, folder, folderTitleSelector, menuSelector }): boolean {
      return document.querySelector(menuSelector) === null
        && app.vault.getAbstractFileByPath(folder) === null
        && [...document.querySelectorAll(folderTitleSelector)].every((element) => element.textContent !== folder);
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the excluded folder never left the Files pane',
    until: (isGone: boolean): boolean => isGone,
    vaultPath: vaultPath()
  });
  await settle();

  const patterns = await evalInObsidian({
    callback({ app, pluginId }): string {
      const plugin = app.plugins.getPlugin(pluginId) as null | PluginWithSettingsComponent;
      return plugin?.pluginSettingsComponent.settings.ignorePatterns ?? '';
    },
    input: { pluginId: PLUGIN_ID },
    vaultPath: vaultPath()
  });
  expect(patterns).toBe(`/${IGNORED_FOLDER}/\n`);
}

async function closeSwitcher(): Promise<void> {
  await pollInObsidian({
    input: { promptSelector: PROMPT_SELECTOR },
    poll({ promptSelector }): boolean {
      return document.querySelector(promptSelector) === null;
    },
    async start({ lib: { pressKey }, promptSelector }): Promise<void> {
      if (document.querySelector(promptSelector)) {
        await pressKey({ key: 'Escape' });
      }
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the quick switcher never closed',
    until: (isClosed: boolean): boolean => isClosed,
    vaultPath: vaultPath()
  });
}

/**
 * Opens the Files pane menu of the folder the way a right-click does, under the folder's title, and
 * highlights its `Exclude` item.
 */
async function openFolderMenu(): Promise<void> {
  await pollInObsidian({
    input: { folder: IGNORED_FOLDER, menuSelector: MENU_SELECTOR },
    poll({ menuSelector }): boolean {
      return [...document.querySelectorAll(`${menuSelector} .menu-item.selected`)].some((element) => element.textContent === 'Exclude');
    },
    start({ app, folder, obsidianModule }): void {
      const target = app.vault.getAbstractFileByPath(folder);
      const title = [...document.querySelectorAll<HTMLElement>('.nav-folder-title')].find((element) => element.textContent === folder);
      if (!target || !title) {
        throw new Error(`${folder} is not in the Files pane.`);
      }
      const menu = new obsidianModule.Menu();
      app.workspace.trigger('file-menu', menu, target, 'file-explorer-context-menu');
      const rect = title.getBoundingClientRect();
      const HORIZONTAL_OFFSET_IN_PIXELS = 60;
      menu.showAtPosition({ x: rect.left + HORIZONTAL_OFFSET_IN_PIXELS, y: rect.bottom });
      // Items is internal: the public typings leave it out.
      const items = Reflect.get(menu, 'items') as readonly RealMenuItem[];
      const index = items.findIndex((item) => item.titleEl.textContent === 'Exclude');
      const select = Reflect.get(menu, 'select') as ((itemIndex: number) => void) | undefined;
      if (select) {
        select.call(menu, index);
      } else {
        items[index]?.dom.addClass('selected');
      }
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the Files pane menu never showed Exclude',
    until: (isShown: boolean): boolean => isShown,
    vaultPath: vaultPath()
  });
  await settle();
}

/**
 * Clears the ignore patterns, waits for the folder to come back, expands it and puts the note back in
 * focus, so the first and the last frame show the same state.
 */
async function resetPatterns(): Promise<void> {
  await closeSwitcher();

  await pollInObsidian({
    input: { folder: IGNORED_FOLDER, folderTitleSelector: FOLDER_TITLE_SELECTOR, notePath: NOTE_PATH, pluginId: PLUGIN_ID },
    poll({ app, folder, folderTitleSelector, notePath }): boolean {
      const title = [...document.querySelectorAll(folderTitleSelector)].find((element) => element.textContent === folder);
      const isExpanded = title?.parentElement?.classList.contains('is-collapsed') === false;
      return isExpanded
        && [...document.querySelectorAll('.nav-file-title')].some((element) => element.textContent === '2019 notes')
        && app.workspace.getActiveFile()?.path === notePath;
    },
    async start({ app, folder, notePath, pluginId }): Promise<void> {
      const plugin = app.plugins.getPlugin(pluginId) as null | PluginWithSettingsComponent;
      await plugin?.pluginSettingsComponent.editAndSave((settings) => {
        settings.ignorePatterns = '';
      });
      const WAIT_STEP_IN_MILLISECONDS = 100;
      const MAX_STEPS = 100;
      for (let step = 0; step < MAX_STEPS && !app.vault.getAbstractFileByPath(folder); step++) {
        await sleep(WAIT_STEP_IN_MILLISECONDS);
      }
      const fileExplorer = app.workspace.getLeavesOfType('file-explorer')[0]?.view;
      const fileItems = fileExplorer ? Reflect.get(fileExplorer, 'fileItems') as Record<string, CollapsibleFileItem | undefined> : {};
      fileItems[folder]?.setCollapsed(false);
      const note = app.vault.getFileByPath(notePath);
      if (!note) {
        return;
      }
      const leaf = app.workspace.getLeaf(false);
      await leaf.openFile(note, { active: true, state: { mode: 'source' } });
      app.workspace.setActiveLeaf(leaf, { focus: true });
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the folder never came back expanded',
    until: (isReady: boolean): boolean => isReady,
    vaultPath: vaultPath()
  });

  await settle();
}

/**
 * Opens the quick switcher and types a name from inside the excluded folder, one trusted key at a time.
 */
async function searchInSwitcher(): Promise<void> {
  await pollInObsidian({
    input: { promptSelector: PROMPT_SELECTOR },
    poll({ promptSelector }): boolean {
      return document.querySelector(promptSelector) !== null;
    },
    start({ app }): void {
      app.commands.executeCommandById('switcher:open');
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the quick switcher never opened',
    until: (isOpen: boolean): boolean => isOpen,
    vaultPath: vaultPath()
  });

  await evalInObsidian({
    async callback({ lib: { pressKey }, query }): Promise<void> {
      // Sequential on purpose: keystrokes are ordered, and pressing them in parallel would race the field.
      for (const character of query) {
        await pressKey({ key: character });
      }
    },
    input: { query: SWITCHER_QUERY },
    vaultPath: vaultPath()
  });

  const rows = await pollInObsidian({
    input: { promptSelector: PROMPT_SELECTOR, query: SWITCHER_QUERY },
    poll({ promptSelector }): string {
      const input = document.querySelector<HTMLInputElement>(`${promptSelector} input`);
      const rowTexts = [...document.querySelectorAll(`${promptSelector} .suggestion-item`)].map((element) => element.textContent);
      return `${input?.value ?? ''}\n${rowTexts.join('\n')}`;
    },
    timeoutInMilliseconds: WAIT_TIMEOUT_IN_MILLISECONDS,
    timeoutMessage: 'the quick switcher never took the query',
    until: (value: string): boolean => value.startsWith(`${SWITCHER_QUERY}\n`),
    vaultPath: vaultPath()
  });
  await settle();
  expect(rows).not.toContain('2019 notes');
}

async function settle(): Promise<void> {
  await evalInObsidian({
    async callback({ settleDelayInMilliseconds }): Promise<void> {
      await sleep(settleDelayInMilliseconds);
    },
    input: { settleDelayInMilliseconds: SETTLE_DELAY_IN_MILLISECONDS },
    vaultPath: vaultPath()
  });
}

async function shoot(): Promise<Uint8Array> {
  const bytes = await captureObsidianScreenshot({
    heightInPixels: HEIGHT_IN_PIXELS,
    vaultPath: vaultPath(),
    widthInPixels: WIDTH_IN_PIXELS
  });

  expect(readPngDimensions(bytes)).toStrictEqual({
    heightInPixels: HEIGHT_IN_PIXELS,
    widthInPixels: WIDTH_IN_PIXELS
  });

  return bytes;
}

function vaultPath(): string {
  return getTemporaryVault().path;
}
