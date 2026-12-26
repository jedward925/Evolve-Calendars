import { useEffect, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { api } from './api.ts';

type Mode = 'in' | 'up' | 'forgot' | 'reset';
export function Auth({ onDone, invite, reset }: { onDone: () => void; invite: string | null; reset: string | null }) {
  const [mode, setMode] = useState<Mode>(reset ? 'reset' : 'in');
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState<{ calendar: string; inviter: string } | null>(null);
  useEffect(() => {
    if (!invite) return;
    api('GET', `/invite/${encodeURIComponent(invite)}`).then(
      (i) => {
        setAsked(i);
        setF((x) => ({ ...x, email: i.email }));
        setMode(i.hasAccount ? 'in' : 'up');
      },
      (e) => setError(e.message),
    );
  }, [invite]);
  const go = async () => {
    setBusy(true);
    setError('');
    setMsg('');
    try {
      if (mode === 'forgot') {
        const r = await api('POST', '/forgot', { email: f.email });
        setMsg(r.emailed ? 'If that account exists, a link to choose a new password is on its way.' : r.savedLocally ? 'Email is not set up yet, so the reset link was saved on this computer in the calendar data folder, in outbox/password-reset.txt.' : 'Email is not set up on this calendar. Ask the person who runs it.');
      } else {
        if (mode === 'up') await api('POST', '/signup', { ...f, tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
        if (mode === 'in') await api('POST', '/login', f);
        if (mode === 'reset') await api('POST', '/reset', { token: reset, password: f.password });
        onDone();
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const swap = (m: Mode) => {
    setMode(m);
    setError('');
    setMsg('');
  };
  const title = { in: 'Sign in', up: 'Create your calendar', forgot: 'Reset your password', reset: 'Choose a new password' }[mode];
  return (
    <main className="auth">
      <div className="auth-brand">
        <CalendarDays size={26} /> Evolve Calendars
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void go();
        }}
      >
        <h1>{title}</h1>
        {asked && (
          <p className="notice">
            {asked.inviter} shared “{asked.calendar}” with you. {mode === 'up' ? 'Create an account' : 'Sign in'} to open it.
          </p>
        )}
        {mode === 'up' && (
          <label>
            Your name
            <input id="name" autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
          </label>
        )}
        {mode !== 'reset' && (
          <label>
            Email
            <input id="email" type="email" autoComplete="username" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required />
          </label>
        )}
        {mode !== 'forgot' && (
          <label>
            Password
            <input id="password" type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} minLength={mode === 'in' ? undefined : 8} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required />
            {mode !== 'in' && <small>At least 8 characters</small>}
          </label>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {msg && <p role="status">{msg}</p>}
        <button className="primary" disabled={busy}>
          {{ in: 'Sign in', up: 'Create account', forgot: 'Send reset link', reset: 'Save password' }[mode]}
        </button>
        <div className="auth-links">
          {mode === 'in' ? (
            <>
              <button type="button" className="linkish" onClick={() => swap('up')}>
                Create an account
              </button>
              <button type="button" className="linkish" onClick={() => swap('forgot')}>
                Forgot password
              </button>
            </>
          ) : (
            <button type="button" className="linkish" onClick={() => swap('in')}>
              Sign in instead
            </button>
          )}
        </div>
      </form>
    </main>
  );
}
