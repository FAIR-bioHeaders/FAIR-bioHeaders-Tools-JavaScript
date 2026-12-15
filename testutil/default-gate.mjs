/**
 * The two default-gate digests (spec 001, FR-016), shared by
 * `scripts/golden-default-off.mjs` (which writes the goldens) and
 * `test/default-gate.test.mjs` (which recomputes and compares them).
 *
 * - `engine`: the public API with no `drafts` option - the engine path - over
 *   every vector of `conformance/` and `conformance/fht-v0.7.0/` and the three
 *   examples (`validateMetadata`).
 * - `js-reference`: the lane-off JavaScript reading (`src/js-reader.js`) over the
 *   same inputs, so a rule-V7 lane change that moves the reference's default
 *   reading still fails a test while the reference exists (OD-6).
 *
 * Each row is the SHA-256 of a canonical serialisation of the reading. A golden
 * is a change detector, not an oracle: correctness is the manifests' business
 * (`test/conformance.test.mjs`).
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { inspectBytes, stripBytes, validateMetadata } from '../src/index.js';
import * as js from '../src/js-reader.js';
import { selectSchema } from '../src/selection.js';
import { containerFor } from '../src/serializations.js';
import { validateRecord } from '../src/validate.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const SUITE = join(ROOT, 'conformance');
export const GOLDENS = Object.freeze({
  engine: join(ROOT, 'test', 'goldens', 'default-gate.json'),
  'js-reference': join(ROOT, 'test', 'goldens', 'default-gate-js-reference.json'),
});
export const EXAMPLES = Object.freeze(['minimal.fhr.json', 'minimal-predicted.fhp.json', 'minimal-reference.fhgff3.json']);

/** @param {unknown} value */
export function canonical(value) {
  if (value === null || value === undefined || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value ?? null);
  if (typeof value === 'number') return Object.is(value, -0) ? '0' : String(value);
  if (typeof value === 'bigint') return `${value}n`;
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const entries = Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(/** @type {Record<string, unknown>} */ (value)[key])}`);
  return `{${entries.join(',')}}`;
}

/** @param {unknown} value */
export function sha(value) {
  return createHash('sha256').update(canonical(value)).digest('hex');
}

/** Every vector of both manifests, with the directory its file lives in. */
export function vectors() {
  const shared = JSON.parse(readFileSync(join(SUITE, 'manifest.json'), 'utf8')).vectors.map((vector) => ({ ...vector, dir: SUITE }));
  const fhtDir = join(SUITE, 'fht-v0.7.0');
  const fht = JSON.parse(readFileSync(join(fhtDir, 'manifest.json'), 'utf8')).vectors.map((vector) => ({ ...vector, dir: fhtDir }));
  return [...shared, ...fht];
}

/**
 * @param {'engine'|'js-reference'} path
 * @returns {Promise<{aggregate: string, vectors: Array<{id: string, format: string, digest: string}>, examples: Array<{name: string, digest: string}>}>}
 */
export async function compute(path) {
  const rows = [];
  for (const vector of vectors()) {
    const container = containerFor(vector.format);
    if (container === null) {
      rows.push({ id: vector.id, format: vector.format, digest: sha({ notRun: vector.format }) });
      continue;
    }
    const raw = new Uint8Array(readFileSync(join(vector.dir, vector.file)));
    let digest;
    if (path === 'engine') {
      const reading = await inspectBytes(raw, { container });
      let strip;
      try {
        strip = createHash('sha256').update(await stripBytes(raw, { container })).digest('hex');
      } catch (error) {
        strip = `refused:${error.code ?? error.message}`;
      }
      digest = sha({
        outcome: reading.outcome,
        container: reading.container,
        metadata: reading.metadata,
        checksum: reading.checksum,
        selection: reading.selection,
        diagnostics: reading.diagnostics,
        strip,
      });
    } else {
      const reading = js.inspectBytes(raw, { container });
      let strip;
      try {
        strip = createHash('sha256').update(js.stripBytes(raw, { container })).digest('hex');
      } catch (error) {
        strip = `threw:${error instanceof Error ? error.message : String(error)}`;
      }
      digest = sha({
        valid: reading.valid,
        container: reading.container,
        metadata: reading.metadata,
        checksum: reading.checksum,
        schema: reading.schema,
        errors: reading.errors,
        warnings: reading.warnings,
        strip,
      });
    }
    rows.push({ id: vector.id, format: vector.format, digest });
  }
  const examples = [];
  for (const name of EXAMPLES) {
    const text = readFileSync(join(ROOT, 'examples', name), 'utf8');
    let result;
    if (path === 'engine') {
      const reading = await validateMetadata(text);
      result = { outcome: reading.outcome, selection: reading.selection, diagnostics: reading.diagnostics };
    } else {
      const record = JSON.parse(text);
      try {
        const validated = validateRecord(record, selectSchema(record));
        result = { valid: validated.valid, errors: validated.errors, warnings: validated.warnings, schema: validated.schema };
      } catch (error) {
        result = { threw: error instanceof Error ? `${error.name}:${error.message}` : String(error) };
      }
    }
    examples.push({ name, digest: sha(result) });
  }
  return { aggregate: sha({ vectors: rows, examples }), vectors: rows, examples };
}

export const DESCRIPTIONS = Object.freeze({
  engine:
    'Per-vector digest of the default reading path (no draft lane requested) of the public API, which runs in the engine (@fair-bioheaders/core, .github/engine-pin.json), over conformance/ and conformance/fht-v0.7.0/ at Specification v0.8.0 and the three examples. Computed by scripts/golden-default-off.mjs; test/default-gate.test.mjs refuses any difference. Regenerated for spec 001 (engine core), its own commit.',
  'js-reference':
    'Per-vector digest of the lane-off JavaScript reading (src/js-reader.js, no draft lane requested), the reference the engine differential compares against, over the same inputs. Computed by scripts/golden-default-off.mjs; test/default-gate.test.mjs refuses any difference, so a rule-V7 lane change cannot move the reference default reading. Captured for spec 001 (engine core), its own commit.',
});
