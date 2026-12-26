import { randomBytes } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Db } from './db.ts';
import { bad } from './util.ts';

const TABLES = ['users', 'calendars', 'members', 'invites', 'categories', 'events', 'reminded', 'alerts'];

export function moveIn(db: Db, body: unknown) {
  if (!Buffer.isBuffer(body) || body.subarray(0, 15).toString('latin1') !== 'SQLite format 3') throw bad('That is not a calendar file.');
  const file = join(db.dir, `moving-${randomBytes(8).toString('hex')}.db`);
  try {
    writeFileSync(file, body, { mode: 0o600 });
    const rows = new Map<string, Record<string, any>[]>();
    let source: DatabaseSync | undefined;
    try {
      source = new DatabaseSync(file, { enableForeignKeyConstraints: false });
      if (source.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok') throw new Error('damaged');
      for (const t of TABLES) rows.set(t, source.prepare(`SELECT * FROM ${t}`).all());
      rows.set('settings', source.prepare("SELECT * FROM settings WHERE key='mail'").all());
    } catch {
      throw bad('That calendar file is damaged or is not from Evolve Calendars.');
    } finally {
      source?.close();
    }
    if (!rows.get('users')!.some((u) => u.is_admin)) throw bad('That calendar file has no account in it.');
    try {
      db.tx(() => {
        if (db.get('SELECT 1 FROM users LIMIT 1')) throw bad('This calendar is already set up.');
        db.raw.exec('PRAGMA defer_foreign_keys=ON');
        for (const [t, list] of rows) {
          const known = db.all(`SELECT name FROM pragma_table_info('${t}')`).map((c) => c.name as string);
          for (const r of list) {
            const cols = known.filter((c) => c in r);
            db.raw.prepare(`INSERT OR REPLACE INTO ${t}(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`).run(...cols.map((c) => r[c]));
          }
        }
      });
    } catch (e) {
      if ((e as { code?: string }).code === 'ERR_SQLITE_ERROR') throw bad('That calendar file is damaged or is not from Evolve Calendars.');
      throw e;
    }
    return { events: rows.get('events')!.length };
  } finally {
    for (const end of ['', '-wal', '-shm', '-journal']) rmSync(file + end, { force: true });
  }
}
