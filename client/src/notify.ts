import { api } from './api.ts';
import { phone } from './phone.ts';

const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
export const inDesktopApp = navigator.userAgent.includes('Electron');
const canPush = () => !inDesktopApp && 'serviceWorker' in navigator && 'PushManager' in window;

export async function pushSub() {
  if (!canPush()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}
export async function alertsOn(): Promise<boolean> {
  if (phone) return !!(await phone<boolean>('alertsOn'));
  if (!('Notification' in window) || Notification.permission !== 'granted') return false;
  return canPush() ? !!(await pushSub()) || localStorage.getItem('alerts') === '1' : localStorage.getItem('alerts') !== '0';
}
export async function turnOn(key: string): Promise<string | null> {
  if (phone) return phone<string>('turnOn');
  if (!('Notification' in window)) return /iPhone|iPad/.test(navigator.userAgent) ? 'On an iPhone, first use Share, then Add to Home Screen, and open the calendar from there.' : 'This browser cannot show alerts.';
  if ((await Notification.requestPermission()) !== 'granted') return 'Alerts are blocked for this app. Allow notifications in your browser or system settings, then try again.';
  localStorage.setItem('alerts', '1');
  if (canPush()) {
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
      await api('POST', '/push', { sub: sub.toJSON() });
    } catch {
      return 'Alerts will show while the calendar is open on this device. Background alerts could not be turned on here.';
    }
  }
  return null;
}
export async function turnOff() {
  if (phone) return void (await phone('turnOff'));
  localStorage.setItem('alerts', '0');
  const sub = await pushSub();
  if (sub) {
    await api('DELETE', '/push', { endpoint: sub.endpoint });
    await sub.unsubscribe();
  }
}
export async function showAlert(a: { id: number; title: string; body: string }, onClick: () => void) {
  if (phone || !(await alertsOn()) || (await pushSub())) return;
  const n = new Notification(a.title, { body: a.body, tag: `alert-${a.id}` });
  n.onclick = () => {
    window.focus();
    onClick();
  };
}
