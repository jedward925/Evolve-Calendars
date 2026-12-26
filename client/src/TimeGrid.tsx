import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Occ } from './api.ts';
import { EventText, isBar, lastDay, layoutBars, useDayDrag, type ViewProps } from './Month.tsx';
import { addDays, dayOf, fmtTime, gap, hhmm, highlight, longDate, minutesOf, shift, toDay, WEEKDAYS, weekdayOf, weekStartOf } from './util.ts';

const HOUR = 52;
const SNAP = 15;
const px = (min: number) => (min / 60) * HOUR;

interface Seg { o: Occ; top: number; bottom: number; col: number; cols: number; head: boolean; tail: boolean }
function layoutDay(events: Occ[], day: string): Seg[] {
  const segs = events
    .filter((o) => dayOf(o.start) <= day && lastDay(o) >= day)
    .map((o) => {
      const head = dayOf(o.start) === day;
      const tail = lastDay(o) === day;
      const top = head ? minutesOf(o.start) : 0;
      const bottom = !tail || o.end.slice(11) === '00:00' && o.end > o.start ? 1440 : minutesOf(o.end);
      return { o, top, bottom: Math.max(bottom, top + 25), col: 0, cols: 1, head, tail };
    })
    .sort((a, b) => a.top - b.top || b.bottom - a.bottom);
  let group: Seg[] = [];
  let until = -1;
  const close = () => {
    const n = Math.max(0, ...group.map((s) => s.col + 1));
    group.forEach((s) => (s.cols = n));
    group = [];
  };
  for (const s of segs) {
    if (s.top >= until) close();
    const taken = new Set(group.filter((g) => g.bottom > s.top).map((g) => g.col));
    while (taken.has(s.col)) s.col++;
    group.push(s);
    until = Math.max(until, s.bottom);
  }
  close();
  return segs;
}

interface Drag { kind: 'move' | 'stretch' | 'new'; o?: Occ; start: string; end: string }

export function TimeGrid(p: ViewProps & { count: 1 | 7 }) {
  const from = p.count === 7 ? weekStartOf(p.date, p.weekStart) : p.date;
  const days = Array.from({ length: p.count }, (_, i) => addDays(from, i));
  const scroller = useRef<HTMLDivElement>(null);
  const cols = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragged = useRef(false);
  const cleanup = useRef<(() => void) | null>(null);
  const dayDrag = useDayDrag(p.onMove);
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = px(7 * 60) - 10;
  }, []);
  useEffect(() => () => cleanup.current?.(), []);

  const at = (x: number, y: number) => {
    const box = cols.current!.getBoundingClientRect();
    const day = Math.min(p.count - 1, Math.max(0, Math.floor(((x - box.left) / box.width) * p.count)));
    return { day: days[day]!, min: Math.min(1440, Math.max(0, ((y - box.top) / HOUR) * 60)) };
  };
  const begin = (e: React.PointerEvent, kind: Drag['kind'], o?: Occ) => {
    dragged.current = false;
    if (e.button !== 0 || e.pointerType === 'touch') return;
    const a = at(e.clientX, e.clientY);
    const { clientX: x0, clientY: y0 } = e;
    let live: Drag | null = null;
    const move = (m: PointerEvent) => {
      if (!live && Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return;
      dragged.current = true;
      const b = at(m.clientX, m.clientY);
      const snap = (n: number) => Math.round(n / SNAP) * SNAP;
      if (kind === 'new') {
        const lo = Math.floor(Math.min(a.min, b.min) / SNAP) * SNAP;
        const hi = Math.max(lo + SNAP, Math.ceil(Math.max(a.min, b.min) / SNAP) * SNAP);
        live = { kind, start: shift(`${a.day}T00:00`, lo), end: shift(`${a.day}T00:00`, hi) };
      } else if (kind === 'move') {
        const by = snap(b.min - a.min) + (toDay(b.day) - toDay(a.day)) * 1440;
        live = { kind, o, start: shift(o!.start, by), end: shift(o!.end, by) };
      } else {
        const end = shift(`${b.day}T00:00`, snap(b.min));
        live = { kind, o, start: o!.start, end: end > shift(o!.start, SNAP) ? end : shift(o!.start, SNAP) };
      }
      setDrag(live);
      document.body.classList.add('dragging');
    };
    const finish = (cancel: boolean) => () => {
      cleanup.current?.();
      if (cancel || !live) return;
      if (kind === 'new') p.onNew(live.start, live.end);
      if (kind === 'move' && live.start !== o!.start) {
        const total = gap(o!.start, live.start);
        const n = toDay(live.start) - toDay(o!.start);
        p.onMove(o!, n, total - n * 1440);
      }
      if (kind === 'stretch' && live.end !== o!.end) p.onMove(o!, 0, 0, gap(o!.end, live.end));
    };
    const up = finish(false);
    const cancel = finish(true);
    const key = (k: KeyboardEvent) => k.key === 'Escape' && cancel();
    cleanup.current = () => {
      setDrag(null);
      document.body.classList.remove('dragging');
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', cancel);
      removeEventListener('keydown', key);
      cleanup.current = null;
      setTimeout(() => (dragged.current = false), 0);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', cancel);
    addEventListener('keydown', key);
  };

  const inRange = (o: Occ) => dayOf(o.start) <= days[days.length - 1]! && lastDay(o) >= from;
  const top = p.events.filter((o) => inRange(o) && (o.allDay || isBar(o)));
  const bars = layoutBars([...top], from).map((b) => ({ ...b, b: Math.min(b.b, p.count - 1) }));
  const lanes = Math.max(1, ...bars.map((b) => b.lane + 1));
  const timed = p.events.filter((o) => inRange(o) && !o.allDay && !isBar(o));
  const grid = { gridTemplateColumns: `repeat(${p.count}, minmax(0, 1fr))` };
  return (
    <div className={`timegrid n${p.count}`} ref={scroller} key={from}>
      <div className="tg-head">
        <div className="gutter" />
        <div className="tg-days" style={grid}>
          {days.map((d) => (
            <button key={d} className={d === p.today ? 'today' : ''} onClick={() => p.onDay(d)}>
              <span className="full">{WEEKDAYS[weekdayOf(toDay(d))]}</span>
              <span className="abbr">{WEEKDAYS[weekdayOf(toDay(d))]!.slice(0, 3)}</span> <b>{Number(d.slice(8))}</b>
            </button>
          ))}
        </div>
        <div className="gutter allday">All day</div>
        <div className="tg-all" style={{ ...grid, gridTemplateRows: `repeat(${lanes}, auto) minmax(8px, 1fr)` }}>
          {days.map((d, i) => (
            <div key={d} data-day={d} className={`cell${d === p.today ? ' today' : ''}${dayDrag.over && d >= dayDrag.over.from && d <= dayDrag.over.to ? ' over' : ''}`} style={{ gridColumn: i + 1, gridRow: '1 / -1' }} onClick={() => !dayDrag.wasDrag() && p.onNew(d, d, true)} />
          ))}
          {bars.map(({ o, a, b, lane, cutStart, cutEnd }) => {
            const l = p.look(o);
            return (
              <button
                key={o.key}
                className={`ev bar${cutStart ? ' cut-start' : ''}${cutEnd ? ' cut-end' : ''}`}
                style={{ ...highlight(l.category?.color), gridColumn: `${a + 1} / ${b + 2}`, gridRow: lane + 1 }}
                onPointerDown={(e) => dayDrag.down(e, o, l.canEdit)}
                onClick={(e) => !dayDrag.wasDrag() && p.onOpen(o, e.currentTarget.getBoundingClientRect())}
                onDoubleClick={() => l.canEdit && p.onEdit(o)}
              >
                <EventText o={o} l={l} clock24={p.clock24} />
              </button>
            );
          })}
        </div>
      </div>
      <div className="tg-body" style={{ height: px(1440) }}>
        <div className="gutter">
          {Array.from({ length: 23 }, (_, i) => (
            <span key={i} style={{ top: px((i + 1) * 60) }}>
              {p.clock24 ? hhmm((i + 1) * 60) : fmtTime(hhmm((i + 1) * 60)).replace(':00', '')}
            </span>
          ))}
        </div>
        <div className="tg-cols" ref={cols} style={{ ...grid, backgroundSize: `100% ${HOUR}px` }}>
          {days.map((d) => (
            <div
              key={d}
              className={`tg-col${d === p.today ? ' today' : ''}`}
              role="group"
              aria-label={longDate(d)}
              onPointerDown={(e) => e.target === e.currentTarget && begin(e, 'new')}
              onClick={(e) => {
                if (e.target !== e.currentTarget || dragged.current) return;
                const m = Math.floor(at(e.clientX, e.clientY).min / 30) * 30;
                p.onNew(shift(`${d}T00:00`, m), shift(`${d}T00:00`, m + 60));
              }}
            >
              {layoutDay(timed, d).map((s) => {
                const l = p.look(s.o);
                const h = px(s.bottom - s.top) - 2;
                return (
                  <button
                    key={s.o.key}
                    className={`ev block${drag?.o?.key === s.o.key ? ' lifted' : ''}${h < 40 ? ' short' : ''}`}
                    title={`${s.o.title} ${fmtTime(s.o.start, p.clock24)}`}
                    style={{ ...highlight(l.category?.color), top: px(s.top), height: h, left: `calc(${(s.col / s.cols) * 100}% + 2px)`, width: `calc(${100 / s.cols}% - 5px)` }}
                    onPointerDown={(e) => l.canEdit && begin(e, 'move', s.o)}
                    onClick={(e) => !dragged.current && p.onOpen(s.o, e.currentTarget.getBoundingClientRect())}
                    onDoubleClick={() => l.canEdit && p.onEdit(s.o)}
                  >
                    <EventText o={s.o} l={l} clock24={p.clock24} />
                    {l.canEdit && s.tail && (
                      <i
                        className="stretch"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          begin(e, 'stretch', s.o);
                        }}
                      />
                    )}
                  </button>
                );
              })}
              {drag && layoutDay([{ ...(drag.o ?? { key: 'new', title: 'New event', location: '', style: {}, calendarId: 0, categoryId: null }), allDay: false, repeats: false, hasReminder: false, start: drag.start, end: drag.end } as Occ], d).map((s) => (
                <div key="drag" className="ev block live" style={{ ...highlight(drag.o ? p.look(drag.o).category?.color : undefined), top: px(s.top), height: px(s.bottom - s.top) - 2, left: 2, right: 3 }}>
                  <EventText o={s.o} l={{ canEdit: true }} clock24={p.clock24} />
                </div>
              ))}
              {d === p.today && <div className="nowline" style={{ top: px(minutesOf(p.now)) }} />}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
