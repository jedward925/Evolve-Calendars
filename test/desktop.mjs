import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { _electron as electron } from 'playwright-core';

const [mode, exe, feed, version] = process.argv.slice(2);
const mac = process.platform === 'darwin';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const keepLocal = (dir) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'desktop.json'), '{"server":""}');
};
const until = async (what, seconds, fn) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(1000)) {
    const v = await fn().catch(() => null);
    if (v) return v;
  }
  throw new Error(`Timed out: ${what}`);
};

async function smoke() {
  const dir = mkdtempSync(join(tmpdir(), 'evolve-app-'));
  keepLocal(dir);
  const open = async () => {
    const app = await electron.launch({ executablePath: exe, env: { ...process.env, EVOLVE_DATA_DIR: join(dir, 'data'), PORT: '4391' }, timeout: 120000 });
    const page = await app.firstWindow();
    page.setDefaultTimeout(90000);
    return { app, page };
  };
  let { app, page } = await open();
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.fill('#name', 'Test Person');
  await page.fill('#email', 'test@example.com');
  await page.fill('#password', 'password1');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForSelector('.month');
  await page.keyboard.press('n');
  await page.fill('#title', 'First event');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: /First event/ }).waitFor();
  await app.close();
  ({ app, page } = await open());
  await page.getByRole('button', { name: /First event/ }).waitFor();
  console.log('App opens, saves and reopens:', await app.evaluate(({ app }) => app.getVersion()));
  await app.close();
  await wait(1000);
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}

async function update() {
  const api = 'http://127.0.0.1:4280/api';
  const call = async (method, path, body, cookie = '') => {
    const r = await fetch(api + path, { method, headers: { 'x-evolve': '1', 'content-type': 'application/json', cookie }, body: body && JSON.stringify(body) });
    if (!r.ok) throw new Error(`${path} ${r.status}`);
    return r;
  };
  const installed = () => (mac ? execFileSync('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', resolve(exe, '../../Info.plist')]) : execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Item '${exe}').VersionInfo.ProductVersion`])).toString().trim();
  const before = installed();
  assert.notEqual(before, version);
  const server = createServer((req, res) => {
    const file = join(feed, basename(req.url));
    if (!existsSync(file)) return void res.writeHead(404).end();
    console.log('Asked for', basename(file));
    createReadStream(file).pipe(res);
  }).listen(4392, '127.0.0.1');
  keepLocal(join(mac ? join(homedir(), 'Library', 'Application Support') : process.env.APPDATA, 'Evolve Calendars'));
  spawn(exe, ['--hidden'], { env: { ...process.env, EVOLVE_UPDATE_URL: 'http://127.0.0.1:4392' }, detached: true, stdio: 'ignore' }).unref();
  await until('the old version to start', 90, () => call('GET', '/health'));
  const person = { name: 'Test Person', email: 'update@example.com', password: 'password1', tz: 'America/New_York' };
  const cookie = (await call('POST', '/signup', person)).headers.get('set-cookie').split(';')[0];
  const cal = (await (await call('GET', '/state', undefined, cookie)).json()).calendars[0].id;
  await call('POST', '/events', { calendarId: cal, title: 'Kept', start: '2027-01-04', end: '2027-01-04', allDay: true, tz: person.tz }, cookie);
  await until('the new version to be installed', 420, async () => installed().startsWith(version));
  await until('the new version to start', 120, () => call('GET', '/health'));
  await wait(5000);
  const events = await (await call('GET', '/events?from=2027-01-01&to=2027-01-31', undefined, cookie)).json();
  assert.equal(events[0]?.title, 'Kept');
  console.log(`Updated ${before} to ${installed()}, and the event is still there.`);
  server.closeAllConnections();
  server.close();
  if (mac) execFileSync('pkill', ['-f', exe]);
  else execFileSync('taskkill', ['/F', '/T', '/IM', basename(exe)]);
}

await { smoke, update }[mode]();
