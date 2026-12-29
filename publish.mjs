import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

if (process.platform !== 'darwin') throw new Error('Run this on a Mac.');
const root = import.meta.dirname;
const read = (command, args, cwd = root) => execFileSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 1 << 26 }).trim();
const run = (cwd, command, args, env = {}) =>
  new Promise((ok, fail) => {
    console.log('>', command, args.join(' '));
    const child = spawn(command, args, { cwd, stdio: 'inherit', env: { ...process.env, ...env } });
    child.on('error', fail).on('exit', (code) => (code === 0 ? ok() : fail(new Error(`${command} ${args[0]} stopped with ${code}`))));
  });

read('git', ['fetch', '--quiet', 'origin', 'main']);
const changed = read('git', ['log', '-1', '--format=%H', 'origin/main', '--', '.', ':(exclude)*.md']);
const holds = (sha) => {
  try {
    read('git', ['merge-base', '--is-ancestor', changed, sha]);
    return true;
  } catch {
    return false;
  }
};
const newest = () => JSON.parse(read('gh', ['run', 'list', '--workflow', 'release.yml', '--branch', 'main', '--limit', '1', '--json', 'databaseId,number,headSha']))[0];
let latest = newest();
for (let i = 0; i < 24 && !(latest && holds(latest.headSha)); i++) {
  if (!i) console.log(`Waiting for GitHub to start on ${changed.slice(0, 7)}`);
  await new Promise((r) => setTimeout(r, 5000));
  latest = newest();
}
if (!latest || !holds(latest.headSha)) throw new Error(`GitHub has not started a build for ${changed.slice(0, 7)}.`);
const { databaseId, number, headSha } = latest;
const version = `${JSON.parse(read('git', ['show', `${headSha}:package.json`])).version.split('.').slice(0, 2).join('.')}.${number}`;
const published = JSON.parse(read('gh', ['release', 'list', '--limit', '100', '--json', 'tagName'])).map((r) => r.tagName);
if (published.includes(`v${version}`)) {
  console.log(`Version ${version} is already published.`);
  process.exit();
}
console.log(`Version ${version} from ${headSha.slice(0, 7)}`);

const dir = mkdtempSync(join(tmpdir(), 'evolve-publish-'));
const code = join(dir, 'code');
const files = join(dir, 'files');
const previous = join(dir, 'previous');
try {
  read('git', ['worktree', 'add', '--detach', code, headSha]);
  await run(code, 'npm', ['ci', '--no-audit', '--no-fund']);
  await Promise.all([run(code, 'npm', ['run', 'check']), run(code, 'npm', ['test'])]);
  await run(code, 'npm', ['run', 'package:mac', '--', `-c.extraMetadata.version=${version}`]);
  await run(code, 'node', ['feed.mjs', 'release', version]);

  const fresh = join(code, 'release/mac-universal/Evolve Calendars.app/Contents/MacOS/Evolve Calendars');
  const steps = [run(code, 'node', ['test/desktop.mjs', 'smoke', fresh]).then(() => run(code, 'node', ['test/desktop.mjs', 'offline', fresh]))];
  if (published.length) {
    read('gh', ['release', 'download', '--pattern', 'Evolve-Calendars-Mac-arm64.zip', '--dir', previous]);
    read('ditto', ['-xk', join(previous, 'Evolve-Calendars-Mac-arm64.zip'), previous]);
    steps.push(run(code, 'node', ['test/desktop.mjs', 'update', join(previous, 'Evolve Calendars.app/Contents/MacOS/Evolve Calendars'), 'release', version], { EVOLVE_DATA_DIR: join(dir, 'home', 'data'), PORT: '4390' }));
  }
  const failed = (await Promise.allSettled(steps)).find((r) => r.status === 'rejected');
  if (failed) throw failed.reason;

  await run(root, 'gh', ['run', 'watch', String(databaseId), '--exit-status', '--interval', '15']);
  mkdirSync(files);
  read('gh', ['run', 'download', String(databaseId), '--name', 'win', '--dir', files]);
  for (const name of readdirSync(join(code, 'release'))) if (/^Evolve-Calendars-Mac.*\.(dmg|zip)$/.test(name)) copyFileSync(join(code, 'release', name), join(files, name));
  await run(code, 'node', ['feed.mjs', files, version]);
  if (Object.keys(JSON.parse(readFileSync(join(files, 'update.json'), 'utf8')).files).length !== 3) throw new Error('An installer is missing.');
  await run(code, 'gh', ['release', 'create', `v${version}`, ...readdirSync(files).map((n) => join(files, n)), '--target', headSha, '--title', `Version ${version}`, '--notes-file', '.github/install.md', '--latest']);
  console.log(`Published ${version}.`);
} finally {
  read('git', ['worktree', 'remove', '--force', code]);
  rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
