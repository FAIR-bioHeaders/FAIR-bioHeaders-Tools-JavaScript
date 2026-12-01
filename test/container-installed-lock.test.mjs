import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, realpathSync, renameSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const checker = resolve('container/check-installed-lock.mjs');
function fixture(t, packages) {
  const root = mkdtempSync(join(tmpdir(), 'fbh-installed-lock-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'package-lock.json'), JSON.stringify({ packages }));
  for (const [key, value] of Object.entries(packages)) {
    if (key && !value.dev) put(root, key, value.version);
  }
  put(root, 'node_modules/fair-bioheaders', '0.0.0');
  return root;
}
function put(root, key, version) {
  mkdirSync(join(root, key), { recursive: true });
  writeFileSync(join(root, key, 'package.json'), JSON.stringify({ version, main: 'index.js' }));
  writeFileSync(join(root, key, 'index.js'), 'module.exports = {};');
}
function check(root) {
  return spawnSync(process.execPath, [checker, root], { encoding: 'utf8' });
}
const packages = {
  '': { version: '0.0.0' },
  'node_modules/ajv': { version: '8.0.0' },
  'node_modules/fast-uri': { version: '3.1.9' },
  'node_modules/ajv/node_modules/@scope/nested': { version: '1.2.3' },
  'node_modules/ajv/node_modules/@scope/nested/node_modules/leaf': { version: '2.0.0' },
};

test('installed lock accepts exact nested/scoped paths and excludes dev packages', t => {
  const root = fixture(t, { ...packages, 'node_modules/dev-only': { version: '1', dev: true } });
  const r = check(root);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /4 production packages/);
});
test('installed lock rejects ajv nested fast-uri shadowing the locked dependency', t => {
  const root = fixture(t, packages);
  put(root, 'node_modules/ajv/node_modules/fast-uri', '0.0.0');
  const requireFromAjv = createRequire(join(root, 'node_modules/ajv/index.js'));
  assert.equal(requireFromAjv.resolve('fast-uri'), realpathSync(join(root, 'node_modules/ajv/node_modules/fast-uri/index.js')));
  const r = check(root);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /unexpected installed production package: node_modules\/ajv\/node_modules\/fast-uri/);
});
test('installed lock rejects an extra scoped child beneath an allowed scope', t => {
  const root = fixture(t, packages);
  put(root, 'node_modules/ajv/node_modules/@scope/extra', '1');
  const r = check(root);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /unexpected.*@scope\/extra/);
});
test('installed lock rejects missing nested package at its locked path', t => {
  const root = fixture(t, packages);
  rmSync(join(root, 'node_modules/ajv/node_modules/@scope/nested'), { recursive: true });
  const r = check(root);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /missing installed package: node_modules\/ajv\/node_modules\/@scope\/nested/);
});
test('installed lock rejects incorrect version at a nested path', t => {
  const root = fixture(t, packages);
  put(root, 'node_modules/ajv/node_modules/@scope/nested', '0.0.0');
  const r = check(root);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /version mismatch.*@scope\/nested: expected 1.2.3, got 0.0.0/);
});
test('installed lock scans beneath the separately packed application', t => {
  const root = fixture(t, packages);
  put(root, 'node_modules/fair-bioheaders/node_modules/unlocked', '1');
  const r = check(root);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /unexpected.*fair-bioheaders\/node_modules\/unlocked/);
});
test('installed lock refuses symlinked package trees', t => {
  const root = fixture(t, packages);
  symlinkSync(join(root, 'node_modules/ajv'), join(root, 'node_modules/unlocked-link'), 'dir');
  const r = check(root);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not an installed package directory.*unlocked-link/);
});

for (const key of ['node_modules', 'node_modules/ajv/node_modules']) {
  test(`installed lock refuses symlinked modules directory ${key}`, t => {
    const root = fixture(t, packages);
    const outside = mkdtempSync(join(tmpdir(), 'fbh-external-modules-'));
    t.after(() => rmSync(outside, { recursive: true, force: true }));
    const target = join(outside, 'modules');
    // Keep every expected path/version intact: following this link was
    // previously enough to report a successful exact-tree check.
    renameSync(join(root, key), target);
    symlinkSync(target, join(root, key), 'dir');
    const r = check(root);
    assert.equal(r.status, 1);
    assert.ok(r.stderr.includes(`not an installed modules directory: ${key}`), r.stderr);
  });
}
test('installed lock refuses a dangling nested modules link', t => {
  const root = fixture(t, packages);
  symlinkSync(join(root, 'absent'), join(root, 'node_modules/fair-bioheaders/node_modules'), 'dir');
  const r = check(root);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not an installed modules directory: node_modules\/fair-bioheaders\/node_modules/);
});
