import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Layers, Users } from 'lucide-react';
import type { Calendar } from './api.ts';
import { ownerOf } from './util.ts';

export function Picker({ calendars, onShow, onShare }: { calendars: Calendar[]; onShow: (ids: number[]) => void; onShare: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const shown = calendars.filter((c) => c.shown);
  const label = shown.length === 1 ? shown[0]!.name : shown.length === calendars.length ? 'All calendars' : `${shown.length} calendars`;
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    addEventListener('pointerdown', out);
    addEventListener('keydown', esc);
    return () => {
      removeEventListener('pointerdown', out);
      removeEventListener('keydown', esc);
    };
  }, [open]);
  const only = (id: number) => {
    onShow([id]);
    setOpen(false);
  };
  const toggle = (c: Calendar) => onShow(calendars.filter((x) => (x.id === c.id ? !x.shown : x.shown)).map((x) => x.id));
  const groups = [
    { name: 'My calendars', list: calendars.filter((c) => c.role === 'owner') },
    { name: 'Shared with me', list: calendars.filter((c) => c.role !== 'owner') },
  ].filter((g) => g.list.length);
  return (
    <div className="picker" ref={box}>
      <button ref={button} className="picked" aria-expanded={open} aria-haspopup="dialog" aria-label={`Calendars in view: ${shown.map((c) => c.name).join(', ')}`} onClick={() => setOpen(!open)}>
        {shown.length > 1 ? <Layers size={16} /> : shown[0] && <i className="dot" style={{ background: shown[0].mark }} />}
        <span>{label}</span>
        <ChevronDown size={16} />
      </button>
      {open && (
        <div className="picks" role="dialog" aria-label="Choose calendars">
          <p className="hint">Click a name to see that calendar by itself. Tick boxes to see several together.</p>
          {groups.map((g) => (
            <section key={g.name}>
              <h2>{g.name}</h2>
              {g.list.map((c) => (
                <div className="pick" key={c.id}>
                  <label title={c.shown && shown.length === 1 ? 'At least one calendar stays in view' : undefined}>
                    <input type="checkbox" aria-label={`Include ${c.name}`} checked={c.shown} disabled={c.shown && shown.length === 1} onChange={() => toggle(c)} />
                  </label>
                  <button aria-label={`See only ${c.name}`} onClick={() => only(c.id)}>
                    <i className="dot" style={{ background: c.mark }} />
                    <span className="pickname">
                      {c.name}
                      {c.role !== 'owner' && (
                        <small>
                          {ownerOf(c)}
                          {c.role === 'viewer' ? ', view only' : ''}
                        </small>
                      )}
                    </span>
                    {c.shown && shown.length === 1 && <Check size={16} />}
                  </button>
                </div>
              ))}
            </section>
          ))}
          <div className="pickfoot">
            {calendars.length > 1 && (
              <button className="quiet" disabled={shown.length === calendars.length} onClick={() => onShow(calendars.map((c) => c.id))}>
                <Layers size={16} /> See all together
              </button>
            )}
            <button className="quiet" onClick={() => {
              setOpen(false);
              onShare();
            }}>
              <Users size={16} /> Share or add a calendar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
