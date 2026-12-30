import { DateTime } from 'luxon';
import { firstMatch, fromDay, isSingleValued, occurrenceDays, toDay, type Repeat } from '../shared/repeat.ts';
import type { Db } from './db.ts';
import { bad, cleanNotes, email, FONTS, HttpError, id, text, zone } from './util.ts';

export interface EventRow {
  id: number; calendar_id: number; category_id: number | null; title: string; location: string; notes: string;
  start: string; end: string; all_day: number; tz: string; repeat: string | null; skip_days: string; style: string;
  reminders: string; remind_who: string | null; remind_emails: string | null; email_notes: number | null; series_id: number | null; series_day: string | null;
  created_by: number | null; created_at: number; updated_at: number;
}
export interface Reminder { minutes: number; email: boolean; alert: boolean }
export interface Occurrence {
  id: number; key: string; day: string; calendarId: number; categoryId: number | null; title: string; location: string;
  start: string; end: string; allDay: boolean; repeats: boolean; changed: boolean; hasNotes: boolean; hasReminder: boolean; style: Record<string, unknown>; tz?: string;
}

const wallMs = (s: string) => Date.parse((s.length === 10 ? s + 'T00:00' : s) + ':00Z');
const wallStr = (ms: number) => new Date(ms).toISOString().slice(0, 16);
export const addDays = (d: string, n: number) => fromDay(toDay(d) + n);
export const instant = (wall: string, tz: string) => DateTime.fromISO(wall.length === 10 ? wall + 'T00:00' : wall, { zone: tz });

export function occurrenceBounds(e: EventRow, day: string): { start: string; end: string } {
  if (e.all_day) return { start: day, end: addDays(day, toDay(e.end) - toDay(e.start)) };
  const start = `${day}T${e.start.slice(11)}`;
  return { start, end: wallStr(wallMs(start) + wallMs(e.end) - wallMs(e.start)) };
}

export const parseRepeat = (e: EventRow) => (e.repeat ? (JSON.parse(e.repeat) as Repeat) : null);
const spanDays = (e: EventRow) => toDay(e.end) - toDay(e.start);

export function daysOf(e: EventRow, from: string, to: string): string[] {
  const skip = new Set(JSON.parse(e.skip_days) as string[]);
  return occurrenceDays(e.start, parseRepeat(e), from, to).filter((d) => !skip.has(d));
}

export interface Viewer { tz: string; ownZone: boolean }
export function expand(e: EventRow, from: string, to: string, viewer: Viewer): Occurrence[] {
  const out: Occurrence[] = [];
  const style = JSON.parse(e.style);
  for (const day of daysOf(e, addDays(from, -spanDays(e) - 1), addDays(to, 1))) {
    let { start, end } = occurrenceBounds(e, day);
    let tz: string | undefined;
    if (!e.all_day && e.tz !== viewer.tz) {
      const [from, to] = [start, end].map((s) => instant(s, e.tz).setZone(viewer.tz).toFormat("yyyy-MM-dd'T'HH:mm")) as [string, string];
      if (viewer.ownZone && from !== start) tz = e.tz;
      else [start, end] = [from, to];
    }
    if (start.slice(0, 10) > to || end.slice(0, 10) < from) continue;
    out.push({
      id: e.id, key: `${e.id}:${day}`, day, calendarId: e.calendar_id, categoryId: e.category_id, title: e.title, location: e.location,
      start, end, allDay: !!e.all_day, repeats: !!e.repeat, changed: !!e.series_id, hasNotes: !!e.notes, hasReminder: e.reminders !== '[]', style, tz,
    });
  }
  return out;
}

const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s && s >= '1900-01-01' && s < '2200-01-01';
export function date(v: unknown): string {
  if (!isDate(v)) throw bad('That date is not valid.');
  return v;
}
function wall(v: unknown): string {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(v) || !isDate(v.slice(0, 10))) throw bad('That time is not valid.');
  return v;
}

const intList = (v: unknown, ok: (n: number) => boolean): number[] | undefined => {
  if (v === undefined || v === null) return undefined;
  if (!Array.isArray(v) || v.length > 40 || !v.every((n) => Number.isInteger(n) && ok(n))) throw bad('That repeat pattern is not valid.');
  return v.length ? [...new Set(v as number[])] : undefined;
};

export function cleanRepeat(v: any): Repeat | null {
  if (!v) return null;
  if (typeof v !== 'object' || !['day', 'week', 'month', 'year', 'dates'].includes(v.freq)) throw bad('That repeat pattern is not valid.');
  const interval = v.interval === undefined ? 1 : v.interval;
  if (!Number.isInteger(interval) || interval < 1 || interval > 999) throw bad('Repeat every: pick a number from 1 to 999.');
  let end: Repeat['end'] = { type: 'never' };
  if (v.end?.type === 'count') {
    if (!Number.isInteger(v.end.count) || v.end.count < 1 || v.end.count > 5000) throw bad('Number of times must be from 1 to 5000.');
    end = { type: 'count', count: v.end.count };
  } else if (v.end?.type === 'until') end = { type: 'until', until: date(v.end.until) };
  const r: Repeat = { freq: v.freq, interval, end };
  if (v.freq === 'week') r.weekdays = intList(v.weekdays, (n) => n >= 0 && n <= 6) as Repeat['weekdays'];
  if (v.freq === 'month' || v.freq === 'year') {
    r.mode = v.mode === 'nth' ? 'nth' : 'date';
    if (r.mode === 'date') r.monthDays = intList(v.monthDays, (n) => n >= 1 && n <= 31);
    else {
      r.nth = intList(v.nth, (n) => n === -1 || (n >= 1 && n <= 5));
      if (!(Number.isInteger(v.nthDay) && v.nthDay >= 0 && v.nthDay <= 6) && !['day', 'weekday', 'weekend'].includes(v.nthDay)) throw bad('That repeat pattern is not valid.');
      r.nthDay = v.nthDay;
    }
  }
  if (v.freq === 'year') r.months = intList(v.months, (n) => n >= 1 && n <= 12);
  if (v.freq === 'dates') {
    if (!Array.isArray(v.dates) || v.dates.length > 400) throw bad('Pick the dates to repeat on.');
    r.dates = [...new Set((v.dates as unknown[]).map(date))].sort();
    r.end = { type: 'never' };
  }
  return r;
}

export function cleanStyle(v: any): string {
  const s: Record<string, unknown> = {};
  if (v && typeof v === 'object') {
    if (FONTS.includes(v.font)) s.font = v.font;
    if (Number.isInteger(v.size) && v.size >= 8 && v.size <= 40) s.size = v.size;
    for (const k of ['bold', 'italic', 'underline']) if (v[k] === true) s[k] = true;
  }
  return JSON.stringify(s);
}

export function cleanReminders(v: any): Reminder[] {
  if (!v) return [];
  if (!Array.isArray(v) || v.length > 10) throw bad('Up to 10 reminders per event.');
  const seen = new Set<number>();
  const out: Reminder[] = [];
  for (const r of v) {
    if (!Number.isInteger(r?.minutes) || r.minutes < -1439 || r.minutes > 527040) throw bad('That reminder time is not valid.');
    if (seen.has(r.minutes) || (!r.email && !r.alert)) continue;
    seen.add(r.minutes);
    out.push({ minutes: r.minutes, email: !!r.email, alert: !!r.alert });
  }
  return out;
}

function cleanEmails(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (!Array.isArray(v) || v.length > 20) throw bad('Up to 20 other people can be emailed about an event.');
  return v.length ? JSON.stringify([...new Set(v.map(email))]) : null;
}

export interface Fields {
  calendar_id: number; category_id: number | null; title: string; location: string; notes: string; start: string; end: string;
  all_day: number; tz: string; repeat: Repeat | null; style: string; reminders: string; remind_who: string | null; remind_emails?: string | null; email_notes?: number | null;
}

export function readFields(db: Db, b: any): Fields {
  const all_day = b.allDay ? 1 : 0;
  const start = all_day ? date(b.start) : wall(b.start);
  const end = all_day ? date(b.end) : wall(b.end);
  if (end < start) throw bad('The end is before the start.');
  if (toDay(end) - toDay(start) > 366) throw bad('An event can last up to a year.');
  const calendar_id = id(b.calendarId);
  let category_id: number | null = null;
  if (b.categoryId) {
    category_id = id(b.categoryId);
    if (!db.get('SELECT 1 FROM categories WHERE id=? AND calendar_id=?', category_id, calendar_id)) category_id = null;
  }
  let remind_who: string | null = null;
  if (Array.isArray(b.remindWho)) {
    const members = new Set(db.all('SELECT user_id FROM members WHERE calendar_id=?', calendar_id).map((m) => m.user_id));
    remind_who = JSON.stringify((b.remindWho as unknown[]).slice(0, 500).map(Number).filter((n) => members.has(n)));
  }
  return {
    calendar_id, category_id, title: text(b.title, 'A title', 300), location: text(b.location, 'Location', 300, false), notes: cleanNotes(b.notes),
    start, end, all_day, tz: zone(b.tz), repeat: cleanRepeat(b.repeat), style: cleanStyle(b.style), reminders: JSON.stringify(cleanReminders(b.reminders)), remind_who, remind_emails: cleanEmails(b.remindEmails), email_notes: typeof b.emailNotes === 'boolean' ? Number(b.emailNotes) : undefined,
  };
}

const shiftStart = (f: Fields, day: string) => {
  const n = toDay(day) - toDay(f.start);
  if (!n) return;
  f.start = addDays(f.start, n) + f.start.slice(10);
  f.end = addDays(f.end, n) + f.end.slice(10);
};

export function insert(db: Db, f: Fields, userId: number, extra: { series_id?: number; series_day?: string; skip?: string[] } = {}): number {
  if (f.repeat) shiftStart(f, firstMatch(f.start, f.repeat));
  const now = Date.now();
  return db.run(
    `INSERT INTO events(id,calendar_id,category_id,title,location,notes,start,end,all_day,tz,repeat,style,reminders,remind_who,remind_emails,email_notes,skip_days,series_id,series_day,created_by,created_at,updated_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    db.nextEventId(), f.calendar_id, f.category_id, f.title, f.location, f.notes, f.start, f.end, f.all_day, f.tz, f.repeat ? JSON.stringify(f.repeat) : null, f.style, f.reminders, f.remind_who, f.remind_emails ?? null, f.email_notes ?? null,
    JSON.stringify(extra.skip ?? []), extra.series_id ?? null, extra.series_day ?? null, userId, now, now,
  ).id;
}

function write(db: Db, eventId: number, f: Fields, skip: string[]) {
  db.run(
    `UPDATE events SET calendar_id=?,category_id=?,title=?,location=?,notes=?,start=?,end=?,all_day=?,tz=?,repeat=?,style=?,reminders=?,remind_who=?,remind_emails=?,email_notes=?,skip_days=?,updated_at=? WHERE id=?`,
    f.calendar_id, f.category_id, f.title, f.location, f.notes, f.start, f.end, f.all_day, f.tz, f.repeat ? JSON.stringify(f.repeat) : null, f.style, f.reminders, f.remind_who, f.remind_emails ?? null, f.email_notes ?? null, JSON.stringify(skip), Date.now(), eventId,
  );
}

export type Scope = 'one' | 'following' | 'all';
export const scopeOf = (v: unknown): Scope => (v === 'one' || v === 'following' ? v : 'all');

function assertOccurrence(e: EventRow, day: string) {
  if (!daysOf(e, day, day).includes(day)) throw new HttpError(409, 'That date is no longer part of this repeating event.');
}
function addSkip(db: Db, e: EventRow, day: string) {
  const skip = [...new Set([...(JSON.parse(e.skip_days) as string[]), day])].sort();
  db.run('UPDATE events SET skip_days=? WHERE id=?', JSON.stringify(skip), e.id);
}
const isFirst = (e: EventRow, day: string) => day <= e.start.slice(0, 10);

function cutBefore(db: Db, e: EventRow, day: string): number {
  const r = parseRepeat(e)!;
  const before = occurrenceDays(e.start, r, e.start.slice(0, 10), addDays(day, -1)).length;
  const cut: Repeat = r.freq === 'dates' ? { ...r, dates: (r.dates ?? []).filter((d) => d < day) } : { ...r, end: { type: 'until', until: addDays(day, -1) } };
  db.run('UPDATE events SET repeat=?,updated_at=? WHERE id=?', JSON.stringify(cut), Date.now(), e.id);
  return before;
}

export function update(db: Db, e: EventRow, f: Fields, scope: Scope, occDay: string, userId: number): number {
  const repeat = parseRepeat(e);
  if (!repeat) {
    if (f.repeat) shiftStart(f, firstMatch(f.start, f.repeat));
    write(db, e.id, f, []);
    return e.id;
  }
  assertOccurrence(e, occDay);
  if (scope === 'one') {
    addSkip(db, e, occDay);
    return insert(db, { ...f, repeat: null }, userId, { series_id: e.id, series_day: occDay });
  }
  const delta = toDay(f.start) - toDay(occDay);
  const skip = JSON.parse(e.skip_days) as string[];
  if (scope === 'following' && !isFirst(e, occDay)) {
    const used = cutBefore(db, e, occDay);
    if (f.repeat?.end.type === 'count' && repeat.end.type === 'count' && f.repeat.end.count === repeat.end.count) f.repeat.end = { type: 'count', count: Math.max(1, repeat.end.count - used) };
    if (f.repeat?.freq === 'dates') f.repeat.dates = f.repeat.dates!.filter((d) => d >= f.start.slice(0, 10));
    const nid = insert(db, f, userId, { skip: skip.filter((d) => d >= occDay).map((d) => addDays(d, delta)) });
    for (const o of db.all<EventRow>('SELECT * FROM events WHERE series_id=? AND series_day>=?', e.id, occDay)) db.run('UPDATE events SET series_id=?, series_day=?, calendar_id=? WHERE id=?', nid, addDays(o.series_day!, delta), f.calendar_id, o.id);
    return nid;
  }
  if (!f.repeat) {
    write(db, e.id, f, []);
    db.run('DELETE FROM events WHERE series_id=?', e.id);
    return e.id;
  }
  const seriesDay = e.start.slice(0, 10);
  const single = f.repeat.freq === 'day' || (isSingleValued(f.repeat) && isSingleValued(repeat));
  const moved = delta !== 0 && single;
  if (f.repeat.freq !== 'dates' || repeat.freq !== 'dates') {
    const base = moved ? addDays(seriesDay, delta) : delta < 0 ? addDays(seriesDay, delta) : seriesDay;
    shiftStart(f, base);
    shiftStart(f, firstMatch(f.start, f.repeat));
  } else {
    f.repeat.dates = [...new Set([...(f.repeat.dates ?? []), f.start.slice(0, 10)])].sort();
    shiftStart(f, f.repeat.dates[0]!);
  }
  write(db, e.id, f, moved ? skip.map((d) => addDays(d, delta)) : skip);
  if (moved) for (const o of db.all<EventRow>('SELECT * FROM events WHERE series_id=?', e.id)) db.run('UPDATE events SET series_day=? WHERE id=?', addDays(o.series_day!, delta), o.id);
  if (f.calendar_id !== e.calendar_id) db.run('UPDATE events SET calendar_id=?, category_id=? WHERE series_id=?', f.calendar_id, f.category_id, e.id);
  return e.id;
}

export function remove(db: Db, e: EventRow, scope: Scope, occDay: string) {
  if (!e.repeat || scope === 'all' || (scope === 'following' && isFirst(e, occDay))) {
    db.run('DELETE FROM events WHERE id=?', e.id);
    return;
  }
  assertOccurrence(e, occDay);
  if (scope === 'one') {
    addSkip(db, e, occDay);
    const left = parseRepeat(e)!;
    if (left.end.type !== 'never' || left.freq === 'dates') {
      const fresh = db.get<EventRow>('SELECT * FROM events WHERE id=?', e.id)!;
      if (!daysOf(fresh, e.start.slice(0, 10), '2199-12-31').length && !db.get('SELECT 1 FROM events WHERE series_id=?', e.id)) db.run('DELETE FROM events WHERE id=?', e.id);
    }
    return;
  }
  cutBefore(db, e, occDay);
  db.run('DELETE FROM events WHERE series_id=? AND series_day>=?', e.id, occDay);
}

