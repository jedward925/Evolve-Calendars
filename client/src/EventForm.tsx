import { lazy, Suspense, useRef, useState } from 'react';
import { Bell, Copy, Mail, Plus, Settings2, Trash2, X } from 'lucide-react';
import { moveRepeat } from '../../shared/repeat.ts';
import type { Detail, Reminder, State } from './api.ts';
import { BROAD_PLACES, convert, zoneName, zoneShort, type Place } from '../../shared/zones.ts';
import { Dialog, Field, PlaceInput, StyleBar, TimeInput } from './ui.tsx';
import { RepeatPicker } from './RepeatPicker.tsx';
import { addDays, DAY_LEADS, dayOf, gap, highlight, hhmm, LEADS, leadText, PLAIN, shift, shortDate, textStyle, timeRange, toDay } from './util.ts';

const Notes = lazy(() => import('./Notes.tsx'));

export function EventForm({ initial, state, onSave, onDelete, onCopy, onClose, onColors, onPlaces, busy, error }: {
  initial: Detail; state: State; busy: boolean; error: string; onSave: (d: Detail) => void; onDelete?: () => void; onCopy?: (d: Detail) => void; onClose: () => void; onColors: (calendarId: number) => void; onPlaces: (places: Place[]) => void;
}) {
  const [d, setD] = useState(initial);
  const [custom, setCustom] = useState(false);
  const [noEnd, setNoEnd] = useState(!initial.allDay && initial.start === initial.end);
  const [birthday, setBirthday] = useState(false);
  const [asking, setAsking] = useState(false);
  const [guest, setGuest] = useState('');
  const [guestError, setGuestError] = useState('');
  const [time, setTime] = useState(initial.allDay ? '09:00' : initial.start.slice(11));
  const first = useRef(JSON.stringify(initial));
  const clock24 = state.user.prefs.clock24;
  const editable = state.calendars.filter((c) => c.role !== 'viewer');
  const cal = state.calendars.find((c) => c.id === d.calendarId);
  const cat = cal?.categories.find((c) => c.id === d.categoryId);
  const set = (p: Partial<Detail>) => setD((x) => ({ ...x, ...p }));
  const startDay = dayOf(d.start);
  const places = state.user.prefs.places ?? [];
  const setZone = (tz: string) => set({ tz });
  const inZone = (tz: string) => {
    const there = { allDay: false, start: convert(d.start, d.tz, tz), end: convert(d.end, d.tz, tz) };
    return { time: timeRange(there, clock24), day: shortDate(there.start), zone: zoneShort(there.start, tz) };
  };
  const away = !d.allDay && d.tz !== state.user.tz ? inZone(state.user.tz) : null;

  const setStart = (start: string) =>
    setD((x) => {
      const repeat = x.repeat && moveRepeat(x.repeat, x.start, start);
      if (x.allDay) return { ...x, start, end: addDays(x.end, toDay(start) - toDay(x.start)), repeat };
      return { ...x, start, end: shift(start, gap(x.start, x.end)), repeat };
    });
  const setEnd = (end: string) => setD((x) => ({ ...x, end: end < x.start ? x.start : end }));
  const setAllDay = (on: boolean) => {
    if (on) {
      setTime(d.start.slice(11));
      set({ allDay: true, start: dayOf(d.start), end: dayOf(d.end), reminders: d.reminders.map((r) => ({ ...r, minutes: r.minutes >= 1440 ? r.minutes - 540 : -540 })).filter(unique) });
    } else {
      const start = `${dayOf(d.start)}T${time}`;
      set({ allDay: false, start, end: dayOf(d.end) === dayOf(d.start) ? shift(start, noEnd ? 0 : 60) : `${dayOf(d.end)}T${time}`, reminders: d.reminders.map((r) => ({ ...r, minutes: r.minutes > 0 ? r.minutes + 540 : 60 })).filter(unique) });
    }
  };
  const makeBirthday = (on: boolean) => {
    setBirthday(on);
    if (!on) return void setD({ ...initial, title: d.title, notes: d.notes, calendarId: d.calendarId, remindEmails: d.remindEmails, emailNotes: d.emailNotes });
    const pink = cal?.categories.find((c) => /birthday/i.test(c.name));
    setCustom(false);
    set({
      allDay: true, start: startDay, end: startDay, categoryId: pink?.id ?? d.categoryId, reminders: [{ minutes: -540, alert: true, email: state.mailOn }, { minutes: 9540, alert: true, email: state.mailOn }],
      repeat: { freq: 'year', interval: 1, mode: 'date', monthDays: [Number(startDay.slice(8))], months: [Number(startDay.slice(5, 7))], end: { type: 'never' } },
    });
  };
  const close = () => ((JSON.stringify(d) !== first.current && !birthday) || guest.trim() ? setAsking(true) : onClose());
  const leads = d.allDay ? DAY_LEADS : LEADS;
  const setReminder = (i: number, p: Partial<Reminder>) => set({ reminders: d.reminders.map((r, n) => (n === i ? { ...r, ...p } : r)) });
  const members = cal?.members ?? [];
  const nextReminder = (): Reminder => {
    const order = d.allDay ? [-540, 900, 9540, 2340, 3780, 19620, 42660] : [60, 1440, 15, 30, 10080, 10, 120, 0, 5, 240];
    return { minutes: order.find((m) => !d.reminders.some((r) => r.minutes === m)) ?? 2880, alert: true, email: state.mailOn };
  };
  const withGuest = (): Detail | null => {
    const mail = guest.trim().toLowerCase();
    if (!mail) return d;
    const member = members.find((m) => m.email.toLowerCase() === mail);
    const problem = !/^[^\s@<>,;:"']+@[^\s@<>,;:"']+\.[^\s@<>,;:"']+$/.test(mail) ? 'That email address does not look right.' : member ? `${member.id === state.user.id ? 'You are' : `${member.name} is`} already on this calendar.` : '';
    setGuestError(problem);
    if (problem) return null;
    const next = { ...d, remindEmails: [...new Set([...d.remindEmails, mail])], reminders: d.reminders.length ? d.reminders : [nextReminder()] };
    setD(next);
    setGuest('');
    return next;
  };
  const save = () => {
    const next = withGuest();
    if (next) onSave(next);
  };

  return (
    <Dialog
      wide
      title={initial.id ? 'Edit event' : 'New event'}
      onClose={close}
      onSubmit={() => !busy && save()}
      footer={
        asking ? (
          <>
            <span className="grow">Close without saving your changes?</span>
            <button type="button" onClick={() => setAsking(false)}>
              Keep editing
            </button>
            <button type="button" className="danger" onClick={onClose}>
              Discard changes
            </button>
          </>
        ) : (
          <>
            {onDelete && (
              <button type="button" className="quiet danger" onClick={onDelete}>
                <Trash2 size={16} /> Delete
              </button>
            )}
            {onCopy && (
              <button type="button" className="quiet" onClick={() => onCopy(d)}>
                <Copy size={16} /> Copy
              </button>
            )}
            <span className="grow error" role="alert">
              {error}
            </span>
            <button type="button" onClick={close}>
              Cancel
            </button>
            <button type="submit" className="primary" disabled={busy}>
              Save
            </button>
          </>
        )
      }
    >
      <div className="columns">
        <section>
          {!initial.id && (
            <div className="segment" role="group" aria-label="Kind of event">
              <button type="button" aria-pressed={!birthday} onClick={() => birthday && makeBirthday(false)}>
                Event
              </button>
              <button type="button" aria-pressed={birthday} onClick={() => !birthday && makeBirthday(true)}>
                Birthday
              </button>
            </div>
          )}
          <Field label="Title" htmlFor="title">
            <input id="title" autoFocus autoComplete="off" maxLength={300} className="title-input" placeholder={birthday ? "Maria's birthday" : ''} value={d.title} style={{ ...highlight(cat?.color ?? PLAIN), ...textStyle(cat?.style, d.style) }} onChange={(e) => set({ title: e.target.value })} />
            <StyleBar value={d.style} inherited={cat?.style} onChange={(style) => set({ style })} />
          </Field>
          <Field label="Color">
            <div className="catpick" role="radiogroup" aria-label="Color">
              {cal?.categories.map((c) => (
                <button type="button" role="radio" aria-checked={c.id === d.categoryId} key={c.id} className={c.id === d.categoryId ? 'cat on' : 'cat'} style={highlight(c.color)} onClick={() => set({ categoryId: c.id })}>
                  {c.name}
                </button>
              ))}
              <button type="button" role="radio" aria-checked={!d.categoryId} className={d.categoryId ? 'cat' : 'cat on'} style={highlight(PLAIN)} onClick={() => set({ categoryId: null })}>
                None
              </button>
              {cal && (
                <button type="button" className="icon" aria-label="Edit colors" title="Edit colors" onClick={() => onColors(cal.id)}>
                  <Settings2 size={17} />
                </button>
              )}
            </div>
          </Field>
          <Field label="When">
            <div className="row">
              <label className="check">
                <input type="checkbox" checked={d.allDay} onChange={(e) => setAllDay(e.target.checked)} /> All day
              </label>
              {!d.allDay && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={noEnd}
                    onChange={(e) => {
                      setNoEnd(e.target.checked);
                      set({ end: e.target.checked ? d.start : shift(d.start, 60) });
                    }}
                  />{' '}
                  No end time
                </label>
              )}
            </div>
            <div className="when">
              <span>Start</span>
              <input type="date" aria-label="Start date" value={startDay} onChange={(e) => e.target.value && setStart(e.target.value + d.start.slice(10))} />
              {!d.allDay && <TimeInput label="Start time" clock24={clock24} onZone={setZone} value={d.start.slice(11)} onChange={(t) => setStart(`${startDay}T${t}`)} />}
            </div>
            {!(noEnd && !d.allDay) && (
              <div className="when">
                <span>End</span>
                <input type="date" aria-label="End date" value={dayOf(d.end)} min={startDay} onChange={(e) => e.target.value && setEnd(e.target.value + d.end.slice(10))} />
                {!d.allDay && (
                  <TimeInput
                    label="End time"
                    clock24={clock24}
                    onZone={setZone}
                    value={d.end.slice(11)}
                    onChange={(t) => {
                      const end = `${dayOf(d.end)}T${t}`;
                      setEnd(end < d.start && dayOf(d.end) === startDay ? shift(end, 1440) : end);
                    }}
                  />
                )}
              </div>
            )}
            {!d.allDay && (
              <div className="when zoned">
                <span>Zone</span>
                <PlaceInput label="Time zone of the event" value={zoneName(d.start, d.tz)} wall={d.start} suggested={[{ name: state.user.prefs.tzFixed ? 'My time zone' : 'Where I am now', region: '', tz: state.user.tz }, ...BROAD_PLACES]} onPick={(p) => setZone(p.tz)} />
              </div>
            )}
            {away && (
              <p className="notice" role="status">
                {state.user.prefs.ownZone ? 'In your time zone this is' : 'Your calendar shows this at'} <b>{away.time} {away.zone}</b> on {away.day}.
              </p>
            )}
          </Field>
          <Field label="Location" htmlFor="location">
            <input id="location" maxLength={300} value={d.location} onChange={(e) => set({ location: e.target.value })} />
          </Field>
          {!d.allDay && (
            <Field label="Time zone converter" htmlFor="converter">
              {places.length > 0 && (
                <ul className="places">
                  {places.map((p, i) => {
                    const there = inZone(p.tz);
                    return (
                      <li key={`${p.name}${p.region}${p.tz}`}>
                        <span className="grow">
                          <b>{p.name}</b>
                          <small>{[p.region, there.zone].filter(Boolean).join(' · ')}</small>
                        </span>
                        <span className="there">
                          <b>{there.time}</b>
                          <small>{there.day}</small>
                        </span>
                        <button type="button" className="icon" aria-label={`Remove ${p.name}`} title="Remove" onClick={() => onPlaces(places.filter((_, n) => n !== i))}>
                          <X size={16} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {places.length < 20 && (
                <PlaceInput
                  id="converter"
                  label="Add a place to the time zone converter"
                  placeholder="Add a city to see its time"
                  value=""
                  wall={d.start}
                  suggested={BROAD_PLACES}
                  onPick={(p) => !places.some((x) => x.name === p.name && x.region === p.region && x.tz === p.tz) && onPlaces([...places, p])}
                />
              )}
            </Field>
          )}
          {editable.length > 1 && (
            <Field label="Calendar" htmlFor="calendar">
              <select
                id="calendar"
                value={d.calendarId}
                onChange={(e) => {
                  const next = editable.find((c) => c.id === Number(e.target.value))!;
                  set({ calendarId: next.id, categoryId: next.categories.find((c) => c.name === cat?.name)?.id ?? next.categories[0]?.id ?? null, remindWho: null });
                }}
              >
                {editable.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </section>
        <section>
          <Field label="Repeats">
            <RepeatPicker value={d.repeat} start={d.start} custom={custom} setCustom={setCustom} onChange={(repeat) => set({ repeat })} />
          </Field>
          <Field label="Reminders">
            {d.reminders.map((r, i) => (
              <div className="row reminder" key={i}>
                <select aria-label="When to remind" value={r.minutes} onChange={(e) => setReminder(i, { minutes: Number(e.target.value) })}>
                  {!leads.some(([m]) => m === r.minutes) && <option value={r.minutes}>{leadText(r.minutes, d.allDay)}</option>}
                  {leads.map(([m, t]) => (
                    <option key={m} value={m} disabled={m !== r.minutes && d.reminders.some((x) => x.minutes === m)}>
                      {t}
                    </option>
                  ))}
                </select>
                <button type="button" className={r.email ? 'tog on' : 'tog'} aria-pressed={r.email} onClick={() => (r.alert || !r.email) && setReminder(i, { email: !r.email })}>
                  <Mail size={15} /> Email
                </button>
                <button type="button" className={r.alert ? 'tog on' : 'tog'} aria-pressed={r.alert} onClick={() => (r.email || !r.alert) && setReminder(i, { alert: !r.alert })}>
                  <Bell size={15} /> Alert
                </button>
                <button type="button" className="icon" aria-label="Remove reminder" onClick={() => set({ reminders: d.reminders.filter((_, n) => n !== i) })}>
                  <X size={16} />
                </button>
              </div>
            ))}
            {d.reminders.length < 10 && (
              <button
                type="button"
                className="quiet"
                onClick={() => set({ reminders: [...d.reminders, nextReminder()] })}
              >
                <Plus size={16} /> Add reminder
              </button>
            )}
            {(d.reminders.some((r) => r.email) || d.remindEmails.length > 0) && !state.mailOn && <p className="hint">{state.user.admin ? 'Emails start once you set up email sending in Settings.' : 'Emails start once email sending is set up for this calendar.'}</p>}
            {d.reminders.length > 0 && (members.length > 1 || d.remindEmails.length > 0) && (
              <div className="who">
                <span className="lead">Remind</span>
                {members.map((m) => {
                  const on = !d.remindWho || d.remindWho.includes(m.id);
                  return (
                    <label className="check" key={m.id}>
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => {
                          const now = d.remindWho ?? members.map((x) => x.id);
                          const next = on ? now.filter((x) => x !== m.id) : [...now, m.id];
                          set({ remindWho: next.length === members.length ? null : next });
                        }}
                      />{' '}
                      {m.id === state.user.id ? 'Me' : m.name}
                    </label>
                  );
                })}
              </div>
            )}
          </Field>
          <Field label="Email someone without an account" htmlFor="guest">
            {d.remindEmails.length > 0 && (
              <div className="chips">
                {d.remindEmails.map((mail) => (
                  <span className="pill guest" key={mail}>
                    {mail}
                    <button type="button" aria-label={`Stop emailing ${mail}`} title="Remove" onClick={() => set({ remindEmails: d.remindEmails.filter((x) => x !== mail) })}>
                      <X size={14} />
                    </button>
                  </span>
                ))}
              </div>
            )}
            {d.remindEmails.length < 20 && (
              <div className="row">
                <input
                  id="guest"
                  type="text"
                  inputMode="email"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  className="grow"
                  maxLength={200}
                  placeholder="Their email address"
                  value={guest}
                  onChange={(e) => {
                    setGuest(e.target.value);
                    setGuestError('');
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), void withGuest())}
                />
                <button type="button" disabled={!guest.trim()} onClick={withGuest}>
                  Add
                </button>
              </div>
            )}
            {guestError && (
              <p className="error" role="alert">
                {guestError}
              </p>
            )}
            {d.remindEmails.length > 0 && (
              <label className="check">
                <input type="checkbox" checked={d.emailNotes} onChange={(e) => set({ emailNotes: e.target.checked })} /> Include the notes in their email
              </label>
            )}
            {d.remindEmails.length > 0 && (
              <p className="hint">{d.reminders.length ? `They get an email at each reminder time above, with the title, time${d.emailNotes ? ', location and notes' : ' and location'}.` : 'Add a reminder above to choose when they are emailed.'}</p>
            )}
          </Field>
          <Field label="Notes">
            <Suspense fallback={<div className="notes loading" />}>
              <Notes value={initial.notes} onChange={(notes) => set({ notes })} />
            </Suspense>
          </Field>
        </section>
      </div>
    </Dialog>
  );
}
const unique = (r: Reminder, i: number, all: Reminder[]) => all.findIndex((x) => x.minutes === r.minutes) === i;
export const roundUp = (now: string) => `${dayOf(now)}T${hhmm(Math.min(23, Math.floor(Number(now.slice(11, 13))) + 1) * 60)}`;
