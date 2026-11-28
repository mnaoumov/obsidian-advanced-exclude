import {
  describe,
  expect,
  it
} from 'vitest';

import type {
  ExcludedNowGroup,
  ExcludedNowReport
} from './excluded-now.ts';

import { ExcludeMode } from '../settings/plugin-settings.ts';
import {
  describeExcludedNowGroup,
  describeExcludedNowSample,
  describeExcludedNowSummary,
  renderExcludedNow
} from './excluded-now-view.ts';
import { ExcludedNowGroupKind } from './excluded-now.ts';
import { PatternLayer } from './marked-pattern-tester.ts';

const LINE_GROUP: ExcludedNowGroup = {
  count: 30,
  kind: ExcludedNowGroupKind.Line,
  line: { layer: PatternLayer.GlobalPatterns, lineNumber: 1, text: 'Archive/' },
  samples: [{ insideCount: 4, isFolder: true, path: 'Archive' }, { insideCount: 0, isFolder: false, path: 'b.md' }]
};

const EMPTIED_FOLDER_GROUP: ExcludedNowGroup = {
  count: 1,
  kind: ExcludedNowGroupKind.EmptiedFolder,
  line: null,
  samples: [{ insideCount: 0, isFolder: true, path: 'Logs' }]
};

const REPORT: ExcludedNowReport = {
  excludeMode: ExcludeMode.Full,
  groups: [LINE_GROUP, EMPTIED_FOLDER_GROUP],
  hiddenCount: 31
};

describe('excluded now view', () => {
  it('describes the summary in each mode', () => {
    expect(describeExcludedNowSummary(REPORT)).toBe('31 paths hidden from the whole app, by 2 groups:');
    expect(describeExcludedNowSummary({ ...REPORT, excludeMode: ExcludeMode.FilesPane, groups: [EMPTIED_FOLDER_GROUP], hiddenCount: 1 }))
      .toBe('1 path hidden from the Files pane, by 1 group:');
    expect(describeExcludedNowSummary({ excludeMode: ExcludeMode.Full, groups: [], hiddenCount: 0 })).toBe('Nothing is excluded now.');
    expect(describeExcludedNowSummary({ excludeMode: ExcludeMode.Soft, groups: [], hiddenCount: 0 })).toContain('The `Soft` mode hides nothing');
  });

  it('describes each kind of group and sample', () => {
    expect(describeExcludedNowGroup(LINE_GROUP)).toBe('30 paths: `Archive/`, line 1 of the global patterns.');
    expect(describeExcludedNowGroup(EMPTIED_FOLDER_GROUP)).toBe('1 path: folders left empty by exclusion, hidden by `Hide empty folders`.');
    expect(describeExcludedNowGroup({ count: 2, kind: ExcludedNowGroupKind.NoLine, line: null, samples: [] }))
      .toBe('2 paths: no line excludes them now. Press `Apply` to show them again.');
    expect(describeExcludedNowGroup({ count: 2, kind: ExcludedNowGroupKind.Line, line: null, samples: [] })).toBe('2 paths: excluded by a line that cannot be named.');
    expect(describeExcludedNowSample({ insideCount: 4, isFolder: true, path: 'Archive' })).toBe('`Archive/` and 4 paths inside');
    expect(describeExcludedNowSample({ insideCount: 0, isFolder: false, path: 'b.md' })).toBe('`b.md`');
  });

  it('renders one collapsed group per line and its samples only once opened', () => {
    const containerEl = createDiv();
    containerEl.createDiv({ text: 'Stale' });

    renderExcludedNow(containerEl, REPORT);

    expect(containerEl.querySelector('.advanced-exclude-excluded-now-summary')?.textContent).toBe('31 paths hidden from the whole app, by 2 groups:');
    const groupEls = [...containerEl.querySelectorAll('details')];
    expect(groupEls.map((el) => el.querySelector('summary')?.textContent)).toStrictEqual([
      '30 paths: Archive/, line 1 of the global patterns.',
      '1 path: folders left empty by exclusion, hidden by Hide empty folders.'
    ]);
    expect(containerEl.querySelectorAll('li')).toHaveLength(0);

    groupEls[0]?.dispatchEvent(new Event('toggle'));
    groupEls[0]?.dispatchEvent(new Event('toggle'));
    groupEls[1]?.dispatchEvent(new Event('toggle'));

    expect([...(groupEls[0]?.querySelectorAll('li') ?? [])].map((el) => el.textContent)).toStrictEqual(['Archive/ and 4 paths inside', 'b.md', 'and 24 paths more']);
    expect([...(groupEls[1]?.querySelectorAll('li') ?? [])].map((el) => el.textContent)).toStrictEqual(['Logs/']);
    expect(containerEl.textContent).not.toContain('Stale');
  });
});
