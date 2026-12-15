/**
 * The engine differential in `npm test` (spec 001, FR-005/FR-006, user story 3):
 * every input read through the engine and through the JavaScript reference, and
 * every difference declared in `test/engine-differences.json`. The guard itself
 * is shown able to fail: an undeclared difference, a stale declaration and a
 * misfiled one are each refused.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, describe, it } from 'node:test';

import { CONDITIONS, DIFFERENCES, judge, runDifferential, summarise } from '../scripts/engine-differential.mjs';

const declared = JSON.parse(readFileSync(DIFFERENCES, 'utf8'));
/** @type {Awaited<ReturnType<typeof runDifferential>>} */
let rows = [];

before(async () => {
  rows = await runDifferential();
});

describe('engine differential', () => {
  it('reads every input of every corpus both ways', () => {
    const corpora = summarise(rows);
    assert.equal(corpora.conformance.inputs, 254, 'the runnable shared vectors of v0.8.0');
    assert.equal(corpora['fht-v0.7.0'].inputs, 93);
    assert.equal(corpora['reader-policy-counterparts'].inputs, 78);
    assert.equal(corpora['reader-policy-file'].inputs, 32);
    assert.equal(corpora['reader-policy-metadata'].inputs, 32);
    assert.equal(corpora.examples.inputs, 3);
  });

  it('finds no difference that is not declared, misfiled or stale', () => {
    const verdict = judge(rows, declared);
    assert.deepEqual(verdict.problems, []);
    assert.ok(verdict.declaredHits > 0);
  });

  it('agrees on the verdict of every input outside the released-FHT class', () => {
    const fht = new Set(declared.classes.filter((entry) => entry.field === 'verdict').flatMap((entry) => entry.ids));
    const differing = rows.filter((row) => 'verdict' in row.differ && !fht.has(`${row.corpus}:${row.id}`));
    assert.deepEqual(differing.map((row) => `${row.corpus}:${row.id}`), []);
    assert.ok([...fht].every((id) => id.startsWith('fht-v0.7.0:')), 'only released FHT may differ in verdict');
  });

  it('keeps the allow-list to the reviewed classes, each with a condition and a reason', () => {
    assert.deepEqual(
      declared.classes.map((entry) => `${entry.field} ${entry.condition}`).sort(),
      [
        'checksum js-empty-on-rejection',
        'metadata js-empty-on-rejection',
        'parentLinks parent-type-read-from-parent',
        'selection js-empty-on-rejection',
        'selection js-v4-placeholder',
        'selection released-fht-not-in-reference',
        'strip od5-engine-refuses-without-g1',
        'strip od5-engine-strips-malformed-checksum-line',
        'verdict released-fht-not-in-reference',
      ],
    );
    for (const entry of declared.classes) assert.ok(entry.condition in CONDITIONS, entry.condition);
  });

  it('fails on an undeclared difference', () => {
    const row = rows.find((candidate) => candidate.corpus === 'conformance' && candidate.verdict.js === 'valid');
    const tampered = [...rows.filter((candidate) => candidate !== row), { ...row, differ: { ...row.differ, verdict: { js: 'valid', engine: 'invalid' } } }];
    const verdict = judge(tampered, declared);
    assert.equal(verdict.undeclared, 1);
    assert.match(verdict.problems.join('\n'), new RegExp(`undeclared difference: verdict conformance:${row.id}`));
  });

  it('fails on a declaration that no longer differs', () => {
    const extra = structuredClone(declared);
    const target = rows.find((row) => row.corpus === 'conformance' && Object.keys(row.differ).length === 0);
    extra.classes[0].ids.push(`conformance:${target.id}`);
    const verdict = judge(rows, extra);
    assert.equal(verdict.stale, 1);
    assert.match(verdict.problems.join('\n'), /stale declaration/);
  });

  it('fails on an id filed under a class whose condition it does not meet', () => {
    const moved = structuredClone(declared);
    const strips = moved.classes.find((entry) => entry.condition === 'od5-engine-strips-malformed-checksum-line');
    const g1 = moved.classes.find((entry) => entry.condition === 'od5-engine-refuses-without-g1');
    g1.ids.push(strips.ids.shift());
    const verdict = judge(rows, moved);
    assert.equal(verdict.misfiled, 1);
  });
});
