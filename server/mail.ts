import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import nodemailer from 'nodemailer';
import type { Db } from './db.ts';
import { esc } from './util.ts';

export interface MailConfig { host: string; port: number; user: string; pass: string; from: string }

export class Mailer {
  private busy = false;
  private db: Db;
  constructor(db: Db) {
    this.db = db;
  }
  config(): MailConfig | null {
    if (process.env.SMTP_HOST)
      return { host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT ?? 587), user: process.env.SMTP_USER ?? '', pass: process.env.SMTP_PASS ?? '', from: process.env.SMTP_FROM ?? process.env.SMTP_USER ?? '' };
    return this.db.setting<MailConfig>('mail');
  }
  get on() {
    return !!this.config();
  }
  private transport(c: MailConfig) {
    return nodemailer.createTransport({
      host: c.host, port: c.port, secure: c.port === 465, requireTLS: c.port !== 465 && !['localhost', '127.0.0.1'].includes(c.host),
      auth: c.user ? { user: c.user, pass: c.pass } : undefined, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000,
    });
  }
  async test(c: MailConfig, to: string) {
    await this.transport(c).sendMail({ from: { name: 'Evolve Calendars', address: c.from }, to, subject: 'Email reminders are working', text: 'Evolve Calendars can now send reminders from this address.' });
  }
  queue(to: string, subject: string, lines: string[], link?: { label: string; url: string }): boolean {
    if (!this.on) return false;
    const text = [...lines, ...(link ? ['', `${link.label}: ${link.url}`] : [])].join('\n');
    const html = `<div style="font:16px/1.5 -apple-system,Segoe UI,Arial,sans-serif;color:#1c2430;max-width:520px">${lines
      .map((l, i) => (i === 0 ? `<p style="font-size:20px;font-weight:600;margin:0 0 12px">${esc(l)}</p>` : `<p style="margin:0 0 8px;white-space:pre-wrap">${esc(l)}</p>`))
      .join('')}${link ? `<p style="margin:20px 0"><a href="${esc(link.url)}" style="background:#1f5fbf;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">${esc(link.label)}</a></p>` : ''}</div>`;
    this.db.run('INSERT INTO mail(recipient,subject,text,html,next_try) VALUES(?,?,?,?,?)', to, subject.replace(/[\r\n]+/g, ' '), text, html, Date.now());
    void this.flush();
    return true;
  }
  saveLocally(name: string, body: string) {
    const dir = join(this.db.dir, 'outbox');
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    writeFileSync(join(dir, name), body, { mode: 0o600 });
  }
  async flush() {
    const c = this.config();
    if (!c || this.busy) return;
    this.busy = true;
    try {
      const t = this.transport(c);
      for (;;) {
        const m = this.db.get('SELECT * FROM mail WHERE sent_at IS NULL AND tries<6 AND next_try<=? ORDER BY id LIMIT 1', Date.now());
        if (!m) break;
        try {
          await t.sendMail({ from: { name: 'Evolve Calendars', address: c.from }, to: m.recipient, subject: m.subject, text: m.text, html: m.html });
          this.db.run("UPDATE mail SET sent_at=?, error=NULL, text='', html='' WHERE id=?", Date.now(), m.id);
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          this.db.run('UPDATE mail SET tries=tries+1, next_try=?, error=? WHERE id=?', Date.now() + 60000 * 2 ** m.tries, msg.slice(0, 400), m.id);
          console.error(`Email could not be sent: ${msg}`);
        }
      }
    } finally {
      this.busy = false;
    }
  }
  lastProblem(): string | null {
    return this.db.get('SELECT error FROM mail WHERE sent_at IS NULL AND error IS NOT NULL ORDER BY id DESC LIMIT 1')?.error ?? null;
  }
}
