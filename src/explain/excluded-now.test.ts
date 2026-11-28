import { noopAsync } from '@mnaoumov/typescript-lib/function';
import {
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { VaultModelEntry } from '../index-projection/vault-model.ts';
import type { ExcludingLine } from './marked-pattern-tester.ts';

import { VaultModel } from '../index-projection/vault-model.ts';
import { ExcludeMode } from '../settings/plugin-settings.ts';
import {
  collectExcludedNow,
  EXCLUDED_NOW_SAMPLE_LIMIT,
  ExcludedNowGroupKind
} from './excluded-now.ts';
import {
  MarkedPatternTester,
  PatternLayer,
  toPatternLineOrigins
} from './marked-pattern-tester.ts';

interface Fixture {
  readonly findExcludingLine: (entry: VaultModelEntry) => ExcludingLine;
  readonly model: VaultModel;
}

async function createFixture(entries: readonly VaultModelEntry[], patterns: string, shouldHideEmptyFolders = false): Promise<Fixture> {
  const tester = new MarkedPatternTester(toPatternLineOrigins(patterns, { layer: PatternLayer.GlobalPatterns }));
  const model = new VaultModel((path, isFolder) => tester.ignores(path, isFolder), () => shouldHideEmptyFolders);
  await model.rebuild(entries);
  return { findExcludingLine: (entry) => tester.findExcludingLine(entry.path, entry.isFolder), model };
}

const ENTRIES: readonly VaultModelEntry[] = [
  { isFolder: true, path: 'Archive' },
  { isFolder: false, path: 'Archive/a.md' },
  { isFolder: false, path: 'Archive/b.md' },
  { isFolder: true, path: 'Archive/Sub' },
  { isFolder: false, path: 'Archive/Sub/c.md' },
  { isFolder: false, path: 'note.md' },
  { isFolder: false, path: 'x.log' },
  { isFolder: true, path: 'Logs' },
  { isFolder: false, path: 'Logs/y.log' }
];

describe('collectExcludedNow', () => {
  it('groups the hidden set by its deciding line, largest first, counting the paths inside a hidden folder', async () => {
    const { findExcludingLine, model } = await createFixture(ENTRIES, 'Archive/\n*.log');

    const report = await collectExcludedNow({ excludeMode: ExcludeMode.Full, findExcludingLine, hiddenTree: model });

    expect(report.hiddenCount).toBe(7);
    expect(report.groups).toStrictEqual([
      {
        count: 5,
        kind: ExcludedNowGroupKind.Line,
        line: { layer: PatternLayer.GlobalPatterns, lineNumber: 1, text: 'Archive/' },
        samples: [{ insideCount: 4, isFolder: true, path: 'Archive' }]
      },
      {
        count: 2,
        kind: ExcludedNowGroupKind.Line,
        line: { layer: PatternLayer.GlobalPatterns, lineNumber: 2, text: '*.log' },
        samples: [{ insideCount: 0, isFolder: false, path: 'Logs/y.log' }, { insideCount: 0, isFolder: false, path: 'x.log' }]
      }
    ]);
  });

  it('counts a folder emptied by exclusion as one, and groups its hidden children by their own lines', async () => {
    const { findExcludingLine, model } = await createFixture(ENTRIES, 'Archive/\n*.log', true);

    const report = await collectExcludedNow({ excludeMode: ExcludeMode.FilesPane, findExcludingLine, hiddenTree: model });

    expect(report.hiddenCount).toBe(8);
    expect(report.groups.map((group) => [group.kind, group.line?.text ?? null, group.count])).toStrictEqual([
      [ExcludedNowGroupKind.Line, 'Archive/', 5],
      [ExcludedNowGroupKind.Line, '*.log', 2],
      [ExcludedNowGroupKind.EmptiedFolder, null, 1]
    ]);
    expect(report.groups[2]?.samples).toStrictEqual([{ insideCount: 0, isFolder: true, path: 'Logs' }]);
  });

  it('orders groups of the same size by their line', async () => {
    const { findExcludingLine, model } = await createFixture(ENTRIES, 'x.log\nnote.md');

    const report = await collectExcludedNow({ excludeMode: ExcludeMode.Full, findExcludingLine, hiddenTree: model });

    expect(report.groups.map((group) => group.line?.text)).toStrictEqual(['x.log', 'note.md']);
  });

  it('puts a hidden file no line excludes any more in its own group', async () => {
    const { model } = await createFixture(ENTRIES, 'note.md');

    const report = await collectExcludedNow({
      excludeMode: ExcludeMode.Full,
      findExcludingLine: () => ({ isIgnored: false, line: null }),
      hiddenTree: model
    });

    expect(report.groups).toStrictEqual([{ count: 1, kind: ExcludedNowGroupKind.NoLine, line: null, samples: [{ insideCount: 0, isFolder: false, path: 'note.md' }] }]);
  });

  it('reports nothing in the Soft mode, without reading the model', async () => {
    const hiddenTree = { countSubtree: vi.fn(), getHiddenChildren: vi.fn(), getHideRoots: vi.fn() };

    const report = await collectExcludedNow({ excludeMode: ExcludeMode.Soft, findExcludingLine: vi.fn(), hiddenTree });

    expect(report).toStrictEqual({ excludeMode: ExcludeMode.Soft, groups: [], hiddenCount: 0 });
    expect(hiddenTree.getHideRoots).not.toHaveBeenCalled();
  });

  it('keeps a bounded, sorted sample of a large group and yields while it walks', async () => {
    const fileCount = 2500;
    const entries: VaultModelEntry[] = [];
    for (let index = 0; index < fileCount; index++) {
      entries.push({ isFolder: false, path: `file-${String(index).padStart(4, '0')}.md` });
    }
    entries.push({ isFolder: false, path: 'keep.txt' });
    const { findExcludingLine, model } = await createFixture(entries, '*.md');
    const yieldFunction = vi.fn(() => noopAsync());

    const report = await collectExcludedNow({ excludeMode: ExcludeMode.Full, findExcludingLine, hiddenTree: model, yieldFunction });

    expect(report.hiddenCount).toBe(fileCount);
    expect(report.groups).toHaveLength(1);
    const samples = report.groups[0]?.samples ?? [];
    expect(samples).toHaveLength(EXCLUDED_NOW_SAMPLE_LIMIT);
    expect(samples.map((sample) => sample.path)).toStrictEqual(samples.map((sample) => sample.path).sort((a, b) => a.localeCompare(b)));
    expect(yieldFunction).toHaveBeenCalledTimes(2);
  });

  it('yields with a timer by default', async () => {
    const { findExcludingLine, model } = await createFixture(
      Array.from({ length: 1000 }, (_, index) => ({ isFolder: false, path: `f${String(index)}.md` })),
      '*.md'
    );

    const report = await collectExcludedNow({ excludeMode: ExcludeMode.Full, findExcludingLine, hiddenTree: model });

    expect(report.hiddenCount).toBe(1000);
  });
});
