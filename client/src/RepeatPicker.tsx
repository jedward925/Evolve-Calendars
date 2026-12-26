import { Plus, X } from 'lucide-react';
import { describeRepeat, nthOf, daysInMonth, type DayKind, type Repeat, type Weekday } from '../../shared/repeat.ts';
import { addDays, addMonths, dayOf, MONTHS, shortDate, toDay, WEEKDAYS, weekdayOf } from './util.ts';

const never = { type: 'never' } as const;
export function presets(start: string): Repeat[] {
  const w = weekdayOf(toDay(start));
  const date = Number(start.slice(8, 10));
  const month = Number(start.slice(5, 7));
  const dim = daysInMonth(Number(start.slice(0, 4)), month - 1);
  const nth = nthOf(start);
  const list: Repeat[] = [
    { freq: 'day', interval: 1, end: never },
    { freq: 'week', interval: 1, weekdays: [w], end: never },
    { freq: 'week', interval: 2, weekdays: [w], end: never },
    { freq: 'week', interval: 1, weekdays: [1, 2, 3, 4, 5], end: never },
    { freq: 'month', interval: 1, mode: 'date', monthDays: [date], end: never },
  ];
  if (nth <= 4) list.push({ freq: 'month', interval: 1, mode: 'nth', nth: [nth], nthDay: w, end: never });
  if (date + 7 > dim) list.push({ freq: 'month', interval: 1, mode: 'nth', nth: [-1], nthDay: w, end: never });
  list.push({ freq: 'year', interval: 1, mode: 'date', monthDays: [date], months: [month], end: never });
  return list;
}
const same = (a: Repeat, b: Repeat) => {
  const k = (r: Repeat) => JSON.stringify([r.freq, r.interval, r.weekdays && [...r.weekdays].sort(), r.mode, r.monthDays, r.nth, r.nthDay, r.months]);
  return k(a) === k(b);
};

export function RepeatPicker({ value, start, custom, setCustom, onChange }: { value: Repeat | null; start: string; custom: boolean; setCustom: (b: boolean) => void; onChange: (r: Repeat | null) => void }) {
  const list = presets(start);
  const hit = value ? list.findIndex((p) => same(p, value)) : -1;
  const isCustom = !!value && (custom || hit < 0);
  const selected = !value ? 'none' : isCustom ? 'custom' : String(hit);
  const set = (p: Partial<Repeat>) => value && onChange({ ...value, ...p });
  return (
    <div className="repeat">
      <select
        aria-label="Repeats"
        value={selected}
        onChange={(e) => {
          const v = e.target.value;
          setCustom(v === 'custom');
          if (v === 'none') onChange(null);
          else if (v === 'custom') onChange(value ?? list[1]!);
          else onChange({ ...list[Number(v)]!, end: value && value.freq !== 'dates' ? value.end : never });
        }}
      >
        <option value="none">Does not repeat</option>
        {list.map((p, i) => (
          <option key={i} value={i}>
            {describeRepeat(p, start)}
          </option>
        ))}
        <option value="custom">Custom…</option>
      </select>
      {value && isCustom && <Custom r={value} start={start} set={set} onChange={onChange} />}
      {value && value.freq !== 'dates' && (
        <div className="row">
          <span className="lead">Ends</span>
          <select
            aria-label="Ends"
            value={value.end.type}
            onChange={(e) => {
              const t = e.target.value;
              set({ end: t === 'count' ? { type: 'count', count: 10 } : t === 'until' ? { type: 'until', until: addMonths(dayOf(start), value.freq === 'year' ? 60 : 3) } : never });
            }}
          >
            <option value="never">Never</option>
            <option value="until">On a date</option>
            <option value="count">After a number of times</option>
          </select>
          {value.end.type === 'until' && <input type="date" aria-label="Last date" value={value.end.until} min={dayOf(start)} onChange={(e) => e.target.value && set({ end: { type: 'until', until: e.target.value } })} />}
          {value.end.type === 'count' && (
            <>
              <input type="number" aria-label="Number of times" className="num" min={1} max={5000} value={value.end.count || ''} onChange={(e) => set({ end: { type: 'count', count: Number(e.target.value) } })} /> times
            </>
          )}
        </div>
      )}
      {value && isCustom && <p className="hint">{describeRepeat(value, start)}</p>}
    </div>
  );
}

function Custom({ r, start, set, onChange }: { r: Repeat; start: string; set: (p: Partial<Repeat>) => void; onChange: (r: Repeat) => void }) {
  const w = weekdayOf(toDay(start));
  const date = Number(start.slice(8, 10));
  const month = Number(start.slice(5, 7));
  const flip = <T,>(l: T[] | undefined, v: T) => (l?.includes(v) ? (l.length > 1 ? l.filter((x) => x !== v) : l) : [...(l ?? []), v]);
  const change = (freq: Repeat['freq']) => {
    const base = { freq, interval: r.interval, end: r.end };
    if (freq === 'week') onChange({ ...base, weekdays: [w] });
    else if (freq === 'month') onChange({ ...base, mode: 'date', monthDays: [date] });
    else if (freq === 'year') onChange({ ...base, mode: 'date', monthDays: [date], months: [month] });
    else if (freq === 'dates') onChange({ ...base, interval: 1, dates: [dayOf(start)], end: never });
    else onChange(base);
  };
  const dates = [...new Set([dayOf(start), ...(r.dates ?? [])])].sort();
  return (
    <div className="custom">
      <div className="row">
        {r.freq !== 'dates' && (
          <>
            <span className="lead">Every</span>
            <input type="number" aria-label="Repeat every" className="num" min={1} max={999} value={r.interval || ''} onChange={(e) => set({ interval: Number(e.target.value) })} />
          </>
        )}
        <select aria-label="Repeat unit" value={r.freq} onChange={(e) => change(e.target.value as Repeat['freq'])}>
          <option value="day">{r.interval === 1 ? 'day' : 'days'}</option>
          <option value="week">{r.interval === 1 ? 'week' : 'weeks'}</option>
          <option value="month">{r.interval === 1 ? 'month' : 'months'}</option>
          <option value="year">{r.interval === 1 ? 'year' : 'years'}</option>
          <option value="dates">dates I pick</option>
        </select>
      </div>
      {r.freq === 'week' && (
        <div className="chips" role="group" aria-label="Days of the week">
          {WEEKDAYS.map((n, i) => (
            <button type="button" key={n} aria-label={n} aria-pressed={!!r.weekdays?.includes(i as Weekday)} className={r.weekdays?.includes(i as Weekday) ? 'round on' : 'round'} onClick={() => set({ weekdays: flip(r.weekdays, i as Weekday) })}>
              {n.slice(0, 2)}
            </button>
          ))}
        </div>
      )}
      {r.freq === 'year' && (
        <div className="chips months" role="group" aria-label="Months">
          {MONTHS.map((n, i) => (
            <button type="button" key={n} aria-label={n} aria-pressed={!!r.months?.includes(i + 1)} className={r.months?.includes(i + 1) ? 'round on' : 'round'} onClick={() => set({ months: flip(r.months, i + 1) })}>
              {n.slice(0, 3)}
            </button>
          ))}
        </div>
      )}
      {(r.freq === 'month' || r.freq === 'year') && (
        <>
          <div className="row">
            <span className="lead">On</span>
            <select aria-label="On" value={r.mode ?? 'date'} onChange={(e) => (e.target.value === 'nth' ? set({ mode: 'nth', nth: [nthOf(start) > 4 ? -1 : nthOf(start)], nthDay: w, monthDays: undefined }) : set({ mode: 'date', monthDays: [date], nth: undefined, nthDay: undefined }))}>
              <option value="date">days of the month</option>
              <option value="nth">a weekday, like the second Tuesday</option>
            </select>
          </div>
          {r.mode === 'nth' ? (
            <div className="row">
              <div className="chips" role="group" aria-label="Which one">
                {([[1, 'First'], [2, 'Second'], [3, 'Third'], [4, 'Fourth'], [-1, 'Last']] as const).map(([v, n]) => (
                  <button type="button" key={v} aria-pressed={!!r.nth?.includes(v)} className={r.nth?.includes(v) ? 'pill on' : 'pill'} onClick={() => set({ nth: flip(r.nth, v) })}>
                    {n}
                  </button>
                ))}
              </div>
              <select aria-label="Kind of day" value={String(r.nthDay)} onChange={(e) => set({ nthDay: (/^\d$/.test(e.target.value) ? Number(e.target.value) : e.target.value) as DayKind })}>
                {WEEKDAYS.map((n, i) => (
                  <option key={n} value={i}>
                    {n}
                  </option>
                ))}
                <option value="weekday">weekday</option>
                <option value="weekend">weekend day</option>
                <option value="day">day</option>
              </select>
            </div>
          ) : (
            <div className="monthdays" role="group" aria-label="Days of the month">
              {Array.from({ length: 31 }, (_, i) => i + 1).map((n) => (
                <button type="button" key={n} aria-pressed={!!r.monthDays?.includes(n)} className={r.monthDays?.includes(n) ? 'round on' : 'round'} onClick={() => set({ monthDays: flip(r.monthDays, n) })}>
                  {n === 31 ? 'Last' : n}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {r.freq === 'dates' && (
        <div className="chips">
          {dates.map((d) => (
            <span className="pill on" key={d}>
              {shortDate(d)}, {d.slice(0, 4)}
              {d !== dayOf(start) && (
                <button type="button" aria-label={`Remove ${shortDate(d)}`} onClick={() => set({ dates: dates.filter((x) => x !== d) })}>
                  <X size={13} />
                </button>
              )}
            </span>
          ))}
          <span className="adddate">
            <Plus size={15} />
            <input type="date" aria-label="Add a date" key={dates.length} onBlur={(e) => e.target.value && set({ dates: [...new Set([...dates, e.target.value])].sort() })} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), e.currentTarget.blur())} defaultValue="" placeholder={addDays(dayOf(start), 1)} />
          </span>
        </div>
      )}
    </div>
  );
}
