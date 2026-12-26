import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, version] = process.argv.slice(2);
const names = { 'darwin-arm64': 'Evolve-Calendars-Mac-arm64.zip', 'darwin-x64': 'Evolve-Calendars-Mac-x64.zip', 'win32-x64': 'Evolve-Calendars-Windows.exe' };
const files = {};
for (const [key, name] of Object.entries(names)) if (existsSync(join(dir, name))) files[key] = { name, sha256: createHash('sha256').update(readFileSync(join(dir, name))).digest('hex') };
if (!Object.keys(files).length) throw new Error(`No installers in ${dir}`);
writeFileSync(join(dir, 'update.json'), JSON.stringify({ version, files }, null, 2));
console.log(version, Object.keys(files).join(', '));
