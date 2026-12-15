/**
 * The toolkit crosscheck's known gaps follow the vendored suite
 * (`conformance/toolkit-pin.json`), and are applied as strictly as the
 * Specification's `check_conformance.py --known-gaps`: only for the pinned
 * toolkit version, only where the toolkit is wrong and this library is right,
 * and a stale entry fails.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { judgeKnownGap, knownGapsFromPin } from '../scripts/capability/known-gaps.mjs';

const pin = JSON.parse(readFileSync(new URL('../conformance/toolkit-pin.json', import.meta.url), 'utf8'));
const manifest = JSON.parse(readFileSync(new URL('../conformance/manifest.json', import.meta.url), 'utf8'));
const ids = new Set(manifest.vectors.map((vector) => vector.id));
const GAP = 'fhp-fasta-pattern-trailing-newline-canonical-parent';

describe('known toolkit gaps from the vendored toolkit-pin.json', () => {
  it('lists the inherited FHP trailing-newline case under its v0.8.0 id, for the pinned release', () => {
    const { gaps, problems } = knownGapsFromPin(pin, pin.version, ids);
    assert.deepEqual(problems, []);
    assert.ok(GAP in gaps);
    assert.equal(manifest.vectors.find((vector) => vector.id === GAP)?.expected, 'invalid');
  });

  it('applies no gap to another toolkit version, and says so', () => {
    const { gaps, problems } = knownGapsFromPin(pin, '0.11.0', ids);
    assert.deepEqual(gaps, {});
    assert.equal(problems.length, 1);
    assert.match(problems[0], /no gap applied/);
  });

  it('refuses a gap that names no vector of the manifest', () => {
    const stale = { ...pin, knownGaps: { ...pin.knownGaps, 'fhp-fasta-pattern-trailing-newline': 'retired id' } };
    const { problems } = knownGapsFromPin(stale, pin.version, ids);
    assert.deepEqual(problems, ['toolkit-pin.json: known gap fhp-fasta-pattern-trailing-newline names no vector of the manifest']);
  });

  it('accepts a listed vector only when the toolkit is wrong and this library is right', () => {
    const vector = { id: GAP, expected: 'invalid' };
    assert.deepEqual(judgeKnownGap(vector, true, false), { observed: true });
    assert.match(judgeKnownGap(vector, false, false).problem, /now gets it right/);
    assert.match(judgeKnownGap(vector, true, true).problem, /this library is wrong too/);
  });
});
