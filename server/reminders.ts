import * as webpush from 'web-push';
import { DateTime } from 'luxon';
import type { Db } from './db.ts';
import type { Mailer } from './mail.ts';
import { daysOf, instant, occurrenceBounds, type EventRow, type Reminder } from './events.ts';
import { fromDay, toDay } from '../shared/repeat.ts';
import { plain } from './util.ts';

const MIN = 60000;
const LATE = 24 * 60 * MIN;
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];
export const pushHostAllowed = (endpoint: unknown) => {
  try {
    const u = new URL(String(endpoint));
    return u.protocol === 'https:' && !u.port && PUSH_HOSTS.some((h) => h.test(u.hostname));
  } catch {
    return false;
  }
};

export class Reminders {
  publicKey: string;
  private timer?: NodeJS.Timeout;
  private db: Db;
  private mailer: Mailer;
  private url: string;
  private emit: (userId: number, type: string, data: unknown) => void;
  constructor(db: Db, mailer: Mailer, url: string, emit: (userId: number, type: string, data: unknown) => void) {
    this.db = db;
    this.mailer = mailer;
    this.url = url;
    this.emit = emit;
    let keys = db.setting<{ publicKey: string; privateKey: string }>('vapid');
    if (!keys) db.setSetting('vapid', (keys = webpush.generateVAPIDKeys()));
    this.publicKey = keys.publicKey;
    const contact = url.startsWith('https:') ? url : 'https://example.com';
    webpush.setVapidDetails(contact, keys.publicKey, keys.privateKey);
  }
  start() {
    const go = () => {
      try {
        this.tick(Date.now());
      } catch (e) {
        console.error('Reminder check failed', e);
      }
      void this.mailer.flush();
    };
    go();
    this.timer = setInterval(go, 15000);
  }
  stop() {
    clearInterval(this.timer);
  }

  tick(now: number) {
    for (const e of this.db.all<EventRow>("SELECT * FROM events WHERE reminders<>'[]'")) {
      const list = JSON.parse(e.reminders) as Reminder[];
      const lead = Math.max(0, ...list.map((r) => r.minutes));
      const today = toDay(new Date(now).toISOString());
      const length = toDay(e.end) - toDay(e.start);
      const days = daysOf(e, fromDay(today - 2 - length), fromDay(today + Math.ceil(lead / 1440) + 2));
      for (const day of days) {
        const b = occurrenceBounds(e, day);
        const startsAt = instant(b.start, e.tz).toMillis();
        const endsAt = instant(b.end, e.tz).plus({ days: e.all_day ? 1 : 0 }).toMillis();
        for (const r of list) {
          const at = e.all_day ? DateTime.fromISO(day, { zone: 'utc' }).minus({ minutes: r.minutes }).setZone(e.tz, { keepLocalTime: true }).toMillis() : startsAt - r.minutes * MIN;
          if (at > now || at <= now - LATE || at < e.updated_at - MIN || (endsAt <= now && at < now - 5 * MIN)) continue;
          this.deliver(e, day, b.start, at, r);
        }
      }
    }
    this.db.run('DELETE FROM reminded WHERE at<?', now - 40 * LATE);
    this.db.run('DELETE FROM alerts WHERE created_at<?', now - 30 * LATE);
    this.db.run('DELETE FROM mail WHERE sent_at<? OR (tries>=6 AND next_try<?)', now - 30 * LATE, now - 30 * LATE);
    this.db.run('DELETE FROM sessions WHERE expires_at<?', now);
    this.db.run('DELETE FROM email_tokens WHERE expires_at<?', now);
  }

  private deliver(e: EventRow, day: string, start: string, at: number, r: Reminder) {
    const only = e.remind_who ? new Set(JSON.parse(e.remind_who) as number[]) : null;
    const people = this.db.all('SELECT u.id,u.name,u.email,u.tz,u.verified,c.name AS calendar FROM members m JOIN users u ON u.id=m.user_id JOIN calendars c ON c.id=m.calendar_id WHERE m.calendar_id=?', e.calendar_id);
    for (const p of people) {
      if (only && !only.has(p.id)) continue;
      const when = e.all_day
        ? DateTime.fromISO(day).toFormat('cccc, LLLL d, yyyy')
        : instant(start, e.tz).setZone(p.tz).toFormat("cccc, LLLL d 'at' h:mm a");
      if (r.alert && this.claim(e.id, at, p.id, 'alert')) {
        const alert = { title: e.title, body: [when, e.location].filter(Boolean).join(' · '), day };
        const id = this.db.run('INSERT INTO alerts(user_id,title,body,day,created_at) VALUES(?,?,?,?,?)', p.id, alert.title, alert.body, day, Date.now()).id;
        this.emit(p.id, 'alert', { id, ...alert });
        void this.push(p.id, { id, ...alert });
      }
      if (r.email && this.mailer.on && this.claim(e.id, at, p.id, 'email')) {
        const lines = [e.title, when];
        if (e.location) lines.push(`Where: ${e.location}`);
        if (e.notes) lines.push(plain(e.notes));
        lines.push(`From the calendar "${p.calendar}".`);
        this.mailer.queue(p.email, `Reminder: ${e.title}, ${when}`, lines, { label: 'Open calendar', url: `${this.url}/?day=${day}` });
      }
    }
  }
  private claim(event: number, at: number, user: number, channel: string) {
    return this.db.run('INSERT OR IGNORE INTO reminded(event_id,at,user_id,channel) VALUES(?,?,?,?)', event, at, user, channel).changes > 0;
  }
  async push(userId: number, payload: unknown) {
    for (const s of this.db.all('SELECT endpoint,sub FROM push_subs WHERE user_id=?', userId)) {
      try {
        await webpush.sendNotification(JSON.parse(s.sub), JSON.stringify(payload), { TTL: 3600, urgency: 'high', timeout: 15000 });
      } catch (e: any) {
        if (e?.statusCode === 404 || e?.statusCode === 410) this.db.run('DELETE FROM push_subs WHERE endpoint=?', s.endpoint);
        else console.error('Phone alert could not be sent', e?.statusCode ?? e?.message);
      }
    }
  }
}
