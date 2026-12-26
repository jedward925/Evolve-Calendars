import { app, dialog, net, shell, type BrowserWindow } from 'electron';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { accessSync, constants, createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { newer, readFeed, type FeedFile } from '../shared/feed.ts';

const run = promisify(execFile);
const PAGE = 'https://github.com/jedward925/Evolve-Calendars/releases/latest';
const FEED = process.env.EVOLVE_UPDATE_URL ?? `${PAGE}/download`;
const HOURS = 3600000;
const mac = process.platform === 'darwin';
const bundle = resolve(process.execPath, '../../..');

const SWAP = `
n=0
while kill -0 "$1" 2>/dev/null; do sleep 0.2; n=$((n+1)); [ $n -gt 300 ] && exit 1; done
rm -rf "$4"
if mv "$2" "$4"; then
  mv "$3" "$2" || { rm -rf "$2"; mv "$4" "$2"; }
fi
if [ "$5" = hidden ]; then open -g "$2"; else open "$2"; fi
`;

const sha256 = async (file: string) => {
  const h = createHash('sha256');
  await pipeline(createReadStream(file), h);
  return h.digest('hex');
};

function canReplace(): boolean {
  if (!mac) return true;
  try {
    accessSync(dirname(bundle), constants.W_OK);
    accessSync(bundle, constants.W_OK);
    return !bundle.includes('/AppTranslocation/');
  } catch {
    return false;
  }
}

export async function offerMove() {
  if (!mac || !app.isPackaged || !/^\/Volumes\/|\/AppTranslocation\//.test(bundle)) return;
  const { response } = await dialog.showMessageBox({ message: 'Move Evolve Calendars to your Applications folder?', detail: 'It can only update itself from there.', buttons: ['Move', 'Not now'], cancelId: 1 });
  if (response === 0) app.moveToApplicationsFolder();
}

export function startUpdates(current: () => BrowserWindow | null) {
  const dir = join(app.getPath('userData'), 'updates');
  const marker = join(dir, 'installing.json');
  let last: { version: string; hidden: boolean } | null = null;
  try {
    last = JSON.parse(readFileSync(marker, 'utf8'));
  } catch {}
  try {
    rmSync(last?.version === app.getVersion() ? dir : marker, { recursive: true, force: true });
  } catch {}
  let ready: { version: string; install: (hidden: boolean) => void } | null = null;
  let stuck = last && newer(last.version, app.getVersion()) ? last.version : null;
  let told: string | null = null;
  let asked: string | null = null;
  let working: Promise<string | null> | null = null;
  let installing = false;

  const prepare = async (version: string, f: FeedFile) => {
    mkdirSync(dir, { recursive: true });
    const file = join(dir, f.name);
    if (!existsSync(file) || (await sha256(file)) !== f.sha256) {
      const res = await net.fetch(`${FEED}/${f.name}`, { cache: 'no-store' });
      if (!res.ok || !res.body) throw new Error(`Download failed (${res.status}).`);
      await pipeline(Readable.fromWeb(res.body as any), createWriteStream(`${file}.part`));
      if ((await sha256(`${file}.part`)) !== f.sha256) {
        rmSync(`${file}.part`, { force: true });
        throw new Error('The download was incomplete.');
      }
      renameSync(`${file}.part`, file);
    }
    const leave = (hidden: boolean, command: string, args: string[]) => {
      installing = true;
      writeFileSync(marker, JSON.stringify({ version, hidden }));
      spawn(command, args, { detached: true, stdio: 'ignore' }).on('error', (e) => console.error('Update failed:', e.message)).unref();
      app.quit();
    };
    if (!mac) return (hidden: boolean) => leave(hidden, file, ['--updated', '/S', '--force-run']);
    const fresh = join(dir, 'new');
    rmSync(fresh, { recursive: true, force: true });
    await run('/usr/bin/ditto', ['-xk', file, fresh]);
    const next = join(fresh, 'Evolve Calendars.app');
    await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', next]);
    return (hidden: boolean) => leave(hidden, '/bin/sh', ['-c', SWAP, 'sh', String(process.pid), bundle, next, join(dir, 'old.app'), hidden ? 'hidden' : 'shown']);
  };

  const look = async (): Promise<string | null> => {
    const res = await net.fetch(`${FEED}/update.json`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`The update page did not answer (${res.status}).`);
    const feed = readFeed(await res.json());
    const file = feed.files[`${process.platform}-${process.arch}`];
    if (!file || !newer(feed.version, app.getVersion())) return null;
    if (ready?.version === feed.version || stuck === feed.version) return feed.version;
    if (!canReplace()) stuck = feed.version;
    else ready = { version: feed.version, install: await prepare(feed.version, file) };
    return feed.version;
  };
  const check = () => (working ??= look().finally(() => (working = null)));

  const askManual = async (version: string) => {
    told = version;
    const { response } = await dialog.showMessageBox({ message: `Version ${version} is available`, detail: 'This copy could not update itself. Download the new version and install it over this one. Your events stay as they are.', buttons: ['Download', 'Later'], cancelId: 1 });
    if (response === 0) void shell.openExternal(PAGE);
  };
  const askRestart = async (w?: BrowserWindow) => {
    const u = ready!;
    asked = u.version;
    const text = { message: `Version ${u.version} is ready`, detail: 'The calendar closes and opens again. Your events stay as they are.', buttons: ['Restart now', 'Later'], cancelId: 1 };
    const { response } = await (w ? dialog.showMessageBox(w, text) : dialog.showMessageBox(text));
    if (response === 0 && !installing) u.install(false);
  };
  const editing = async (w: BrowserWindow | null) => !!w && !!(await w.webContents.executeJavaScript("!!document.querySelector('dialog[open]')").catch(() => false));
  const tick = async () => {
    if (installing) return;
    const w = current();
    const visible = !!w?.isVisible();
    if (ready) {
      if ((visible && asked === ready.version) || (await editing(w))) return;
      if (visible) await askRestart(w!);
      else ready.install(true);
    } else if (stuck && visible && told !== stuck && !(await editing(w))) await askManual(stuck);
  };

  if (app.isPackaged) {
    const quietly = () => void check().then(tick).catch((e) => console.error('Update check failed:', e.message));
    setTimeout(quietly, 10000);
    setInterval(quietly, 4 * HOURS);
    setInterval(() => void tick(), 30000);
  }
  return {
    startHidden: !!last?.hidden,
    checkNow: async () => {
      try {
        const found = app.isPackaged ? await check() : null;
        if (!found) await dialog.showMessageBox({ message: 'You have the latest version', detail: `Version ${app.getVersion()}` });
        else if (ready) await askRestart();
        else await askManual(found);
      } catch (e) {
        await dialog.showMessageBox({ type: 'warning', message: 'Could not check for updates', detail: (e as Error).message });
      }
    },
  };
}
