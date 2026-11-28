import type {
  ExcludedNowGroup,
  ExcludedNowReport,
  ExcludedNowSample
} from './excluded-now.ts';
import type { PatternLineOrigin } from './marked-pattern-tester.ts';

import { appendFindingMessage } from '../patterns/pattern-findings-view.ts';
import { ExcludeMode } from '../settings/plugin-settings.ts';
import { ExcludedNowGroupKind } from './excluded-now.ts';
import { describeLine } from './path-explanation.ts';

const HIDDEN_FROM_BY_MODE: Record<ExcludeMode.FilesPane | ExcludeMode.Full, string> = {
  [ExcludeMode.FilesPane]: 'the Files pane',
  [ExcludeMode.Full]: 'the whole app'
};

const GROUP_DESCRIBERS: Record<ExcludedNowGroupKind, (line: null | PatternLineOrigin) => string> = {
  [ExcludedNowGroupKind.EmptiedFolder]: () => 'folders left empty by exclusion, hidden by `Hide empty folders`',
  [ExcludedNowGroupKind.Line]: (line) => line ? describeLine(line) : 'excluded by a line that cannot be named',
  [ExcludedNowGroupKind.NoLine]: () => 'no line excludes them now. Press `Apply` to show them again'
};

/**
 * Describes one group as a `` `code` ``-marked sentence: what decides it and how many paths it holds.
 *
 * @returns The sentence.
 */
export function describeExcludedNowGroup(group: ExcludedNowGroup): string {
  return `${pluralizePaths(group.count)}: ${GROUP_DESCRIBERS[group.kind](group.line)}.`;
}

/**
 * Describes one sample path as a `` `code` ``-marked phrase.
 *
 * @returns The phrase.
 */
export function describeExcludedNowSample(sample: ExcludedNowSample): string {
  const path = sample.isFolder ? `${sample.path}/` : sample.path;
  return sample.insideCount === 0 ? `\`${path}\`` : `\`${path}\` and ${pluralizePaths(sample.insideCount)} inside`;
}

/**
 * Describes the report's totals as one `` `code` ``-marked sentence.
 *
 * @returns The sentence.
 */
export function describeExcludedNowSummary(report: ExcludedNowReport): string {
  if (report.excludeMode === ExcludeMode.Soft) {
    return 'The `Soft` mode hides nothing from the vault or the Files pane. Use `Explain a path` to see what a path is soft-excluded from.';
  }
  if (report.hiddenCount === 0) {
    return 'Nothing is excluded now.';
  }
  return `${pluralizePaths(report.hiddenCount)} hidden from ${HIDDEN_FROM_BY_MODE[report.excludeMode]}, by ${pluralize(report.groups.length, 'group', 'groups')}:`;
}

/**
 * Renders the report into {@link containerEl}: the summary, then one collapsed `<details>` per group. A group's sample
 * paths render only when it is first opened, so a long report costs one line per group.
 */
export function renderExcludedNow(containerEl: HTMLElement, report: ExcludedNowReport): void {
  containerEl.empty();
  appendFindingMessage(containerEl.createDiv({ cls: 'advanced-exclude-excluded-now-summary' }), describeExcludedNowSummary(report));
  for (const group of report.groups) {
    const detailsEl = containerEl.createEl('details', { cls: 'advanced-exclude-excluded-now-group' });
    appendFindingMessage(detailsEl.createEl('summary'), describeExcludedNowGroup(group));
    detailsEl.addEventListener('toggle', () => {
      renderSamples(detailsEl, group);
    }, { once: true });
  }
}

function pluralize(count: number, singular: string, plural: string): string {
  return `${String(count)} ${count === 1 ? singular : plural}`;
}

function pluralizePaths(count: number): string {
  return pluralize(count, 'path', 'paths');
}

function renderSamples(detailsEl: HTMLDetailsElement, group: ExcludedNowGroup): void {
  const listEl = detailsEl.createEl('ul');
  for (const sample of group.samples) {
    appendFindingMessage(listEl.createEl('li'), describeExcludedNowSample(sample));
  }
  const shownCount = group.samples.reduce((sum, sample) => sum + 1 + sample.insideCount, 0);
  if (shownCount < group.count) {
    listEl.createEl('li', { text: `and ${pluralizePaths(group.count - shownCount)} more` });
  }
}
