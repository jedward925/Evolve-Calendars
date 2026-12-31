import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { State } from '../client/src/api.ts';
import { dayPart, lookup } from '../client/src/util.ts';

const calendar = (id: number, shown: boolean) => ({ id, name: 'C', role: 'owner', shown, mark: '', members: [], invites: [], categories: [1, 2].map((n) => ({ id: id * 10 + n, name: `K${n}`, color: '#ffffff', style: {} })) });
const order = (both: boolean) => {
  const look = lookup({ calendars: [calendar(1, true), calendar(2, both)] } as unknown as State);
  return [[11, false], [12, false], [null, true], [12, true], [11, true]]
    .map(([categoryId, allDay]) => ({ calendarId: 1, categoryId: categoryId as number | null, allDay: allDay as boolean }))
    .sort((a, b) => look(a).tier - look(b).tier)
    .map((o) => `${o.allDay ? 'all day' : 'timed'} ${o.categoryId}`);
};

test('all-day events come before timed ones, whatever their color', () => {
  assert.deepEqual(order(false), ['all day 11', 'all day 12', 'all day null', 'timed 11', 'timed 12']);
  assert.deepEqual(order(true).map((x) => x.startsWith('all day')), [true, true, true, false, false]);
});

test('a day splits into 6am to noon, after noon to 5pm, and after 5pm to before 6am', () => {
  const parts = ['06:00', '12:00', '12:01', '17:00', '17:01', '23:59', '00:00', '05:59'].map((t) => dayPart(`2027-01-04T${t}`));
  assert.deepEqual(parts, [0, 0, 1, 1, 2, 2, 2, 2]);
});
