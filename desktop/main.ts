import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, shell, Tray, type MenuItemConstructorOptions } from 'electron';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createApp } from '../server/app.ts';
import { defaultDataDir } from '../server/db.ts';
import { SITE } from '../shared/site.ts';
import { offerMove, startUpdates } from './update.ts';

const PORT = Number(process.env.PORT ?? 4280);
const LOCAL = `http://localhost:${PORT}`;
const settingsFile = join(dirname(defaultDataDir()), 'desktop.json');
interface Saved { server?: string; bounds?: { x?: number; y?: number; width: number; height: number }; login?: boolean }
const saved: Saved = existsSync(settingsFile) ? JSON.parse(readFileSync(settingsFile, 'utf8')) : {};
const save = (p: Partial<Saved>) => {
  Object.assign(saved, p);
  mkdirSync(dirname(settingsFile), { recursive: true });
  writeFileSync(settingsFile, JSON.stringify(saved, null, 2));
};

let window: BrowserWindow | null = null;
let tray: Tray | null = null;
let local: ReturnType<typeof createApp> | null = null;
let quitting = false;
let updates: ReturnType<typeof startUpdates>;

const isOurs = async (url: string) => {
  try {
    const r = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(6000) });
    return (await r.json()).app === 'evolve-calendars';
  } catch {
    return false;
  }
};
async function address(): Promise<string> {
  const server = saved.server ?? (existsSync(join(defaultDataDir(), 'calendar.db')) ? '' : SITE);
  if (server) return server;
  if (local || (await isOurs(LOCAL))) return LOCAL;
  local = createApp({ dir: defaultDataDir(), url: LOCAL, clientDir: join(__dirname, '..', 'client'), hosted: false });
  await local.listen(PORT, '127.0.0.1');
  return LOCAL;
}

const asset = (name: string) => join(__dirname, '..', 'client', name);
async function show() {
  if (window) {
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    return;
  }
  let url: string;
  try {
    url = await address();
  } catch (e) {
    dialog.showErrorBox('The calendar could not start', `Another program may be using port ${PORT}.\n\n${(e as Error).message}`);
    app.quit();
    return;
  }
  const w = (window = new BrowserWindow({ width: 1320, height: 900, ...saved.bounds, minWidth: 420, minHeight: 520, title: 'Evolve Calendars', icon: asset('icon-512.png'), backgroundColor: '#ffffff', show: false, webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false } }));
  const origin = new URL(url).origin;
  w.webContents.setWindowOpenHandler(({ url: u }) => {
    if (/^(https?|mailto|tel):/i.test(u)) void shell.openExternal(u);
    return { action: 'deny' };
  });
  w.webContents.on('will-navigate', (e, u) => {
    if (new URL(u).origin !== origin) {
      e.preventDefault();
      if (/^https?:/i.test(u)) void shell.openExternal(u);
    }
  });
  w.webContents.session.setPermissionRequestHandler((_c, p, done) => done(p === 'notifications' || p === 'clipboard-sanitized-write'));
  w.once('ready-to-show', () => w.show());
  w.on('close', (e) => {
    save({ bounds: w.getNormalBounds() });
    if (quitting) return;
    e.preventDefault();
    w.hide();
  });
  w.on('closed', () => (window = null));
  w.webContents.on('did-fail-load', async (_e, code, _d, _u, main) => {
    if (!main || code === -3) return;
    w.show();
    const { response } = await dialog.showMessageBox(w, { type: 'warning', message: 'The calendar cannot be reached', detail: `${url}\n\nCheck your internet connection.`, buttons: ['Try again', 'Use another address', 'Quit'], cancelId: 2 });
    if (response === 0) void w.loadURL(url).catch(() => {});
    else if (response === 1) connect();
    else app.quit();
  });
  await w.loadURL(url).catch(() => {});
}

function connect() {
  const c = new BrowserWindow({ width: 460, height: 260, parent: window ?? undefined, modal: false, resizable: false, minimizable: false, title: 'Calendar address', webPreferences: { preload: join(__dirname, 'connect-preload.cjs'), sandbox: true, contextIsolation: true } });
  c.setMenuBarVisibility(false);
  void c.loadFile(join(__dirname, 'connect.html'), { query: { now: saved.server ?? '' } });
}
ipcMain.handle('connect', async (event, raw: unknown) => {
  const from = BrowserWindow.fromWebContents(event.sender);
  if (!event.senderFrame?.url.startsWith('file:')) return 'Not allowed.';
  let server = '';
  const typed = String(raw ?? '').trim();
  if (typed) {
    try {
      const u = new URL(/^https?:\/\//i.test(typed) ? typed : `https://${typed}`);
      if (u.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(u.hostname)) return 'Use an address that starts with https.';
      server = u.origin;
    } catch {
      return 'That address does not look right.';
    }
    if (!(await isOurs(server))) return 'No calendar was found at that address.';
  }
  save({ server });
  if (server && local) {
    local.close();
    local = null;
  }
  from?.close();
  window?.destroy();
  window = null;
  await show();
  return '';
});

function menus() {
  const mac = process.platform === 'darwin';
  const login = () => app.getLoginItemSettings().openAtLogin;
  const common: MenuItemConstructorOptions[] = [
    { label: 'Calendar address…', click: connect },
    { label: 'Open in web browser', click: async () => void shell.openExternal(await address()) },
    { label: 'Check for updates…', click: () => void updates.checkNow() },
    { label: 'Start when I sign in', type: 'checkbox', checked: login(), click: (i) => app.setLoginItemSettings({ openAtLogin: i.checked, args: ['--hidden'] }) },
  ];
  const template: MenuItemConstructorOptions[] = [
    ...(mac ? [{ label: 'Evolve Calendars', submenu: [{ role: 'about' }, { type: 'separator' }, ...common, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { type: 'separator' }, { role: 'quit' }] } as MenuItemConstructorOptions] : [{ label: 'File', submenu: [...common, { type: 'separator' }, { role: 'quit' }] } as MenuItemConstructorOptions]),
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'reload' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  if (!mac) {
    tray = new Tray(nativeImage.createFromPath(asset('icon-192.png')).resize({ width: 16, height: 16 }));
    tray.setToolTip('Evolve Calendars');
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open calendar', click: () => void show() }, ...common, { type: 'separator' }, { label: 'Quit', click: () => app.quit() }]));
    tray.on('click', () => void show());
  }
}

app.setName('Evolve Calendars');
app.setAppUserModelId('com.evolvecalendars.app');
if (process.env.EVOLVE_DATA_DIR) app.setPath('userData', join(process.env.EVOLVE_DATA_DIR, 'electron'));
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => void show());
  app.on('activate', () => void show());
  app.on('window-all-closed', () => {});
  app.on('before-quit', () => (quitting = true));
  app.on('will-quit', () => local?.close());
  void app.whenReady().then(async () => {
    updates = startUpdates(() => window);
    menus();
    if (updates.startHidden || process.argv.includes('--hidden') || app.getLoginItemSettings().wasOpenedAtLogin) await address().catch(() => show());
    else {
      await offerMove();
      await show();
    }
  });
}
