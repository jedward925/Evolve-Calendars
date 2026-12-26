import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const kind = process.argv[2] ?? 'iPhone';
const url = 'http://localhost:4391';
const dir = mkdtempSync(join(tmpdir(), 'evolve-phone-'));
const results = join('release', `${kind}.xcresult`);
const server = spawn(process.execPath, ['dist/server/main.mjs'], { env: { ...process.env, PORT: '4391', PUBLIC_URL: url, SETUP_CODE: 'code', EVOLVE_DATA_DIR: dir }, stdio: 'inherit' });
let status = 1;
let fresh;
try {
  for (let i = 0; !(await fetch(`${url}/api/health`).then((r) => r.ok, () => false)); i++) {
    if (i > 100) throw new Error('The server did not start.');
    await new Promise((r) => setTimeout(r, 100));
  }
  const call = async (method, path, body, cookie = '') => {
    const r = await fetch(`${url}/api${path}`, { method, headers: { 'x-evolve': '1', 'content-type': 'application/json', cookie }, body: body && JSON.stringify(body) });
    if (!r.ok) throw new Error(`${path} ${r.status} ${await r.text()}`);
    return r;
  };
  const cookie = (await call('POST', '/signup', { name: 'Test Person', email: 'test@example.com', password: 'password1', tz: 'UTC', code: 'code' })).headers.get('set-cookie').split(';')[0];
  const cal = (await (await call('GET', '/state', undefined, cookie)).json()).calendars[0];
  const month = new Date().toISOString().slice(0, 8);
  const day = [14, 15].find((d) => new Date(`${month}${d}`).getUTCDay() !== 6);
  await call('POST', '/events', { calendarId: cal.id, categoryId: cal.categories[4].id, title: 'Dentist', start: `${month}${day}T10:00`, end: `${month}${day}T11:00`, allDay: false, tz: 'UTC', reminders: [] }, cookie);
  const next = new Date(`${month}${day + 1}`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

  const { devices } = JSON.parse(execFileSync('xcrun', ['simctl', 'list', 'devices', 'available', '-j']).toString());
  const version = (k) => Number(k.match(/iOS-(\d+)-(\d+)/)?.slice(1).map((n) => n.padStart(3, '0')).join('') ?? 0);
  const newest = Object.keys(devices).filter((k) => version(k) && devices[k].some((d) => d.name.startsWith(kind))).sort((a, b) => version(b) - version(a))[0];
  const device = devices[newest].find((d) => d.name.startsWith(kind));
  console.log(`Testing on ${device.name}, ${newest.split('.').at(-1)}`);
  spawnSync('defaults', ['write', 'com.apple.iphonesimulator', 'ConnectHardwareKeyboard', '-bool', 'false']);
  mkdirSync('release', { recursive: true });
  const pictures = join('release', `${kind} pictures`);
  for (const old of [results, pictures]) rmSync(old, { recursive: true, force: true });
  fresh = execFileSync('xcrun', ['simctl', 'create', `Evolve test ${kind}`, device.deviceTypeIdentifier, newest]).toString().trim();
  spawnSync('xcrun', ['simctl', 'bootstatus', fresh, '-b'], { stdio: 'ignore' });
  const alertsReady = () => spawnSync('xcrun', ['simctl', 'spawn', fresh, 'log', 'show', '--last', '10m', '--style', 'compact', '--predicate', 'process == "SpringBoard" AND eventMessage BEGINSWITH "notificationSourcesDidInstall"']).stdout.includes('SpringBoard[');
  for (let i = 0; i < 24 && !alertsReady(); i++) await new Promise((r) => setTimeout(r, 10000));
  status = spawnSync('xcodebuild', ['test', '-quiet', '-project', 'ios/EvolveCalendars.xcodeproj', '-scheme', 'EvolveCalendars', '-destination', `id=${fresh}`, '-derivedDataPath', 'release/ios', '-resultBundlePath', results], { stdio: 'inherit', env: { ...process.env, TEST_RUNNER_EVOLVE_URL: url, TEST_RUNNER_EVOLVE_NEXT_DAY: next } }).status ?? 1;
  if (status) spawnSync('xcrun', ['xcresulttool', 'get', 'test-results', 'summary', '--path', results], { stdio: 'inherit' });
  spawnSync('xcrun', ['xcresulttool', 'export', 'attachments', '--path', results, '--output-path', pictures], { stdio: 'inherit' });
} finally {
  if (fresh) for (const step of ['shutdown', 'delete']) spawnSync('xcrun', ['simctl', step, fresh], { stdio: 'ignore' });
  server.kill();
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
process.exit(status);
