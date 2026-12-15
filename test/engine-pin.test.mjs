/**
 * The engine pin (spec 001, FR-001 and FR-008): `.github/engine-pin.json`, the
 * constants the loader checks at run time, and `scripts/check-engine-pin.mjs`,
 * which must pass on this checkout and fail on each kind of drift.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, describe, it } from 'node:test';

import { ENGINE_PIN } from '../src/engine.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = join(ROOT, 'scripts', 'check-engine-pin.mjs');
const PIN = JSON.parse(readFileSync(join(ROOT, '.github', 'engine-pin.json'), 'utf8'));
const INSTALLED = join(ROOT, 'node_modules', '@fair-bioheaders', 'core');

const scratch = mkdtempSync(join(tmpdir(), 'fbh-engine-pin-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

/** @param {string[]} args */
function check(args) {
  const run = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: ROOT, encoding: 'utf8' });
  return { status: run.status, output: `${run.stdout}${run.stderr}` };
}

/**
 * A fake `node_modules` holding the real host and module except where told.
 *
 * @param {string} name
 * @param {{version?: string, wasm?: Uint8Array}} change
 */
function fakeInstall(name, change) {
  const modules = join(scratch, name, 'node_modules');
  const root = join(modules, '@fair-bioheaders', 'core');
  mkdirSync(root, { recursive: true });
  const manifest = JSON.parse(readFileSync(join(INSTALLED, 'package.json'), 'utf8'));
  if (change.version !== undefined) manifest.version = change.version;
  writeFileSync(join(root, 'package.json'), JSON.stringify(manifest));
  symlinkSync(join(INSTALLED, 'index.js'), join(root, 'index.js'));
  if (change.wasm !== undefined) writeFileSync(join(root, 'fhcore.wasm'), change.wasm);
  else symlinkSync(join(INSTALLED, 'fhcore.wasm'), join(root, 'fhcore.wasm'));
  return modules;
}

describe('engine pin', () => {
  it('records every key the contract names, and the loader checks the same values', () => {
    assert.deepEqual(Object.keys(PIN), ['repository', 'commit', 'tag', 'package', 'version', 'integrity', 'wasmInterface', 'engine', 'abi', 'wasmSha256', 'specCommit']);
    assert.equal(PIN.commit, '0775c13938aec9081d613eb976de7e9775bf2f3c', 'the Tools commit core-v0.9.0 peels to');
    for (const key of ['package', 'version', 'commit', 'tag', 'wasmInterface', 'engine', 'abi', 'wasmSha256', 'specCommit']) {
      assert.equal(ENGINE_PIN[key], PIN[key], `src/engine.js ENGINE_PIN.${key} must equal .github/engine-pin.json`);
    }
  });

  it('pins the dependency exactly in package.json and the lockfile', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    const lock = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8'));
    assert.equal(pkg.dependencies[PIN.package], PIN.version);
    assert.equal(lock.packages[`node_modules/${PIN.package}`].integrity, PIN.integrity);
  });

  it('passes on this checkout', () => {
    const { status, output } = check([]);
    assert.equal(status, 0, output);
    assert.match(output, /engine pin verified/);
  });

  it('fails when the installed package is another version', () => {
    const { status, output } = check(['--installed', fakeInstall('version', { version: '0.8.0' })]);
    assert.equal(status, 1, output);
    assert.match(output, /installed @fair-bioheaders\/core is 0\.8\.0, pinned 0\.9\.0/);
  });

  it('fails when the .wasm bytes are altered', () => {
    const bytes = new Uint8Array(readFileSync(join(INSTALLED, 'fhcore.wasm')).subarray(0, 64));
    bytes[63] ^= 0xff;
    const { status, output } = check(['--installed', fakeInstall('wasm', { wasm: bytes })]);
    assert.equal(status, 1, output);
    assert.match(output, /fhcore\.wasm SHA-256 [0-9a-f]{64}, pinned/);
  });

  it('fails on a missing key and on a lockfile integrity that is not the pinned one', () => {
    const pin = { ...PIN };
    delete pin.abi;
    writeFileSync(join(scratch, 'pin.json'), JSON.stringify(pin));
    const lock = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8'));
    lock.packages[`node_modules/${PIN.package}`].integrity = `sha512-${'A'.repeat(86)}==`;
    writeFileSync(join(scratch, 'lock.json'), JSON.stringify(lock));
    const missing = check(['--pin', join(scratch, 'pin.json')]);
    assert.equal(missing.status, 1);
    assert.match(missing.output, /missing key\(s\) abi/);
    const integrity = check(['--lock', join(scratch, 'lock.json')]);
    assert.equal(integrity.status, 1);
    assert.match(integrity.output, /integrity sha512-A+==, pinned sha512-OOQ/);
  });

  it('fails when package.json declares a range', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    pkg.dependencies[PIN.package] = `^${PIN.version}`;
    writeFileSync(join(scratch, 'package.json'), JSON.stringify(pkg));
    const { status, output } = check(['--manifest', join(scratch, 'package.json')]);
    assert.equal(status, 1);
    assert.match(output, /no range/);
  });
});
