import { test } from 'node:test';
import assert from 'node:assert/strict';
import rrule from 'rrule';
import { occurrenceDays, firstMatch, moveRepeat, describeRepeat, type Repeat } from '../shared/repeat.ts';

const { RRule } = rrule as any;
const never = { type: 'never' } as const;
const iso = (d: Date) => d.toISOString().slice(0, 10);

test('matches the standard calendar library across many rules and distant ranges', () => {
  const starts = ['2024-01-01', '2024-02-15', '2025-06-10', '2023-12-31'];
  const cases: [Repeat, any][] = [
    [{ freq: 'day', interval: 1, end: never }, { freq: RRule.DAILY }],
    [{ freq: 'day', interval: 3, end: never }, { freq: RRule.DAILY, interval: 3 }],
    [{ freq: 'week', interval: 2, weekdays: [1, 3, 5], end: never }, { freq: RRule.WEEKLY, interval: 2, byweekday: [RRule.MO, RRule.WE, RRule.FR], wkst: RRule.SU }],
    [{ freq: 'month', interval: 1, mode: 'nth', nth: [2], nthDay: 2, end: never }, { freq: RRule.MONTHLY, byweekday: [RRule.TU.nth(2)] }],
    [{ freq: 'month', interval: 2, mode: 'nth', nth: [-1], nthDay: 5, end: never }, { freq: RRule.MONTHLY, interval: 2, byweekday: [RRule.FR.nth(-1)] }],
    [{ freq: 'month', interval: 1, mode: 'nth', nth: [1, 3], nthDay: 4, end: never }, { freq: RRule.MONTHLY, byweekday: [RRule.TH.nth(1), RRule.TH.nth(3)] }],
    [{ freq: 'month', interval: 1, mode: 'date', monthDays: [1, 15], end: never }, { freq: RRule.MONTHLY, bymonthday: [1, 15] }],
    [{ freq: 'year', interval: 1, mode: 'nth', nth: [4], nthDay: 4, months: [11], end: never }, { freq: RRule.YEARLY, bymonth: 11, byweekday: [RRule.TH.nth(4)] }],
    [{ freq: 'year', interval: 1, mode: 'date', monthDays: [4], months: [3, 7], end: never }, { freq: RRule.YEARLY, bymonth: [3, 7], bymonthday: 4 }],
    [{ freq: 'week', interval: 1, weekdays: [2, 4], end: { type: 'count', count: 9 } }, { freq: RRule.WEEKLY, byweekday: [RRule.TU, RRule.TH], count: 9 }],
    [{ freq: 'month', interval: 3, mode: 'date', monthDays: [10], end: { type: 'until', until: '2026-05-01' } }, { freq: RRule.MONTHLY, interval: 3, bymonthday: 10, until: new Date('2026-05-01T00:00:00Z') }],
  ];
  const ranges = [['2023-12-01', '2024-06-30'], ['2026-02-01', '2026-04-15'], ['2031-01-01', '2033-12-31']] as const;
  for (const start of starts)
    for (const [mine, theirs] of cases)
      for (const [a, b] of ranges) {
        const expected = new RRule({ dtstart: new Date(start + 'T00:00:00Z'), ...theirs }).between(new Date(a + 'T00:00:00Z'), new Date(b + 'T00:00:00Z'), true).map(iso);
        assert.deepEqual(occurrenceDays(start, mine, a, b), expected, `${start} ${JSON.stringify(mine)} ${a}`);
      }
});

test('a leap day birthday shows every year and the 31st lands on the last day', () => {
  const r: Repeat = { freq: 'year', interval: 1, mode: 'date', monthDays: [29], months: [2], end: never };
  assert.deepEqual(occurrenceDays('2024-02-29', r, '2024-01-01', '2028-12-31'), ['2024-02-29', '2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29']);
  const m: Repeat = { freq: 'month', interval: 1, mode: 'date', monthDays: [31], end: never };
  assert.deepEqual(occurrenceDays('2026-01-31', m, '2026-01-01', '2026-04-30'), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
});

test('chosen dates, first match, moving and wording', () => {
  assert.deepEqual(occurrenceDays('2026-01-05', { freq: 'dates', interval: 1, dates: ['2026-03-09', '2026-02-01'], end: never }, '2026-01-01', '2026-12-31'), ['2026-01-05', '2026-02-01', '2026-03-09']);
  assert.equal(firstMatch('2026-01-06', { freq: 'week', interval: 1, weekdays: [1], end: never }), '2026-01-12');
  assert.deepEqual(moveRepeat({ freq: 'week', interval: 1, weekdays: [1, 3], end: never }, '2026-01-07', '2026-01-08').weekdays, [1, 4]);
  assert.equal(describeRepeat({ freq: 'month', interval: 1, mode: 'nth', nth: [2], nthDay: 2, end: never }, '2026-01-13'), 'Every month on the second Tuesday');
  assert.equal(describeRepeat({ freq: 'year', interval: 1, mode: 'date', monthDays: [3], months: [5], end: never }, '2026-05-03'), 'Every year on May 3');
});
