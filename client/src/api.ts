import type { Repeat } from '../../shared/repeat.ts';
import type { Place } from '../../shared/zones.ts';

export interface Style { font?: string; size?: number; bold?: boolean; italic?: boolean; underline?: boolean }
export interface Category { id: number; name: string; color: string; style: Style }
export type Role = 'owner' | 'editor' | 'viewer';
export interface Member { id: number; name: string; email: string; role: Role }
export interface Calendar { id: number; name: string; role: Role; shown: boolean; mark: string; categories: Category[]; members: Member[]; invites: { id: number; email: string; role: Role; link: string }[] }
export type View = 'month' | 'week' | 'day' | 'list';
export interface Prefs { view?: View; weekStart?: 0 | 1; clock24?: boolean; look?: 'light' | 'dark' | 'auto'; hidden?: number[]; banners?: Record<number, string>; holidaysOff?: string[]; tzFixed?: boolean; blackout?: boolean; dayParts?: boolean; ownZone?: boolean; places?: Place[] }
export interface Alert { id: number; title: string; body: string; day: string }
export interface State {
  user: { id: number; name: string; email: string; tz: string; admin: boolean; verified: boolean; prefs: Prefs };
  calendars: Calendar[];
  invitations: { id: number; role: Role; calendar: string; inviter: string }[];
  alerts: Alert[]; mailOn: boolean; hosted: boolean; pushKey: string; build: string;
  sync?: { online: boolean; waiting: number; notes: { id: string; text: string }[] };
}
export interface Occ {
  id: number; key: string; day: string; calendarId: number; categoryId: number | null; title: string; location: string; start: string; end: string;
  allDay: boolean; repeats: boolean; changed: boolean; hasNotes: boolean; hasReminder: boolean; style: Style; tz?: string; holiday?: { from: string; note?: string };
}
export interface Reminder { minutes: number; email: boolean; alert: boolean }
export interface Detail {
  id?: number; calendarId: number; categoryId: number | null; title: string; location: string; notes: string; start: string; end: string; allDay: boolean; tz: string;
  repeat: Repeat | null; style: Style; reminders: Reminder[]; remindWho: number[] | null; remindEmails: string[]; emailNotes: boolean; changed?: boolean; by?: string | null;
}
export type Scope = 'one' | 'following' | 'all';

export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
export async function api<T = any>(method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch('/api' + path, { method, headers: { 'x-evolve': '1', 'x-evolve-zone': deviceZone(), ...(body === undefined ? {} : { 'content-type': body instanceof Blob ? 'application/octet-stream' : 'application/json' }), ...extra }, body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'The calendar cannot be reached. Check your connection and try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'Something went wrong. Try again.');
  return data;
}
