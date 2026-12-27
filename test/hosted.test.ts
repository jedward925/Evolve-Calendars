import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.ts';

const dirs: string[] = [];
const apps: ReturnType<typeof createApp>[] = [];
const start = async (hosted: boolean, setupCode?: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'evolve-hosted-'));
  const app = createApp({ dir, url: 'http://localhost', clientDir: '/nonexistent', hosted, setupCode });
  dirs.push(dir);
  apps.push(app);
  const base = `http://127.0.0.1:${await app.listen(0, '127.0.0.1')}/api`;
  app.reminders.stop();
  const call = async (method: string, path: string, body?: unknown, expect = 200, headers: Record<string, string> = {}) => {
    const raw = Buffer.isBuffer(body);
    const r = await fetch(base + path, { method, headers: { 'x-evolve': '1', ...(body ? { 'content-type': raw ? 'application/octet-stream' : 'application/json' } : {}), ...headers }, body: body ? (raw ? new Uint8Array(body) : JSON.stringify(body)) : undefined });
    const data = await r.json();
    assert.equal(r.status, expect, `${method} ${path}: ${JSON.stringify(data)}`);
    return { data, cookie: r.headers.get('set-cookie')?.split(';')[0] ?? '' };
  };
  return { app, dir, call };
};
const person = (name: string) => ({ name, email: `${name.toLowerCase()}@example.com`, password: 'password1', tz: 'America/New_York' });
after(() => {
  apps.forEach((a) => a.close());
  dirs.forEach((d) => rmSync(d, { recursive: true, force: true }));
});

test('a hosted site needs the setup code once, then anyone can make an account of their own', async () => {
  const closed = await start(true);
  await closed.call('POST', '/signup', { ...person('Ann'), code: '' }, 403);
  const { call } = await start(true, 'correct horse');
  assert.deepEqual((await call('GET', '/welcome')).data, { setup: true });
  await call('POST', '/signup', person('Eve'), 403);
  await call('POST', '/signup', { ...person('Eve'), code: 'wrong' }, 403);
  const ann = { cookie: (await call('POST', '/signup', { ...person('Ann'), code: 'correct horse' })).cookie };
  const cal = (await call('GET', '/state', undefined, 200, ann)).data.calendars[0].id;
  assert.equal((await call('GET', '/welcome')).data.setup, false);
  const event = { calendarId: cal, title: 'Private', start: '2027-01-04', end: '2027-01-04', allDay: true, tz: 'America/New_York' };
  const { id } = (await call('POST', '/events', event, 200, ann)).data;
  const range = '/events?from=2027-01-01&to=2027-01-31';
  const signed = await call('POST', '/signup', { ...person('Eve'), invite: 'made-up' });
  assert.equal(signed.data.joined, false);
  const eve = { cookie: signed.cookie };
  const hers = (await call('GET', '/state', undefined, 200, eve)).data;
  assert.equal(hers.user.admin, false);
  assert.deepEqual(hers.calendars.map((c: any) => [c.name, c.role]), [["Eve's calendar", 'owner']]);
  assert.deepEqual((await call('GET', range, undefined, 200, eve)).data, []);
  assert.deepEqual((await call('GET', '/search?q=private&today=2027-01-01', undefined, 200, eve)).data, []);
  assert.equal((await call('GET', '/copy', undefined, 200, eve)).data.events.length, 0);
  await call('GET', `/events/${id}`, undefined, 404, eve);
  const link = (await call('POST', `/calendars/${cal}/invites`, { email: 'ben@example.com', role: 'editor' }, 200, ann)).data.link;
  const invite = new URL(link).searchParams.get('invite');
  const made = await call('POST', '/signup', { ...person('Ben'), invite });
  assert.equal(made.data.joined, true);
  const state = (await call('GET', '/state', undefined, 200, { cookie: made.cookie })).data;
  assert.equal(state.user.admin, false);
  assert.deepEqual(state.calendars.map((c: any) => [c.role, c.shown]), [['owner', false], ['editor', true]]);
  assert.equal((await call('GET', range, undefined, 200, { cookie: made.cookie })).data.length, 1);
  assert.equal((await call('POST', '/signup', { ...person('Dan'), invite })).data.joined, false);

  await call('POST', `/calendars/${cal}/invites`, { email: 'eve@example.com', role: 'viewer' }, 200, ann);
  await call('POST', `/calendars/${cal}/invites`, { email: 'fay@example.com', role: 'viewer' }, 200, ann);
  const waiting = (await call('GET', '/state', undefined, 200, eve)).data.invitations;
  assert.deepEqual(waiting.map((i: any) => i.inviter), ['Ann']);
  const fay = { cookie: (await call('POST', '/signup', person('Fay'))).cookie };
  assert.deepEqual((await call('GET', '/state', undefined, 200, fay)).data.invitations, []);
  await call('POST', '/join', { id: waiting[0].id }, 404, fay);
  await call('POST', '/join', { id: waiting[0].id }, 200, eve);
  assert.equal((await call('GET', range, undefined, 200, eve)).data.length, 1);
});

test('a calendar moves from a computer to the web once, whole', async () => {
  const home = await start(false);
  const ann = { cookie: (await home.call('POST', '/signup', person('Ann'))).cookie };
  const cal = (await home.call('GET', '/state', undefined, 200, ann)).data.calendars[0];
  const event = { calendarId: cal.id, categoryId: cal.categories[2].id, title: 'Weekly', start: '2027-01-04T10:00', end: '2027-01-04T11:00', allDay: false, tz: 'America/New_York', repeat: { freq: 'week', every: 1, days: [1] }, reminders: [], style: {} };
  const { id } = (await home.call('POST', '/events', event, 200, ann)).data;
  await home.call('PUT', `/events/${id}`, { ...event, title: 'Moved one', start: '2027-01-12T10:00', end: '2027-01-12T11:00', scope: 'one', day: '2027-01-11' }, 200, ann);
  await home.call('POST', `/calendars/${cal.id}/invites`, { email: 'ben@example.com', role: 'viewer' }, 200, ann);
  home.app.db.raw.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  const file = readFileSync(join(home.dir, 'calendar.db'));
  const range = '/events?from=2027-01-01&to=2027-01-31';
  const before = (await home.call('GET', range, undefined, 200, ann)).data;
  assert.equal(before.length, 4);

  await home.call('POST', '/move', file, 404, { 'x-setup-code': 'x' });
  const web = await start(true, 'côde words');
  const code = { 'x-setup-code': encodeURIComponent('côde words') };
  await web.call('POST', '/move', file, 403);
  await web.call('POST', '/move', file, 403, { 'x-setup-code': '%' });
  await web.call('POST', '/move', Buffer.from('hello'), 400, code);
  await web.call('POST', '/move', Buffer.concat([file.subarray(0, 4096), Buffer.alloc(8192, 7)]), 400, code);
  assert.equal((await web.call('GET', '/welcome')).data.setup, true);
  assert.equal((await web.call('POST', '/move', file, 200, code)).data.events, 2);
  await web.call('POST', '/move', file, 400, code);
  assert.deepEqual(readdirSync(web.dir).filter((f) => f.startsWith('moving')), []);
  await web.call('GET', '/state', undefined, 401, ann);
  const there = { cookie: (await web.call('POST', '/login', { email: 'ann@example.com', password: 'password1' })).cookie };
  assert.deepEqual((await web.call('GET', range, undefined, 200, there)).data, before);
  const state = (await web.call('GET', '/state', undefined, 200, there)).data;
  assert.equal(state.user.admin, true);
  assert.equal(state.calendars[0].invites.length, 1);
  assert.notEqual(state.pushKey, (await home.call('GET', '/state', undefined, 200, ann)).data.pushKey);
});
