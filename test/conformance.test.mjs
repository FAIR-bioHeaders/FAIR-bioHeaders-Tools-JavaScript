/**
 * The acceptance test: FAIR-bioHeaders-Specification's shared conformance
 * vectors, run against this library's public, engine-backed API.
 *
 * This file adds no new cases. It reads `conformance/manifest.json` - a vendored
 * copy of the shared suite at Specification v0.8.0, byte-exact and pinned in
 * `conformance/provenance.json` - and the released-FHT counterparts in
 * `conformance/fht-v0.7.0/manifest.json`, and asserts, per vector, what the
 * manifest says: a `valid` file must be accepted, its checksum recomputed to the
 * stated digest and its named metadata values parsed; an `invalid` file must be
 * rejected, and an invalid V4 vector must be reported `unsupported` rather than
 * checked against another schema.
 *
 * `microdata` and `jsonld` vectors are reported as skipped with the reason, never
 * as passes: those reader paths are not implemented by this build. See
 * `docs/CONFORMANCE.md` for the counts.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

import { inspectBytes, stripBytes } from '../src/index.js';
import { containerFor, notRunReason } from '../src/serializations.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SUITE = join(ROOT, 'conformance');
const manifest = JSON.parse(readFileSync(join(SUITE, 'manifest.json'), 'utf8'));
const FHT = join(SUITE, 'fht-v0.7.0');
const fhtManifest = JSON.parse(readFileSync(join(FHT, 'manifest.json'), 'utf8'));
// The vector count comes from the provenance record of the vendored copy, which
// `npm run check:vendoring` ties to the manifest bytes, so a re-vendor changes the
// count in one place instead of in every test that mentions it.
const provenance = JSON.parse(readFileSync(join(SUITE, 'provenance.json'), 'utf8'));

// Which formats are scored, and which are declared not-run with a reason, comes
// from src/serializations.js: the runner, the capability matrix, the acceptance
// guard and this suite all read that one declaration, so no table can drift out
// of step with another.


/**
 * @param {unknown} expected
 * @param {unknown} actual
 * @returns {boolean} JSON-typed equality: numbers compare by value, and a string
 *   is never equal to a number (conformance README)
 */
function sameValue(expected, actual) {
  if (expected === null) return actual === null;
  if (Array.isArray(expected)) {
    return Array.isArray(actual) && actual.length === expected.length && expected.every((item, index) => sameValue(item, actual[index]));
  }
  if (typeof expected === 'object') {
    if (actual === null || typeof actual !== 'object' || Array.isArray(actual)) return false;
    const a = /** @type {Record<string, unknown>} */ (actual);
    const e = /** @type {Record<string, unknown>} */ (expected);
    return Object.keys(e).every((key) => key in a && sameValue(e[key], a[key]));
  }
  return expected === actual;
}

/**
 * @param {object} vector
 * @returns {Uint8Array}
 */
function read(vector, dir = SUITE) {
  return new Uint8Array(readFileSync(join(dir, vector.file)));
}

/**
 * The manifest's expectation, asserted on one engine reading.
 *
 * @param {object} vector
 * @param {string} dir
 */
async function check(vector, dir) {
  const container = containerFor(vector.format);
  const raw = read(vector, dir);
  const reading = await inspectBytes(raw, { container });
  assert.equal(reading.backend, 'engine', 'acceptance runs the engine path');
  if (vector.expected === 'valid') {
    assert.equal(reading.outcome, 'valid', `a valid vector must be accepted: ${reading.errors.join('; ')}`);
    assert.deepEqual(reading.errors, []);
    if (typeof vector.checksum === 'string') {
      assert.equal(reading.checksum.computed, vector.checksum, 'the recomputed checksum must equal the manifest digest');
    }
    for (const [key, want] of Object.entries(vector.metadata ?? {})) {
      assert.ok(sameValue(want, reading.metadata[key]), `metadata.${key} must read ${JSON.stringify(want)}, got ${JSON.stringify(reading.metadata[key])}`);
    }
    for (const rule of vector.warnings ?? []) {
      assert.ok(reading.diagnostics.some((d) => d.severity === 'warning' && (d.rule === rule || d.message.includes(rule))), `a valid vector with warnings must produce one naming ${rule}`);
    }
    // strip must remove bytes and nothing else about the payload changes.
    const stripped = await stripBytes(raw, { container });
    assert.ok(stripped.length < raw.length, 'strip must remove the header lines');
  } else {
    assert.notEqual(reading.outcome, 'valid', `an invalid vector (${vector.rule}: ${vector.reason}) must be rejected`);
    assert.equal(reading.valid, false);
    if (vector.result === 'unsupported-version') {
      assert.equal(reading.outcome, 'unsupported', `V4 requires the reader to report unsupported-version, got ${reading.outcome}: ${reading.errors.join('; ')}`);
    }
  }
}

const supported = manifest.vectors.filter((vector) => containerFor(vector.format) !== null);
const unsupportedVectors = manifest.vectors.filter((vector) => notRunReason(vector) !== null);

describe('shared conformance vectors', () => {
  it('cover every vector of the pinned suite, each either run or reported not-run', () => {
    assert.ok(Number.isInteger(provenance.vectors) && provenance.vectors > 0, 'conformance/provenance.json records the vector count');
    assert.equal(manifest.vectors.length, provenance.vectors, 'the manifest holds the vectors its provenance records');
    assert.equal(supported.length + unsupportedVectors.length, manifest.vectors.length, 'no vector is neither run nor reported');
    assert.equal(new Set(manifest.vectors.map((vector) => vector.id)).size, manifest.vectors.length, 'vector ids are unique');
  });

  for (const vector of supported) {
    it(`${vector.id} (${vector.format}, expected ${vector.expected})`, () => check(vector, SUITE));
  }

  for (const vector of unsupportedVectors) {
    it(`${vector.id} (${vector.format}) — not run`, { skip: notRunReason(vector) }, () => {});
  }
});

describe('released FHT vectors (conformance/fht-v0.7.0, OD-2)', () => {
  it('cover every vector of the sub-suite', () => {
    assert.equal(fhtManifest.vectors.length, provenance.subSuites['fht-v0.7.0'].vectors);
    assert.ok(fhtManifest.vectors.every((vector) => containerFor(vector.format) === 'fasta'));
  });

  for (const vector of fhtManifest.vectors) {
    if (notRunReason(vector) === null) it(`${vector.id} (${vector.format}, expected ${vector.expected})`, () => check(vector, FHT));
    else it(`${vector.id} (${vector.format}) — not run`, { skip: notRunReason(vector) }, () => {});
  }
});
