import {
  describe,
  expect,
  it
} from 'vitest';

import type { VaultModelEntry } from '../index-projection/vault-model.ts';

import { collectExcludedNow } from '../explain/excluded-now.ts';
import {
  MarkedPatternTester,
  PatternLayer,
  toPatternLineOrigins
} from '../explain/marked-pattern-tester.ts';
import { VaultModel } from '../index-projection/vault-model.ts';
import { ExcludeMode } from '../settings/plugin-settings.ts';

/*
 * The settings tab's `What is excluded now` list at the maintainer's vault size (~90,000 paths), in its worst shape:
 * `*` with a `!*\/` whitelist hides every file on its own, so every file is a hide root whose deciding line is looked up.
 * A loaded 2-processor machine is what this bound has to hold on, so it is loose; it still catches a per-root explain
 * (the overridden-line scan builds one matcher per line per path) or an O(N^2) walk.
 */

const FILE_COUNT = 90_000;
const FOLDER_COUNT = 300;
const MAX_DURATION_IN_MILLISECONDS = 20_000;

describe('collectExcludedNow scaling', () => {
  it(`groups ${FILE_COUNT.toLocaleString()} individually hidden files by their deciding lines`, { timeout: 120_000 }, async () => {
    const tester = new MarkedPatternTester(toPatternLineOrigins('*\n!*/\n!*.txt', { layer: PatternLayer.GlobalPatterns }));
    const model = new VaultModel((path, isFolder) => tester.ignores(path, isFolder));
    const entries: VaultModelEntry[] = [];
    for (let index = 0; index < FILE_COUNT; index++) {
      entries.push({ isFolder: false, path: `folder-${String(index % FOLDER_COUNT)}/file-${String(index)}.md` });
    }
    entries.push({ isFolder: false, path: 'keep.txt' });
    await model.rebuild(entries);

    const start = performance.now();
    const report = await collectExcludedNow({
      excludeMode: ExcludeMode.Full,
      findExcludingLine: (entry) => tester.findExcludingLine(entry.path, entry.isFolder),
      hiddenTree: model,
      // No window here, so the default timer yield is unavailable.
      yieldFunction: () =>
        new Promise((resolve) => {
          setTimeout(resolve, 0);
        })
    });
    const duration = performance.now() - start;

    expect(report.hiddenCount).toBe(FILE_COUNT);
    expect(report.groups.map((group) => [group.line?.text, group.count])).toStrictEqual([['*', FILE_COUNT]]);
    expect(duration).toBeLessThan(MAX_DURATION_IN_MILLISECONDS);
  });
});
