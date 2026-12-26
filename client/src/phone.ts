type Ask = 'sync' | 'print' | 'address' | 'alertsOn' | 'turnOn' | 'turnOff';
const port = (window as { webkit?: { messageHandlers?: { evolve?: { postMessage: (m: Ask) => Promise<unknown> } } } }).webkit?.messageHandlers?.evolve;

export const phone = port && (<T = null>(ask: Ask) => port.postMessage(ask).catch(() => null) as Promise<T | null>);
export const print = () => (phone ? void phone('print') : window.print());
