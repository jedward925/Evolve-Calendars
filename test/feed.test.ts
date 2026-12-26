import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newer, readFeed } from '../shared/feed.ts';

test('versions compare by number', () => {
  assert.ok(newer('1.3.10', '1.3.9'));
  assert.ok(newer('2.0.0', '1.9.9'));
  assert.ok(!newer('1.3.9', '1.3.9'));
  assert.ok(!newer('1.2.99', '1.3.0'));
});

test('update information with a bad version, name or checksum is refused', () => {
  const sha256 = 'a'.repeat(64);
  assert.equal(readFeed({ version: '1.3.4', files: { 'darwin-arm64': { name: 'App-Mac.zip', sha256 } } }).version, '1.3.4');
  assert.throws(() => readFeed({ version: 'latest', files: {} }));
  assert.throws(() => readFeed({ version: '1.3.4', files: { x: { name: '../../evil.zip', sha256 } } }));
  assert.throws(() => readFeed({ version: '1.3.4', files: { x: { name: 'a.zip', sha256: 'short' } } }));
  assert.throws(() => readFeed(null));
});
