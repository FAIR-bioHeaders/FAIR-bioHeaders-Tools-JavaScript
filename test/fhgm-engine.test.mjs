// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { withEngine } from '../src/engine.js';
import { checkFhgmBytes } from '../src/fhgm-engine.js';
import { buildFhgff3File, fhgmHeader } from '../testutil/fixtures.mjs';

const { bytes } = buildFhgff3File(fhgmHeader(), { rows: [] });

test('T029 refuses the currently pinned engine without B1 evidence', async () => {
  await assert.rejects(withEngine((engine) => checkFhgmBytes(engine, bytes)), /lacks FHGM B1/);
});

test('T029 refuses unsupported K4 sources and unverified history before calling Wasm', () => {
  const engine = { fhgmCheckModels: () => assert.fail('unexpected Wasm call') };
  for (const options of [{ features: [] }, { features: { rows: [] } }, { geneIds: [] }]) {
    assert.throws(() => checkFhgmBytes(engine, bytes, options), /Unsupported FHGM/);
  }
  assert.throws(() => checkFhgmBytes(engine, bytes, { predecessors: [{ header: {} }] }), /exact FHGM/);
});

test('T029 forwards exact carrier and history bytes and maps the evidence independently', () => {
  const previous = Uint8Array.of(0x41, 0, 0xff);
  const second = Uint8Array.of(0x42, 0, 0x80);
  let calls = 0;
  let response;
  const engine = {
    fhgmCheckModels(data, history, options) {
      calls++;
      assert.deepEqual([...data], [...bytes]);
      assert.deepEqual(history.map((p) => [...p]), [[...previous], [...second]]);
      assert.deepEqual(options, { enabled: true, contract: 'draft' });
      return response;
    },
  };
  const check = () => checkFhgmBytes(engine, gzipSync(bytes), { predecessors: [gzipSync(previous), second] });
  for (const [model, pointers, k6, status, valid, mapped] of [
    ['pass', [], 'pass', 'checked', true, 'none'],
    ['pass', [{ verdict: 'resolved' }], 'pass', 'checked', true, 'resolvable'],
    ['reject', [{ verdict: 'unresolvable' }], 'reject', 'checked', false, 'reject'],
    ['not-run', [], 'not-run', 'not-checked', false, 'skipped'],
  ]) {
    const rules = { B1: { status: 'pass' }, K6: { status: k6 } };
    const report = { model, rules, pointers };
    response = { status: 'report', report };
    assert.deepEqual(check(), { status, valid, report, rules: { B1: 'pass', K6: mapped } });
    assert.equal(rules.K6.status, k6);
  }
  response = { status: 'error', reason: 'range' };
  assert.equal(check(), response);
  assert.equal(calls, 5);
});
