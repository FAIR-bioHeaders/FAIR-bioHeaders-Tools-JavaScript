// SPDX-License-Identifier: MPL-2.0
// Compare a candidate Wasm build without changing the installed production pin.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { checkFhgmBytes } from '../../src/fhgm-engine.js';
import { inspectBytes } from '../../src/js-reader.js';

const [suite, crate, moduleFile] = process.argv.slice(2);
assert(moduleFile, 'usage: node scripts/capability/fhgm-report.mjs FHGM_CHECKOUT WASM_CRATE MODULE');
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const directory = resolve(suite, 'development/conformance');
const manifest = readFileSync(resolve(directory, 'manifest.json'));
assert.equal(digest(manifest), '9827a8749264228578c60b89fb6189ac9a7643edfac8431a6be615eac8cf0cd4');
const { vectors } = JSON.parse(manifest);
assert.equal(vectors.length, 92);
assert.equal(new Set(vectors.map((v) => v.id)).size, 92);
const files = new Map();
for (const v of vectors) {
  const data = readFileSync(resolve(directory, v.file));
  assert.equal(digest(data), v.bytes.sha256, v.id);
  files.set(v.file, data);
}

const { FhCore } = await import(pathToFileURL(resolve(crate, 'js/index.js')).href);
const bytes = readFileSync(moduleFile);
const engine = FhCore.fromModule(new WebAssembly.Module(bytes)).engine();
const differences = new Map([
  // The reference classifies raw main as an overlay failure.
  ['carrier-cites-raw-main', { jsStatus: 'checked', B1: ['pass', 'reject'], K1: ['reject', 'not-run'] }],
  // JS folds predecessor evidence into the carrier and attempts a pointer.
  ['pointer-into-ambiguous-history', { K3: ['reject', 'pass'], K6: ['reject', 'not-run'] }],
  // No usable identity exists to check for uniqueness.
  ['record-model-id-absent', { K3: ['pass', 'not-run'] }],
  ['two-records-model-id-absent', { K3: ['pass', 'not-run'] }],
  // The complete carrier establishes an empty inventory.
  ['feature-inventory-complete-empty', { jsValid: true, K4: ['not-checked', 'reject'] }],
  // D3 reserves ambiguity for duplicate snapshot identities.
  ['gap-skip-with-recorded-successor-supplied', { pointerVerdict: ['ambiguous', 'unresolvable'] }],
]);

// JS labels an empty claim list even when a prerequisite failed. Only
// these pinned vectors may differ, and both sides must still match.
for (const id of [
  'ambiguous-model-id-in-snapshot',
  'carrier-cites-raw-main',
  'dmel-duplicate-model-id',
  'dmel-empty-model-array',
  'dmel-numeric-model-version',
  'dmel-reference-contradicts-file',
  'dmel-reference-not-comparable',
  'dmel-target-absent',
  'dmel-target-transcript-row',
  'duplicate-model-id-reported-before-record-checks',
  'empty-model-array',
  'feature-id-names-percent-encoding',
  'feature-inventory-complete-empty',
  'feature-inventory-no-identifiers',
  'feature-target-absent',
  'feature-target-bare-parent',
  'feature-target-duplicate-rows',
  'feature-target-empty-parent',
  'feature-target-gene-with-parent',
  'feature-target-other-so-type',
  'feature-target-root-transcript-row',
  'feature-target-transcript-row',
  'model-ids-equal-under-nfc',
  'record-evidence-uri-javascript-scheme',
  'record-evidence-uri-not-a-uri',
  'record-evidence-uri-user-info-without-host',
  'record-methods-protocol-ftp-user-info-without-host',
  'record-model-id-absent',
  'record-model-id-byte-order-mark',
  'record-model-id-invisible-plus',
  'record-model-id-leading-line-separator',
  'record-model-id-leading-ogham-space',
  'record-model-id-leading-paragraph-separator',
  'record-model-id-left-to-right-embedding',
  'record-model-id-right-to-left-mark',
  'record-model-id-right-to-left-override',
  'record-model-id-trailing-en-quad',
  'record-model-id-trailing-hair-space',
  'record-model-id-trailing-ideographic-space',
  'record-model-id-trailing-medium-mathematical-space',
  'record-model-id-trailing-narrow-nbsp',
  'record-model-id-trailing-nbsp',
  'record-model-id-trailing-space',
  'record-model-id-word-joiner',
  'record-model-id-zero-width-space',
  'record-numeric-model-version',
  'record-reference-contradicts-file',
  'record-software-uri-empty-user-info-and-host',
  'record-unknown-key',
  'record-without-reference',
  'reference-forms-not-comparable',
  'two-records-model-id-absent',
]) {
  const entry = differences.get(id) ?? {};
  assert(!entry.K6, id);
  differences.set(id, { ...entry, K6: ['none', 'not-run'] });
}

function compare(v) {
  const data = files.get(v.file);
  const history = (v.context?.predecessors ?? []).map((file) => {
    const input = readFileSync(resolve(directory, file));
    assert.deepEqual(input, files.get(file), file);
    return input;
  });
  const predecessors = history.map((input) => ({ header: inspectBytes(input, { container: 'gff3' }).metadata }));
  const js = inspectBytes(data, { container: 'gff3', drafts: ['FHGM'], fhgm: { predecessors } }).fhgm;
  const result = checkFhgmBytes(engine, data, { predecessors: history });
  assert.equal(result.status, v.evidenceExpectation.model === 'not-run' ? 'not-checked' : 'checked');
  assert.equal(result.valid, v.evidenceExpectation.model === 'pass');
  const compressed = checkFhgmBytes(engine, gzipSync(data), { predecessors: history.map((p) => gzipSync(p)) });
  assert.deepEqual(compressed.report, result.report);
  const report = result.report;
  // Compare evidence only. The two contracts retain separate provenance.
  const native = engine.fhgmCheckModels(data, history, { enabled: true, contract: 'native' });
  assert.equal(native.status, 'report');
  for (const field of ['model', 'checksum', 'rule', 'reason', 'rules', 'pointers', 'snapshots']) {
    assert.deepEqual(native.report[field], report[field], field);
  }
  const prior = v.evidenceExpectation.blockingSubject === 'predecessor';
  assert.equal(report.model, v.evidenceExpectation.model);
  assert.equal(report.rule, v.rule ?? null);
  assert.equal(report.checksum, v.layers.checksum);
  assert.equal(report.rules.B1.status, v.rule === 'B1' ? 'reject' : 'pass');
  const {
    jsStatus = v.rule === 'B1' ? 'not-checked' : 'checked',
    jsValid = v.layers.model === 'pass',
    pointerVerdict,
    ...overrides
  } = differences.get(v.id) ?? {};
  assert.equal(js.status, jsStatus);
  assert.equal(js.valid, jsValid);
  assert.equal(report.snapshots.length, history.length);
  if (v.rule) {
    const subject = prior ? report.snapshots[0] : report;
    assert.equal(subject.rules[v.rule].status, 'reject');
    assert.equal(subject.rules[v.rule].reason, report.reason);
    assert(report.reason.includes(v.reason), report.reason);
  } else {
    assert.equal(report.reason, null);
  }

  const keys = ['B1', 'K1', 'K2', 'K3', 'K4', 'K5', 'K6'];
  assert.deepEqual(Object.keys(report.rules).sort(), keys);
  for (const key of keys) {
    const rule = report.rules[key];
    assert(rule.reason.length > 0);
    const reference = js.rules[key];
    if (overrides[key]) {
      assert.deepEqual([reference, rule.status], overrides[key], key);
    } else if (key === 'K6' && ['none', 'resolvable'].includes(reference)) {
      assert.equal(result.rules.K6, reference);
      assert.equal(rule.status, 'pass');
      assert.equal(rule.reason, reference === 'none' ? 'no predecessor claims' : 'all predecessor claims resolved');
    } else {
      assert.equal(rule.status, reference === 'skipped' ? 'not-run' : reference, key);
    }
  }
  const pointers = js.records.filter((r) => r.predecessor).map((r) => ({
    modelId: r.modelId, verdict: r.predecessor.verdict,
    detail: r.predecessor.detail.replaceAll('"', "'"),
  }));
  if (prior) {
    assert.deepEqual(pointers.map((p) => p.verdict), ['unresolvable']);
    assert.equal(report.model, 'not-run');
    assert.equal(report.rules.K6.status, 'not-run');
    assert.equal(report.snapshots[0].rules.K3.status, 'reject');
  }
  if (pointerVerdict) {
    assert.deepEqual(pointers.map((p) => p.verdict), [pointerVerdict[0]]);
    pointers[0].verdict = pointerVerdict[1];
  }
  assert.deepEqual(report.pointers, prior ? [] : pointers);
  differences.delete(v.id);
  return report.model;
}

const failures = [];
const observed = { pass: 0, reject: 0, 'not-run': 0 };
for (const v of vectors) {
  try {
    observed[compare(v)]++;
  } catch (error) {
    failures.push(v.id + ': ' + error.message.slice(0, 180));
  }
}
const sample = files.values().next().value;
assert.throws(() => checkFhgmBytes(engine, sample, { features: [] }), /Unsupported/);
assert.throws(() => checkFhgmBytes(engine, sample, { geneIds: [] }), /Unsupported/);
assert.throws(() => checkFhgmBytes(engine, sample, { predecessors: [{ header: {} }] }), /exact FHGM/);
assert.throws(() => checkFhgmBytes(engine, gzipSync(sample).subarray(0, -1)), /invalid gzip/);
engine.free();
assert.deepEqual(failures, []);
assert.equal(differences.size, 0);
assert.deepEqual(observed, { pass: 24, reject: 63, 'not-run': 5 });
console.log('92/92 FHGM reports matched with declared differences.', observed);
console.log('Manifest SHA-256', digest(manifest));
console.log('Wasm SHA-256', digest(bytes));
