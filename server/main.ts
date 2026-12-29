import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { defaultDataDir } from './db.ts';

const here = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 4280);
const url = (process.env.PUBLIC_URL ?? `http://localhost:${port}`).replace(/\/+$/, '');
const hosted = !!process.env.PUBLIC_URL;
const host = process.env.HOST ?? '127.0.0.1';
const app = createApp({ dir: defaultDataDir(), url, clientDir: process.env.CLIENT_DIR ?? join(here, '..', 'client'), hosted, setupCode: process.env.SETUP_CODE, runners: (process.env.RUNNERS ?? '').split(/[\s,;]+/).filter(Boolean) });
await app.listen(port, host);
console.log(`Evolve Calendars is running at ${url}`);
for (const s of ['SIGINT', 'SIGTERM'] as const)
  process.on(s, () => {
    app.close();
    process.exit(0);
  });
