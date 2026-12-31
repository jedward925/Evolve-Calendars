import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, CloudOff, Mail, MapPin, Pencil, Printer, Repeat2, Search, Settings, Settings2, StickyNote, Trash2, Users, X } from 'lucide-react';
import { describeRepeat, moveRepeat } from '../../shared/repeat.ts';
import { api, ApiError, deviceZone, type Alert, type Detail, type Occ, type Scope, type State, type View } from './api.ts';
import { Auth } from './Auth.tsx';
import { ColorsDialog, SettingsDialog, ShareDialog } from './Dialogs.tsx';
import { EventForm, roundUp } from './EventForm.tsx';
import { ListView } from './ListView.tsx';
import { MiniMonth, Month } from './Month.tsx';
import { showAlert } from './notify.ts';
import { phone, print } from './phone.ts';
import { Picker } from './Picker.tsx';
import { TimeGrid } from './TimeGrid.tsx';
import { Dialog } from './ui.tsx';
import { addDays, addMonths, dayOf, findHolidays, fmtTime, hideKey, highlight, holidaysBetween, inkOn, leadText, longDate, lookup, monthStart, monthTitle, nowIn, occurrenceDetail, ownerOf, paint, PLAIN, rangeTitle, shift, shortDate, textStyle, weekStartOf, whenText, zoneTail } from './util.ts';
import { KINDS } from '../../shared/holidays.ts';
import { convert } from '../../shared/zones.ts';

const query = new URLSearchParams(location.search);
const JOINED = 'This is the calendar that was shared with you. Switch at the top to see your own, or both together.';
const urlDay = /^\d{4}-\d\d-\d\d$/.test(query.get('day') ?? '') ? query.get('day') : null;
if (location.search) history.replaceState(null, '', '/');

export default function App() {
  const [state, setState] = useState<State | null>(null);
  const [out, setOut] = useState(false);
  const [error, setError] = useState('');
  const [invite, setInvite] = useState(query.get('invite'));
  const [reset, setReset] = useState(query.get('reset'));
  const [note, setNote] = useState('');
  const load = useCallback(async () => {
    try {
      setState(paint(await api<State>('GET', '/state')));
      setOut(false);
      setError('');
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        setState(null);
        setOut(true);
      } else setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    const v = query.get('verify');
    if (v) api('POST', '/verify', { token: v }).then(() => setNote('Your email is confirmed.'), (e) => setNote(e.message)).finally(load);
    else void load();
  }, [load]);
  useEffect(() => {
    if (out) void phone?.('sync');
  }, [out]);
  useEffect(() => {
    if (!state || !invite) return;
    api('POST', '/join', { token: invite }).then(() => load().then(() => setNote(JOINED)), (e) => setNote(e.message));
    setInvite(null);
  }, [state, invite, load]);
  if (out || reset)
    return (
      <Auth
        invite={invite}
        onInvite={setInvite}
        reset={reset}
        onDone={(joined) => {
          setReset(null);
          if (joined) {
            setInvite(null);
            setNote(JOINED);
          }
          void load();
        }}
      />
    );
  if (!state)
    return error ? (
      <main className="auth">
        <p role="alert">{error}</p>
        <button onClick={load}>Try again</button>
      </main>
    ) : null;
  return <Main key={state.user.id} state={state} setState={setState} reload={load} onSignOut={() => setOut(true)} note={note} clearNote={() => setNote('')} />;
}

type Asking = { title: string; verb: string; run: (s: Scope) => void; only?: Scope[] };
type Toast = { text: string; undo?: () => void; bad?: boolean };

function Main({ state, setState, reload, onSignOut, note, clearNote }: { state: State; setState: (f: (s: State | null) => State | null) => void; reload: () => Promise<void>; onSignOut: () => void; note: string; clearNote: () => void }) {
  const { user } = state;
  const { prefs } = user;
  const weekStart = prefs.weekStart ?? 0;
  const [now, setNow] = useState(() => nowIn(user.tz));
  const today = dayOf(now);
  const [date, setDate] = useState(urlDay ?? today);
  const [view, setView] = useState<View>(prefs.view ?? 'month');
  const [cache, setCache] = useState<Record<string, Occ[]>>({});
  const [form, setForm] = useState<{ detail: Detail; occ?: Occ; n: number } | null>(null);
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<{ occ: Occ; at: DOMRect } | null>(null);
  const [dialog, setDialog] = useState<'share' | 'settings' | { colors: number } | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [alerts, setAlerts] = useState<Alert[]>(state.alerts);
  const generation = useRef(0);
  const goto = useRef<HTMLInputElement>(null);
  const counter = useRef(0);

  useEffect(() => {
    const t = setInterval(() => setNow(nowIn(user.tz)), 15000);
    setNow(nowIn(user.tz));
    return () => clearInterval(t);
  }, [user.tz]);
  useEffect(() => {
    document.documentElement.dataset.look = prefs.look ?? 'light';
    document.querySelector<HTMLMetaElement>('meta[name=theme-color]')!.content = getComputedStyle(document.documentElement).getPropertyValue('--bar');
  }, [prefs.look, now]);
  const [zone, setZone] = useState(deviceZone);
  useEffect(() => {
    const look = () => setZone(deviceZone());
    const t = setInterval(look, 5000);
    document.addEventListener('visibilitychange', look);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', look);
    };
  }, []);
  const lastZone = useRef(zone);
  useEffect(() => {
    if (prefs.tzFixed || zone === lastZone.current) return;
    lastZone.current = zone;
    void live.current.reload();
    live.current.refresh().then(() => prefs.ownZone || setToast({ text: `Your time zone changed. Times are now in ${zone.replace(/_/g, ' ')}.` }), live.current.fail);
  }, [zone, prefs.tzFixed]);
  const online = state.sync?.online ?? true;
  useEffect(() => {
    if (prefs.tzFixed || !online || localStorage.getItem('zone') === `${user.id} ${zone}`) return;
    api('PATCH', '/me', { tz: zone }).then(() => localStorage.setItem('zone', `${user.id} ${zone}`), () => {});
  }, [zone, prefs.tzFixed, online, user.id]);
  const build = useRef(state.build);
  useEffect(() => {
    if (state.build !== build.current && !document.querySelector('dialog[open], input:focus')) location.replace(`/?day=${date}`);
  }, [state]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.undo ? 8000 : 5000);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    if (note) {
      setToast({ text: note });
      clearNote();
    }
  }, [note, clearNote]);
  const fail = useCallback((e: unknown) => {
    if (e instanceof ApiError && e.status === 401) onSignOut();
    setToast({ text: (e as Error).message, bad: true });
  }, [onSignOut]);

  const month = date.slice(0, 7);
  const near = useMemo(() => [-1, 0, 1].map((n) => addMonths(monthStart(date), n).slice(0, 7)), [month]);
  const loadMonths = useCallback(async (months: string[]) => {
    const g = generation.current;
    await Promise.all(
      months.map(async (m) => {
        const first = `${m}-01`;
        const list = await api<Occ[]>('GET', `/events?from=${first}&to=${addDays(addMonths(first, 1), -1)}`);
        if (g === generation.current) setCache((c) => ({ ...c, [m]: list }));
      }),
    );
  }, []);
  const refresh = useCallback(async () => {
    generation.current++;
    await loadMonths(near);
    const keep = new Set(near);
    setCache((c) => Object.fromEntries(Object.entries(c).filter(([k]) => keep.has(k))));
  }, [loadMonths, near]);
  useEffect(() => {
    const missing = near.filter((m) => !cache[m]);
    if (missing.length) loadMonths(missing).catch(fail);
  }, [near, cache, loadMonths, fail]);

  useEffect(() => void phone?.('sync'), [cache]);

  const live = useRef({ refresh, reload, fail });
  live.current = { refresh, reload, fail };
  useEffect(() => {
    const es = new EventSource('/api/stream');
    let first = true;
    let timer: ReturnType<typeof setTimeout>;
    const sync = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        void live.current.reload();
        live.current.refresh().catch(() => {});
      }, 60);
    };
    es.onopen = () => {
      if (!first) sync();
      first = false;
    };
    es.addEventListener('changed', sync);
    es.addEventListener('alert', (e) => {
      const a = JSON.parse((e as MessageEvent).data) as Alert;
      setAlerts((l) => [...l.filter((x) => x.id !== a.id), a]);
      void showAlert(a, () => setDate(a.day));
    });
    const wake = () => document.visibilityState === 'visible' && sync();
    document.addEventListener('visibilitychange', wake);
    const fromPush = (e: MessageEvent) => e.data?.day && setDate(e.data.day);
    navigator.serviceWorker?.addEventListener('message', fromPush);
    const fromPhone = (e: Event) => setDate((e as CustomEvent<string>).detail);
    addEventListener('evolve-day', fromPhone);
    return () => {
      clearTimeout(timer);
      es.close();
      document.removeEventListener('visibilitychange', wake);
      navigator.serviceWorker?.removeEventListener('message', fromPush);
      removeEventListener('evolve-day', fromPhone);
    };
  }, []);

  const look = useMemo(() => lookup(state), [state]);
  const hidden = useMemo(() => new Set(prefs.hidden ?? []), [prefs.hidden]);
  const events = useMemo(() => {
    const seen = new Map<string, Occ>();
    for (const m of near) for (const o of cache[m] ?? []) seen.set(o.key, o);
    const days = hidden.has(look({ calendarId: 0, categoryId: null, holiday: true }).category!.id) ? [] : holidaysBetween(near[0] + '-01', addDays(addMonths(near[2] + '-01', 1), -1), user.tz, prefs.holidaysOff);
    return [...[...seen.values()].filter((o) => !hidden.has(hideKey(o)) && look(o).calendar?.shown), ...days]
      .sort((a, b) => dayOf(a.start).localeCompare(dayOf(b.start)) || look(a).tier - look(b).tier || Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
  }, [cache, near, hidden, look, user.tz, prefs.holidaysOff]);
  const festive = look({ calendarId: 0, categoryId: null, holiday: true }).category!;
  const ownHolidays = festive.id === 0 && (prefs.holidaysOff?.length ?? 0) < Object.keys(KINDS).length;

  const savePrefs = (p: Partial<State['user']['prefs']>) => {
    setState((s) => s && { ...s, user: { ...s.user, prefs: { ...s.user.prefs, ...p } } });
    api('PATCH', '/me', { prefs: p }).catch(fail);
  };
  const bannerTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const bannerChanges = useRef<Record<number, string | null>>({});
  const saveBanner = (m: number, color: string | null) => {
    setState((s) => {
      if (!s) return s;
      const banners = { ...s.user.prefs.banners };
      if (color) banners[m] = color;
      else delete banners[m];
      return { ...s, user: { ...s.user, prefs: { ...s.user.prefs, banners } } };
    });
    bannerChanges.current[m] = color;
    clearTimeout(bannerTimer.current);
    bannerTimer.current = setTimeout(() => {
      const banners = bannerChanges.current;
      bannerChanges.current = {};
      api('PATCH', '/me', { prefs: { banners } }).catch(fail);
    }, 250);
  };
  const banner = prefs.banners?.[Number(date.slice(5, 7))];
  const changeView = (v: View) => {
    setOpen(null);
    setView(v);
    savePrefs({ view: v });
  };
  const step = (n: number) => {
    setOpen(null);
    setDate((d) => (view === 'week' ? addDays(d, 7 * n) : view === 'day' ? addDays(d, n) : addMonths(monthStart(d), n)));
  };
  const goDay = (d: string) => {
    setDate(d);
    if (view !== 'day') changeView('day');
  };

  const shown = state.calendars.filter((c) => c.shown);
  const editable = state.calendars.filter((c) => c.role !== 'viewer');
  const showing = useRef(Promise.resolve());
  const showOnly = (ids: number[]) => {
    setOpen(null);
    setState((s) => s && { ...s, calendars: s.calendars.map((c) => ({ ...c, shown: ids.includes(c.id) })) });
    showing.current = showing.current.then(() => api('PUT', '/shown', { calendars: ids })).then(refresh).catch((e) => {
      void reload();
      fail(e);
    });
    return showing.current;
  };
  const newEvent = (start?: string, end?: string, allDay?: boolean) => {
    const here = editable.filter((c) => c.shown);
    if (!here.length) return setToast({ text: `You can look at ${shown.length === 1 ? `“${shown[0]!.name}”` : 'these calendars'} but not add to ${shown.length === 1 ? 'it' : 'them'}. Switch to one of yours at the top.`, bad: true });
    setOpen(null);
    setFormError('');
    const saved = JSON.parse(localStorage.getItem('last') ?? '{}');
    const cal = here.find((c) => c.id === saved.calendarId) ?? here[0]!;
    const next = roundUp(now);
    const s = allDay ? dayOf(start!) : start && start.length > 10 ? start : `${start ?? (view === 'month' && date.slice(0, 7) !== today.slice(0, 7) ? monthStart(date) : view === 'day' ? date : today)}${next.slice(10)}`;
    const categoryId = cal.categories.find((c) => c.id === saved.categoryId)?.id ?? cal.categories[0]?.id ?? null;
    setForm({ n: ++counter.current, detail: { calendarId: cal.id, categoryId, title: '', location: '', notes: '', start: s, end: allDay ? s : (end ?? shift(s, 60)), allDay: !!allDay, tz: user.tz, repeat: null, style: {}, reminders: [], remindWho: null, remindEmails: [], emailNotes: true } });
  };
  const edit = async (occ: Occ) => {
    setOpen(null);
    setFormError('');
    try {
      const detail = occurrenceDetail(await api<Detail>('GET', `/events/${occ.id}`), occ.day);
      setForm({ n: ++counter.current, detail, occ });
    } catch (e) {
      fail(e);
    }
  };
  const repeatChanged = (a: Detail, b: Detail) => JSON.stringify(a.repeat) !== JSON.stringify(b.repeat);
  const save = (d: Detail) => {
    if (!d.title.trim()) return setFormError('Give the event a title.');
    const go = async (scope: Scope) => {
      setAsking(null);
      setBusy(true);
      setFormError('');
      try {
        if (d.id) await api('PUT', `/events/${d.id}`, { ...d, scope, day: form!.occ!.day });
        else {
          await api('POST', '/events', d);
          if (!(d.allDay && d.repeat?.freq === 'year')) localStorage.setItem('last', JSON.stringify({ calendarId: d.calendarId, categoryId: d.categoryId }));
        }
        const lands = dayOf(d.allDay || prefs.ownZone ? d.start : convert(d.start, d.tz, user.tz));
        const inView = view === 'day' ? lands === date : view === 'week' ? weekStartOf(lands, weekStart) === weekStartOf(date, weekStart) : lands.slice(0, 7) === month;
        if (!inView) setDate(lands);
        const color = hideKey(d);
        const wasOff = hidden.has(color);
        if (wasOff) savePrefs({ hidden: [...hidden].filter((x) => x !== color) });
        if (shown.some((c) => c.id === d.calendarId)) {
          await refresh();
          const name = state.calendars.flatMap((c) => c.categories).find((k) => k.id === color)?.name;
          if (wasOff) setToast({ text: `Saved. ${name ? `“${name}”` : 'Its color'} was hidden, so it is switched back on.` });
        } else {
          await showOnly([...shown.map((c) => c.id), d.calendarId]);
          setToast({ text: `Saved to “${state.calendars.find((c) => c.id === d.calendarId)?.name}”, which is now in view too.` });
        }
        setForm(null);
      } catch (e) {
        setFormError((e as Error).message);
      } finally {
        setBusy(false);
      }
    };
    if (form?.occ?.repeats && d.id) {
      const moved = d.repeat && moveRepeat(form.detail.repeat!, form.detail.start, d.start);
      const rule = repeatChanged(form.detail, d) && JSON.stringify(moved) !== JSON.stringify(d.repeat);
      setAsking({ title: 'Save changes to a repeating event', verb: 'Change', run: go, only: rule ? ['following', 'all'] : undefined });
    } else void go('all');
  };
  const remove = (occ: Occ) => {
    const go = async (scope: Scope) => {
      setAsking(null);
      try {
        const before = occ.repeats || occ.changed ? null : await api<Detail>('GET', `/events/${occ.id}`);
        await api('DELETE', `/events/${occ.id}?scope=${scope}&day=${occ.day}`);
        setOpen(null);
        setForm(null);
        await refresh();
        setToast({ text: `Deleted “${occ.title}”.`, undo: before ? () => void api('POST', '/events', before).then(refresh).catch(fail) : undefined });
      } catch (e) {
        fail(e);
      }
    };
    if (occ.repeats) setAsking({ title: 'Delete a repeating event', verb: 'Delete', run: go });
    else void go('all');
  };
  const move = async (occ: Occ, days: number, minutes: number, stretch = 0) => {
    setOpen(null);
    const by = days * 1440 + minutes;
    const apply = (s: string, m: number) => (occ.allDay ? addDays(s, Math.round(m / 1440)) : shift(s, m));
    const put = async (scope: Scope) => {
      setAsking(null);
      const old = cache;
      generation.current++;
      if (scope === 'one' || !occ.repeats) setCache((c) => Object.fromEntries(Object.entries(c).map(([k, l]) => [k, l.map((o) => (o.key === occ.key ? { ...o, start: apply(o.start, by), end: apply(o.end, by + stretch) } : o))])));
      try {
        const d = occurrenceDetail(await api<Detail>('GET', `/events/${occ.id}`), occ.day);
        const start = apply(d.start, by);
        const next = { ...d, start, end: apply(d.end, by + stretch), repeat: d.repeat && moveRepeat(d.repeat, d.start, start) };
        await api('PUT', `/events/${occ.id}`, { ...next, scope, day: occ.day });
        await refresh();
        setToast({
          text: stretch ? `“${occ.title}” now ends at ${fmtTime(apply(occ.end, stretch), prefs.clock24)}${zoneTail(occ)}.` : `Moved “${occ.title}” to ${shortDate(apply(occ.start, by))}${occ.allDay ? '' : `, ${fmtTime(apply(occ.start, by), prefs.clock24)}${zoneTail(occ)}`}.`,
          undo: occ.repeats ? undefined : () => void api('PUT', `/events/${occ.id}`, { ...d, scope: 'all', day: occ.day }).then(refresh).catch(fail),
        });
      } catch (e) {
        setCache(old);
        fail(e);
      }
    };
    if (occ.repeats) setAsking({ title: 'Move a repeating event', verb: 'Move', run: (s) => void put(s) });
    else await put('all');
  };

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || form || dialog || asking || (e.target as HTMLElement).closest('input,select,textarea,[contenteditable=true]')) return;
    if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'ArrowRight') step(1);
    else if (e.key === 't') setDate(today);
    else if (e.key === 'n') newEvent();
    else if (e.key === '/') document.getElementById('search')?.focus();
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const f = (e: KeyboardEvent) => keys.current(e);
    addEventListener('keydown', f);
    return () => removeEventListener('keydown', f);
  }, []);

  const weekFrom = weekStartOf(date, weekStart);
  const title = view === 'week' ? rangeTitle(weekFrom, addDays(weekFrom, 6)) : view === 'day' ? longDate(date) : monthTitle(date);
  const props = { date, today, now, events, look, weekStart, clock24: prefs.clock24, onOpen: (occ: Occ, at: DOMRect) => setOpen({ occ, at }), onEdit: edit, onNew: newEvent, onMove: move, onDay: goDay };
  const colorsFor = dialog && typeof dialog === 'object' ? state.calendars.find((c) => c.id === dialog.colors) : undefined;
  const wrap = async (p: Promise<unknown>) => {
    try {
      await p;
      await reload();
      await refresh();
    } catch (e) {
      fail(e);
    }
  };

  return (
    <div className="app">
      <header className="top">
        <span className="brand">
          <CalendarDays size={19} /> <span>Evolve Calendars</span>
        </span>
        <Picker calendars={state.calendars} onShow={(ids) => void showOnly(ids)} onShare={() => setDialog('share')} />
        <SearchBox today={today} tz={user.tz} off={prefs.holidaysOff} look={look} clock24={prefs.clock24} onPick={(o) => {
          setDate(dayOf(o.start));
          setOpen({ occ: o, at: new DOMRect(innerWidth / 2 - 150, 220, 300, 0) });
        }} />
        <nav>
          <button className="add" title="Add event" onClick={() => newEvent()}>
            <CalendarPlus size={17} /> <span>Add event</span>
          </button>
          <button onClick={() => setDialog('share')} title="Calendars and sharing">
            <Users size={17} /> <span>Share</span>
          </button>
          <button className="print" onClick={print} title="Print">
            <Printer size={17} /> <span>Print</span>
          </button>
          <button onClick={() => setDialog('settings')} title="Settings">
            <Settings size={17} /> <span>Settings</span>
          </button>
        </nav>
      </header>
      {state.invitations.map((i) => (
        <div className="banner" key={i.id}>
          <span>
            {i.inviter} shared “{i.calendar}” with you.
          </span>
          <button className="primary" onClick={() => wrap(api('POST', '/join', { id: i.id }).then(() => setToast({ text: JOINED })))}>
            Accept
          </button>
          <button onClick={() => wrap(api('DELETE', `/invites/${i.id}`))}>Decline</button>
        </div>
      ))}
      {state.sync && !state.sync.online && (
        <div className="banner" role="status">
          <CloudOff size={17} />
          <span>
            The calendar site cannot be reached. You can keep using your calendar here
            {state.sync.waiting ? `, and ${state.sync.waiting === 1 ? 'your change syncs' : `your ${state.sync.waiting} changes sync`} when it is back.` : ', and it syncs when the site is back.'}
          </span>
        </div>
      )}
      {state.sync?.notes.map((n) => (
        <div className="banner" key={n.id}>
          <span>{n.text}</span>
          <button onClick={() => wrap(api('POST', '/sync/notes', { id: n.id }))}>OK</button>
        </div>
      ))}
      {state.mailOn && !user.verified && (
        <div className="banner">
          <span>Confirm your email to receive shared calendars. A link was sent to {user.email}.</span>
          <button onClick={() => api('POST', '/me/verify').then(() => setToast({ text: 'Sent again.' }), fail)}>Send again</button>
        </div>
      )}
      <div className="band" style={banner ? ({ '--banner': banner, '--banner-ink': inkOn(banner) } as React.CSSProperties) : undefined}>
        <MiniMonth date={addMonths(monthStart(date), -1)} today={today} weekStart={weekStart} onDay={setDate} onMonth={() => setDate(addMonths(monthStart(date), -1))} />
        <div className="center">
          <div className="title">
            <button className="icon" aria-label="Previous" onClick={() => step(-1)}>
              <ChevronLeft size={24} />
            </button>
            <h1 aria-live="polite">{title}</h1>
            <button className="icon" aria-label="Next" onClick={() => step(1)}>
              <ChevronRight size={24} />
            </button>
          </div>
          <div className="controls">
            <div className="row">
              <button onClick={() => setDate(today)}>Today</button>
              <span className="goto">
                <button onClick={() => goto.current?.showPicker()}>Go to date</button>
                <input ref={goto} type="date" tabIndex={-1} aria-hidden="true" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
              </span>
            </div>
            <div className="segment" role="group" aria-label="View">
              {(['month', 'week', 'day', 'list'] as const).map((v) => (
                <button key={v} aria-pressed={v === view} onClick={() => changeView(v)}>
                  {v[0]!.toUpperCase() + v.slice(1)}
                </button>
              ))}
            </div>
          </div>
        </div>
        <MiniMonth date={addMonths(monthStart(date), 1)} today={today} weekStart={weekStart} onDay={setDate} onMonth={() => setDate(addMonths(monthStart(date), 1))} />
      </div>
      <main className="stage">
        {view === 'month' && <Month {...props} blackout={prefs.blackout} dayParts={prefs.dayParts} />}
        {view === 'week' && <TimeGrid {...props} count={7} />}
        {view === 'day' && <TimeGrid {...props} count={1} />}
        {view === 'list' && <ListView {...props} />}
      </main>
      <footer className="legend" aria-label="Color legend">
        {shown.map((c) => (
          <div className="legend-cal" key={c.id}>
            <b className="calname-small">
              {shown.length > 1 && <i className="dot" style={{ background: c.mark }} />}
              {c.name}
            </b>
            {c.categories.map((k) => (
              <button
                key={k.id}
                className={hidden.has(k.id) ? 'cat off' : 'cat'}
                aria-pressed={!hidden.has(k.id)}
                style={highlight(k.color)}
                title={hidden.has(k.id) ? `Show ${k.name}` : `Hide ${k.name}`}
                onClick={() => savePrefs({ hidden: hidden.has(k.id) ? [...hidden].filter((x) => x !== k.id) : [...hidden, k.id] })}
              >
                {k.name}
              </button>
            ))}
            {c.role !== 'viewer' && (
              <button className="icon" aria-label={`Edit colors for ${c.name}`} title="Edit colors" onClick={() => setDialog({ colors: c.id })}>
                <Settings2 size={16} />
              </button>
            )}
          </div>
        ))}
        {ownHolidays && (
          <button className={hidden.has(0) ? 'cat off' : 'cat'} aria-pressed={!hidden.has(0)} style={highlight(festive.color)} title={hidden.has(0) ? 'Show Holidays' : 'Hide Holidays'} onClick={() => savePrefs({ hidden: hidden.has(0) ? [...hidden].filter((x) => x !== 0) : [...hidden, 0] })}>
            {festive.name}
          </button>
        )}
        {hidden.size > 0 && (
          <button className="linkish" onClick={() => savePrefs({ hidden: [] })}>
            Show all colors
          </button>
        )}
      </footer>

      {open && <Popup key={open.occ.key} {...open} state={state} look={look} onClose={() => setOpen(null)} onEdit={() => edit(open.occ)} onDelete={() => remove(open.occ)} />}
      {form && (
        <EventForm
          key={form.n}
          initial={form.detail}
          state={state}
          busy={busy}
          error={formError}
          onSave={save}
          onClose={() => setForm(null)}
          onColors={(id) => setDialog({ colors: id })}
          onPlaces={(places) => savePrefs({ places })}
          onDelete={form.occ ? () => remove(form.occ!) : undefined}
          onCopy={form.occ ? (d) => {
            setFormError('');
            setForm({ n: ++counter.current, detail: { ...d, id: undefined, changed: false, tz: d.tz } });
            setToast({ text: 'This is a copy. Change the date or anything else, then save.' });
          } : undefined}
        />
      )}
      {colorsFor && <ColorsDialog calendar={colorsFor} onClose={() => setDialog(null)} reload={async () => void (await Promise.all([reload(), refresh()]))} />}
      {dialog === 'share' && <ShareDialog state={state} onClose={() => setDialog(null)} reload={async () => void (await Promise.all([reload(), refresh()]))} />}
      {dialog === 'settings' && <SettingsDialog state={state} onPrefs={savePrefs} onBanner={saveBanner} onClose={() => setDialog(null)} reload={async () => void (await Promise.all([reload(), refresh()]))} onSignOut={onSignOut} />}
      {asking && (
        <Dialog title={asking.title} onClose={() => setAsking(null)}>
          <div className="scopes">
            {([['one', 'only this one'], ['following', 'this and all later ones'], ['all', 'every one']] as const)
              .filter(([s]) => !asking.only || asking.only.includes(s))
              .map(([s, t]) => (
                <button type="button" key={s} onClick={() => asking.run(s)}>
                  {asking.verb} {t}
                </button>
              ))}
          </div>
        </Dialog>
      )}
      <div className="toasts" role="status">
        {alerts.map((a) => (
          <div className="toast alert" key={a.id}>
            <Bell size={18} />
            <button className="toast-main" onClick={() => setDate(a.day)}>
              <b>{a.title}</b>
              <span>{a.body}</span>
            </button>
            <button className="icon" aria-label="Dismiss" onClick={() => {
              setAlerts((l) => l.filter((x) => x.id !== a.id));
              api('POST', '/alerts/seen', { id: a.id }).catch(() => {});
            }}>
              <X size={17} />
            </button>
          </div>
        ))}
        {toast && (
          <div className={toast.bad ? 'toast bad' : 'toast'}>
            <span>{toast.text}</span>
            {toast.undo && (
              <button className="linkish" onClick={() => {
                toast.undo!();
                setToast(null);
              }}>
                Undo
              </button>
            )}
            <button className="icon" aria-label="Dismiss" onClick={() => setToast(null)}>
              <X size={17} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function SearchBox({ today, tz, off, look, clock24, onPick }: { today: string; tz: string; off?: string[]; look: ReturnType<typeof lookup>; clock24?: boolean; onPick: (o: Occ) => void }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Occ[] | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!q.trim()) return setFound(null);
    let on = true;
    const t = setTimeout(() => api<Occ[]>('GET', `/search?q=${encodeURIComponent(q)}&today=${today}`).catch(() => []).then((r) => on && setFound([...r, ...findHolidays(q, today, tz, off)])), 180);
    return () => {
      on = false;
      clearTimeout(t);
    };
  }, [q, today, tz, off]);
  useEffect(() => {
    const f = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setFound(null);
    addEventListener('pointerdown', f);
    return () => removeEventListener('pointerdown', f);
  }, []);
  return (
    <div className="search" ref={box}>
      <Search size={16} />
      <input id="search" type="search" aria-label="Search events" placeholder="Search" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => {
        if (e.key === 'Escape') {
          setQ('');
          e.currentTarget.blur();
        }
        if (e.key === 'Enter' && found?.[0]) {
          onPick(found[0]);
          setQ('');
        }
      }} />
      {found && (
        <div className="results">
          {!found.length && <p>No events match “{q}”.</p>}
          {found.map((o) => (
            <button key={o.key} onClick={() => {
              onPick(o);
              setQ('');
            }}>
              <span className="hl" style={highlight(look(o).category?.color)}>
                {o.title}
              </span>
              <small>
                {shortDate(dayOf(o.start))}, {o.start.slice(0, 4)}
                {o.allDay ? '' : `, ${fmtTime(o.start, clock24)}${zoneTail(o)}`}
                {o.repeats ? ' (repeats)' : ''}
              </small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Popup({ occ, at, state, look, onClose, onEdit, onDelete }: { occ: Occ; at: DOMRect; state: State; look: ReturnType<typeof lookup>; onClose: () => void; onEdit: () => void; onDelete: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const l = look(occ);
  useEffect(() => {
    let on = true;
    if (!occ.holiday) api<Detail>('GET', `/events/${occ.id}`).then((x) => on && setD(x), () => on && onClose());
    const out = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && !document.querySelector('dialog[open]') && onClose();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('dialog[open]') && onClose();
    addEventListener('pointerdown', out);
    addEventListener('keydown', esc);
    ref.current?.focus();
    return () => {
      on = false;
      removeEventListener('pointerdown', out);
      removeEventListener('keydown', esc);
    };
  }, []);
  useEffect(() => {
    const b = ref.current!.getBoundingClientRect();
    const right = at.right + 8 + b.width < innerWidth;
    const left = right ? at.right + 8 : Math.max(8, at.left - b.width - 8);
    setPos({ left: Math.min(left, innerWidth - b.width - 8), top: Math.max(8, Math.min(at.top, innerHeight - b.height - 8)) });
  }, [d]);
  return (
    <div className="popup" ref={ref} tabIndex={-1} role="dialog" aria-label={occ.title} style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: 'hidden' }}>
      <div className="popup-title" style={highlight(l.category?.color ?? PLAIN)}>
        <span style={textStyle(l.category?.style, occ.style)}>{occ.title}</span>
        <button className="icon" aria-label="Close" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      <div className="popup-body">
        <p>
          <CalendarDays size={16} />
          <span>{whenText({ ...occ, end: occ.end }, state.user.prefs.clock24)}</span>
        </p>
        {d?.repeat && (
          <p>
            <Repeat2 size={16} />
            <span>{describeRepeat(d.repeat, d.start)}</span>
          </p>
        )}
        {occ.location && (
          <p>
            <MapPin size={16} />
            <span>{occ.location}</span>
          </p>
        )}
        {!!d?.reminders.length && (
          <p>
            <Bell size={16} />
            <span>{d.reminders.map((r) => `${leadText(r.minutes, d.allDay)} (${[r.email && 'email', r.alert && 'alert'].filter(Boolean).join(' and ')})`).join(', ')}</span>
          </p>
        )}
        {!!d?.reminders.length && d.remindEmails.length > 0 && (
          <p>
            <Mail size={16} />
            <span>Also emails {d.remindEmails.join(', ')}</span>
          </p>
        )}
        {d?.notes && (
          <div className="popup-notes">
            <StickyNote size={16} />
            <div className="notes-text" dangerouslySetInnerHTML={{ __html: d.notes }} />
          </div>
        )}
        {occ.holiday?.note && (
          <p>
            <StickyNote size={16} />
            <span>{occ.holiday.note}</span>
          </p>
        )}
        <p className="from">
          {l.category ? `${l.category.name} · ` : ''}
          {occ.holiday?.from}
          {l.calendar?.name}
          {l.calendar && l.calendar.role !== 'owner' ? `, shared by ${ownerOf(l.calendar)}` : ''}
          {d?.by && (l.calendar?.members.length ?? 0) > 1 ? ` · added by ${d.by}` : ''}
        </p>
      </div>
      {l.canEdit && (
        <div className="popup-foot">
          <button className="quiet danger" onClick={onDelete}>
            <Trash2 size={16} /> Delete
          </button>
          <button className="primary" onClick={onEdit}>
            <Pencil size={15} /> Edit
          </button>
        </div>
      )}
    </div>
  );
}
