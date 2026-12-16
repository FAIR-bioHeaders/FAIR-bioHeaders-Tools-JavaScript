/**
 * The engine loader (spec 001, FR-002 and FR-010, user story 5): one load per
 * process, shared by concurrent callers; a failed load is retried; a poisoned
 * instance is replaced; a build that does not match the pin is refused; and
 * importing the package loads nothing.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, it } from 'node:test';

import { FhError } from '@fair-bioheaders/core';

import { ENGINE_PIN, EngineError, load, testing, withEngine } from '../src/engine.js';
import { inspectBytes } from '../src/index.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

afterEach(() => testing.setLoader(null));

describe('engine loader', () => {
  it('loads once for 100 concurrent callers', async () => {
    testing.setLoader(null);
    testing.reset();
    const bytes = new TextEncoder().encode('>s\nACGT\n');
    const readings = await Promise.all(Array.from({ length: 100 }, () => inspectBytes(bytes, { container: 'fasta' })));
    assert.equal(testing.loads, 1);
    assert.equal(readings.length, 100);
    assert.ok(readings.every((reading) => reading.backend === 'engine'));
  });

  it('resolves to the pinned identity', async () => {
    testing.setLoader(null);
    const identity = await load();
    assert.equal(identity.version, ENGINE_PIN.version);
    assert.equal(identity.engineVersion, ENGINE_PIN.engine);
    assert.equal(identity.abiVersion, ENGINE_PIN.abi);
    assert.equal(identity.wasmInterface, ENGINE_PIN.wasmInterface);
    assert.equal(identity.specCommit, ENGINE_PIN.specCommit);
    assert.equal(identity.wasmSha256, ENGINE_PIN.wasmSha256);
  });

  it('does not cache a failed load: the next call tries again', async () => {
    let calls = 0;
    testing.setLoader(async () => {
      calls += 1;
      if (calls === 1) throw new Error('disk on fire');
      return testing.defaultLoader();
    });
    await assert.rejects(load(), (error) => error instanceof EngineError && /disk on fire/.test(error.message));
    const identity = await load();
    assert.equal(identity.engineVersion, ENGINE_PIN.engine);
    assert.equal(calls, 2);
  });

  it('refuses a build that does not match the pin, every time, with no fallback', async () => {
    testing.setLoader(async () => ({ ...(await testing.defaultLoader()), wasmSha256: '0'.repeat(64) }));
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await assert.rejects(load(), (error) => error instanceof EngineError && error.code === 8 && error.error === 'incompatible' && /wasmSha256/.test(error.message));
    }
    await assert.rejects(inspectBytes(new TextEncoder().encode('>s\nA\n'), { container: 'fasta' }), (error) => error instanceof EngineError && error.code === 8);
  });

  it('drops a poisoned instance and loads a new one on the next call', async () => {
    testing.setLoader(null);
    testing.reset();
    await load();
    assert.equal(testing.loads, 1);
    await assert.rejects(
      withEngine(() => {
        throw new FhError(9, 'simulated trap');
      }),
      (error) => error instanceof EngineError && error.code === 9 && error.error === 'internal',
    );
    await load();
    assert.equal(testing.loads, 2);
  });

  it('maps an argument failure to EngineError without dropping the instance', async () => {
    testing.setLoader(null);
    testing.reset();
    await load();
    await assert.rejects(
      withEngine((engine) => engine.verify(new Uint8Array(1), { container: 'no-such-container' })),
      (error) => error instanceof EngineError && error.code === 3,
    );
    await load();
    assert.equal(testing.loads, 1);
  });

  it('loads nothing when the package is imported', () => {
    const entry = pathToFileURL(join(ROOT, 'src', 'index.js')).href;
    const engine = pathToFileURL(join(ROOT, 'src', 'engine.js')).href;
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(entry)}); const { testing } = await import(${JSON.stringify(engine)}); console.log(testing.loads);`], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout.trim(), '0');
  });
});
