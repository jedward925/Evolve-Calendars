import express, { type CookieOptions, type Request, type Response, type Router } from 'express';
import { randomUUID } from 'node:crypto';
import type { Db } from './db.ts';
import type { EventRow } from './events.ts';
import type { Reminders } from './reminders.ts';
import { HttpError, sha } from './util.ts';

const RETRY = 10000;
const SILENT = 70000;
const AWAY = 'The calendar site cannot be reached right now. This needs it, so try again in a little while.';
const SCHEMA = `
PRAGMA secure_delete=ON;
CREATE TABLE IF NOT EXISTS copies(local INTEGER PRIMARY KEY, site INTEGER NOT NULL UNIQUE, stamp INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS outbox(
  id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL, method TEXT NOT NULL, path TEXT NOT NULL, body TEXT,
  event_id INTEGER, made_id INTEGER, title TEXT NOT NULL, at INTEGER NOT NULL);
`;
const TABLES = ['outbox', 'copies', 'answers', 'alerts', 'reminded', 'events', 'categories', 'invites', 'members', 'calendars', 'sessions', 'email_tokens', 'push_subs', 'mail', 'users'];
const QUEUED = [/^PUT \/shown$/, /^POST \/alerts\/seen$/, /^POST \/events$/, /^(PUT|DELETE) \/events\/\d+$/];
const HERE = [/^\/state$/, /^\/stream$/, /^\/events(\/\d+)?$/, /^\/search$/, /^\/upcoming$/];

interface Op { id: number; key: string; method: string; path: string; body: string | null; event_id: number | null; made_id: number | null; title: string; at: number }
interface Site { invites: Record<string, unknown[]>; invitations: unknown[]; mailOn: boolean; hosted: boolean; pushKey: string }
interface Copy { state: any; members: any[]; events: EventRow[]; authors: { id: number; name: string }[] }
interface Reply { status: number; data: any; cookie?: string; tag?: string | null }
class Away extends Error {}

export class Mirror {
  readonly site: string;
  private db: Db;
  private reminders: Reminders;
  private tell: (userId: number) => void;
  private online = true;
  private stopped = false;
  private working: Promise<void> | null = null;
  private again = false;
  private wake: (() => void) | null = null;
  private listening: AbortController | null = null;

  constructor(db: Db, site: string, reminders: Reminders, tell: (userId: number) => void) {
    this.db = db;
    this.site = site;
    this.reminders = reminders;
    this.tell = tell;
    db.raw.exec(SCHEMA);
    this.forgetTag();
    db.nextEventId = () => {
      const n = Math.max(db.setting<number>('lastEvent') ?? 0, db.get('SELECT max(id) AS n FROM events')!.n ?? 0) + 1;
      db.setSetting('lastEvent', n);
      return n;
    };
  }

  private get cookie() {
    return this.db.setting<string>('cookie');
  }
  private get userId() {
    return this.db.setting<number>('me');
  }
  private waiting() {
    return this.db.get('SELECT count(*) AS n FROM outbox')!.n as number;
  }
  private announce() {
    if (this.userId && !this.stopped) this.tell(this.userId);
  }
  private setOnline(v: boolean) {
    if (this.online === v) return;
    this.online = v;
    this.announce();
  }

  private async ask(method: string, path: string, body?: unknown, extra: Record<string, string> = {}, cookie = this.cookie): Promise<Reply> {
    const raw = Buffer.isBuffer(body);
    let r: globalThis.Response;
    let data: any = null;
    try {
      r = await fetch(`${this.site}/api${path}`, {
        method, redirect: 'manual', signal: AbortSignal.timeout(raw ? 120000 : 25000),
        headers: { 'x-evolve': '1', ...(cookie ? { cookie } : {}), ...(body === undefined ? {} : { 'content-type': raw ? 'application/octet-stream' : 'application/json' }), ...extra },
        body: body === undefined ? undefined : raw ? new Uint8Array(body as Buffer) : JSON.stringify(body),
      });
      if (r.status !== 304) data = await r.json();
    } catch {
      throw new Away(AWAY);
    }
    if (r.status >= 500 || (r.status !== 304 && (typeof data !== 'object' || !data || (!r.ok && typeof data.error !== 'string')))) throw new Away(AWAY);
    return { status: r.status, data, cookie: r.headers.getSetCookie().map((c) => c.split(';')[0]!).find((c) => /evolve=./.test(c)), tag: r.headers.get('etag') };
  }

  queue(req: Request, title: string, made?: number) {
    const path = req.path;
    const eventId = Number(path.match(/^\/events\/(\d+)$/)?.[1]) || null;
    const query = req.originalUrl.split('?')[1];
    if (path === '/shown') this.db.run('DELETE FROM outbox WHERE path=?', path);
    this.forgetTag();
    this.db.run('INSERT INTO outbox(key,method,path,body,event_id,made_id,title,at) VALUES(?,?,?,?,?,?,?,?)', randomUUID(), req.method, eventId ? `/events/:id${query ? `?${query}` : ''}` : path, req.method === 'DELETE' ? null : JSON.stringify(req.body), eventId, made ?? null, title, Date.now());
  }
  private forgetTag() {
    this.db.run("DELETE FROM settings WHERE key='tag'");
  }
  poke() {
    void this.sync().catch(() => {});
  }

  sync(): Promise<void> {
    if (this.working) {
      this.again = true;
      return this.working;
    }
    this.working = (async () => {
      try {
        do {
          this.again = false;
          if (this.stopped || !this.cookie) return;
          await this.send();
          await this.fetch();
        } while (this.again || this.waiting());
        this.setOnline(true);
      } catch (e) {
        if (this.stopped) return;
        if (!(e instanceof Away)) console.error('The calendar could not sync', e);
        this.setOnline(false);
        this.listening?.abort();
        throw e;
      } finally {
        this.working = null;
      }
    })();
    return this.working;
  }

  private signedOut() {
    this.db.run('DELETE FROM sessions');
    this.db.run("DELETE FROM settings WHERE key='cookie'");
    this.announce();
  }

  private async send() {
    const cookie = this.cookie;
    for (let op: Op | undefined; !this.stopped && (op = this.db.get<Op>('SELECT * FROM outbox ORDER BY id LIMIT 1')); ) {
      const copy = op.event_id ? this.db.get('SELECT site,stamp FROM copies WHERE local=?', op.event_id) : null;
      if (op.event_id && !copy) {
        this.db.run('DELETE FROM outbox WHERE id=?', op.id);
        continue;
      }
      const r = await this.ask(op.method, op.path.replace(':id', String(copy?.site)), op.body === null ? undefined : JSON.parse(op.body), {
        'x-evolve-key': op.key, 'x-evolve-age': String(Math.max(0, Date.now() - op.at)), ...(copy ? { 'x-evolve-base': String(copy.stamp) } : {}),
      });
      if (this.stopped || this.cookie !== cookie) return;
      if (r.status === 429) throw new Away(AWAY);
      if (r.status === 401) {
        this.signedOut();
        throw new Away(AWAY);
      }
      const done = op;
      const notes = this.db.setting('notes');
      this.db.tx(() => {
        this.db.run('DELETE FROM outbox WHERE id=?', done.id);
        if (r.status >= 400) {
          if (done.title && !(done.method === 'DELETE' && r.status === 404)) this.note(`Your change to “${done.title}” was not kept. ${r.data.error}`);
          return;
        }
        const stamps = r.data.stamps ?? {};
        if (done.event_id && copy && stamps[copy.site]) this.db.run('UPDATE copies SET stamp=? WHERE local=?', stamps[copy.site], done.event_id);
        if (done.made_id && r.data.id) this.db.run('INSERT OR REPLACE INTO copies(local,site,stamp) VALUES(?,?,?)', done.made_id, r.data.id, stamps[r.data.id] ?? 0);
        if (r.data.over) this.note(`“${done.title}” was also changed somewhere else. The change you made here was newer, so it was kept.`);
      });
      if (JSON.stringify(this.db.setting('notes')) !== JSON.stringify(notes)) this.announce();
    }
  }
  private note(text: string) {
    this.db.setSetting('notes', [...(this.db.setting<{ id: string; text: string }[]>('notes') ?? []), { id: randomUUID(), text }].slice(-20));
  }

  private async fetch() {
    const cookie = this.cookie;
    const tag = this.db.setting<string>('tag');
    const r = await this.ask('GET', '/copy', undefined, tag ? { 'if-none-match': tag } : {}, cookie);
    if (this.stopped || this.cookie !== cookie || r.status === 304) return;
    if (r.status === 401) {
      this.signedOut();
      throw new Away(AWAY);
    }
    if (r.status !== 200 || !Array.isArray(r.data.events)) throw new Away(AWAY);
    if (this.waiting()) return;
    this.apply(r.data, r.tag ?? '');
    this.announce();
  }

  private apply(c: Copy, tag: string) {
    const { db } = this;
    const u = c.state.user;
    const first = !this.userId;
    const list = (ids: number[]) => ids.map(Number).join(',') || '0';
    db.tx(() => {
      db.raw.exec('PRAGMA defer_foreign_keys=ON');
      const people = new Map<number, { id: number; name: string; email: string }>();
      for (const a of c.authors) people.set(a.id, { ...a, email: `left-${a.id}` });
      for (const cal of c.state.calendars) for (const m of cal.members) people.set(m.id, m);
      people.set(u.id, u);
      db.run(`DELETE FROM users WHERE id NOT IN (${list([...people.keys()])})`);
      for (const p of people.values()) {
        const self = p.id === u.id;
        db.run(
          `INSERT INTO users(id,email,name,pass,tz,prefs,is_admin,verified,created_at) VALUES(?,?,?,'',?,?,?,?,0)
           ON CONFLICT(id) DO UPDATE SET email=excluded.email,name=excluded.name,tz=excluded.tz,prefs=excluded.prefs,is_admin=excluded.is_admin,verified=excluded.verified`,
          p.id, p.email, p.name, self ? u.tz : 'UTC', self ? JSON.stringify(u.prefs) : '{}', self && u.admin ? 1 : 0, self && u.verified ? 1 : 0,
        );
      }
      const cals = c.state.calendars as any[];
      db.run(`DELETE FROM calendars WHERE id NOT IN (${list(cals.map((x) => x.id))})`);
      db.run(`DELETE FROM categories WHERE id NOT IN (${list(cals.flatMap((x) => x.categories.map((k: any) => k.id)))})`);
      for (const x of cals) {
        db.run('INSERT INTO calendars(id,name,created_at) VALUES(?,?,0) ON CONFLICT(id) DO UPDATE SET name=excluded.name', x.id, x.name);
        x.categories.forEach((k: any, i: number) => db.run('INSERT INTO categories(id,calendar_id,name,color,style,position) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,color=excluded.color,style=excluded.style,position=excluded.position', k.id, x.id, k.name, k.color, JSON.stringify(k.style), i));
      }
      db.run('DELETE FROM members');
      for (const m of c.members) db.run('INSERT INTO members(calendar_id,user_id,role,shown,joined_at) VALUES(?,?,?,?,?)', m.calendar_id, m.user_id, m.role, m.shown, m.joined_at);

      const local = new Map(db.all('SELECT local,site FROM copies').map((x) => [x.site as number, x.local as number]));
      for (const e of c.events) if (!local.has(e.id)) local.set(e.id, db.nextEventId()!);
      const keep = new Set(c.events.map((e) => local.get(e.id)!));
      for (const { id } of db.all('SELECT id FROM events')) if (!keep.has(id)) db.run('DELETE FROM events WHERE id=?', id);
      db.run('DELETE FROM copies');
      const cols = ['calendar_id', 'category_id', 'title', 'location', 'notes', 'start', 'end', 'all_day', 'tz', 'repeat', 'skip_days', 'style', 'reminders', 'remind_who', 'remind_emails', 'email_notes', 'series_day', 'created_by', 'created_at', 'updated_at'] as const;
      const put = `INSERT INTO events(id,series_id,${cols.join(',')}) VALUES(?,?,${cols.map(() => '?').join(',')}) ON CONFLICT(id) DO UPDATE SET series_id=excluded.series_id,${cols.map((x) => `${x}=excluded.${x}`).join(',')}`;
      for (const e of c.events) {
        const id = local.get(e.id)!;
        db.run(put, id, e.series_id ? (local.get(e.series_id) ?? null) : null, ...cols.map((x) => e[x] ?? null));
        db.run('INSERT INTO copies(local,site,stamp) VALUES(?,?,?)', id, e.id, e.updated_at);
      }
      const { mailOn, hosted, pushKey, invitations } = c.state;
      db.setSetting('state', { mailOn, hosted, pushKey, invitations, invites: Object.fromEntries(cals.map((x) => [x.id, x.invites])) } satisfies Site);
      db.setSetting('me', u.id);
      db.setSetting('tag', tag);
      if (first) {
        this.reminders.skipPast(Date.now());
        for (const a of c.state.alerts) db.run('INSERT INTO alerts(user_id,title,body,day,created_at) VALUES(?,?,?,?,?)', u.id, a.title, a.body, a.day, Date.now());
      }
    });
  }

  private wipe() {
    this.listening?.abort();
    this.db.tx(() => {
      for (const t of TABLES) this.db.run(`DELETE FROM ${t}`);
      this.db.run("DELETE FROM settings WHERE key NOT IN ('vapid','leave')");
    });
    this.db.raw.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  }
  private async open(cookie: string) {
    const r = await this.ask('GET', '/copy', undefined, {}, cookie);
    if (r.status !== 200 || !Array.isArray(r.data.events)) throw new Away(AWAY);
    if (this.userId && this.userId !== r.data.state.user.id) this.wipe();
    this.db.setSetting('cookie', cookie);
    if (!this.waiting()) this.apply(r.data, r.tag ?? '');
    this.online = true;
    this.poke();
    this.wake?.();
    return r.data.state.user.id as number;
  }
  async adopt(cookie: string): Promise<string | null> {
    if (this.cookie || this.waiting()) return null;
    const userId = await this.open(cookie);
    const t = randomUUID() + randomUUID();
    this.db.run('INSERT INTO sessions(token,user_id,expires_at) VALUES(?,?,?)', sha(t), userId, Date.now() + 90 * 86400000);
    return t;
  }

  dress<T extends { calendars: { id: number; invites: unknown[] }[] }>(s: T) {
    const site = this.db.setting<Site>('state')!;
    const { invites, ...rest } = site;
    return { ...s, ...rest, calendars: s.calendars.map((c) => ({ ...c, invites: invites[c.id] ?? [] })), sync: { online: this.online, waiting: this.waiting(), notes: this.db.setting('notes') ?? [] } };
  }

  private async pass(req: Request, res: Response, body = req.method === 'GET' ? undefined : req.body) {
    const setup = req.get('x-setup-code');
    const r = await this.ask(req.method, req.originalUrl.replace(/^\/api/, ''), body, setup ? { 'x-setup-code': setup } : {});
    if (r.status >= 400) throw new HttpError(r.status, r.data.error);
    return r;
  }
  private guard(fn: (req: Request, res: Response) => Promise<unknown>) {
    return async (req: Request, res: Response) => {
      try {
        await fn(req, res);
      } catch (e) {
        throw e instanceof Away ? new HttpError(503, e.message) : e;
      }
    };
  }
  beforeSignIn(api: Router, signIn: (res: Response, userId: number) => void) {
    const plain = this.guard(async (req, res) => res.json((await this.pass(req, res)).data));
    api.get(['/welcome', '/invite/:token'], plain);
    api.post(['/forgot', '/verify'], plain);
    api.post('/move', express.raw({ type: 'application/octet-stream', limit: '50mb' }), plain);
    api.post(['/login', '/signup', '/reset'], this.guard(async (req, res) => {
      const { force, ...body } = req.body ?? {};
      const last = this.userId && this.db.get('SELECT email,name FROM users WHERE id=?', this.userId);
      if (this.waiting() && !force && last && last.email.toLowerCase() !== String(body.email ?? '').trim().toLowerCase())
        throw new HttpError(409, `${last.name} made changes on this computer that have not reached the calendar site yet. Signing in as somebody else deletes them.`);
      const r = await this.pass(req, res, body);
      if (!r.cookie) throw new Away(AWAY);
      signIn(res, await this.open(r.cookie));
      res.json(r.data);
    }));
  }
  afterSignIn(api: Router, name: string, options: CookieOptions) {
    api.post('/logout', (req, res) => {
      const n = this.waiting();
      if (n && !req.body?.force) throw new HttpError(409, `${n === 1 ? 'One change' : `${n} changes`} made on this computer ${n === 1 ? 'has' : 'have'} not reached the calendar site yet. Signing out now deletes ${n === 1 ? 'it' : 'them'}.`);
      if (this.cookie) this.db.setSetting('leave', [...(this.db.setting<string[]>('leave') ?? []), this.cookie]);
      this.wipe();
      void this.leave();
      res.clearCookie(name, options).json({ ok: true });
    });
    api.post('/sync/notes', (req, res) => {
      this.db.setSetting('notes', (this.db.setting<{ id: string }[]>('notes') ?? []).filter((x) => x.id !== req.body.id));
      res.json({ ok: true });
    });
    const forward = this.guard(async (req, res) => {
      await this.sync();
      const r = await this.pass(req, res);
      await this.sync().catch(() => {});
      res.json(r.data);
    });
    api.use((req, res, next) => {
      const prefs = req.method === 'PATCH' && req.path === '/me' && Object.keys(req.body ?? {}).join() === 'prefs';
      const here = prefs || (req.method === 'GET' ? HERE.some((x) => x.test(req.path)) : QUEUED.some((x) => x.test(`${req.method} ${req.path}`)));
      if (here) next();
      else forward(req, res).catch(next);
    });
  }

  private async leave() {
    for (const cookie of this.db.setting<string[]>('leave') ?? []) {
      try {
        await this.ask('POST', '/logout', {}, {}, cookie);
      } catch {
        return;
      }
      if (this.stopped) return;
      this.db.setSetting('leave', (this.db.setting<string[]>('leave') ?? []).filter((c) => c !== cookie));
    }
  }
  private async listen() {
    const stop = (this.listening = new AbortController());
    let quiet = setTimeout(() => stop.abort(), SILENT);
    try {
      const r = await fetch(`${this.site}/api/stream`, { headers: { cookie: this.cookie ?? '', accept: 'text/event-stream' }, signal: stop.signal });
      if (!r.ok || !r.body || !r.headers.get('content-type')?.startsWith('text/event-stream')) return;
      let text = '';
      const decoder = new TextDecoder();
      for await (const part of r.body) {
        clearTimeout(quiet);
        quiet = setTimeout(() => stop.abort(), SILENT);
        text = (text + decoder.decode(part, { stream: true })).slice(-2000);
        if (text.includes('event: changed\n')) this.poke();
        text = text.slice(text.lastIndexOf('\n\n') + 1);
      }
    } finally {
      clearTimeout(quiet);
      if (this.listening === stop) this.listening = null;
    }
  }
  start() {
    void (async () => {
      while (!this.stopped) {
        let wait = RETRY;
        try {
          await this.leave();
          if (this.cookie && !this.stopped) {
            await this.sync();
            if (this.cookie && !this.stopped) await this.listen();
            wait = 500;
          }
        } catch {}
        if (this.stopped) return;
        await new Promise<void>((ok) => {
          const t = setTimeout(ok, wait);
          this.wake = () => {
            clearTimeout(t);
            setTimeout(ok, 1000);
          };
        });
        this.wake = null;
      }
    })();
  }
  stop() {
    this.stopped = true;
    this.listening?.abort();
    this.wake?.();
  }
}
