import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const guard = resolve('container/run-smoke.mjs');

function runGuard(contents) {
  const dir = mkdtempSync(join(tmpdir(), 'fbh-guard-'));
  const smoke = join(dir, 'smoke.mjs');
  writeFileSync(smoke, contents);
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('NODE_TEST')) delete env[key];
  }
  const result = spawnSync(process.execPath, [guard, smoke], { encoding: 'utf8', env });
  rmSync(dir, { recursive: true, force: true });
  return result;
}

const requiredBodies = `
import test from 'node:test';
import assert from 'node:assert/strict';
test('installed package inspects valid bytes and reports checksum/release', () => { assert.ok(true); });
test('installed package strip preserves exact payload bytes', () => { assert.ok(true); });
test('invalid bytes produce structured errors without throwing', () => { assert.ok(true); });
test('bundle provenance and required resource files are present', () => { assert.ok(true); });
`;

test('guard accepts exact required smoke checks', () => {
  const r = runGuard(requiredBodies);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /CONTAINER SMOKE GUARD OK/);
});

test('guard rejects missing required check', () => {
  const r = runGuard(`
import test from 'node:test';
import assert from 'node:assert/strict';
test('installed package inspects valid bytes and reports checksum/release', () => { assert.ok(true); });
test('installed package strip preserves exact payload bytes', () => { assert.ok(true); });
test('invalid bytes produce structured errors without throwing', () => { assert.ok(true); });
`);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr + r.stdout, /CONTAINER SMOKE GUARD FAILED/);
  assert.match(r.stderr + r.stdout, /missing required test/);
});

test('guard rejects empty test file', () => {
  const r = runGuard('');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr + r.stdout, /CONTAINER SMOKE GUARD FAILED/);
});

test('guard rejects skipped required check', () => {
  const r = runGuard(`
import test from 'node:test';
import assert from 'node:assert/strict';
test('installed package inspects valid bytes and reports checksum/release', () => { assert.ok(true); });
test('installed package strip preserves exact payload bytes', () => { assert.ok(true); });
test('invalid bytes produce structured errors without throwing', { skip: true }, () => { assert.ok(true); });
test('bundle provenance and required resource files are present', () => { assert.ok(true); });
`);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr + r.stdout, /skipped tests/);
});

test('guard rejects failed required check', () => {
  const r = runGuard(`
import test from 'node:test';
import assert from 'node:assert/strict';
test('installed package inspects valid bytes and reports checksum/release', () => { assert.ok(true); });
test('installed package strip preserves exact payload bytes', () => { assert.ok(false); });
test('invalid bytes produce structured errors without throwing', () => { assert.ok(true); });
test('bundle provenance and required resource files are present', () => { assert.ok(true); });
`);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr + r.stdout, /failing tests|node --test exit status/);
});

test('guard rejects unexpected replacement tests even when count matches', () => {
  const r = runGuard(`
import test from 'node:test';
import assert from 'node:assert/strict';
test('a', () => { assert.ok(true); });
test('b', () => { assert.ok(true); });
test('c', () => { assert.ok(true); });
test('d', () => { assert.ok(true); });
`);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr + r.stdout, /missing required test|unexpected test/);
});
