/**
 * The default gate: what this library does when no draft lane is requested.
 *
 * Rule V7 says the lane "is never the default", and that without the caller's
 * choice the outcome is unchanged. That is a claim about behaviour on bytes, so
 * it is tested as one: every vector of the vendored suite (Specification v0.8.0,
 * with the released-FHT sub-suite) and the three examples are read with no
 * `drafts` option, and each per-input digest is compared with a golden:
 *
 * - `test/goldens/default-gate.json`: the public API, which runs in the engine;
 * - `test/goldens/default-gate-js-reference.json`: the lane-off JavaScript
 *   reference that the engine differential compares against.
 *
 * Both goldens were captured for spec 001 in their own commit. A golden is a
 * change detector, not an oracle; correctness belongs to the manifests
 * (`conformance.test.mjs`). Regenerating one is a change to default behaviour and
 * needs its own reviewed reason (AGENTS.md).
 */

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { inspectBytes } from '../src/index.js';
import { GOLDENS, compute, vectors } from '../testutil/default-gate.mjs';

for (const path of /** @type {Array<'engine'|'js-reference'>} */ (['engine', 'js-reference'])) {
  describe(`default gate, ${path} path (rule V7: no lane requested)`, () => {
    const golden = existsSync(GOLDENS[path]) ? JSON.parse(readFileSync(GOLDENS[path], 'utf8')) : null;

    it('has a golden that states what it captures', () => {
      assert.ok(golden !== null, `${GOLDENS[path]} is missing; capture it with scripts/golden-default-off.mjs write, in its own commit`);
      assert.equal(golden.goldenVersion, 2);
      assert.equal(golden.path, path);
      assert.ok(golden.description.includes('no draft lane requested'));
    });

    it('covers every vector of the vendored suite', () => {
      assert.equal(golden.vectors.length, vectors().length, 'one row per vector of both manifests');
      assert.equal(golden.counts.vectors, vectors().length);
    });

    it('reads every vector and example exactly as captured', async () => {
      const now = await compute(path);
      const byId = new Map(golden.vectors.map((row) => [row.id, row.digest]));
      const differences = [];
      for (const row of now.vectors) {
        if (!byId.has(row.id)) differences.push(`${row.id}: present now, named by no golden row`);
        else if (byId.get(row.id) !== row.digest) differences.push(`${row.id}: default reading changed (golden ${byId.get(row.id).slice(0, 12)}..., now ${row.digest.slice(0, 12)}...)`);
      }
      for (const row of golden.vectors) if (!now.vectors.some((entry) => entry.id === row.id)) differences.push(`${row.id}: named by the golden, produced by no run`);
      now.examples.forEach((row, index) => {
        if (golden.examples[index]?.name !== row.name || golden.examples[index].digest !== row.digest) differences.push(`${row.name}: default validation changed`);
      });
      assert.deepEqual(differences, [], 'with no drafts option, every input must read byte-for-byte as captured');
      assert.equal(now.aggregate, golden.aggregate);
    });
  });
}

describe('default gate: no draft in a default reading', () => {
  it('reads a draft citation without the lane as the engine does: no V7, no draft reading, no fhgm block', async () => {
    const citation = JSON.parse(readFileSync(new URL('../drafts/provenance.json', import.meta.url), 'utf8')).drafts.FHT.citation;
    const reading = await inspectBytes(new TextEncoder().encode(`;~schema: ${citation}\n;~checksum: AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=\n>x\nACGT\n`), { container: 'fasta' });
    assert.equal(reading.backend, 'engine', 'the lane must not be reachable without an explicit choice');
    assert.notEqual(reading.selection?.rule, 'V7');
    assert.equal(reading.selection?.draft, false);
    assert.equal(reading.fhgm, undefined, 'no FHGM verdict is computed with the lane shut');
    assert.equal(reading.valid, false, 'the record is read under V5 and rejected, which is exactly what V5 means');
  });
});
