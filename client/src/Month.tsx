import { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, Plus, Repeat2 } from 'lucide-react';
import type { Occ } from './api.ts';
import { addDays, dayOf, gap, highlight, longDate, monthStart, textStyle, timeRange, toDay, WEEKDAYS, weekStartOf, type Look } from './util.ts';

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
      <span style={textStyle(l.category?.style, o.style)} className="t">
        {o.title}
      </span>
      {time && !o.allDay && <span className="w"> {timeRange(o, clock24)}</span>}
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
  const moved = useRef(false);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const down = (e: React.PointerEvent, o: Occ, canEdit: boolean) => {
    moved.current = false;
    if (e.button !== 0 || e.pointerType === 'touch' || !canEdit) return;
    const { clientX: x0, clientY: y0 } = e;
    const origin = dayAt(x0, y0);
    const el = e.currentTarget as HTMLElement;
    if (!origin) return;
    let ghost: HTMLElement | null = null;
    let current: string | undefined;
    const move = (m: PointerEvent) => {
      if (!ghost) {
        if (Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return;
        moved.current = true;
        const box = el.getBoundingClientRect();
        ghost = el.cloneNode(true) as HTMLElement;
        ghost.classList.add('ghost');
        ghost.style.width = `${Math.min(box.width, 260)}px`;
        document.body.append(ghost);
        document.body.classList.add('dragging');
      }
      ghost.style.transform = `translate(${m.clientX + 8}px, ${m.clientY + 8}px)`;
      current = dayAt(m.clientX, m.clientY);
      const days = current ? toDay(current) - toDay(origin) : 0;
      setOver(current ? { from: addDays(dayOf(o.start), days), to: addDays(spanEnd(o), days), days, key: o.key } : null);
    };
    const end = (cancel: boolean) => () => {
      stop.current?.();
      if (!cancel && ghost && current && current !== origin) onMove(o, toDay(current) - toDay(origin), 0);
    };
    const up = end(false);
    const cancel = end(true);
    const key = (k: KeyboardEvent) => k.key === 'Escape' && cancel();
    stop.current = () => {
      ghost?.remove();
      document.body.classList.remove('dragging');
      setOver(null);
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', cancel);
      removeEventListener('keydown', key);
      stop.current = null;
      setTimeout(() => (moved.current = false), 0);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', cancel);
    addEventListener('keydown', key);
  };
  return { over, down, wasDrag: () => moved.current };
}

export function layoutBars(bars: Occ[], from: string, look: ViewProps['look']) {
  const placed: { a: number; b: number; lane: number }[] = [];
  return bars
    .sort((a, b) => look(a).tier - look(b).tier || a.start.localeCompare(b.start) || spanEnd(b).localeCompare(spanEnd(a)))
    .map((o) => {
      const a = Math.max(0, toDay(o.start) - toDay(from));
      const b = Math.min(6, toDay(spanEnd(o)) - toDay(from));
      const lane = Math.max(-1, ...placed.filter((x) => x.a <= b && x.b >= a).map((x) => x.lane)) + 1;
      placed.push({ a, b, lane });
      return { o, a, b, lane, cutStart: dayOf(o.start) < from, cutEnd: spanEnd(o) > addDays(from, 6) };
    });
}

export function Month(p: ViewProps) {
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
      title: o.title,
      onPointerDown: (e: React.PointerEvent) => drag.down(e, o, l.canEdit),
      onClick: (e: React.MouseEvent) => !drag.wasDrag() && p.onOpen(o, e.currentTarget.getBoundingClientRect()),
      onDoubleClick: () => l.canEdit && p.onEdit(o),
    };
  };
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
        const inWeek = p.events.filter((o) => dayOf(o.start) <= days[6]! && spanEnd(o) >= w);
        const bars = layoutBars(inWeek.filter(isBar), w, p.look);
        const lanes = Math.max(0, ...bars.map((b) => b.lane + 1));
        return (
          <div className="week" key={w} style={{ gridTemplateRows: `auto ${'auto auto '.repeat(lanes)}1fr` }}>
            {days.map((d, i) => (
              <div
                key={d}
                data-day={d}
                className={`cell${d === p.today ? ' today' : ''}${d.slice(0, 7) !== month ? ' out' : ''}${drag.over && d >= drag.over.from && d <= drag.over.to ? ' over' : ''}`}
                style={{ gridColumn: i + 1, gridRow: '1 / -1' }}
                onClick={() => !drag.wasDrag() && p.onNew(d)}
              />
            ))}
            {days.map((d, i) => (
              <div className={`date${d === p.today ? ' today' : ''}${d.slice(0, 7) !== month ? ' out' : ''}`} key={`n${d}`} style={{ gridColumn: i + 1, gridRow: 1 }}>
                <button className="daynum" aria-label={longDate(d)} onClick={() => p.onDay(d)}>
                  {Number(d.slice(8))}
                </button>
                <button className="plus" aria-label={`Add event on ${longDate(d)}`} onClick={() => p.onNew(d)}>
                  <Plus size={14} />
                </button>
              </div>
            ))}
            {bars.map(({ o, a, b, lane, cutStart, cutEnd }) => (
              <button key={o.key} {...props(o)} className={`ev bar${cutStart ? ' cut-start' : ''}${cutEnd ? ' cut-end' : ''}${drag.over?.key === o.key ? ' lifted' : ''}`} style={{ ...props(o).style, gridColumn: `${a + 1} / ${b + 2}`, gridRow: 2 * lane + 3 }}>
                <EventText o={o} l={p.look(o)} clock24={p.clock24} />
              </button>
            ))}
            {days.flatMap((d, i) => {
              const over = bars.filter((b) => b.a <= i && b.b >= i).sort((x, y) => x.lane - y.lane);
              const slots = new Map<number, Occ[]>();
              for (const o of inWeek) {
                if (isBar(o) || dayOf(o.start) !== d) continue;
                const lane = over.find((b) => p.look(b.o).tier > p.look(o).tier)?.lane ?? -1;
                slots.set(lane, [...(slots.get(lane) ?? []), o]);
              }
              return [...slots].map(([lane, mine]) => (
                <div className={lane < 0 ? 'stack' : 'stack above'} key={`s${d}${lane}`} style={{ gridColumn: i + 1, gridRow: lane < 0 ? `${2 * (over.at(-1)?.lane ?? -1) + 4} / -1` : 2 * lane + 2 }}>
                  {mine.map((o) => (
                    <button key={o.key} {...props(o)} className={`ev${drag.over?.key === o.key ? ' lifted' : ''}`}>
                      <EventText o={o} l={p.look(o)} clock24={p.clock24} />
                    </button>
                  ))}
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
