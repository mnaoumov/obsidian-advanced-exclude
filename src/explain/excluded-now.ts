import { setTimeoutAsync } from '@mnaoumov/typescript-lib/async';

import type { VaultModelEntry } from '../index-projection/vault-model.ts';
import type {
  ExcludingLine,
  PatternLineOrigin
} from './marked-pattern-tester.ts';

import { ExcludeMode } from '../settings/plugin-settings.ts';

/**
 * How many sample paths a group keeps. The count covers them all; the list only shows where to look.
 */
export const EXCLUDED_NOW_SAMPLE_LIMIT = 20;

/**
 * How many hide roots are grouped between two yields to the event loop, so a whole-vault hide of ~90k paths never
 * blocks the settings tab for long.
 */
const ROOTS_PER_YIELD = 1000;

/**
 * Why the paths of one group are hidden.
 */
export enum ExcludedNowGroupKind {
  /**
   * A hidden folder that no line excludes: everything inside it is excluded, and `Hide empty folders` is on.
   */
  EmptiedFolder = 'emptied-folder',
  /**
   * A line of a layer, or an `Excluded files` entry, excludes them.
   */
  Line = 'line',
  /**
   * The applied patterns exclude them no more: the hidden set is about to change.
   */
  NoLine = 'no-line'
}

/**
 * What {@link collectExcludedNow} reads.
 */
export interface CollectExcludedNowParams {
  readonly excludeMode: ExcludeMode;
  readonly findExcludingLine: (this: void, entry: VaultModelEntry) => ExcludingLine;
  readonly hiddenTree: HiddenTree;
  readonly yieldFunction?: (this: void) => Promise<void>;
}

/**
 * One deciding line, and the hidden paths it decides.
 */
export interface ExcludedNowGroup {
  /**
   * How many hidden paths the group holds, the paths inside hidden folders included.
   */
  readonly count: number;
  readonly kind: ExcludedNowGroupKind;
  /**
   * The deciding line, for {@link ExcludedNowGroupKind.Line}.
   */
  readonly line: null | PatternLineOrigin;
  /**
   * Up to {@link EXCLUDED_NOW_SAMPLE_LIMIT} hidden roots of the group, sorted by path.
   */
  readonly samples: readonly ExcludedNowSample[];
}

/**
 * What is hidden now, grouped by the line that decides it.
 */
export interface ExcludedNowReport {
  readonly excludeMode: ExcludeMode;
  /**
   * Largest first.
   */
  readonly groups: readonly ExcludedNowGroup[];
  readonly hiddenCount: number;
}

/**
 * A hidden path of a group, and how many hidden paths it holds.
 */
export interface ExcludedNowSample {
  /**
   * How many paths inside a hidden folder the group counts with it; `0` for a file or for an emptied folder, whose
   * children are grouped by their own lines.
   */
  readonly insideCount: number;
  readonly isFolder: boolean;
  readonly path: string;
}

/**
 * The hidden set the projection keeps, read as a tree. {@link VaultModel} implements it.
 */
export interface HiddenTree {
  /**
   * @returns How many paths the subtree of a path holds, the path included.
   */
  readonly countSubtree: (normalizedPath: string) => number;
  /**
   * @returns The hidden children of a folder.
   */
  readonly getHiddenChildren: (normalizedPath: string) => VaultModelEntry[];
  /**
   * @returns The hidden paths whose parent is visible.
   */
  readonly getHideRoots: () => VaultModelEntry[];
}

interface AddToGroupParams {
  readonly count: number;
  readonly entry: VaultModelEntry;
  readonly groups: Map<string, MutableGroup>;
  readonly kind: ExcludedNowGroupKind;
  readonly line: null | PatternLineOrigin;
}

interface MutableGroup {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- The walk adds each hide root's count as it groups it.
  count: number;
  readonly kind: ExcludedNowGroupKind;
  readonly line: null | PatternLineOrigin;
  readonly samples: ExcludedNowSample[];
}

/**
 * Groups the projection's hidden set by the line that decides each path. It reads the model, never `app.vault`: the
 * `Full` mode removes hidden files from the vault.
 *
 * An excluded hide root takes its whole hidden subtree into its group, since nothing inside an excluded folder can be
 * brought back. A hidden folder that no line excludes was emptied by exclusion: it counts as one, and its hidden
 * children are grouped by their own lines.
 *
 * @returns The groups, largest first.
 */
export async function collectExcludedNow(params: CollectExcludedNowParams): Promise<ExcludedNowReport> {
  const { excludeMode, findExcludingLine, hiddenTree } = params;
  const yieldFunction = params.yieldFunction ?? ((): Promise<void> => setTimeoutAsync());
  const groups = new Map<string, MutableGroup>();
  let hiddenCount = 0;
  if (excludeMode === ExcludeMode.Soft) {
    // Soft mode hides nothing from the index or the Files pane.
    return { excludeMode, groups: [], hiddenCount };
  }

  const pending = hiddenTree.getHideRoots();
  let processed = 0;
  for (let entry = pending.pop(); entry; entry = pending.pop()) {
    const excludingLine = findExcludingLine(entry);
    let kind: ExcludedNowGroupKind;
    let count = 1;
    if (excludingLine.isIgnored) {
      kind = ExcludedNowGroupKind.Line;
      count = entry.isFolder ? hiddenTree.countSubtree(entry.path) : 1;
    } else if (entry.isFolder) {
      kind = ExcludedNowGroupKind.EmptiedFolder;
      pending.push(...hiddenTree.getHiddenChildren(entry.path));
    } else {
      kind = ExcludedNowGroupKind.NoLine;
    }
    hiddenCount += count;
    addToGroup({ count, entry, groups, kind, line: excludingLine.line });

    processed++;
    if (processed % ROOTS_PER_YIELD === 0) {
      await yieldFunction();
    }
  }

  const sortedGroups = [...groups.values()]
    .map((group) => ({ ...group, samples: group.samples.sort((a, b) => a.path.localeCompare(b.path)) }))
    .sort((a, b) => b.count - a.count || getGroupKey(a.kind, a.line).localeCompare(getGroupKey(b.kind, b.line)));
  return { excludeMode, groups: sortedGroups, hiddenCount };
}

function addToGroup(params: AddToGroupParams): void {
  const { count, entry, groups, kind, line } = params;
  const key = getGroupKey(kind, line);
  let group = groups.get(key);
  if (!group) {
    group = { count: 0, kind, line, samples: [] };
    groups.set(key, group);
  }
  group.count += count;
  // Bounded, so a 90k group does not hold every path.
  if (group.samples.length < EXCLUDED_NOW_SAMPLE_LIMIT) {
    group.samples.push({ insideCount: count - 1, isFolder: entry.isFolder, path: entry.path });
  }
}

function getGroupKey(kind: ExcludedNowGroupKind, line: null | PatternLineOrigin): string {
  return line ? JSON.stringify([kind, line.layer, line.profileName ?? '', line.filePath ?? '', line.lineNumber, line.text]) : kind;
}
