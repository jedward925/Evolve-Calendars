import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { _electron as electron } from 'playwright-core';

const [mode, exe, feed, version] = process.argv.slice(2);
const mac = process.platform === 'darwin';
const quiet = mac ? ['--hidden'] : [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const useServer = (dir, server) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'desktop.json'), JSON.stringify({ server }));
};
const until = async (what, seconds, fn) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(1000)) {
    const v = await fn().catch(() => null);
    if (v) return v;
  }
  throw new Error(`Timed out: ${what}`);
};

const open = async (dir) => {
  const app = await electron.launch({ ...(exe === '.' ? { args: ['.', ...quiet] } : { executablePath: exe, args: quiet }), env: { ...process.env, EVOLVE_DATA_DIR: join(dir, 'data'), PORT: '4391' }, timeout: 120000 });
  const page = await app.firstWindow();
  page.setDefaultTimeout(90000);
  return { app, page };
};
const caller = (api) => async (method, path, body, cookie = '') => {
  const r = await fetch(api + path, { method, headers: { 'x-evolve': '1', 'content-type': 'application/json', cookie }, body: body && JSON.stringify(body) });
  if (!r.ok) throw new Error(`${path} ${r.status}`);
  return r;
};

async function offline() {
  const dir = mkdtempSync(join(tmpdir(), 'evolve-offline-'));
  const address = 'http://localhost:4393';
  const call = caller(`${address}/api`);
  let site;
  const up = async () => {
    site = spawn(process.execPath, ['dist/server/main.mjs'], { env: { ...process.env, PORT: '4393', PUBLIC_URL: address, SETUP_CODE: 'code words', EVOLVE_DATA_DIR: join(dir, 'site') }, stdio: 'inherit' });
    await until('the site', 30, () => call('GET', '/health'));
  };
  const down = () => new Promise((ok) => site.once('exit', ok) && site.kill());
  await up();
  const person = { name: 'Test Person', email: 'test@example.com', password: 'password1', tz: Intl.DateTimeFormat().resolvedOptions().timeZone };
  const cookie = (await call('POST', '/signup', { ...person, code: 'code words' })).headers.get('set-cookie').split(';')[0];
  const calendarId = (await (await call('GET', '/state', undefined, cookie)).json()).calendars[0].id;
  const day = new Date().toLocaleDateString('en-CA');
  const titles = async () => (await (await call('GET', `/events?from=${day}&to=${day}`, undefined, cookie)).json()).map((e) => e.title).sort().join();
  await call('POST', '/events', { calendarId, title: 'From the web', start: day, end: day, allDay: true, tz: person.tz }, cookie);
  useServer(dir, address);
  let { app, page } = await open(dir);
  await page.fill('#email', person.email);
  await page.fill('#password', person.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('button', { name: /From the web/ }).waitFor();
  await down();
  await page.getByText('The calendar site cannot be reached').waitFor();
  await page.keyboard.press('n');
  await page.fill('#title', 'Added offline');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: /Added offline/ }).waitFor();
  await app.close();
  ({ app, page } = await open(dir));
  await page.getByRole('button', { name: /Added offline/ }).waitFor();
  await page.getByRole('button', { name: /From the web/ }).waitFor();
  await page.getByText('your change syncs when it is back').waitFor();
  await up();
  await page.getByText('The calendar site cannot be reached').waitFor({ state: 'detached' });
  await until('the change to reach the site', 30, async () => (await titles()) === 'Added offline,From the web');
  await call('POST', '/events', { calendarId, title: 'After it came back', start: day, end: day, allDay: true, tz: person.tz }, cookie);
  await page.getByRole('button', { name: /After it came back/ }).waitFor();
  console.log('App works with the site down, reopens, and syncs both ways when it returns.');
  await app.close();
  await down();
  await wait(1000);
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}

async function smoke() {
  const dir = mkdtempSync(join(tmpdir(), 'evolve-app-'));
  useServer(dir, '');
  let { app, page } = await open(dir);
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
  ({ app, page } = await open(dir));
  await page.getByRole('button', { name: /First event/ }).waitFor();
  console.log('App opens, saves and reopens:', await app.evaluate(({ app }) => app.getVersion()));
  await app.close();
  await wait(1000);
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}

async function update() {
  const call = caller(`http://127.0.0.1:${process.env.PORT ?? 4280}/api`);
  const installed = () => (mac ? execFileSync('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', resolve(exe, '../../Info.plist')]) : execFileSync('powershell', ['-NoProfile', '-Command', `(Get-Item '${exe}').VersionInfo.ProductVersion`])).toString().trim();
  const before = installed();
  assert.notEqual(before, version);
  const server = createServer((req, res) => {
    const file = join(feed, basename(req.url));
    if (!existsSync(file)) return void res.writeHead(404).end();
    console.log('Asked for', basename(file));
    createReadStream(file).pipe(res);
  }).listen(4392, '127.0.0.1');
  const own = process.env.EVOLVE_DATA_DIR;
  if (mac && !own) throw new Error('Set EVOLVE_DATA_DIR, so that the calendar on this Mac is left alone.');
  useServer(own ? dirname(own) : join(process.env.APPDATA, 'Evolve Calendars'), '');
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

await { smoke, offline, update }[mode]();
