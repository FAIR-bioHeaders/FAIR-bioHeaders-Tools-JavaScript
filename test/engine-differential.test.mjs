/**
 * The engine differential in `npm test` (spec 001, FR-005/FR-006, user story 3):
 * every input read through the engine and through the JavaScript reference, and
 * every difference declared in `test/engine-differences.json`. The guard itself
 * is shown able to fail: an undeclared difference, a stale declaration and a
 * misfiled one are each refused.
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { before, describe, it } from 'node:test';

import { CONDITIONS, DIFFERENCES, PARENT_TYPE_CASE, expectedSelection, judge, oracle, runDifferential, summarise } from '../scripts/engine-differential.mjs';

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
        'verdict released-fht-c3-needs-parent-files',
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

  /**
   * Replace the engine's value of `field` on the first row declared under
   * `condition`, and judge again.
   *
   * @param {string} condition @param {string} field @param {(value: any, row: any) => any} change
   */
  const tamperEngine = (condition, field, change) => {
    const ids = new Set(declared.classes.filter((entry) => entry.condition === condition && entry.field === field).flatMap((entry) => entry.ids));
    const target = rows.find((row) => ids.has(`${row.corpus}:${row.id}`));
    assert.ok(target !== undefined, `${condition} ${field} has a row`);
    const copy = structuredClone(target);
    copy.differ[field].engine = change(copy.differ[field].engine, copy);
    return judge(rows.map((row) => (row === target ? copy : row)), declared);
  };

  it('refuses a wrong engine strip under the OD-5 class', () => {
    const verdict = tamperEngine('od5-engine-strips-malformed-checksum-line', 'strip', () => ({ stripped: '0'.repeat(64) }));
    assert.equal(verdict.misfiled, 1);
  });

  it('refuses a wrong engine checksum, metadata or selection on inputs both reject', () => {
    assert.equal(tamperEngine('js-empty-on-rejection', 'checksum', (value) => ({ ...value, computed: 'A'.repeat(43) + '=' })).misfiled, 1);
    assert.equal(tamperEngine('js-empty-on-rejection', 'checksum', (value) => ({ ...value, stated: 'not-on-the-line' })).misfiled, 1);
    assert.equal(tamperEngine('js-empty-on-rejection', 'metadata', (value) => ({ ...value, 'x-injected': 1 })).misfiled, 1);
    assert.equal(tamperEngine('js-empty-on-rejection', 'selection', (value) => ({ ...value, release: 'v0.1.0' })).misfiled, 1);
  });

  it('refuses a released-FHT verdict that is not the manifest verdict', () => {
    const verdict = tamperEngine('released-fht-not-in-reference', 'verdict', (value, row) => {
      row.expected = value === 'valid' ? 'invalid' : 'valid';
      return value;
    });
    assert.equal(verdict.misfiled, 1);
  });

  it('holds the C3 class to its one claim', () => {
    const condition = CONDITIONS['parent-type-read-from-parent'];
    const row = { kind: 'parent-links', corpus: PARENT_TYPE_CASE.corpus, id: PARENT_TYPE_CASE.id, expected: ['checked-pass', 'checked-fail'], verdict: { js: ['checked-pass', 'checked-fail'], engine: ['checked-pass', 'not-checked'] } };
    assert.equal(condition(row), true);
    assert.equal(condition({ ...row, id: 'another-vector' }), false, 'another vector');
    assert.equal(condition({ ...row, verdict: { js: row.verdict.js, engine: ['checked-pass', 'checked-pass'] } }), false, 'another engine verdict');
    assert.equal(condition({ ...row, verdict: { js: row.verdict.js, engine: ['not-checked', 'not-checked'] } }), false, 'two claims differ');
    assert.equal(condition({ ...row, expected: ['checked-pass', 'checked-pass'] }), false, 'JavaScript is not the manifest');
  });

  it('computes its expectations independently of both readers', () => {
    const bytes = new TextEncoder().encode(';~schema: https://w3id.org/fair-bioheaders/fht/v0.7.0\n;~checksum: abc\n; note\n>s\nACGT\n');
    const expected = oracle(bytes, 'fasta');
    assert.equal(expected.checksumLines, 1);
    assert.equal(expected.strip, createHash('sha256').update('; note\n>s\nACGT\n').digest('hex'));
    assert.equal(expected.computed, createHash('sha512-256').update(';~schema: https://w3id.org/fair-bioheaders/fht/v0.7.0\n; note\n>s\nACGT\n').digest('base64'));
    assert.deepEqual(expected.selection, { type: 'FHT', release: 'v0.7.0', rule: 'V3' });
  });

  it('derives the expected selection from the citation and the registry alone', () => {
    assert.deepEqual(expectedSelection({ schema: 'https://w3id.org/fair-bioheaders/fhp/v0.8.0' }), { selection: { type: 'FHP', release: 'v0.8.0', rule: 'V3' }, selectionReason: null });
    assert.deepEqual(expectedSelection({ schema: 'https://w3id.org/fair-bioheaders/fht/v0.6.0' }), { selection: null, selectionReason: null }, 'v0.6.0 lists no FHT: unsupported');
    assert.deepEqual(expectedSelection({ schema: 'https://w3id.org/fair-bioheaders/fhr/v9.9.9' }), { selection: null, selectionReason: null });
    for (const schema of ['https://raw.githubusercontent.com/FAIR-bioHeaders/FHT-Specification/main/fht.json', 'https://example.org/x']) {
      const derived = expectedSelection({ schema });
      assert.equal(derived.selection, 'none', schema);
      assert.match(derived.selectionReason, /not derived independently/);
    }
    assert.equal(expectedSelection({}).selection, 'none');
  });

  it('holds an underivable selection to the manifest, not to the reference', () => {
    const condition = CONDITIONS['js-empty-on-rejection'];
    const row = { verdict: { js: 'invalid', engine: 'invalid' }, expected: 'invalid', oracle: { selection: 'none', selectionReason: 'not a w3id release URL' } };
    const values = { js: null, engine: { type: 'FHR', release: 'v0.8.0', rule: 'V5' } };
    assert.equal(condition(row, values, 'selection'), true);
    assert.equal(condition({ ...row, expected: 'valid' }, values, 'selection'), false, 'the manifest says valid');
    assert.equal(condition({ ...row, oracle: { selection: 'none', selectionReason: null } }, values, 'selection'), false, 'no stated reason');
    const derived = { ...row, oracle: { selection: { type: 'FHP', release: 'v0.8.0', rule: 'V3' }, selectionReason: null } };
    assert.equal(condition(derived, values, 'selection'), false, 'a derivable selection must match');
    assert.equal(condition(derived, { js: null, engine: { type: 'FHP', release: 'v0.8.0', rule: 'V3' } }, 'selection'), true);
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
