import { build } from 'esbuild';
import { build as vite } from 'vite';
import { copyFileSync, rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
await vite({ configFile: 'client/vite.config.ts', logLevel: 'warn' });
const shared = { bundle: true, platform: 'node', target: 'node22', sourcemap: false, logLevel: 'warning', legalComments: 'none' };
const banner = { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" };
await build({ ...shared, entryPoints: ['server/main.ts'], outfile: 'dist/server/main.mjs', format: 'esm', banner });
await build({ ...shared, entryPoints: ['desktop/main.ts'], outfile: 'dist/electron/main.cjs', format: 'cjs', external: ['electron'] });
for (const f of ['connect-preload.cjs', 'connect.html', 'connect.js']) copyFileSync(`desktop/${f}`, `dist/electron/${f}`);
console.log('Built.');
