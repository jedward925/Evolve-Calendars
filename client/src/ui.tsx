import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { fmtTime, FONTS, fontStack, hhmm, parseTime, parseTimeZone, SIZES } from './util.ts';
import { findPlaces, zoneShort, type Place } from '../../shared/zones.ts';
import type { Style } from './api.ts';

export function Dialog({ title, onClose, children, wide, footer, onSubmit }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; footer?: ReactNode; onSubmit?: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const downOutside = useRef(false);
  const label = useId();
  useEffect(() => {
    const el = ref.current!;
    if (!el.open) el.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={label}
      className={wide ? 'dialog wide' : 'dialog'}
      onCancel={(e) => {
        if (e.target !== ref.current) return;
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => (downOutside.current = e.target === ref.current)}
      onClick={(e) => e.target === ref.current && downOutside.current && !onSubmit && onClose()}
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onSubmit?.();
        }}
      >
        <header>
          <h2 id={label}>{title}</h2>
          <button type="button" className="icon" aria-label="Close" onClick={onClose}>
            <X size={20} />
          </button>
        </header>
        <div className="body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </form>
    </dialog>
  );
}

export function Field({ label, children, htmlFor }: { label: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="field">
      <label htmlFor={htmlFor}>{label}</label>
      <div className="control">{children}</div>
    </div>
  );
}

const STEPS = Array.from({ length: 48 }, (_, i) => hhmm(i * 30));
export function TimeInput({ value, onChange, onZone, clock24, label }: { value: string; onChange: (v: string) => void; onZone?: (tz: string) => void; clock24?: boolean; label: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open || !list.current) return;
    const near = STEPS.findIndex((s) => s >= value);
    const row = list.current.children[Math.max(0, near)] as HTMLElement | undefined;
    if (row) list.current.scrollTop = row.offsetTop - 60;
  }, [open]);
  const commit = () => {
    const zoned = draft === null || !onZone || parseTime(draft) ? null : parseTimeZone(draft);
    const t = draft === null ? null : (zoned?.time ?? parseTime(draft));
    if (zoned) onZone!(zoned.tz);
    if (t && t !== value) onChange(t);
    setDraft(null);
    setOpen(false);
  };
  return (
    <span className="time">
      <input
        ref={input}
        aria-label={label}
        value={draft ?? fmtTime(value, clock24)}
        onFocus={(e) => {
          e.target.select();
          setOpen(true);
        }}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setDraft(e.target.value);
          setOpen(false);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commit();
          }
          if (e.key === 'Escape' && open) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
          }
        }}
      />
      {open && (
        <div className="times" ref={list} onPointerDown={(e) => e.preventDefault()}>
          {STEPS.map((s) => (
            <button
              type="button"
              tabIndex={-1}
              key={s}
              className={s === value ? 'on' : ''}
              onClick={() => {
                onChange(s);
                setDraft(null);
                setOpen(false);
              }}
            >
              {fmtTime(s, clock24)}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

export function PlaceInput({ value, placeholder, label, id, suggested, wall, onPick }: { value: string; placeholder?: string; label: string; id?: string; suggested: Place[]; wall: string; onPick: (p: Place) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [active, setActive] = useState(-1);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();
  const open = draft !== null;
  const found = !open ? [] : draft.trim() ? findPlaces(draft) : suggested;
  useEffect(() => void list.current?.children[active]?.scrollIntoView({ block: 'nearest' }), [active, open]);
  useEffect(() => void list.current?.scrollIntoView({ block: 'nearest' }), [open, found.length]);
  const pick = (p: Place) => {
    onPick(p);
    setDraft(null);
  };
  return (
    <span className="time place">
      <input
        id={id}
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={found[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        placeholder={open ? 'Type a city or time zone' : placeholder}
        value={draft ?? value}
        onFocus={() => {
          setDraft('');
          setActive(-1);
        }}
        onClick={() => draft === null && setDraft('')}
        onChange={(e) => {
          setDraft(e.target.value);
          setActive(e.target.value.trim() ? 0 : -1);
        }}
        onBlur={() => setDraft(null)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (found[active]) pick(found[active]);
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!open) setDraft('');
            else setActive((n) => Math.max(0, Math.min(found.length - 1, n + (e.key === 'ArrowDown' ? 1 : -1))));
          } else if (e.key === 'Escape' && open) {
            e.preventDefault();
            e.stopPropagation();
            setDraft(null);
          }
        }}
      />
      {open && (
        <div className="times" ref={list} id={listId} role="listbox" aria-label={label} onPointerDown={(e) => e.preventDefault()}>
          {found.map((p, i) => (
            <button type="button" role="option" aria-selected={i === active} tabIndex={-1} key={`${p.name}${p.region}${p.tz}`} id={`${listId}-${i}`} className={i === active ? 'on' : ''} onClick={() => pick(p)}>
              <span>{p.name}</span>
              {p.region && <small>{p.region}</small>}
              <small className="zone">{zoneShort(wall, p.tz)}</small>
            </button>
          ))}
          {!found.length && <p className="hint">No place matches “{draft}”. Try the nearest big city.</p>}
        </div>
      )}
    </span>
  );
}

export function StyleBar({ value, onChange, inherited }: { value: Style; onChange: (s: Style) => void; inherited?: Style }) {
  const set = (patch: Partial<Style>) => {
    const next = { ...value, ...patch };
    for (const k of Object.keys(next) as (keyof Style)[]) if (!next[k]) delete next[k];
    onChange(next);
  };
  return (
    <div className="stylebar" role="group" aria-label="Title font and size">
      <select aria-label="Font" value={value.font ?? ''} style={{ fontFamily: fontStack(value.font ?? inherited?.font) }} onChange={(e) => set({ font: e.target.value || undefined })}>
        <option value="">{inherited?.font ?? 'Standard font'}</option>
        {FONTS.map((f) => (
          <option key={f} value={f} style={{ fontFamily: fontStack(f) }}>
            {f}
          </option>
        ))}
      </select>
      <select aria-label="Size" value={value.size ?? ''} onChange={(e) => set({ size: Number(e.target.value) || undefined })}>
        <option value="">{inherited?.size ? `Size ${inherited.size}` : 'Size'}</option>
        {SIZES.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
      <button type="button" className={value.bold ? 'tog on' : 'tog'} aria-pressed={!!value.bold} aria-label="Bold" onClick={() => set({ bold: !value.bold })}>
        <b>B</b>
      </button>
      <button type="button" className={value.italic ? 'tog on' : 'tog'} aria-pressed={!!value.italic} aria-label="Italic" onClick={() => set({ italic: !value.italic })}>
        <i>I</i>
      </button>
      <button type="button" className={value.underline ? 'tog on' : 'tog'} aria-pressed={!!value.underline} aria-label="Underline" onClick={() => set({ underline: !value.underline })}>
        <u>U</u>
      </button>
    </div>
  );
}
