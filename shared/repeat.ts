export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type DayKind = Weekday | 'day' | 'weekday' | 'weekend';

export interface Repeat {
  freq: 'day' | 'week' | 'month' | 'year' | 'dates';
  interval: number;
  weekdays?: Weekday[];
  mode?: 'date' | 'nth';
  monthDays?: number[];
  nth?: number[];
  nthDay?: DayKind;
  months?: number[];
  dates?: string[];
  end: { type: 'never' } | { type: 'count'; count: number } | { type: 'until'; until: string };
}

const DAY = 86400000;
const MAX_PERIODS = 40000;

export const toDay = (s: string) => Math.floor(Date.parse(s.slice(0, 10) + 'T00:00:00Z') / DAY);
export const fromDay = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);
export const weekdayOf = (n: number) => ((((n + 4) % 7) + 7) % 7) as Weekday;
const parts = (n: number) => {
  const d = new Date(n * DAY);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate() };
};
const dayNum = (y: number, m: number, d: number) => Math.floor(Date.UTC(y, m, d) / DAY);
export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

const matchesKind = (day: number, kind: DayKind) => {
  const w = weekdayOf(day);
  if (kind === 'day') return true;
  if (kind === 'weekday') return w > 0 && w < 6;
  if (kind === 'weekend') return w === 0 || w === 6;
  return w === kind;
};

const uniqueSorted = (list: number[]) => [...new Set(list)].sort((a, b) => a - b);

function monthCandidates(r: Repeat, y: number, m: number, startDate: number): number[] {
  const dim = daysInMonth(y, m);
  if (r.mode === 'nth') {
    const all: number[] = [];
    for (let d = 1; d <= dim; d++) {
      const n = dayNum(y, m, d);
      if (matchesKind(n, r.nthDay ?? 'day')) all.push(n);
    }
    const picks = (r.nth?.length ? r.nth : [1]).map((i) => (i < 0 ? all[all.length + i] : all[i - 1]));
    return uniqueSorted(picks.filter((x): x is number => x !== undefined));
  }
  const days = r.monthDays?.length ? r.monthDays : [startDate];
  return uniqueSorted(days.map((d) => dayNum(y, m, Math.min(d, dim))));
}

function* candidates(startDay: number, r: Repeat, from: number): Generator<number> {
  const step = Math.max(1, Math.floor(r.interval || 1));
  const s = parts(startDay);
  const skip = (perPeriodDays: number) => Math.max(0, Math.floor((from - startDay) / (step * perPeriodDays)) - 1);
  if (r.freq === 'dates') {
    yield* uniqueSorted([startDay, ...(r.dates ?? []).map(toDay)]);
    return;
  }
  if (r.freq === 'day') {
    for (let k = skip(1); ; k++) yield startDay + k * step;
  }
  if (r.freq === 'week') {
    const base = startDay - weekdayOf(startDay);
    const days = uniqueSorted(r.weekdays?.length ? r.weekdays : [weekdayOf(startDay)]);
    for (let k = skip(7); ; k++) for (const d of days) yield base + k * step * 7 + d;
  }
  if (r.freq === 'month') {
    for (let k = skip(31); ; k++) {
      const total = s.y * 12 + s.m + k * step;
      yield* monthCandidates(r, Math.floor(total / 12), total % 12, s.d);
    }
  }
  const months = uniqueSorted(r.months?.length ? r.months.map((m) => m - 1) : [s.m]);
  for (let k = skip(366); ; k++) for (const m of months) yield* monthCandidates(r, s.y + k * step, m, s.d);
}

export function occurrenceDays(start: string, r: Repeat | null, fromDate: string, toDate: string): string[] {
  const startDay = toDay(start);
  const from = toDay(fromDate);
  const to = toDay(toDate);
  if (!r) return startDay >= from && startDay <= to ? [fromDay(startDay)] : [];
  const counted = r.end.type === 'count';
  const limit = r.end.type === 'count' ? r.end.count : Infinity;
  const last = r.end.type === 'until' ? Math.min(to, toDay(r.end.until)) : to;
  const out: string[] = [];
  let seen = 0;
  let guard = 0;
  for (const day of candidates(startDay, r, counted ? startDay : from)) {
    if (day > last || ++guard > MAX_PERIODS) break;
    if (day < startDay) continue;
    if (++seen > limit) break;
    if (day >= from) out.push(fromDay(day));
  }
  return out;
}

export function firstMatch(start: string, r: Repeat): string {
  const open: Repeat = { ...r, end: { type: 'never' } };
  const startDay = toDay(start);
  let guard = 0;
  for (const day of candidates(startDay, open, startDay)) {
    if (day >= startDay) return fromDay(day);
    if (++guard > 5000) break;
  }
  return fromDay(startDay);
}

export function isSingleValued(r: Repeat): boolean {
  if (r.freq === 'dates') return false;
  return (r.weekdays?.length ?? 0) <= 1 && (r.monthDays?.length ?? 0) <= 1 && (r.nth?.length ?? 0) <= 1 && (r.months?.length ?? 0) <= 1;
}

const swap = <T,>(list: T[], from: T, to: T) => [...new Set(list.map((x) => (x === from ? to : x)))];

export function nthOf(date: string): number {
  return Math.ceil(parts(toDay(date)).d / 7);
}

export function moveRepeat(r: Repeat, oldDate: string, newDate: string): Repeat {
  if (oldDate.slice(0, 10) === newDate.slice(0, 10)) return r;
  const a = toDay(oldDate);
  const b = toDay(newDate);
  const pa = parts(a);
  const pb = parts(b);
  const out: Repeat = { ...r };
  if (r.freq === 'week' && r.weekdays) out.weekdays = swap(r.weekdays, weekdayOf(a), weekdayOf(b)).sort() as Weekday[];
  if (r.freq === 'dates' && r.dates) out.dates = swap(r.dates, fromDay(a), fromDay(b)).sort();
  if (r.freq === 'month' || r.freq === 'year') {
    if (r.mode === 'nth') {
      if (typeof r.nthDay === 'number' && r.nthDay === weekdayOf(a) && (r.nth?.length ?? 0) <= 1) {
        out.nthDay = weekdayOf(b);
        const n = nthOf(newDate);
        out.nth = [r.nth?.[0] === -1 && pb.d + 7 > daysInMonth(pb.y, pb.m) ? -1 : n > 4 ? -1 : n];
      }
    } else if (r.monthDays) {
      const hit = r.monthDays.includes(pa.d) ? pa.d : Math.max(...r.monthDays);
      out.monthDays = swap(r.monthDays, hit, pb.d).sort((x, y) => x - y);
    }
    if (r.freq === 'year' && r.months) out.months = swap(r.months, pa.m + 1, pb.m + 1).sort((x, y) => x - y);
  }
  return out;
}

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const NTH_LABEL: Record<string, string> = { '1': 'first', '2': 'second', '3': 'third', '4': 'fourth', '5': 'fifth', '-1': 'last' };
export const DAY_KIND_LABEL = (k: DayKind) => (typeof k === 'number' ? WEEKDAYS[k] : k === 'weekend' ? 'weekend day' : k);

const join = (list: string[]) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);
export const ordinal = (n: number) => {
  const t = n % 100;
  const suffix = t > 10 && t < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suffix}`;
};
const niceDate = (s: string) => {
  const p = parts(toDay(s));
  return `${MONTHS[p.m]!.slice(0, 3)} ${p.d}, ${p.y}`;
};

export function describeRepeat(r: Repeat | null, start: string): string {
  if (!r) return 'Does not repeat';
  const p = parts(toDay(start));
  const every = (unit: string) => (r.interval > 1 ? `Every ${r.interval} ${unit}s` : `Every ${unit}`);
  const within = () => {
    if (r.mode === 'nth') return `on the ${join((r.nth ?? [1]).map((n) => NTH_LABEL[String(n)] ?? ordinal(n)))} ${DAY_KIND_LABEL(r.nthDay ?? 'day')}`;
    const days = r.monthDays?.length ? r.monthDays : [p.d];
    return `on the ${join(days.map((d) => (d >= 31 ? 'last day' : ordinal(d))))}`;
  };
  let text = '';
  if (r.freq === 'dates') text = `On ${new Set([start.slice(0, 10), ...(r.dates ?? [])]).size} chosen dates`;
  if (r.freq === 'day') text = every('day');
  if (r.freq === 'week') {
    const days = r.weekdays?.length ? [...r.weekdays].sort() : [weekdayOf(toDay(start))];
    if (days.join() === '1,2,3,4,5') text = r.interval > 1 ? `${every('week')} on weekdays` : 'Every weekday';
    else text = `${every('week')} on ${join(days.map((d) => WEEKDAYS[d]!))}`;
  }
  if (r.freq === 'month') text = `${every('month')} ${within()}`;
  if (r.freq === 'year') {
    const months = r.months?.length ? r.months : [p.m + 1];
    if (r.mode !== 'nth' && months.length === 1 && (r.monthDays?.length ?? 1) === 1) text = `${every('year')} on ${MONTHS[months[0]! - 1]} ${r.monthDays?.[0] ?? p.d}`;
    else text = `${every('year')} ${within()} of ${join(months.map((m) => MONTHS[m - 1]!))}`;
  }
  if (r.freq !== 'dates' && r.end.type === 'count') text += `, ${r.end.count} times`;
  if (r.freq !== 'dates' && r.end.type === 'until') text += `, until ${niceDate(r.end.until)}`;
  return text;
}
