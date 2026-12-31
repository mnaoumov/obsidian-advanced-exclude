import type { PatternFinding } from '../patterns/pattern-validation.ts';

import { PatternFindingSeverity } from '../patterns/pattern-validation.ts';

/**
 * One line of the `Exclude notes by property` setting: a note is excluded when its property {@link key} passes
 * {@link dateComparison}, has {@link value}, or has any non-empty value when both are `null`.
 */
export interface PropertyRule {
  /**
   * The date the property is compared with, or `null` for a rule that compares no dates.
   */
  readonly dateComparison: null | PropertyDateComparison;
  /**
   * The property name, lower-cased: Obsidian treats property names case-insensitively.
   */
  readonly key: string;
  /**
   * 1-based line number in the setting.
   */
  readonly lineNumber: number;
  /**
   * The line as the user wrote it.
   */
  readonly text: string;
  /**
   * The value to match, lower-cased, or `null` for any non-empty value and for a date comparison.
   */
  readonly value: null | string;
}

type ComparisonOperator = '<' | '<=' | '>' | '>=';

interface ComparisonParts {
  readonly key: string;
  readonly operand: string;
  readonly operator: string;
}

type DayComparator = (itemDay: string, day: string) => boolean;

interface PropertyDateComparison {
  /**
   * The `yyyy-MM-dd` day to compare with, or `null` for `today`, which is read anew on every check.
   */
  readonly day: null | string;
  readonly operator: ComparisonOperator;
}

const TODAY = 'today';
const COMPARISON_FORMS = '`property < today` or `property < 2026-01-31`';

// Days written as `yyyy-MM-dd` sort as text in date order.
const DAY_COMPARATORS: Record<ComparisonOperator, DayComparator> = {
  '<': (itemDay, day) => itemDay < day,
  '<=': (itemDay, day) => itemDay <= day,
  '>': (itemDay, day) => itemDay > day,
  '>=': (itemDay, day) => itemDay >= day
};

// Splits a line at its first run of comparison characters, when no `:` comes before it.
const COMPARISON_REG_EXP = /^(?<Key>[^:<>=]*)(?<Operator>[<>=]+)(?<Operand>.*)$/;
const DAY_REG_EXP = /^\d{4}-\d{2}-\d{2}$/;
const DAY_WITH_TIME_REG_EXP = /^\d{4}-\d{2}-\d{2}[t ]\d/i;
// A zone is `z`, or an offset in any ISO 8601 form: `+02:00`, `+0200` or `+02`.
const DATE_VALUE_REG_EXP = /^(?<Day>\d{4}-\d{2}-\d{2})(?:[t ](?<Time>\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(?<Zone>z|(?<ZoneHours>[+-]\d{2})(?::?(?<ZoneMinutes>\d{2}))?)?)?$/;

/**
 * Whether {@link frontmatter} matches any of {@link rules}. A list property matches when any of its items does; values
 * are compared as text, case-insensitively, so `draft: true` matches both `true` and `"True"`. A date comparison compares
 * calendar days in the local time zone, and a value that is no date never passes it.
 */
export function doesMatchPropertyRules(frontmatter: Readonly<Record<string, unknown>> | undefined, rules: readonly PropertyRule[]): boolean {
  return findMatchingPropertyRule(frontmatter, rules) !== null;
}

/**
 * @returns The first of {@link rules} that {@link frontmatter} matches, by the test {@link doesMatchPropertyRules} makes, or
 * `null`.
 */
export function findMatchingPropertyRule(frontmatter: Readonly<Record<string, unknown>> | undefined, rules: readonly PropertyRule[]): null | PropertyRule {
  if (!frontmatter || rules.length === 0) {
    return null;
  }

  const valuesByKey = new Map<string>();
  for (const [key, value] of Object.entries(frontmatter)) {
    valuesByKey.set(key.toLowerCase(), value);
  }

  return rules.find((rule) => {
    if (!valuesByKey.has(rule.key)) {
      return false;
    }
    const items = toItems(valuesByKey.get(rule.key));
    const { dateComparison } = rule;
    if (dateComparison) {
      return items.some((item) => doesPassDateComparison(item, dateComparison));
    }
    return rule.value === null ? items.length > 0 : items.includes(rule.value);
  }) ?? null;
}

/**
 * Parses the `Exclude notes by property` setting: one rule per line, `key: value`, `key` alone, or `key < date` with `<`,
 * `<=`, `>` or `>=` and a date that is `today` or `yyyy-MM-dd`. Empty lines and lines starting with `#` are skipped, and
 * quotes around a value are dropped.
 *
 * A line that is no valid comparison keeps its plain meaning, so `a < b` is the property of that name. A `:` at the end
 * reaches a property whose name reads as a comparison: `endDate < today:`.
 */
export function parsePropertyRules(text: string): PropertyRule[] {
  const rules: PropertyRule[] = [];
  for (const [index, rawLine] of text.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) {
      continue;
    }
    const lineNumber = index + 1;
    const comparison = parseComparison(line);
    if (comparison) {
      rules.push({ ...comparison, lineNumber, text: rawLine, value: null });
      continue;
    }
    const colonIndex = line.indexOf(':');
    const key = (colonIndex === -1 ? line : line.slice(0, colonIndex)).trim().toLowerCase();
    if (key === '') {
      continue;
    }
    const value = colonIndex === -1 ? '' : unquote(line.slice(colonIndex + 1).trim());
    rules.push({ dateComparison: null, key, lineNumber, text: rawLine, value: value === '' ? null : value.toLowerCase() });
  }
  return rules;
}

/**
 * Checks the `Exclude notes by property` setting for lines that {@link parsePropertyRules} skips, or reads as something
 * other than the date comparison they look like.
 *
 * @returns The findings, in line order.
 */
export function validatePropertyRules(text: string): PatternFinding[] {
  const findings: PatternFinding[] = [];
  for (const [index, rawLine] of text.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#') || parseComparison(line)) {
      continue;
    }
    const lineNumber = index + 1;
    if (line.startsWith(':')) {
      findings.push({ lineNumber, message: 'There is no property name before the `:`, so this line matches nothing.', severity: PatternFindingSeverity.Error });
      continue;
    }
    const message = describeComparisonMistake(line);
    if (message !== null) {
      findings.push({ lineNumber, message, severity: PatternFindingSeverity.Warning });
    }
  }
  return findings;
}

/**
 * @returns What {@link line}, which is no valid comparison, looks for instead of comparing dates, or `null` when it does
 * not look like a comparison.
 */
function describeComparisonMistake(line: string): null | string {
  const colonIndex = line.indexOf(':');
  const parts = splitAtOperator(line);
  if (colonIndex === -1) {
    return parts ? describeNoComparison(line) : null;
  }
  // The `:` of a time of day splits the line, which leaves a name nobody meant.
  if (parts && DAY_WITH_TIME_REG_EXP.test(parts.operand)) {
    return describeNoComparison(line.slice(0, colonIndex));
  }
  const value = line.slice(colonIndex + 1).trim();
  return parseComparison(`property ${value}`)
    ? `This line looks for the text \`${value}\`. To compare dates, leave out the \`:\`, as in ${COMPARISON_FORMS}.`
    : null;
}

function describeNoComparison(propertyName: string): string {
  return `This line compares no dates: it looks for a property named \`${propertyName}\`. A date comparison is ${COMPARISON_FORMS}, with \`<\`, \`<=\`, \`>\` or \`>=\`, and takes no time of day.`;
}

function doesPassDateComparison(item: string, comparison: PropertyDateComparison): boolean {
  const itemDay = parseValueDay(item);
  return itemDay !== null && DAY_COMPARATORS[comparison.operator](itemDay, comparison.day ?? toLocalDay(new Date()));
}

function isComparisonOperator(operator: string): operator is ComparisonOperator {
  return Object.hasOwn(DAY_COMPARATORS, operator);
}

function isRealDay(day: string): boolean {
  const time = Date.parse(`${day}T00:00:00Z`);
  // A day past the end of its month, such as `2026-02-31`, rolls over into the next one.
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(day);
}

function parseComparison(line: string): null | Pick<PropertyRule, 'dateComparison' | 'key'> {
  const parts = splitAtOperator(line);
  if (!parts || parts.key === '' || !isComparisonOperator(parts.operator)) {
    return null;
  }
  const { key, operand, operator } = parts;
  if (operand === TODAY) {
    return { dateComparison: { day: null, operator }, key };
  }
  return DAY_REG_EXP.test(operand) && isRealDay(operand) ? { dateComparison: { day: operand, operator }, key } : null;
}

/**
 * @returns The calendar day of a lower-cased date or date-time, or `null` when {@link item} is neither. A date-time with
 * a zone is moved to the local time zone; one without is local already, which is how Obsidian writes it.
 */
function parseValueDay(item: string): null | string {
  const match = DATE_VALUE_REG_EXP.exec(item);
  if (!match) {
    return null;
  }
  const [, day = '', time, zone, zoneHours, zoneMinutes = '00'] = match;
  if (!isRealDay(day)) {
    return null;
  }
  if (time === undefined) {
    return day;
  }
  // `+02:00` is the one form of an offset that every engine reads. `Date` refuses a time or an offset that does not exist.
  const offset = zoneHours === undefined ? 'Z' : `${zoneHours}:${zoneMinutes}`;
  const date = new Date(`${day}T${time}${offset}`);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return zone === undefined ? day : toLocalDay(date);
}

function splitAtOperator(line: string): ComparisonParts | null {
  const match = COMPARISON_REG_EXP.exec(line.toLowerCase());
  if (!match) {
    return null;
  }
  const [, key = '', operator = '', operand = ''] = match;
  return { key: key.trim(), operand: operand.trim(), operator };
}

function toItems(value: unknown): string[] {
  const values: unknown[] = Array.isArray(value) ? value : [value];
  const items: string[] = [];
  for (const item of values) {
    if (typeof item !== 'string' && typeof item !== 'number' && typeof item !== 'boolean') {
      continue;
    }
    const text = String(item).trim().toLowerCase();
    if (text !== '') {
      items.push(text);
    }
  }
  return items;
}

/**
 * @returns The `yyyy-MM-dd` day of {@link date} in the local time zone, in ASCII digits whatever the locale.
 */
function toLocalDay(date: Date): string {
  const YEAR_LENGTH = 4;
  const MONTH_OR_DAY_LENGTH = 2;
  return [
    String(date.getFullYear()).padStart(YEAR_LENGTH, '0'),
    String(date.getMonth() + 1).padStart(MONTH_OR_DAY_LENGTH, '0'),
    String(date.getDate()).padStart(MONTH_OR_DAY_LENGTH, '0')
  ].join('-');
}

function unquote(value: string): string {
  const QUOTED_VALUE_MIN_LENGTH = 2;
  if (value.length >= QUOTED_VALUE_MIN_LENGTH) {
    const first = value.at(0);
    if ((first === '"' || first === '\'') && value.endsWith(first)) {
      return value.slice(1, -1).trim();
    }
  }
  return value;
}
