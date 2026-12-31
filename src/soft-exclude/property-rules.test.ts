import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import { PatternFindingSeverity } from '../patterns/pattern-validation.ts';
import {
  doesMatchPropertyRules,
  findMatchingPropertyRule,
  parsePropertyRules,
  validatePropertyRules
} from './property-rules.ts';

describe('parsePropertyRules', () => {
  it('parses key: value and key-only lines, lower-casing both', () => {
    expect(parsePropertyRules('Visibility: GM-only\r\ndraft')).toEqual([
      { dateComparison: null, key: 'visibility', lineNumber: 1, text: 'Visibility: GM-only', value: 'gm-only' },
      { dateComparison: null, key: 'draft', lineNumber: 2, text: 'draft', value: null }
    ]);
  });

  it('skips empty lines, comments and lines with no key', () => {
    expect(parsePropertyRules('\n  \n# a comment\n: orphan\nstatus: done')).toEqual([{ dateComparison: null, key: 'status', lineNumber: 5, text: 'status: done', value: 'done' }]);
  });

  it('treats an empty value as any value', () => {
    expect(parsePropertyRules('status:   ')).toEqual([{ dateComparison: null, key: 'status', lineNumber: 1, text: 'status:   ', value: null }]);
  });

  it('drops matching quotes around a value, and keeps a lone or unmatched quote', () => {
    expect(parsePropertyRules('a: "x y"\nb: \'z\'\nc: "\nd: "w\'')).toEqual([
      { dateComparison: null, key: 'a', lineNumber: 1, text: 'a: "x y"', value: 'x y' },
      { dateComparison: null, key: 'b', lineNumber: 2, text: 'b: \'z\'', value: 'z' },
      { dateComparison: null, key: 'c', lineNumber: 3, text: 'c: "', value: '"' },
      { dateComparison: null, key: 'd', lineNumber: 4, text: 'd: "w\'', value: '"w\'' }
    ]);
  });

  it('keeps everything after the first colon as the value', () => {
    expect(parsePropertyRules('url: https://example.com')).toEqual([{ dateComparison: null, key: 'url', lineNumber: 1, text: 'url: https://example.com', value: 'https://example.com' }]);
  });

  it('parses a comparison with today or a written date, with any spacing and case', () => {
    expect(parsePropertyRules('ends < today\nDue>=2026-01-31\nstart <= Today\nreview > 2026-01-31')).toEqual([
      { dateComparison: { day: null, operator: '<' }, key: 'ends', lineNumber: 1, text: 'ends < today', value: null },
      { dateComparison: { day: '2026-01-31', operator: '>=' }, key: 'due', lineNumber: 2, text: 'Due>=2026-01-31', value: null },
      { dateComparison: { day: null, operator: '<=' }, key: 'start', lineNumber: 3, text: 'start <= Today', value: null },
      { dateComparison: { day: '2026-01-31', operator: '>' }, key: 'review', lineNumber: 4, text: 'review > 2026-01-31', value: null }
    ]);
  });

  it.each([
    ['rating: <5', 'rating', '<5'],
    ['due: < today', 'due', '< today'],
    ['a < b', 'a < b', null],
    ['a < b: c', 'a < b', 'c'],
    ['ends < today:', 'ends < today', null],
    ['ends < 2026-02-31', 'ends < 2026-02-31', null],
    ['ends < 2026-13-01', 'ends < 2026-13-01', null],
    ['ends = today', 'ends = today', null],
    ['< today', '< today', null]
  ])('keeps the plain meaning of %s', (text, key, value) => {
    expect(parsePropertyRules(text)).toEqual([{ dateComparison: null, key, lineNumber: 1, text, value }]);
  });

  it('returns no rules for empty text', () => {
    expect(parsePropertyRules('')).toEqual([]);
  });
});

describe('doesMatchPropertyRules', () => {
  const rules = parsePropertyRules('visibility: gm-only\ndraft: true\nsecret');

  it('matches a value case-insensitively, keys included', () => {
    expect(doesMatchPropertyRules({ Visibility: 'GM-Only' }, rules)).toBe(true);
  });

  it('matches a boolean or a number as text', () => {
    expect(doesMatchPropertyRules({ draft: true }, rules)).toBe(true);
    expect(doesMatchPropertyRules({ draft: false }, rules)).toBe(false);
    expect(doesMatchPropertyRules({ priority: 1 }, parsePropertyRules('priority: 1'))).toBe(true);
  });

  it('matches any item of a list', () => {
    expect(doesMatchPropertyRules({ visibility: ['public', 'gm-only'] }, rules)).toBe(true);
    expect(doesMatchPropertyRules({ visibility: ['public'] }, rules)).toBe(false);
  });

  it('matches a key-only rule on any non-empty value', () => {
    expect(doesMatchPropertyRules({ secret: 'yes' }, rules)).toBe(true);
    expect(doesMatchPropertyRules({ secret: false }, rules)).toBe(true);
    expect(doesMatchPropertyRules({ secret: '' }, rules)).toBe(false);
    expect(doesMatchPropertyRules({ secret: null }, rules)).toBe(false);
    expect(doesMatchPropertyRules({ secret: [] }, rules)).toBe(false);
    expect(doesMatchPropertyRules({ secret: { nested: 'x' } }, rules)).toBe(false);
  });

  it('names the first rule a note matches', () => {
    expect(findMatchingPropertyRule({ draft: 'TRUE', secret: 'x' }, rules)?.lineNumber).toBe(2);
    expect(findMatchingPropertyRule({ other: 'x' }, rules)).toBeNull();
  });

  it('does not match a note without the property, without frontmatter, or with no rules', () => {
    expect(doesMatchPropertyRules({ other: 'gm-only' }, rules)).toBe(false);
    expect(doesMatchPropertyRules(undefined, rules)).toBe(false);
    expect(doesMatchPropertyRules({ visibility: 'gm-only' }, [])).toBe(false);
  });
});

describe('date comparisons', () => {
  const LAST_DAY_OF_JANUARY = 31;
  const NOON = 12;

  function doesMatch(rule: string, value: unknown): boolean {
    return doesMatchPropertyRules({ endDate: value }, parsePropertyRules(rule));
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 0, LAST_DAY_OF_JANUARY, NOON));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it.each([
    ['<', true, false, false],
    ['<=', true, true, false],
    ['>', false, false, true],
    ['>=', false, true, true]
  ])('compares days with %s, against today and a written date', (operator, isBeforeMatched, isSameMatched, isAfterMatched) => {
    for (const operand of ['today', '2026-01-31']) {
      const rule = `endDate ${operator} ${operand}`;
      expect(doesMatch(rule, '2026-01-30')).toBe(isBeforeMatched);
      expect(doesMatch(rule, '2026-01-31')).toBe(isSameMatched);
      expect(doesMatch(rule, '2026-02-01')).toBe(isAfterMatched);
    }
  });

  it('takes a date-time as its day, whatever the time', () => {
    expect(doesMatch('endDate < today', '2026-01-30T23:59:59')).toBe(true);
    expect(doesMatch('endDate < today', '2026-01-31T00:00')).toBe(false);
    expect(doesMatch('endDate <= today', '2026-01-31 23:59')).toBe(true);
    expect(doesMatch('endDate > today', '2026-01-31T23:59:59')).toBe(false);
  });

  // Neither zone is UTC, where a date-time keeps its day even when nothing moves it.
  it.each([
    ['Pacific/Auckland', '2026-01-30T10:59:59Z', '2026-01-30T11:00:00Z'],
    ['Pacific/Auckland', '2026-01-30 12:59+02:00', '2026-01-30 13:00+02:00'],
    ['Pacific/Auckland', '2026-01-30T12:59+0200', '2026-01-30T13:00+0200'],
    ['Pacific/Auckland', '2026-01-30T12:59+02', '2026-01-30T13:00+02'],
    ['Pacific/Honolulu', '2026-01-31T09:59:59.999Z', '2026-01-31T10:00:00.000Z'],
    ['Pacific/Honolulu', '2026-01-31T06:29-03:30', '2026-01-31T06:30-03:30'],
    ['Pacific/Honolulu', '2026-01-31T06:29-0330', '2026-01-31T06:30-0330'],
    ['Pacific/Honolulu', '2026-01-31T06:59-03', '2026-01-31T07:00-03']
  ])('moves a date-time with a zone to the local time zone: in %s, %s is yesterday and %s is today', (timeZone, endOfYesterday, startOfToday) => {
    vi.stubEnv('TZ', timeZone);
    vi.setSystemTime(new Date(2026, 0, LAST_DAY_OF_JANUARY, NOON));

    expect(doesMatch('endDate < today', endOfYesterday)).toBe(true);
    expect(doesMatch('endDate < today', startOfToday)).toBe(false);
    expect(doesMatch('endDate <= today', startOfToday)).toBe(true);
  });

  it('matches any item of a list', () => {
    expect(doesMatch('endDate < today', ['2027-01-01', '2025-01-01'])).toBe(true);
    expect(doesMatch('endDate < today', ['2027-01-01', 'unknown'])).toBe(false);
  });

  it.each([
    ['someday'],
    [''],
    [null],
    [true],
    [2025],
    ['2025'],
    ['2025-02-31'],
    ['2025-13-01'],
    ['2025-01-01 or so'],
    ['2025-01-01T99:00'],
    ['2025-01-01T99:00Z'],
    ['2025-01-01 10:60'],
    ['2025-01-01T10:00:60'],
    ['2025-01-01T10:00+99:00'],
    ['2025-01-01T10:00+0260'],
    ['2025-01-01T10:00+2'],
    ['2025-01-01T10:00+020']
  ])('never matches %j, which is no date', (value) => {
    expect(doesMatch('endDate < today', value)).toBe(false);
    expect(doesMatch('endDate >= today', value)).toBe(false);
  });

  it('follows today past midnight with the same parsed rules', () => {
    const rules = parsePropertyRules('endDate < today');
    vi.setSystemTime(new Date(2026, 0, LAST_DAY_OF_JANUARY, 23, 59, 59));
    expect(doesMatchPropertyRules({ endDate: '2026-01-31' }, rules)).toBe(false);

    vi.advanceTimersByTime(1000);
    expect(doesMatchPropertyRules({ endDate: '2026-01-31' }, rules)).toBe(true);
  });
});

describe('validatePropertyRules', () => {
  it('finds nothing in valid rules, comments and empty lines', () => {
    expect(validatePropertyRules('')).toEqual([]);
    expect(validatePropertyRules('# a < b\n\nvisibility: gm-only\r\ndraft\nendDate < today\ndue >= 2026-01-31\nrating: <5\na < b: c\nendDate < today:\nurl: https://example.com')).toEqual([]);
  });

  it('reports a line without a property name as an error', () => {
    expect(validatePropertyRules('draft\n: orphan')).toEqual([
      { lineNumber: 2, message: 'There is no property name before the `:`, so this line matches nothing.', severity: PatternFindingSeverity.Error }
    ]);
  });

  it.each([
    ['endDate < tomorrow', 'endDate < tomorrow'],
    ['endDate < 2026-02-31', 'endDate < 2026-02-31'],
    ['endDate < today - 1y', 'endDate < today - 1y'],
    ['endDate = today', 'endDate = today'],
    ['endDate =< today', 'endDate =< today'],
    ['< today', '< today'],
    ['endDate <', 'endDate <'],
    ['endDate < 2026-01-31T10:00', 'endDate < 2026-01-31T10']
  ])('warns that %s compares no dates', (line, propertyName) => {
    expect(validatePropertyRules(line)).toEqual([
      {
        lineNumber: 1,
        message: `This line compares no dates: it looks for a property named \`${propertyName}\`. A date comparison is \`property < today\` or \`property < 2026-01-31\`, with \`<\`, \`<=\`, \`>\` or \`>=\`, and takes no time of day.`,
        severity: PatternFindingSeverity.Warning
      }
    ]);
  });

  it('warns that a comparison after a colon is taken as text', () => {
    expect(validatePropertyRules('endDate: < today')).toEqual([
      {
        lineNumber: 1,
        message: 'This line looks for the text `< today`. To compare dates, leave out the `:`, as in `property < today` or `property < 2026-01-31`.',
        severity: PatternFindingSeverity.Warning
      }
    ]);
  });
});
