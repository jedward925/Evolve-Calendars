import { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, Plus, Repeat2 } from 'lucide-react';
import type { Occ } from './api.ts';
import { startDrag, wasDrag } from './drag.ts';
import { addDays, dayOf, dayPart, fmtTime, gap, highlight, longDate, monthStart, textStyle, toDay, WEEKDAYS, weekStartOf, zoneTail, type Look } from './util.ts';

export interface ViewProps {
  date: string; today: string; now: string; events: Occ[]; look: (o: Occ) => Look; weekStart: number; clock24?: boolean;
  onOpen: (o: Occ, at: DOMRect) => void; onEdit: (o: Occ) => void; onNew: (start: string, end?: string, allDay?: boolean) => void; onMove: (o: Occ, days: number, minutes: number, stretch?: number) => void; onDay: (d: string) => void;
}
export const lastDay = (o: Occ) => (!o.allDay && o.end > o.start && o.end.slice(11) === '00:00' ? addDays(dayOf(o.end), -1) : dayOf(o.end));
export const isBar = (o: Occ) => lastDay(o) > dayOf(o.start) && (o.allDay || gap(o.start, o.end) >= 1440);
const spanEnd = (o: Occ) => (isBar(o) ? lastDay(o) : dayOf(o.start));

export function EventText({ o, l, clock24, time = true }: { o: Occ; l: Look; clock24?: boolean; time?: boolean }) {
  return (
    <>
      {l.mark && <i className="dot" role="img" aria-label={l.calendar?.name} style={{ background: l.mark }} />}
      <span style={textStyle(l.category?.style, o.style)} className="t">
        {time && !o.allDay && (
          <span className="clocktext">
            {fmtTime(o.start, clock24)}
            {o.end !== o.start && <span className="until"> - {fmtTime(o.end, clock24)}</span>}
            {zoneTail(o)}{' '}
          </span>
        )}
        {o.title}
      </span>
      {o.location && <span className="w"> @ {o.location}</span>}
      {(o.repeats || o.hasReminder) && (
        <span className="marks">
          {o.repeats && <Repeat2 size={11} aria-label="Repeats" />}
          {o.hasReminder && <Bell size={10} aria-label="Has a reminder" />}
        </span>
      )}
    </>
  );
}

export function dayAt(x: number, y: number): string | undefined {
  for (const el of document.elementsFromPoint(x, y)) {
    const day = (el as HTMLElement).dataset?.day;
    if (day) return day;
  }
}

export function useDayDrag(onMove: ViewProps['onMove']) {
  const [over, setOver] = useState<{ from: string; to: string; days: number; key: string } | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const down = (e: React.PointerEvent, o: Occ, canEdit: boolean) => {
    const origin = dayAt(e.clientX, e.clientY);
    if (e.button !== 0 || !canEdit || !origin) return;
    const el = e.currentTarget as HTMLElement;
    const lift = e.pointerType === 'touch' ? -44 : 8;
    let ghost: HTMLElement | null = null;
    let current: string | undefined;
    stop.current = startDrag(e, {
      move: (x, y) => {
        if (!ghost) {
          ghost = el.cloneNode(true) as HTMLElement;
          ghost.classList.add('ghost');
          ghost.style.width = `${Math.min(el.getBoundingClientRect().width, 260)}px`;
          document.body.append(ghost);
        }
        ghost.style.transform = `translate(${x + 8}px, ${y + lift}px)`;
        current = dayAt(x, y);
        const days = current ? toDay(current) - toDay(origin) : 0;
        setOver(current ? { from: addDays(dayOf(o.start), days), to: addDays(spanEnd(o), days), days, key: o.key } : null);
      },
      end: (moved) => {
        stop.current = null;
        ghost?.remove();
        setOver(null);
        if (moved && current && current !== origin) onMove(o, toDay(current) - toDay(origin), 0);
      },
    });
  };
  return { over, down, wasDrag };
}

export function layoutBars(bars: Occ[], from: string, look: ViewProps['look'], first = 0, last = 6) {
  const placed: { a: number; b: number; lane: number }[] = [];
  return bars
    .sort((a, b) => look(a).tier - look(b).tier || a.start.localeCompare(b.start) || spanEnd(b).localeCompare(spanEnd(a)))
    .map((o) => {
      const a = Math.max(first, toDay(o.start) - toDay(from));
      const b = Math.min(last, toDay(spanEnd(o)) - toDay(from));
      const lane = Math.max(-1, ...placed.filter((x) => x.a <= b && x.b >= a).map((x) => x.lane)) + 1;
      placed.push({ a, b, lane });
      return { o, a, b, lane, cutStart: dayOf(o.start) < addDays(from, first), cutEnd: spanEnd(o) > addDays(from, last) };
    });
}

export function Month(p: ViewProps & { blackout?: boolean; dayParts?: boolean }) {
  const first = weekStartOf(monthStart(p.date), p.weekStart);
  const month = p.date.slice(0, 7);
  const drag = useDayDrag(p.onMove);
  const weeks = useMemo(() => {
    const out: string[] = [];
    for (let d = first; d.slice(0, 7) <= month || d === first; d = addDays(d, 7)) out.push(d);
    return out;
  }, [first, month]);
  const heads = Array.from({ length: 7 }, (_, i) => WEEKDAYS[(p.weekStart + i) % 7]!);
  const props = (o: Occ) => {
    const l = p.look(o);
    return {
      style: highlight(l.category?.color),
      title: l.mark ? `${o.title} (${l.calendar?.name})` : o.title,
      onPointerDown: (e: React.PointerEvent) => drag.down(e, o, l.canEdit),
      onClick: (e: React.MouseEvent) => !drag.wasDrag() && p.onOpen(o, e.currentTarget.getBoundingClientRect()),
      onDoubleClick: () => l.canEdit && p.onEdit(o),
    };
  };
  const chip = (o: Occ) => (
    <button key={o.key} {...props(o)} className={`ev${drag.over?.key === o.key ? ' lifted' : ''}`}>
      <EventText o={o} l={p.look(o)} clock24={p.clock24} />
    </button>
  );
  return (
    <div className="month" key={month}>
      <div className="heads">
        {heads.map((h) => (
          <div key={h}>
            <span className="full">{h}</span>
            <span className="abbr">{h.slice(0, 3)}</span>
          </div>
        ))}
      </div>
      {weeks.map((w) => {
        const days = Array.from({ length: 7 }, (_, i) => addDays(w, i));
        const black = (d: string) => !!p.blackout && d.slice(0, 7) !== month;
        const open = days.filter((d) => !black(d));
        const inWeek = p.events.filter((o) => dayOf(o.start) <= open.at(-1)! && spanEnd(o) >= open[0]!);
        const bars = layoutBars(inWeek.filter((o) => isBar(o) || (p.dayParts && o.allDay)), w, p.look, days.indexOf(open[0]!), days.indexOf(open.at(-1)!));
        const lanes = Math.max(0, ...bars.map((b) => b.lane + 1));
        return (
          <div className="week" key={w} style={{ gridTemplateRows: p.dayParts ? `repeat(${2 * lanes + 1}, min-content) repeat(3, auto)` : `auto ${'auto auto '.repeat(lanes)}1fr` }}>
            {days.map((d, i) => black(d) ? <div key={d} className="cell black" style={{ gridColumn: i + 1, gridRow: '1 / -1' }} /> : (
              <div
                key={d}
                data-day={d}
                className={`cell${d === p.today ? ' today' : ''}${d.slice(0, 7) !== month ? ' out' : ''}${drag.over && d >= drag.over.from && d <= drag.over.to ? ' over' : ''}`}
                style={{ gridColumn: i + 1, gridRow: '1 / -1' }}
                onClick={() => !drag.wasDrag() && p.onNew(d)}
              />
            ))}
            {days.map((d, i) => !black(d) && (
              <div className={`date${d === p.today ? ' today' : ''}${d.slice(0, 7) !== month ? ' out' : ''}`} key={`n${d}`} style={{ gridColumn: i + 1, gridRow: 1 }}>
                <button className="daynum" aria-label={longDate(d)} onClick={() => p.onDay(d)}>
                  {Number(d.slice(8))}
                </button>
                <button className="plus" aria-label={`Add event on ${longDate(d)}`} onClick={() => p.onNew(d)}>
                  <Plus size={14} />
                </button>
              </div>
            ))}
            {bars.map(({ o, a, b, lane, cutStart, cutEnd }) => !isBar(o) ? (
              <div className="stack above" key={o.key} style={{ gridColumn: a + 1, gridRow: 2 * lane + 3 }}>
                {chip(o)}
              </div>
            ) : (
              <button key={o.key} {...props(o)} className={`ev bar${cutStart ? ' cut-start' : ''}${cutEnd ? ' cut-end' : ''}${drag.over?.key === o.key ? ' lifted' : ''}`} style={{ ...props(o).style, gridColumn: `${a + 1} / ${b + 2}`, gridRow: 2 * lane + 3 }}>
                <EventText o={o} l={p.look(o)} clock24={p.clock24} />
              </button>
            ))}
            {days.flatMap((d, i) => {
              if (black(d)) return [];
              if (p.dayParts) {
                const timed = inWeek.filter((o) => !o.allDay && !isBar(o) && dayOf(o.start) === d);
                return ['morning', 'afternoon', 'evening'].map((part, n) => (
                  <div className={`stack part ${part}`} key={`p${d}${n}`} style={{ gridColumn: i + 1, gridRow: 2 * lanes + 2 + n }}>
                    {timed.filter((o) => dayPart(o.start) === n).map(chip)}
                  </div>
                ));
              }
              const over = bars.filter((b) => b.a <= i && b.b >= i).sort((x, y) => x.lane - y.lane);
              const slots = new Map<number, Occ[]>();
              for (const o of inWeek) {
                if (isBar(o) || dayOf(o.start) !== d) continue;
                const lane = over.find((b) => p.look(b.o).tier > p.look(o).tier)?.lane ?? -1;
                slots.set(lane, [...(slots.get(lane) ?? []), o]);
              }
              return [...slots].map(([lane, mine]) => (
                <div className={lane < 0 ? 'stack' : 'stack above'} key={`s${d}${lane}`} style={{ gridColumn: i + 1, gridRow: lane < 0 ? `${2 * (over.at(-1)?.lane ?? -1) + 4} / -1` : 2 * lane + 2 }}>
                  {mine.map(chip)}
                </div>
              ));
            })}
          </div>
        );
      })}
    </div>
  );
}

export function MiniMonth({ date, today, weekStart, onDay, onMonth }: { date: string; today: string; weekStart: number; onDay: (d: string) => void; onMonth: () => void }) {
  const month = date.slice(0, 7);
  const first = weekStartOf(monthStart(date), weekStart);
  return (
    <div className="mini">
      <button className="mini-title" onClick={onMonth}>
        {new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })}
      </button>
      <div className="mini-grid">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i}>{WEEKDAYS[(weekStart + i) % 7]![0]}</span>
        ))}
        {Array.from({ length: 42 }, (_, i) => addDays(first, i)).map((d) =>
          d.slice(0, 7) === month ? (
            <button key={d} tabIndex={-1} className={d === today ? 'today' : ''} aria-label={longDate(d)} onClick={() => onDay(d)}>
              {Number(d.slice(8))}
            </button>
          ) : (
            <span key={d} />
          ),
        )}
      </div>
    </div>
  );
}
