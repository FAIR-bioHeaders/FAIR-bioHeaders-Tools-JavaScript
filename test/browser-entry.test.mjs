/**
 * The browser entry point: `src/browser.js` must work with exactly the bytes
 * and version a page supplies, run the SAME engine identity check and result
 * mapping as the Node entry, and reject anything that is not the pinned build.
 *
 * Node's own APIs (fs for the fixture bytes) appear only in this test; the
 * entry graph itself is the one a browser loads (test/browser-graph.test.mjs
 * audits it). (fair-bioheaders.github.io#114, Tools#249.)
 */

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { dump as yamlDump } from 'js-yaml';

import { configureEngine, ENGINE_PIN, EngineError, load, validateMetadata } from '../src/browser.js';
import { validateMetadata as validateMetadataNode } from '../src/index.js';

const wasmPath = new URL('../node_modules/@fair-bioheaders/core/fhcore.wasm', import.meta.url);
const wasmBytes = async () => new Uint8Array(await readFile(wasmPath));
const pinnedVersion = JSON.parse(
  await readFile(new URL('../node_modules/@fair-bioheaders/core/package.json', import.meta.url), 'utf8'),
).version;
assert.equal(pinnedVersion, ENGINE_PIN.version, 'the installed core is the pinned one');

const fhrExample = await readFile(new URL('../examples/minimal.fhr.json', import.meta.url), 'utf8');
const fhrYaml = yamlDump(JSON.parse(fhrExample));

/** name, input, options, expected outcome; compared entry-to-entry below. */
const CASES = [
  ['valid FHR metadata (the released FHR example)', fhrExample, {}, 'valid'],
  ['invalid field value', JSON.stringify({ ...JSON.parse(fhrExample), masking: 'not-a-mode' }), {}, 'invalid'],
  ['unknown contract release (V4)', JSON.stringify({ ...JSON.parse(fhrExample), schema: 'https://w3id.org/fair-bioheaders/fhr/v9.9.9' }), {}, 'unsupported'],
  ['YAML metadata', fhrYaml, { format: 'yaml' }, 'valid'],
  ['R13 precision (unsafe integer)', JSON.stringify({ ...JSON.parse(fhrExample), vitalStats: { N50: 9007199254740993 } }), {}, 'valid'],
  ['not parseable', '{bad', {}, 'invalid'],
  ['bad format option', fhrExample, { format: 'jsonl' }, null],
];

test('configureEngine argument guards', async () => {
  const goodBytes = await wasmBytes();
  await assert.rejects(() => configureEngine(), TypeError);
  await assert.rejects(() => configureEngine(null), TypeError);
  await assert.rejects(() => configureEngine({ wasm: 'bytes', coreVersion: pinnedVersion }), TypeError);
  await assert.rejects(() => configureEngine({ wasm: new Uint8Array(0), coreVersion: pinnedVersion }), TypeError);
  await assert.rejects(() => configureEngine({ wasm: goodBytes }), TypeError);
});

let nodeResults;

test('the Node entry answers every case first (default loader)', async () => {
  const results = [];
  for (const [name, input, options, outcome] of CASES) {
    if (outcome === null) {
      await assert.rejects(() => validateMetadataNode(input, options), /format must be/, name);
      results.push({ rejected: true });
      continue;
    }
    const reading = await validateMetadataNode(input, options);
    assert.equal(reading.outcome, outcome, name);
    results.push(reading);
  }
  // The precision case carries the host R13 warning through the mapping.
  const precision = results[4];
  assert.ok(precision.warnings.some((w) => w.startsWith('PRECISION.integer')), 'R13 warning expected');
  nodeResults = results;
});

test('configureEngine loads the pinned engine and reports the checked identity', async () => {
  const identity = await configureEngine({ wasm: await wasmBytes(), coreVersion: pinnedVersion });
  assert.equal(identity.version, ENGINE_PIN.version);
  assert.equal(identity.engineVersion, ENGINE_PIN.engine);
  assert.equal(identity.abiVersion, ENGINE_PIN.abi);
  assert.equal(identity.wasmInterface, ENGINE_PIN.wasmInterface);
  assert.equal(identity.wasmSha256, ENGINE_PIN.wasmSha256);
  assert.equal(identity.specCommit, ENGINE_PIN.specCommit);
  assert.match(identity.bundleId, /^fhb-/);
  assert.deepEqual(await load(), identity);
});

test('the browser entry answers identically to the Node entry', async () => {
  assert.ok(nodeResults, 'the Node pass must run first');
  let i = 0;
  for (const [name, input, options, outcome] of CASES) {
    if (outcome === null) {
      await assert.rejects(() => validateMetadata(input, options), /format must be/, name);
    } else {
      const reading = await validateMetadata(input, options);
      assert.deepEqual(reading, nodeResults[i], `parity: ${name}`);
      assert.equal(reading.outcome, outcome, name);
    }
    i += 1;
  }
});

test('a wrong Wasm is refused, never used, and a later good load still works', async () => {
  const bytes = await wasmBytes();
  const tampered = new Uint8Array(bytes);
  tampered[tampered.byteLength - 1] ^= 0x01;
  await assert.rejects(
    () => configureEngine({ wasm: tampered, coreVersion: pinnedVersion }),
    (error) => error instanceof EngineError,
  );
  const identity = await configureEngine({ wasm: bytes, coreVersion: pinnedVersion });
  assert.equal(identity.wasmSha256, ENGINE_PIN.wasmSha256);
  assert.equal((await validateMetadata(fhrExample)).outcome, 'valid');
});

test('glue labelled with a different core version is refused by the pin check', async () => {
  const bytes = await wasmBytes();
  await assert.rejects(
    () => configureEngine({ wasm: bytes, coreVersion: '9.9.9' }),
    (error) => error instanceof EngineError && error.code === 8
      && /version "9\.9\.9", pinned "0\.9\.0"/.test(error.message),
  );
  // the rejected load is forgotten: the pinned pair loads again afterwards
  await configureEngine({ wasm: bytes, coreVersion: pinnedVersion });
  assert.equal((await load()).wasmSha256, ENGINE_PIN.wasmSha256);
});

test('an unsupported contract stays distinct from an invalid record', async () => {
  const unsupported = await validateMetadata(JSON.stringify({ ...JSON.parse(fhrExample), schema: 'https://w3id.org/fair-bioheaders/fhr/v9.9.9' }));
  const invalid = await validateMetadata(JSON.stringify({ ...JSON.parse(fhrExample), masking: 'not-a-mode' }));
  assert.equal(unsupported.outcome, 'unsupported');
  assert.equal(unsupported.valid, false);
  assert.equal(invalid.outcome, 'invalid');
  assert.ok(invalid.diagnostics.some((d) => d.severity === 'error' && d.layer === 'schema'));
  assert.ok(!unsupported.diagnostics.some((d) => d.severity === 'error' && d.layer === 'schema'),
    'V4 must not be reported as a schema rejection');
});
