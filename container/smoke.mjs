/**
 * Container smoke tests: exercise the installed `fair-bioheaders` package
 * outside the source checkout. These tests are copied into a clean directory in
 * the image and run with `node --test` against the installed package, not the
 * repository source.
 */

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  inspectBytes,
  stripBytes,
  computeChecksum,
  CURRENT_RELEASE,
  schemaEntry,
  draftProvenance,
  loadSchema,
} from 'fair-bioheaders';

const require = createRequire(import.meta.url);

function installedPackageRoot() {
  const pkgJson = require.resolve('fair-bioheaders/package.json');
  return dirname(pkgJson);
}

function bytes(text) {
  return new TextEncoder().encode(text);
}

function buildFhrFixture() {
  const ending = '\n';
  const header = [
    'schema: https://w3id.org/fair-bioheaders/fhr/v0.6.0',
    "schemaVersion: '2.1'",
    'genome: Fixture genome (not a real assembly)',
    'taxon:',
    '  name: Homo sapiens',
    "version: '1.0.0'",
    'metadataAuthor:',
    '- name: Fixture author (not a real person)',
    'assemblyAuthor:',
    '- name: Fixture author (not a real person)',
    "dateCreated: '2026-11-14'",
    'masking: not-masked',
  ];
  const data = '>Contig1 fixture\nACGTACGTAC\nGGTTAACCAT\n';
  const placeholder = 'A'.repeat(43) + '=';
  const body = header.map((line) => `;~${line}`).join(ending)
    + ending + `;~checksum: ${placeholder}` + ending + data;
  const draft = bytes(body);
  const { computed } = computeChecksum(draft, 'fasta');
  return bytes(body.replace(placeholder, computed));
}

test('installed package inspects valid bytes and reports checksum/release', () => {
  const reading = inspectBytes(buildFhrFixture(), { container: 'fasta' });
  assert.equal(reading.valid, true, JSON.stringify(reading.errors));
  assert.equal(reading.checksum.matches, true);
  assert.equal(reading.schema.type, 'FHR');
  assert.equal(reading.schema.release, CURRENT_RELEASE);
  assert.equal(reading.schema.rule, 'V3');
  assert.equal(reading.metadata.genome, 'Fixture genome (not a real assembly)');
});

test('installed package strip preserves exact payload bytes', () => {
  const fixture = buildFhrFixture();
  const stripped = stripBytes(fixture, { container: 'fasta' });
  const expected = bytes('>Contig1 fixture\nACGTACGTAC\nGGTTAACCAT\n');
  assert.deepEqual(stripped, expected);
});

test('invalid bytes produce structured errors without throwing', () => {
  const fixture = buildFhrFixture();
  const tampered = new Uint8Array(fixture);
  tampered[tampered.length - 3] ^= 0x01;
  const reading = inspectBytes(tampered, { container: 'fasta' });
  assert.equal(reading.valid, false);
  assert.equal(Array.isArray(reading.errors), true);
  assert.ok(reading.errors.length > 0);
  assert.ok(reading.errors.some((e) => /checksum mismatch/i.test(String(e))), JSON.stringify(reading.errors));
  assert.equal(reading.checksum.matches, false);
  assert.equal(typeof reading.checksum.stated, 'string');
  assert.equal(typeof reading.checksum.computed, 'string');
});

test('bundle provenance and required resource files are present', () => {
  const root = installedPackageRoot();
  for (const rel of ['LICENSE', 'package.json', 'schemas/provenance.json', 'drafts/provenance.json', 'conformance/provenance.json']) {
    assert.ok(existsSync(join(root, rel)), `missing required file: ${rel}`);
  }

  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.name, 'fair-bioheaders');
  assert.equal(pkg.license, 'MPL-2.0');

  const schemasProv = JSON.parse(readFileSync(join(root, 'schemas/provenance.json'), 'utf8'));
  assert.equal(typeof schemasProv, 'object');
  assert.equal(typeof schemasProv.current, 'string');
  assert.equal(typeof schemasProv.releases, 'object');
  assert.ok(schemasProv.releases[schemasProv.current], 'schemas provenance should include the current release');
  assert.ok(schemasProv.releases[schemasProv.current].FHR, 'current release should include FHR');
  assert.ok(schemasProv.releases[schemasProv.current].FHP, 'current release should include FHP');
  assert.ok(schemasProv.releases[schemasProv.current].FHGFF3, 'current release should include FHGFF3');

  const draftsProv = draftProvenance;
  assert.equal(typeof draftsProv, 'object');
  assert.ok(draftsProv.drafts && typeof draftsProv.drafts === 'object', 'drafts provenance should include drafts');
  assert.ok(Object.keys(draftsProv.drafts).length >= 2, 'drafts provenance should list pinned drafts');

  const conformanceProv = JSON.parse(readFileSync(join(root, 'conformance/provenance.json'), 'utf8'));
  assert.equal(typeof conformanceProv, 'object');
  assert.equal(typeof conformanceProv.manifestSha256, 'string');
  assert.ok(conformanceProv.formats && typeof conformanceProv.formats === 'object', 'conformance provenance should include formats');
  assert.ok(Number(conformanceProv.vectors) > 0, 'conformance provenance should include vector count');

  const fhrCurrent = schemaEntry('FHR', CURRENT_RELEASE);
  assert.equal(fhrCurrent.schemaVersion, '2.1');
  const loaded = loadSchema('FHR', CURRENT_RELEASE);
  assert.ok(loaded && typeof loaded.schema === 'object', 'loadSchema should return schema object');
  assert.equal(loaded.schema.$schema, 'https://json-schema.org/draft/2020-12/schema');
});
