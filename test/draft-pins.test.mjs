/**
 * The two draft revisions, and the checks that keep them apart.
 *
 * A draft is read at a pinned commit, and its development suite is a separate
 * revision that moves independently. Collapsing the two is not a harmless
 * simplification: the FHT contract pin predates FHT-Specification#36/#38, so a suite
 * run at the contract revision scores the retired `T1`/`T2`/`T3` ids while any prose
 * that quotes the suite describes `C1`/`C2`/`C3`. These tests hold the pins to what
 * this repository says about them, and exercise the refusal paths without needing an
 * upstream checkout.
 */

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';

import {
  DRAFT_TYPES,
  RETIRED_SUITE_RULES,
  draftEntry,
  draftProvenance,
  suiteManifestProblems,
  vectorRules,
  verifySuiteManifest,
} from '../src/drafts.js';

const COMMIT = /^[0-9a-f]{40}$/;
const DIGEST = /^[0-9a-f]{64}$/;

describe('each draft pins a contract revision and a suite revision', () => {
  it('pins both, for every draft this build carries', () => {
    assert.ok(DRAFT_TYPES.length >= 2, 'the lane is expected to pin FHT and FHGM');
    for (const type of DRAFT_TYPES) {
      const entry = draftEntry(type);
      assert.match(entry.commit, COMMIT, `${type}: contract commit must be a full sha`);
      assert.match(entry.suiteCommit, COMMIT, `${type}: suite commit must be a full sha`);
      assert.match(entry.suiteManifestSha256, DIGEST, `${type}: suite manifest digest must be a sha256`);
      assert.ok(Number.isInteger(entry.suiteVectors) && entry.suiteVectors > 0, `${type}: suiteVectors must be a positive integer`);
      assert.ok(entry.suiteRules.length > 0, `${type}: suiteRules must not be empty`);
      assert.equal(
        draftProvenance.drafts[type].suiteManifest,
        entry.suiteManifest,
        `${type}: the suite manifest path in the registry and the entry disagree`,
      );
    }
  });

  it('keeps the FHT suite at the revision that carries the current rule ids', () => {
    const fht = draftEntry('FHT');
    // The contract pin predates the rename, so the pins must not be equal: equality
    // here would mean the suite is being read at the pre-rename revision again.
    assert.notEqual(fht.suiteCommit, fht.commit, 'FHT suite and contract pins must be distinct revisions');
    assert.deepEqual(fht.suiteRules, ['C1', 'C2', 'C3'], 'FHT suite rules are quoted by their current ids');
    assert.equal(fht.suiteVectors, 66, 'the pinned FHT suite holds 66 vectors');
    assert.equal(
      fht.suiteCommit,
      '24d3b033ab951ef79ee9f6d17419d8ba700f1b0a',
      'the FHT suite pin is the revision this branch verified over HTTPS and from an independent archive',
    );
  });

  it('states the retired ids rather than using them', () => {
    assert.deepEqual(RETIRED_SUITE_RULES.FHT, { T1: 'C1', T2: 'C2', T3: 'C3' });
    for (const type of DRAFT_TYPES) {
      const entry = draftEntry(type);
      const stale = entry.suiteRules.filter((rule) => Object.hasOwn(RETIRED_SUITE_RULES[type] ?? {}, rule));
      assert.deepEqual(stale, [], `${type}: suiteRules names retired ids ${stale}`);
    }
  });

  it('does not let a split pin change what the contract is', () => {
    // The FHT split is only digest-safe because fht.json is the same bytes at both
    // revisions. That is a property of the upstream history, recorded here so a
    // future re-pin that breaks it is a deliberate edit and not an accident.
    const fht = draftEntry('FHT');
    assert.equal(fht.sha256, '59ad9641adcb0e5591045c2d894c066d1adc9984cca84c5ff6502f8dad88487e');
    assert.equal(fht.bytes, 29430);
    assert.equal(
      draftProvenance.drafts.FHT.suiteManifestBytes,
      56250,
      'the pinned FHT suite manifest byte count is part of the record',
    );
  });
});

describe('verifySuiteManifest', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fh-suite-'));
  try {
    it('reports a missing manifest instead of assuming the pinned one', () => {
      const check = verifySuiteManifest(dir, 'FHT');
      assert.equal(check.actual, null);
      assert.equal(check.problems.length, 1);
      assert.match(check.problems[0], /is not present in .*the suite pin cannot be confirmed/);
    });

    it('reports a wrong manifest, and the retired ids in the same breath', () => {
      const entry = draftEntry('FHT');
      const path = join(dir, entry.suiteManifest);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(
        path,
        `${JSON.stringify({ rules: { T1: 'contract', R3: 'checksum' }, vectors: [{ id: 'x' }] })}\n`,
      );
      const check = verifySuiteManifest(dir, 'FHT');
      assert.equal(check.problems.length, 4, check.problems.join(' | '));
      assert.match(check.problems.join('\n'), /digests to [0-9a-f]{64}, not the pinned/);
      assert.match(check.problems.join('\n'), /declares 1 vectors, this build pins 66/);
      assert.match(check.problems.join('\n'), /does not define C1, C2, C3/);
      assert.match(check.problems.join('\n'), /retired ids T1 \(replaced by C1 in FHT-Specification#36\/#38\)/);
    });

    it('accepts the manifest it describes, on count, ids and labels', () => {
      const entry = draftEntry('FHT');
      const rules = {};
      for (const rule of ['R3', ...entry.suiteRules]) rules[rule] = `text for ${rule}`;
      const vectors = Array.from({ length: entry.suiteVectors }, (unused, index) => ({ id: `v${index}` }));
      const manifest = Buffer.from(`${JSON.stringify({ rules, vectors })}\n`, 'utf8');
      // The digest line belongs to the pin's real bytes, so it is supplied as already
      // matching: what is under test here is the count, the vocabulary and the labels.
      const result = suiteManifestProblems(entry, manifest, { digest: entry.suiteManifestSha256 });
      assert.deepEqual(result.problems, [], result.problems.join(' | '));
      assert.equal(result.vectors, entry.suiteVectors);
      assert.ok(result.rules.includes('C1') && result.rules.includes('C3'));
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('vectorRules', () => {
  it('reads both spellings a manifest may use, without duplicates', () => {
    assert.deepEqual(vectorRules({ rules: ['C1', 'R3', 'C1'] }).sort(), ['C1', 'R3']);
    assert.deepEqual(vectorRules({ rule: 'K2' }), ['K2']);
    assert.deepEqual(vectorRules({ rule: 'K2', rules: ['K2', 'B1'] }).sort(), ['B1', 'K2']);
    assert.deepEqual(vectorRules({}), []);
  });
});
