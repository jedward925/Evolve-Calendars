import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holidays } from '../shared/holidays.ts';

const on = (y: number, title: string, tz = 'America/New_York') => holidays(y, tz).filter((h) => h.title === title).map((h) => h.start.slice(5));

test('holidays fall on their published dates', () => {
  const known: [number, string, string][] = [
    [2026, 'Thanksgiving', '11-26'], [2026, 'Independence Day (observed)', '07-03'], [2027, "New Year's Day (observed)", '12-31'], [2027, 'Christmas (observed)', '12-24'],
    [2024, 'Easter', '03-31'], [2027, 'Easter', '03-28'], [2027, 'Orthodox Easter', '05-02'], [2024, 'First Sunday of Advent', '12-01'], [2028, 'First Sunday of Advent', '12-03'],
    [2026, 'Rosh Hashanah', '09-12'], [2027, 'Passover', '04-22'], [2027, 'Purim', '03-23'], [2026, 'Hanukkah', '12-05'], [2027, 'Ramadan begins', '02-08'], [2027, 'Eid al-Fitr', '03-09'],
    [2026, 'Diwali', '11-08'], [2027, 'Holi', '03-22'], [2027, 'Lunar New Year', '02-06'], [2028, 'Tax Day', '04-18'], [2027, "Mother's Day", '05-09'],
  ];
  for (const [y, title, day] of known) assert.deepEqual(on(y, title), [day], `${title} ${y}`);
  assert.deepEqual(on(2030, 'Ramadan begins'), ['01-05', '12-26']);
  assert.deepEqual(on(2027, 'First day of winter'), ['12-21']);
  assert.deepEqual(on(2027, 'First day of winter', 'Europe/London'), ['12-22']);
});

test('every holiday belongs to its year, once, and ends after it starts', () => {
  for (let y = 1990; y <= 2100; y++) {
    const list = holidays(y, 'America/New_York');
    assert.ok(list.length > 90, `${y}`);
    assert.equal(new Set(list.map((h) => h.title + h.start)).size, list.length);
    for (const h of list) assert.ok(h.start.startsWith(`${y}-`) && h.end >= h.start && h.kinds.length, `${h.title} ${y}`);
  }
});
