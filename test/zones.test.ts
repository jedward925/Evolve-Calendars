import { test } from 'node:test';
import assert from 'node:assert/strict';
import { instant } from '../server/events.ts';
import { convert, findPlaces, instantOf, namedPlace, offsetAt, zoneName, zoneShort } from '../shared/zones.ts';
import { parseTimeZone } from '../client/src/util.ts';

const ny = 'America/New_York';
const la = 'America/Los_Angeles';

test('a time in one zone is shown in another', () => {
  assert.equal(convert('2027-01-04T18:00', ny, la), '2027-01-04T15:00');
  assert.equal(convert('2027-01-04T18:00', ny, 'Asia/Tokyo'), '2027-01-05T08:00');
  assert.equal(convert('2027-07-05T18:00', ny, 'America/Phoenix'), '2027-07-05T15:00');
  assert.equal(convert('2027-01-04T18:00', ny, 'Asia/Kolkata'), '2027-01-05T04:30');
  assert.equal(convert('2027-03-20T18:00', ny, 'Europe/London'), '2027-03-20T22:00');
  assert.equal(offsetAt(Date.parse('2027-01-04T00:00Z'), 'Asia/Kathmandu'), 345);
});

test('the event window works out the same moment as the calendar', () => {
  for (const tz of [ny, la, 'Europe/London', 'Australia/Sydney', 'Australia/Lord_Howe', 'America/St_Johns', 'Asia/Kolkata'])
    for (let ms = Date.UTC(2027, 0, 1); ms < Date.UTC(2028, 0, 1); ms += 30 * 60000) {
      const wall = new Date(ms).toISOString().slice(0, 16);
      assert.equal(instantOf(wall, tz), instant(wall, tz).toMillis(), `${wall} ${tz}`);
    }
});

test('places are found by city, state, country, nickname and time zone', () => {
  const tz = (q: string) => findPlaces(q)[0]?.tz;
  assert.deepEqual(['EST', 'pst', 'NY', 'la', 'Boston', 'san fran', 'Tokyo', 'france', 'Ushuaia', 'GMT'].map(tz), [ny, la, ny, la, ny, la, 'Asia/Tokyo', 'Europe/Paris', 'America/Argentina/Ushuaia', 'UTC']);
  assert.ok(findPlaces('portland').length >= 2);
  assert.deepEqual(findPlaces('zzzz'), []);
  assert.equal(namedPlace('nowhere'), null);
  const odd = findPlaces('a', 1000).concat(findPlaces('s', 1000)).filter((p) => !Number.isFinite(offsetAt(0, p.tz)));
  assert.deepEqual(odd, []);
  assert.equal(zoneShort('2027-01-04T18:00', ny), 'EST');
  assert.equal(zoneShort('2027-07-04T18:00', ny), 'EDT');
  assert.equal(zoneName('2027-01-04T18:00', ny), 'Eastern Time (EST)');
});

test('a time zone can be typed after the time', () => {
  for (const s of ['6pm EST', '6 pm est', '6:00pm ET', '18:00 New York', '6p.m. Eastern time', '6PM nyc']) assert.deepEqual(parseTimeZone(s), { time: '18:00', tz: ny }, s);
  assert.deepEqual(parseTimeZone('6 PST'), { time: '06:00', tz: la });
  for (const s of ['6pm', '6pm nowhere', 'EST', '']) assert.equal(parseTimeZone(s), null, s);
});
