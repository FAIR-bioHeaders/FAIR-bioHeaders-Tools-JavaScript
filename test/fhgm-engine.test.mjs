// SPDX-License-Identifier: MPL-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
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
