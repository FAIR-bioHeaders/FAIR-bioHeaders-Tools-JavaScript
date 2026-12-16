/**
 * Review findings on PR #36 (spec 001): file errors on a cold engine, the
 * temporary name of `stripFileTo`, the loader's forgotten failed load, and the
 * RFC 6901 pointer of the R13 precision warning.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { after, afterEach, describe, it } from 'node:test';

import { load, testing } from '../src/engine.js';
import { inexactIntegers } from '../src/reader.js';
import { stripBytes, stripFileTo } from '../src/index.js';
import { MINIMAL_FHR_LINES, buildRawFasta } from '../testutil/fixtures.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const scratch = mkdtempSync(join(tmpdir(), 'fbh-engine-io-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

/**
 * Run one call in a fresh process, so the engine is cold when the file fails.
 *
 * @param {string} call an expression awaiting the API, `api` bound to the package root
 * @returns {{status: number|null, stdout: string, stderr: string}}
 */
function coldChild(call) {
  const index = pathToFileURL(join(ROOT, 'src', 'index.js')).href;
  const script = `
    const api = await import(${JSON.stringify(index)});
    try {
      await ${call};
      console.log('RESOLVED');
    } catch (error) {
      console.log('REJECTED ' + (error.code ?? error.name));
    }
  `;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 60_000 });
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

describe('a file that cannot be read, while the engine is still loading', () => {
  const missing = join(scratch, 'missing', 'x.fasta');
  const directory = join(scratch, 'a-directory.fasta');
  mkdirSync(directory);
  const cases = [
    ['inspectFile, missing file', `api.inspectFile(${JSON.stringify(missing)})`, 'ENOENT'],
    ['stripFile, missing file', `api.stripFile(${JSON.stringify(missing)})`, 'ENOENT'],
    ['stripFileTo, missing file', `api.stripFileTo(${JSON.stringify(missing)}, ${JSON.stringify(join(scratch, 'out-missing.fasta'))})`, 'ENOENT'],
    ['inspectFile, a directory (fails on read, not open)', `api.inspectFile(${JSON.stringify(directory)})`, 'EISDIR'],
    ['stripFileTo, a directory (fails on read, not open)', `api.stripFileTo(${JSON.stringify(directory)}, ${JSON.stringify(join(scratch, 'out-dir.fasta'))})`, 'EISDIR'],
  ];
  for (const [name, call, code] of cases) {
    it(`${name}: the promise rejects with ${code}, the process survives`, () => {
      const run = coldChild(call);
      assert.equal(run.status, 0, `the child died: ${run.stderr}`);
      assert.equal(run.stdout.trim(), `REJECTED ${code}`, run.stderr);
    });
  }
  it('leaves no output and no .partial file behind', () => {
    const left = readdirSync(scratch).filter((entry) => entry.startsWith('out-'));
    assert.deepEqual(left, []);
  });
});

describe('stripFileTo temporary names', () => {
  it('keeps 20 concurrent calls to one output apart', async () => {
    const input = join(scratch, 'concurrent.fasta');
    const bytes = buildRawFasta([...MINIMAL_FHR_LINES]);
    writeFileSync(input, bytes);
    const dir = mkdtempSync(join(scratch, 'concurrent-'));
    const output = join(dir, 'out.fasta');
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => stripFileTo(input, output)));
    assert.deepEqual(results.filter((r) => r.status === 'rejected').map((r) => r.reason?.code), []);
    assert.deepEqual(new Uint8Array(readFileSync(output)), await stripBytes(bytes, { container: 'fasta' }));
    assert.deepEqual(readdirSync(dir), ['out.fasta']);
  });
});

describe('the loader forgets only its own failed load', () => {
  afterEach(() => testing.setLoader(null));
  it('a failed load that settles late does not drop a newer pending load', async () => {
    /** @type {(error: Error) => void} */
    let failFirst = () => {};
    testing.setLoader(() => new Promise((_, reject) => { failFirst = reject; }));
    const first = load();
    let calls = 0;
    testing.setLoader(async () => {
      calls += 1;
      return testing.defaultLoader();
    });
    const second = load();
    failFirst(new Error('first load failed late'));
    await assert.rejects(first, /first load failed late/);
    await second;
    await load();
    assert.equal(calls, 1, 'the newer load must still be the shared one');
  });
});

describe('the R13 pointer is built from the member path', () => {
  it('escapes ~ and / and keeps keys holding . and [0] whole', () => {
    const text = JSON.stringify({ metadata: { 'x-a.b[0]/c~d': [1, 0], 'x-plain': { 'k.l': 0 } } })
      .replace('[1,0]', '[1,9007199254740993]')
      .replace('"k.l":0', '"k.l":12345678901234567890');
    const found = inexactIntegers(text);
    assert.deepEqual(found.map((f) => f.pointer), ['/x-a.b[0]~1c~0d/1', '/x-plain/k.l']);
    assert.deepEqual(found.map((f) => f.segments), [['x-a.b[0]/c~d', 1], ['x-plain', 'k.l']]);
    assert.deepEqual(found.map((f) => f.digits), ['9007199254740993', '12345678901234567890']);
  });
});
