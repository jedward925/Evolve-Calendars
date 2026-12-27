import { useMemo } from 'react';
import type { Occ } from './api.ts';
import type { ViewProps } from './Month.tsx';
import { lastDay } from './Month.tsx';
import { addDays, addMonths, dayOf, highlight, longDate, monthStart, textStyle, timeRange } from './util.ts';

export function ListView(p: ViewProps) {
  const from = monthStart(p.date);
  const to = addDays(addMonths(from, 1), -1);
  const groups = useMemo(() => {
    const map = new Map<string, Occ[]>();
    for (const o of p.events) {
      if (lastDay(o) < from || dayOf(o.start) > to) continue;
      const d = dayOf(o.start) < from ? from : dayOf(o.start);
      map.set(d, [...(map.get(d) ?? []), o]);
    }
    return [...map].sort(([a], [b]) => a.localeCompare(b)).map(([d, list]) => [d, list.sort((a, b) => p.look(a).tier - p.look(b).tier)] as const);
  }, [p.events, p.look, from, to]);
  if (!groups.length)
    return (
      <div className="list empty">
        <p>No events this month.</p>
        <button onClick={() => p.onNew(p.today.slice(0, 7) === from.slice(0, 7) ? p.today : from)}>Add an event</button>
      </div>
    );
  return (
    <div className="list" key={from}>
      {groups.map(([d, list]) => (
        <section key={d}>
          <h3 className={d === p.today ? 'today' : ''}>{longDate(d)}</h3>
          {list.map((o) => {
            const l = p.look(o);
            return (
              <button className="item" key={o.key} onClick={(e) => p.onOpen(o, e.currentTarget.getBoundingClientRect())} onDoubleClick={() => l.canEdit && p.onEdit(o)}>
                <span className="item-time" style={textStyle(l.category?.style, o.style)}>{o.allDay ? 'All day' : timeRange(o, p.clock24)}</span>
                <span className="item-main">
                  {l.mark && <i className="dot" role="img" aria-label={l.calendar?.name} style={{ background: l.mark }} />}
                  <span className="hl" style={{ ...highlight(l.category?.color), ...textStyle(l.category?.style, o.style) }}>
                    {o.title}
                  </span>
                  {lastDay(o) > dayOf(o.start) && <span className="w">until {longDate(lastDay(o))}</span>}
                  {o.location && <span className="w">@ {o.location}</span>}
                </span>
                <span className="item-cat">{[l.category?.name, l.mark && l.calendar?.name].filter(Boolean).join(' · ')}</span>
              </button>
            );
          })}
        </section>
      ))}
    </div>
  );
}
