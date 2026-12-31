import type { CSSProperties } from 'react';
import { DAY_KIND_LABEL, fromDay, MONTHS, toDay, WEEKDAYS, weekdayOf } from '../../shared/repeat.ts';
import { holidays, KINDS, type Holiday } from '../../shared/holidays.ts';
import { namedPlace, zoneShort } from '../../shared/zones.ts';
import type { Category, Detail, Occ, State, Style } from './api.ts';

export { DAY_KIND_LABEL, fromDay, toDay, MONTHS, WEEKDAYS, weekdayOf };
export const addDays = (d: string, n: number) => fromDay(toDay(d) + n);
export const dayOf = (s: string) => s.slice(0, 10);
export const monthStart = (d: string) => d.slice(0, 8) + '01';
export function addMonths(d: string, n: number): string {
  const total = Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1 + n;
  const y = Math.floor(total / 12);
  const m = total % 12;
  const dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(Math.min(Number(d.slice(8, 10)), dim)).padStart(2, '0')}`;
}
export const weekStartOf = (d: string, first: number) => addDays(d, -((weekdayOf(toDay(d)) - first + 7) % 7));
export function nowIn(tz: string): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

export const minutesOf = (s: string) => Number(s.slice(11, 13)) * 60 + Number(s.slice(14, 16));
export const dayPart = (s: string) => {
  const m = minutesOf(s);
  return m < 360 || m > 1020 ? 2 : m > 720 ? 1 : 0;
};
export const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const shift = (s: string, minutes: number) => new Date(Date.parse(s + ':00Z') + minutes * 60000).toISOString().slice(0, 16);
export const gap = (a: string, b: string) => (Date.parse(b + ':00Z') - Date.parse(a + ':00Z')) / 60000;
export function fmtTime(s: string, clock24?: boolean): string {
  const t = s.length > 5 ? s.slice(11, 16) : s;
  if (clock24) return t;
  const h = Number(t.slice(0, 2));
  return `${h % 12 || 12}:${t.slice(3)}${h < 12 ? 'am' : 'pm'}`;
}
export function parseTime(v: string): string | null {
  const m = v.trim().toLowerCase().replace(/\s|\./g, '').match(/^(\d{1,2})(?::?(\d{2}))?(a|am|p|pm)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (min > 59 || h > 23) return null;
  if (m[3]) {
    if (h > 12 || h === 0) return null;
    h = (h % 12) + (m[3].startsWith('p') ? 12 : 0);
  }
  return hhmm(h * 60 + min);
}
export function parseTimeZone(v: string): { time: string; tz: string } | null {
  const m = v.trim().match(/^(\d{1,2}(?::?\d{2})?\s*(?:(?:[ap]\.?m\.?|[ap])(?![a-z]))?)\s*([a-z][a-z .']*)$/i);
  const time = m && parseTime(m[1]!);
  const place = time && namedPlace(m[2]!);
  return place ? { time, tz: place.tz } : null;
}
const d = (s: string) => ({ y: Number(s.slice(0, 4)), m: Number(s.slice(5, 7)) - 1, d: Number(s.slice(8, 10)) });
export const monthTitle = (s: string) => `${MONTHS[d(s).m]} ${d(s).y}`;
export const longDate = (s: string) => `${WEEKDAYS[weekdayOf(toDay(s))]}, ${MONTHS[d(s).m]} ${d(s).d}, ${d(s).y}`;
export const shortDate = (s: string) => `${WEEKDAYS[weekdayOf(toDay(s))]!.slice(0, 3)}, ${MONTHS[d(s).m]!.slice(0, 3)} ${d(s).d}`;
export function rangeTitle(a: string, b: string): string {
  const x = d(a);
  const y = d(b);
  const m = (n: number) => MONTHS[n]!.slice(0, 3);
  if (x.y !== y.y) return `${m(x.m)} ${x.d}, ${x.y} – ${m(y.m)} ${y.d}, ${y.y}`;
  return x.m === y.m ? `${MONTHS[x.m]} ${x.d} – ${y.d}, ${x.y}` : `${m(x.m)} ${x.d} – ${m(y.m)} ${y.d}, ${x.y}`;
}
export const zoneTail = (o: { start: string; tz?: string }) => (o.tz ? ` ${zoneShort(o.start, o.tz)}` : '');
export function whenText(o: { start: string; end: string; allDay: boolean; tz?: string }, clock24?: boolean): string {
  const a = dayOf(o.start);
  const b = dayOf(o.end);
  if (o.allDay) return a === b ? longDate(a) : `${longDate(a)} to ${longDate(b)}`;
  if (o.start === o.end) return `${longDate(a)}, ${fmtTime(o.start, clock24)}${zoneTail(o)}`;
  if (a === b) return `${longDate(a)}, ${fmtTime(o.start, clock24)} to ${fmtTime(o.end, clock24)}${zoneTail(o)}`;
  return `${longDate(a)}, ${fmtTime(o.start, clock24)} to ${longDate(b)}, ${fmtTime(o.end, clock24)}${zoneTail(o)}`;
}
export const timeRange = (o: Pick<Occ, 'allDay' | 'start' | 'end' | 'tz'>, clock24?: boolean) => (o.allDay ? '' : (o.start === o.end ? fmtTime(o.start, clock24) : `${fmtTime(o.start, clock24)} - ${fmtTime(o.end, clock24)}`) + zoneTail(o));

const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
export const inkOn = (hex: string) => ((lum(hex) + 0.05) / 0.062 >= 1.05 / (lum(hex) + 0.05) ? '#141c28' : '#ffffff');
export const PLAIN = '#dde3ec';
export const highlight = (color?: string): CSSProperties => ({ background: color ?? PLAIN, color: inkOn(color ?? PLAIN) });
const STACK: Record<string, string> = { Georgia: 'serif', 'Times New Roman': 'serif', 'Courier New': 'monospace', 'Comic Sans MS': 'cursive' };
export const FONTS = ['Arial', 'Georgia', 'Times New Roman', 'Verdana', 'Trebuchet MS', 'Courier New', 'Comic Sans MS', 'Impact'];
export const SIZES = [10, 11, 12, 13, 14, 16, 18, 20, 24, 28, 32];
export const fontStack = (f?: string) => (f ? `"${f}", ${STACK[f] ?? 'sans-serif'}` : undefined);
export function textStyle(...list: (Style | undefined)[]): CSSProperties {
  const s: Style = Object.assign({}, ...list);
  return { fontFamily: fontStack(s.font), fontSize: s.size && `max(${s.size}px, var(--least, 0px))`, fontWeight: s.bold ? 800 : undefined, fontStyle: s.italic ? 'italic' : undefined, textDecoration: s.underline ? 'underline' : undefined };
}

const MARKS = ['#2346c4', '#c0281d', '#1c7a4a', '#7b2fd0', '#a85400', '#0b7688', '#a8246c', '#4c5768'];
export const paint = (s: State): State => ({ ...s, calendars: s.calendars.map((c, i) => ({ ...c, mark: MARKS[i % MARKS.length]! })) });
export const ownerOf = (c: State['calendars'][number]) => c.members.find((m) => m.role === 'owner')?.name ?? '';
const AFTER_ALL_DAY = 1e6;
export interface Look { mark?: string; category?: Category; canEdit: boolean; calendar?: State['calendars'][number]; tier: number }
export function lookup(state: State) {
  const cats = new Map<number, Category>();
  const cals = new Map(state.calendars.map((c) => [c.id, c]));
  const tiers = new Map<number, number>();
  const several = state.calendars.filter((c) => c.shown).length > 1;
  for (const c of state.calendars) {
    for (const k of c.categories) {
      cats.set(k.id, k);
      tiers.set(k.id, tiers.size);
    }
    tiers.set(-c.id, tiers.size);
  }
  const festive = state.calendars.filter((c) => c.shown).flatMap((c) => c.categories).find((k) => /^holidays?$/i.test(k.name.trim())) ?? HOLIDAY;
  const holiday: Look = { category: festive, canEdit: false, tier: several ? 0 : (tiers.get(festive.id) ?? -1) };
  return (o: { calendarId: number; categoryId: number | null; allDay?: boolean; holiday?: unknown }): Look => {
    if (o.holiday) return holiday;
    const calendar = cals.get(o.calendarId);
    const category = o.categoryId ? cats.get(o.categoryId) : undefined;
    return { mark: several ? calendar?.mark : undefined, category, calendar, canEdit: !!calendar && calendar.role !== 'viewer', tier: (o.allDay ? 0 : AFTER_ALL_DAY) + (several ? 0 : (tiers.get(category?.id ?? -o.calendarId) ?? tiers.size)) };
  };
}
const HOLIDAY: Category = { id: 0, name: 'Holidays', color: '#fbe98a', style: {} };
const holidayOcc = (h: Holiday): Occ => ({
  id: 0, key: `holiday:${h.title}:${h.start}`, day: h.start, calendarId: 0, categoryId: null, title: h.title, location: '', start: h.start, end: h.end, allDay: true, repeats: false, changed: false, hasNotes: false, hasReminder: false, style: {},
  holiday: { from: h.kinds.map((k) => KINDS[k]).join(', '), note: h.note },
});
const chosen = (year: number, tz: string, off: string[]) => holidays(year, tz).filter((h) => h.kinds.some((k) => !off.includes(k)));
export function holidaysBetween(from: string, to: string, tz: string, off: string[] = []): Occ[] {
  const out: Occ[] = [];
  for (let y = Number(from.slice(0, 4)) - 1; y <= Number(to.slice(0, 4)); y++) for (const h of chosen(y, tz, off)) if (h.start <= to && h.end >= from) out.push(holidayOcc(h));
  return out;
}
export function findHolidays(q: string, today: string, tz: string, off: string[] = []): Occ[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const next = new Map<string, Occ>();
  for (const o of holidaysBetween(today, `${Number(today.slice(0, 4)) + 4}-12-31`, tz, off)) if (!next.has(o.title) && words.every((w) => o.title.toLowerCase().includes(w))) next.set(o.title, o);
  return [...next.values()].slice(0, 20);
}
export const hideKey = (o: { calendarId: number; categoryId: number | null }) => o.categoryId ?? -o.calendarId;

export function occurrenceDetail(x: Detail, day: string): Detail {
  const n = toDay(day) - toDay(x.start);
  return n ? { ...x, start: addDays(x.start, n) + x.start.slice(10), end: addDays(x.end, n) + x.end.slice(10) } : x;
}
export const LEADS: [number, string][] = [[0, 'At start time'], [5, '5 minutes before'], [10, '10 minutes before'], [15, '15 minutes before'], [30, '30 minutes before'], [60, '1 hour before'], [120, '2 hours before'], [240, '4 hours before'], [720, '12 hours before'], [1440, '1 day before'], [2880, '2 days before'], [4320, '3 days before'], [10080, '1 week before'], [20160, '2 weeks before'], [43200, '30 days before']];
export const DAY_LEADS: [number, string][] = [[-540, 'That day at 9:00am'], [900, '1 day before at 9:00am'], [2340, '2 days before at 9:00am'], [3780, '3 days before at 9:00am'], [9540, '1 week before at 9:00am'], [19620, '2 weeks before at 9:00am'], [42660, '30 days before at 9:00am']];
export const leadText = (m: number, allDay: boolean) => (allDay ? DAY_LEADS : LEADS).find(([v]) => v === m)?.[1] ?? `${m} minutes before`;
