import { DatabaseSync } from 'node:sqlite';
import { chmodSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function defaultDataDir(): string {
  if (process.env.EVOLVE_DATA_DIR) return process.env.EVOLVE_DATA_DIR;
  if (process.platform === 'darwin') return join(homedir(), 'Library', 'Application Support', 'Evolve Calendars', 'data');
  if (process.platform === 'win32') return join(process.env.APPDATA ?? homedir(), 'Evolve Calendars', 'data');
  return join(homedir(), '.evolve-calendars');
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, pass TEXT NOT NULL,
  tz TEXT NOT NULL, prefs TEXT NOT NULL DEFAULT '{}', is_admin INTEGER NOT NULL DEFAULT 0,
  verified INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS email_tokens(
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS calendars(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS members(
  calendar_id INTEGER NOT NULL REFERENCES calendars(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('owner','editor','viewer')),
  shown INTEGER NOT NULL DEFAULT 1, joined_at INTEGER NOT NULL, PRIMARY KEY(calendar_id, user_id));
CREATE INDEX IF NOT EXISTS members_user ON members(user_id);
CREATE TABLE IF NOT EXISTS invites(
  id INTEGER PRIMARY KEY, calendar_id INTEGER NOT NULL REFERENCES calendars(id) ON DELETE CASCADE,
  email TEXT NOT NULL COLLATE NOCASE, role TEXT NOT NULL CHECK(role IN ('editor','viewer')), token TEXT NOT NULL UNIQUE,
  invited_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at INTEGER NOT NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, UNIQUE(calendar_id, email));
CREATE TABLE IF NOT EXISTS categories(
  id INTEGER PRIMARY KEY, calendar_id INTEGER NOT NULL REFERENCES calendars(id) ON DELETE CASCADE,
  name TEXT NOT NULL, color TEXT NOT NULL, style TEXT NOT NULL DEFAULT '{}', position INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS categories_cal ON categories(calendar_id);
CREATE TABLE IF NOT EXISTS events(
  id INTEGER PRIMARY KEY, calendar_id INTEGER NOT NULL REFERENCES calendars(id) ON DELETE CASCADE,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  title TEXT NOT NULL, location TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  start TEXT NOT NULL, end TEXT NOT NULL, all_day INTEGER NOT NULL, tz TEXT NOT NULL,
  repeat TEXT, skip_days TEXT NOT NULL DEFAULT '[]', style TEXT NOT NULL DEFAULT '{}',
  reminders TEXT NOT NULL DEFAULT '[]', remind_who TEXT, remind_emails TEXT, email_notes INTEGER,
  series_id INTEGER REFERENCES events(id) ON DELETE CASCADE, series_day TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS events_cal ON events(calendar_id, start);
CREATE TABLE IF NOT EXISTS reminded(
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE, at INTEGER NOT NULL, user_id INTEGER NOT NULL, channel TEXT NOT NULL,
  PRIMARY KEY(event_id, at, user_id, channel));
CREATE TABLE IF NOT EXISTS alerts(
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL, body TEXT NOT NULL, day TEXT NOT NULL, created_at INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS push_subs(
  endpoint TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, sub TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS mail(
  id INTEGER PRIMARY KEY, recipient TEXT NOT NULL, subject TEXT NOT NULL, text TEXT NOT NULL, html TEXT NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0, next_try INTEGER NOT NULL, sent_at INTEGER, error TEXT);
CREATE TABLE IF NOT EXISTS answers(
  key TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, at INTEGER NOT NULL, answer TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

type Param = string | number | bigint | null | Uint8Array;

export class Db {
  raw: DatabaseSync;
  dir: string;
  nextEventId: () => number | null = () => null;
  private cache = new Map<string, ReturnType<DatabaseSync['prepare']>>();
  constructor(dir: string) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = join(dir, 'calendar.db');
    this.raw = new DatabaseSync(file, { timeout: 5000 });
    chmodSync(file, 0o600);
    this.raw.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA synchronous=NORMAL;');
    this.raw.exec(SCHEMA);
    if (!this.get("SELECT 1 FROM pragma_table_info('invites') WHERE name='user_id'")) this.raw.exec('ALTER TABLE invites ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE SET NULL');
    if (!this.get("SELECT 1 FROM pragma_table_info('events') WHERE name='remind_emails'")) this.raw.exec('ALTER TABLE events ADD COLUMN remind_emails TEXT');
    if (!this.get("SELECT 1 FROM pragma_table_info('events') WHERE name='email_notes'")) this.raw.exec('ALTER TABLE events ADD COLUMN email_notes INTEGER');
  }
  private stmt(sql: string) {
    let s = this.cache.get(sql);
    if (!s) this.cache.set(sql, (s = this.raw.prepare(sql)));
    return s;
  }
  all<T = any>(sql: string, ...p: Param[]): T[] {
    return this.stmt(sql).all(...p) as T[];
  }
  get<T = any>(sql: string, ...p: Param[]): T | undefined {
    return this.stmt(sql).get(...p) as T | undefined;
  }
  run(sql: string, ...p: Param[]) {
    const r = this.stmt(sql).run(...p);
    return { id: Number(r.lastInsertRowid), changes: Number(r.changes) };
  }
  tx<T>(fn: () => T): T {
    this.raw.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      this.raw.exec('COMMIT');
      return out;
    } catch (e) {
      this.raw.exec('ROLLBACK');
      throw e;
    }
  }
  setting<T>(key: string): T | null {
    const row = this.get<{ value: string }>('SELECT value FROM settings WHERE key=?', key);
    return row ? (JSON.parse(row.value) as T) : null;
  }
  setSetting(key: string, value: unknown) {
    this.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, JSON.stringify(value));
  }
}
