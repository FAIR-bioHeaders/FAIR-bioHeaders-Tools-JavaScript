/**
 * The public, engine-backed API (spec 001, user stories 1, 2 and 5; FR-003,
 * FR-004, FR-010, FR-011, FR-014): async readers over bytes, streams and files,
 * strip in memory and to a file with no partial output, metadata validation, the
 * R13 precision warning, the `limit` outcome, and the explicit V7 lane.
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, ftruncateSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { after, describe, it } from 'node:test';

import {
  EngineError,
  HeaderError,
  StripRejected,
  inspectBytes,
  inspectFile,
  inspectStream,
  stripBytes,
  stripFile,
  stripFileTo,
  validateMetadata,
} from '../src/index.js';
import { MINIMAL_FHR_LINES, buildRawFasta } from '../testutil/fixtures.mjs';

const scratch = mkdtempSync(join(tmpdir(), 'fbh-engine-reader-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

const valid = buildRawFasta([...MINIMAL_FHR_LINES]);
const payload = new TextEncoder().encode('>seq1 synthetic fixture\nACGTACGTAC\n');
/** @param {string} name @param {Uint8Array} bytes */
function file(name, bytes) {
  const path = join(scratch, name);
  writeFileSync(path, bytes);
  return path;
}
/** @param {Uint8Array} bytes @param {number} size */
function* chunks(bytes, size) {
  for (let at = 0; at < bytes.length; at += size) yield bytes.subarray(at, at + size);
}
/** @param {{json: string|null}} reading */
const withoutProvenance = (reading) => {
  const parsed = JSON.parse(reading.json);
  delete parsed.provenance;
  return parsed;
};

describe('reading through the engine', () => {
  it('reads a valid file into a Reading with the engine identity', async () => {
    const reading = await inspectBytes(valid, { container: 'fasta' });
    assert.equal(reading.backend, 'engine');
    assert.equal(reading.outcome, 'valid');
    assert.equal(reading.valid, true);
    assert.deepEqual(reading.errors, []);
    assert.equal(reading.checksum.matches, true);
    assert.equal(reading.checksum.coveredBytes, valid.length - reading.checksum.stated.length - ';~checksum: \n'.length);
    assert.deepEqual({ type: reading.selection.type, release: reading.selection.release, rule: reading.selection.rule }, { type: 'FHR', release: 'v0.6.0', rule: 'V3' });
    assert.equal(reading.engine.engineVersion, '0.9.0');
    assert.equal(typeof reading.json, 'string');
  });

  it('reports a tampered file without rejecting the promise, with structured diagnostics', async () => {
    const tampered = new Uint8Array(valid);
    tampered[tampered.length - 3] ^= 1;
    const reading = await inspectBytes(tampered, { container: 'fasta' });
    assert.equal(reading.outcome, 'invalid');
    assert.equal(reading.checksum.matches, false);
    const mismatch = reading.diagnostics.find((d) => d.layer === 'checksum' && d.severity === 'error');
    assert.ok(mismatch !== undefined, JSON.stringify(reading.diagnostics));
    assert.ok(reading.errors.includes(`${mismatch.code}: ${mismatch.message}`));
  });

  it('reads the same report from bytes, a 1-byte stream, a gzip file and a plain file', async () => {
    const whole = await inspectBytes(valid, { container: 'fasta' });
    const streamed = await inspectStream(chunks(valid, 1), { container: 'fasta' });
    const plain = await inspectFile(file('plain.fasta', valid));
    const gz = await inspectFile(file('plain.fasta.gz', gzipSync(valid)));
    assert.deepEqual(withoutProvenance(streamed), withoutProvenance(whole));
    assert.deepEqual(withoutProvenance(plain), withoutProvenance(whole));
    assert.equal(gz.outcome, 'valid');
    assert.equal(gz.checksum.computed, whole.checksum.computed, 'gzip is decoded by the engine');
  });

  it('requires an explicit container and refuses an unknown one, before the engine is entered', async () => {
    await assert.rejects(inspectBytes(valid), (error) => error instanceof HeaderError && /needs \{container/.test(error.message));
    await assert.rejects(inspectBytes(valid, { container: 'auto' }), (error) => error instanceof HeaderError && /container must be one of/.test(error.message));
    await assert.rejects(inspectFile(join(scratch, 'no-extension')), (error) => error instanceof HeaderError);
  });

  it('warns when a metadata integer is beyond 2^53, from the exact result text (FR-011)', async () => {
    const lines = [...MINIMAL_FHR_LINES];
    lines.splice(lines.length - 1, 0, 'x-big: 9007199254740993', 'x-list:', '- 12345678901234567890');
    const reading = await inspectBytes(buildRawFasta(lines), { container: 'fasta' });
    assert.equal(reading.outcome, 'valid', reading.errors.join('; '));
    const precision = reading.diagnostics.filter((d) => d.code === 'PRECISION.integer');
    assert.deepEqual(precision.map((d) => [d.rule, d.jsonPointer]), [['R13', '/x-big'], ['R13', '/x-list/0']]);
    assert.match(reading.warnings.join('\n'), /x-big is the integer 9007199254740993/);
    assert.match(reading.json, /9007199254740993/, 'json keeps the exact digits');
  });

  it('reports a reader limit as the limit outcome', async () => {
    const lines = [...MINIMAL_FHR_LINES];
    for (let index = 0; index < 10_001; index += 1) lines.splice(1, 0, `# padding ${index}`);
    const reading = await inspectBytes(buildRawFasta(lines), { container: 'fasta' });
    assert.equal(reading.outcome, 'limit');
    assert.equal(reading.valid, false);
  });

  it('reads a file over 2 GiB by streaming it, with its checksum verified', async () => {
    const SIZE = 2 ** 31 + 2 ** 20;
    const lines = MINIMAL_FHR_LINES.map((line) => `;~${line}\n`);
    const withoutChecksum = Buffer.from(lines.filter((line) => !line.startsWith(';~checksum')).join(''));
    const hash = createHash('sha512-256').update(withoutChecksum);
    const zeros = Buffer.alloc(1 << 24);
    for (let left = SIZE - withoutChecksum.length; left > 0; left -= zeros.length) hash.update(left >= zeros.length ? zeros : zeros.subarray(0, left));
    const checksum = hash.digest('base64');
    const header = Buffer.from(lines.join('').replace(';~checksum: COMPUTE\n', `;~checksum: ${checksum}\n`));
    const path = join(scratch, 'big.fasta');
    const fd = openSync(path, 'w');
    try {
      writeSync(fd, header);
      ftruncateSync(fd, SIZE - withoutChecksum.length + header.length);
    } finally {
      closeSync(fd);
    }
    try {
      const reading = await inspectFile(path);
      assert.deepEqual(reading.errors, []);
      assert.equal(reading.checksum.computed, checksum);
    } finally {
      rmSync(path, { force: true });
    }
  });
});

describe('validating metadata through the engine', () => {
  it('validates JSON text, a plain object and YAML text', async () => {
    const record = JSON.parse(readFileSync(new URL('../examples/minimal.fhr.json', import.meta.url), 'utf8'));
    for (const reading of [await validateMetadata(JSON.stringify(record)), await validateMetadata(record)]) {
      assert.equal(reading.outcome, 'valid', reading.errors.join('; '));
      assert.equal(reading.container, 'metadata-json');
    }
    const yaml = MINIMAL_FHR_LINES.filter((line) => !line.startsWith('checksum')).join('\n');
    const fromYaml = await validateMetadata(yaml, { format: 'yaml' });
    assert.equal(fromYaml.container, 'metadata-yaml');
    assert.equal(fromYaml.selection.type, 'FHR');
    await assert.rejects(validateMetadata('{}', { format: 'toml' }), HeaderError);
  });
});

describe('stripping through the engine', () => {
  it('strips in memory, from a file and to a file, byte for byte', async () => {
    assert.deepEqual(new Uint8Array(await stripBytes(valid, { container: 'fasta' })), payload);
    assert.deepEqual(new Uint8Array(await stripFile(file('s.fasta', valid))), payload);
    const output = join(scratch, 'out.fasta');
    const { bytesWritten } = await stripFileTo(file('s2.fasta.gz', gzipSync(valid)), output, { container: 'fasta' });
    assert.equal(bytesWritten, payload.length);
    assert.deepEqual(new Uint8Array(readFileSync(output)), payload);
  });

  it('strips a header block whose checksum line is malformed (OD-5)', async () => {
    const lines = MINIMAL_FHR_LINES.filter((line) => !line.startsWith('checksum'));
    const stripped = await stripBytes(buildRawFasta(lines), { container: 'fasta' });
    assert.deepEqual(new Uint8Array(stripped), payload);
  });

  it('refuses a GFF3 without a G1 version line, as StripRejected, and leaves no output or partial file', async () => {
    const gff3 = new TextEncoder().encode('#~schema: https://w3id.org/fair-bioheaders/fhgff3/v0.6.0\n#~checksum: AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=\nchr1\t.\tgene\t1\t2\t.\t+\t.\tID=g1\n');
    await assert.rejects(stripBytes(gff3, { container: 'gff3' }), (error) => error instanceof StripRejected && error instanceof HeaderError && typeof error.code === 'string' && error.diagnostic !== null);
    const dir = mkdtempSync(join(scratch, 'atomic-'));
    const input = join(dir, 'in.gff3');
    writeFileSync(input, gff3);
    await assert.rejects(stripFileTo(input, join(dir, 'out.gff3')), StripRejected);
    assert.deepEqual(readdirSync(dir), ['in.gff3'], 'no output and no .partial file remain');
  });

  it('leaves no partial file when the engine refuses after releasing payload (a late header line)', async () => {
    const late = new Uint8Array([...valid, ...new TextEncoder().encode('A'.repeat(3 << 20)), ...new TextEncoder().encode('\n;~late: header\n')]);
    const dir = mkdtempSync(join(scratch, 'late-'));
    const input = join(dir, 'in.fasta');
    writeFileSync(input, late);
    await assert.rejects(stripFileTo(input, join(dir, 'out.fasta')), (error) => error instanceof StripRejected && error.writtenBytes > 0);
    assert.deepEqual(readdirSync(dir), ['in.fasta']);
    assert.ok(!existsSync(join(dir, 'out.fasta')));
  });
});

describe('the rule-V7 lane stays JavaScript and opt-in', () => {
  it('routes a call with an explicit drafts option to the JavaScript lane, labelled as such', async () => {
    const reading = await inspectBytes(valid, { container: 'fasta', drafts: ['FHT'] });
    assert.equal(reading.backend, 'javascript-v7-lane');
    assert.equal(reading.engine, null);
    assert.equal(reading.json, null);
    assert.equal(reading.outcome, 'valid');
  });

  it('keeps the engine for drafts: [] and refuses an unknown draft', async () => {
    assert.equal((await inspectBytes(valid, { container: 'fasta', drafts: [] })).backend, 'engine');
    await assert.rejects(inspectBytes(valid, { container: 'fasta', drafts: ['FHQ'] }), HeaderError);
  });
});

describe('caller errors', () => {
  it('reject the promise instead of producing a verdict', async () => {
    // The engine host refuses a value that is not bytes with a TypeError before the
    // module is entered; engine failures proper (EngineError) are covered by
    // test/engine-loader.test.mjs.
    await assert.rejects(inspectBytes(/** @type {any} */ ({}), { container: 'fasta' }), TypeError);
    await assert.rejects(inspectStream(/** @type {any} */ (42), { container: 'fasta' }), TypeError);
  });

  it('exports EngineError for engine failures', () => {
    assert.equal(typeof EngineError, 'function');
  });
});
