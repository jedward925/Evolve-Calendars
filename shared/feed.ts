export interface FeedFile { name: string; sha256: string }
export interface Feed { version: string; files: Record<string, FeedFile> }

export function newer(a: string, b: string): boolean {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

export function readFeed(v: any): Feed {
  if (!/^\d+\.\d+\.\d+$/.test(v?.version) || typeof v.files !== 'object' || !v.files) throw new Error('The update information could not be read.');
  for (const f of Object.values<any>(v.files)) if (!/^[\w-][\w.-]*$/.test(f?.name) || !/^[0-9a-f]{64}$/.test(f?.sha256)) throw new Error('The update information could not be read.');
  return v;
}
