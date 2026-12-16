#!/usr/bin/env node
/**
 * Engine differential: the engine path against the JavaScript reference.
 *
 * Since spec 001 the package reads every file through `@fair-bioheaders/core`.
 * Until the JavaScript rule path is retired (maintainer decision OD-6), this
 * script is the evidence that the results did not move: it reads every input
 * both ways and compares, per input,
 *
 * - the verdict (`valid` / `invalid` / `unsupported`; the engine's `limit` is
 *   reported as itself),
 * - the stated and the computed checksum,
 * - the parsed metadata (canonical JSON),
 * - the selection: header type, release and rule,
 * - the stripped bytes, or that both refused,
 * - and, for the engine alone, that a reading fed in 1-, 7- and 4096-byte chunks
 *   equals the in-memory one.
 *
 * Message text and the number of findings are not compared: the engine reports
 * every failing layer with its own wording, the JavaScript path stops at its
 * first framing error, and the reading now carries the engine's text.
 *
 * Inputs: `conformance/` (the 319 shared vectors of Specification v0.8.0 and the
 * 93 released-FHT vectors of `fht-v0.7.0/`), `reader-policy/counterparts/`,
 * `reader-policy/cases.json` (file and metadata operations) and `examples/`. With
 * `--fht <checkout>` (a checkout of FHT-Specification at the suite commit
 * `drafts/provenance.json` pins) it adds the C3 parent-link cases: the 10
 * parent-link vectors of that suite and the 10 of `fht-v0.7.0/`, parents read from
 * the suite, JavaScript `verifyParentLinks` against the engine's
 * `verifyParentLinks`, compared per claim.
 *
 * Every difference must be declared in `test/engine-differences.json` as a class
 * `{field, reason, ids}`; the run fails on an undeclared difference and on a
 * declared id that no longer differs, so the list can only shrink deliberately.
 *
 * A declared difference says the JavaScript reference is the side that is
 * incomplete. So that a wrong engine value cannot hide behind it, each class's
 * condition also holds the engine's value against an expectation computed here,
 * independently of both readers (`oracle()`): the stripped bytes as the input
 * minus its leading header block, the SHA-512/256 of every byte but the single
 * checksum line, the header block parsed by `js-yaml` directly, the selection
 * read off that parse's citation and the vendored registry, and the manifest's
 * expected verdict. Where the citation is not a w3id URL the oracle can resolve
 * against `schemas/provenance.json` on its own, it says so (`selection: 'none'`
 * with a reason) instead of borrowing the reference's selection, and the class
 * condition falls back to the engine agreeing with the manifest.
 *
 *     node scripts/engine-differential.mjs            # summary, exit 1 on any problem
 *     node scripts/engine-differential.mjs --json out.json
 *     node scripts/engine-differential.mjs --fht .upstream/FHT-Specification
 *
 * Native JavaScript; no network, no Python.
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { gunzipSync } from 'node:zlib';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { load, testing } from '../src/engine.js';
import * as js from '../src/js-reader.js';
import { verifyParentLinks } from '../src/parent-links.js';
import { selectSchema } from '../src/selection.js';
import { containerFor } from '../src/serializations.js';
import { validateRecord } from '../src/validate.js';
import { loadHeaderYaml } from '../src/yaml.js';
import { HeaderError } from '../src/errors.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DIFFERENCES = join(ROOT, 'test', 'engine-differences.json');
const yaml = createRequire(import.meta.url)('js-yaml');
const REGISTRY = JSON.parse(readFileSync(join(ROOT, 'schemas', 'provenance.json'), 'utf8'));

/** The C3 case declared as `parent-type-read-from-parent`: which claim differs, and how. */
export const PARENT_TYPE_CASE = Object.freeze({ corpus: 'parent-links-fht-v0.7.0', id: 'fht-v070-fasta-parent-mixed-verdicts', js: 'checked-fail', engine: 'not-checked' });

/**
 * What the engine should report for an input, computed without either reader:
 * plain bytes (gzip and BGZF members inflated by `node:zlib`), lines split after
 * LF, CRLF or a lone CR, and the leading header block (the prefixed lines before
 * the first record line: `>` in FASTA, a line not starting with `#` in GFA/GFF3).
 *
 * @param {Uint8Array} raw
 * @param {'fasta'|'gfa'|'gff3'} container
 */
export function oracle(raw, container) {
  let bytes;
  try {
    bytes = raw[0] === 0x1f && raw[1] === 0x8b ? new Uint8Array(gunzipSync(raw)) : raw;
  } catch {
    return null;
  }
  const lines = [];
  let start = 0;
  for (let at = 0; at < bytes.length; at += 1) {
    if (bytes[at] === 0x0a || (bytes[at] === 0x0d && bytes[at + 1] !== 0x0a)) {
      lines.push(bytes.subarray(start, at + 1));
      start = at + 1;
    }
  }
  if (start < bytes.length) lines.push(bytes.subarray(start));
  const text = (/** @type {Uint8Array} */ line) => Buffer.from(line).toString('latin1');
  const prefix = container === 'fasta' ? ';~' : '#~';
  const header = [];
  const kept = [];
  let inBlock = true;
  for (const line of lines) {
    const t = text(line);
    if (inBlock && (container === 'fasta' ? t.startsWith('>') : !t.startsWith('#'))) inBlock = false;
    (inBlock && t.startsWith(prefix) ? header : kept).push(line);
  }
  const checksumLines = header.filter((line) => /^[;#]~checksum\s*:/.test(text(line)));
  const only = checksumLines.length === 1 ? checksumLines[0] : null;
  const covered = Buffer.concat(lines.filter((line) => line !== only));
  let metadata;
  try {
    metadata = yaml.load(Buffer.concat(header.map((line) => line.subarray(2))).toString('utf8'), { schema: yaml.CORE_SCHEMA });
  } catch {
    metadata = undefined;
  }
  const { selection, selectionReason } = expectedSelection(metadata);
  return {
    strip: sha256(Buffer.concat(kept)),
    checksumLines: checksumLines.length,
    checksumLine: only === null ? null : text(only),
    computed: only === null ? null : createHash('sha512-256').update(covered).digest('base64'),
    metadata,
    selection,
    selectionReason,
  };
}

/**
 * The selection a record's citation implies, from the citation and the vendored
 * registry alone: a w3id URL of a type the release lists selects that contract
 * (V3); a w3id URL of a type the release does not list, or of a release the
 * registry does not have, selects nothing (V4, unsupported). Anything else (raw
 * GitHub URLs, the FHR 1 path, V5's "any other value") is not derived here, and
 * the answer is `'none'` with the reason, never the reference's own selection.
 *
 * @param {unknown} metadata
 * @returns {{selection: {type: string, release: string, rule: string}|null|'none', selectionReason: string|null}}
 */
export function expectedSelection(metadata) {
  const schema = metadata !== null && typeof metadata === 'object' ? /** @type {Record<string, unknown>} */ (metadata).schema : undefined;
  if (typeof schema !== 'string') return { selection: 'none', selectionReason: 'the header block has no schema string the oracle could read' };
  const cited = /^https:\/\/w3id\.org\/fair-bioheaders\/(fhr|fhp|fhgff3|fht)\/(v\d+\.\d+\.\d+)$/.exec(schema);
  if (cited === null) return { selection: 'none', selectionReason: `${schema} is not a w3id release URL; its selection (V1, V2, V5 or V6) is not derived independently` };
  const type = cited[1].toUpperCase();
  if (REGISTRY.releases[cited[2]]?.[type] === undefined) return { selection: null, selectionReason: null };
  return { selection: { type, release: cited[2], rule: 'V3' }, selectionReason: null };
}

/**
 * The engine's metadata against the oracle's parse. The one tolerated
 * difference: the engine reports the root checksum as the value it read, so a
 * block-scalar checksum loses its trailing line break.
 *
 * @param {any} engine @param {any} expected
 */
function sameMetadata(engine, expected) {
  if (expected === undefined || expected === null || typeof expected !== 'object' || engine === null || typeof engine !== 'object') return false;
  const { checksum: a, ...restEngine } = engine;
  const { checksum: b, ...restExpected } = expected;
  const checksumAgrees = a === b || (typeof b === 'string' && b.trim() === a);
  return checksumAgrees && canonical(restEngine) === canonical(restExpected);
}

/** Fields compared on a sequence-file input. */
export const FILE_FIELDS = Object.freeze(['verdict', 'checksum', 'metadata', 'selection', 'strip', 'chunking']);

/** @param {unknown} value */
function canonical(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(/** @type {Record<string, unknown>} */ (value)[key])}`)
    .join(',')}}`;
}

/** @param {Uint8Array} bytes */
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** @param {{schema: {rule: string}, errors: string[], valid: boolean}} reading */
function jsVerdict(reading) {
  if (reading.schema.rule === 'V4' || reading.errors.some((line) => line.includes('unsupported schema version'))) return 'unsupported';
  return reading.valid ? 'valid' : 'invalid';
}

/**
 * Compare one sequence file both ways.
 *
 * @param {import('@fair-bioheaders/core').Engine} engine
 * @param {Uint8Array} raw
 * @param {'fasta'|'gfa'|'gff3'} container
 */
function compareFile(engine, raw, container) {
  const ref = js.inspectBytes(raw, { container });
  const eng = engine.verify(raw, { container });
  /** @type {Record<string, {js: unknown, engine: unknown}>} */
  const differ = {};
  const note = (field, a, b) => {
    if (canonical(a) !== canonical(b)) differ[field] = { js: a, engine: b };
  };
  note('verdict', jsVerdict(ref), eng.outcome);
  note(
    'checksum',
    { stated: ref.checksum.stated === '' ? null : ref.checksum.stated, computed: ref.checksum.computed === '' ? null : ref.checksum.computed },
    { stated: eng.checksum?.stated ?? null, computed: eng.checksum?.computed ?? null },
  );
  note('metadata', ref.metadata, eng.metadata ?? {});
  note(
    'selection',
    ref.schema.rule === '' ? null : { type: ref.schema.type, release: ref.schema.release, rule: ref.schema.rule },
    eng.selection === null ? null : { type: eng.selection.header_type, release: eng.selection.release, rule: eng.selection.rule },
  );
  let jsStrip;
  try {
    jsStrip = { stripped: sha256(js.stripBytes(raw, { container })) };
  } catch (error) {
    if (!(error instanceof HeaderError)) throw error;
    jsStrip = { refused: true };
  }
  const s = engine.strip(raw, { container });
  note('strip', jsStrip, s.status === 'stripped' ? { stripped: sha256(s.payload) } : { refused: true });
  const whole = JSON.parse(eng.json);
  delete whole.provenance;
  const chunked = [];
  for (const size of [1, 7, 4096]) {
    const stream = engine.stream({ container });
    try {
      for (let at = 0; at < raw.length; at += size) stream.feed(raw.subarray(at, at + size));
      const part = JSON.parse(stream.finish().json);
      delete part.provenance;
      if (canonical(part) !== canonical(whole)) chunked.push(size);
    } finally {
      stream.free();
    }
  }
  if (chunked.length > 0) differ.chunking = { js: null, engine: `differs from the in-memory reading at chunk sizes ${chunked.join(', ')}` };
  return { verdict: { js: jsVerdict(ref), engine: eng.outcome }, differ, oracle: Object.keys(differ).length > 0 ? oracle(raw, container) : null, counts: { jsErrors: ref.errors.length, engineErrors: eng.diagnostics.filter((d) => d.severity === 'error').length } };
}

/**
 * Compare one metadata document: JavaScript `selectSchema` + `validateRecord`
 * against the engine's `validate`.
 *
 * @param {import('@fair-bioheaders/core').Engine} engine
 * @param {Uint8Array} raw
 * @param {'json'|'yaml'} format
 */
function compareMetadata(engine, raw, format) {
  const text = Buffer.from(raw).toString('utf8');
  let ref;
  try {
    const record = format === 'yaml' ? loadHeaderYaml(text).metadata : JSON.parse(text);
    const selection = selectSchema(record);
    const result = validateRecord(record, selection);
    ref = { verdict: result.valid ? 'valid' : 'invalid', selection: { type: selection.type, release: selection.release, rule: selection.rule } };
  } catch (error) {
    if (!(error instanceof HeaderError)) throw error;
    ref = { verdict: error.result === 'unsupported-version' ? 'unsupported' : 'invalid', selection: null };
  }
  const eng = engine.validate(text, { container: `metadata-${format}` });
  const engSelection = eng.selection === null ? null : { type: eng.selection.header_type, release: eng.selection.release, rule: eng.selection.rule };
  /** @type {Record<string, {js: unknown, engine: unknown}>} */
  const differ = {};
  if (ref.verdict !== eng.outcome) differ.verdict = { js: ref.verdict, engine: eng.outcome };
  if (ref.selection !== null && canonical(ref.selection) !== canonical(engSelection)) differ.selection = { js: ref.selection, engine: engSelection };
  return { verdict: { js: ref.verdict, engine: eng.outcome }, differ, counts: null };
}

/**
 * The C3 parent-link cases, when a checkout of the FHT development suite is given.
 *
 * @param {import('@fair-bioheaders/core').FhCore} core
 * @param {string} fht checkout of FHT-Specification at the pinned suite commit
 */
function parentLinkCases(core, fht) {
  const rows = [];
  const engines = { lane: core.engine({ draft_lanes: ['fht'] }), released: core.engine() };
  const suites = [
    { corpus: 'parent-links-fht-suite', dir: join(fht, 'conformance'), manifest: join(fht, 'conformance', 'manifest.json'), drafts: ['FHT'], engine: engines.lane },
    { corpus: 'parent-links-fht-v0.7.0', dir: join(ROOT, 'conformance', 'fht-v0.7.0'), manifest: join(ROOT, 'conformance', 'fht-v0.7.0', 'manifest.json'), drafts: undefined, engine: engines.released },
  ];
  try {
    for (const suite of suites) {
      const manifest = JSON.parse(readFileSync(suite.manifest, 'utf8'));
      for (const vector of manifest.vectors.filter((v) => Array.isArray(v.parentLink) && v.parentLink.length > 0)) {
        const raw = readFileSync(join(suite.dir, vector.file));
        const files = vector.parentLink.map((link) => link.file);
        const metadata = js.inspectBytes(raw, { container: 'fasta', drafts: suite.drafts }).metadata;
        const ref = verifyParentLinks(metadata, { resolveParent: (_link, index) => (files[index] ? { bytes: new Uint8Array(readFileSync(join(fht, 'conformance', files[index]))) } : null) });
        const parents = [...new Set(files.filter(Boolean))].map((file) => ({ label: file, data: readFileSync(join(fht, 'conformance', file)) }));
        const eng = suite.engine.verifyParentLinks(raw, parents, { targetContainer: 'fasta' });
        const jsClaims = ref.links.map((link) => (link.verdict === 'unchecked' ? 'not-checked' : link.verdict));
        const engClaims = eng.claims.map((claim) => claim.verdict);
        /** @type {Record<string, {js: unknown, engine: unknown}>} */
        const differ = {};
        if (canonical(jsClaims) !== canonical(engClaims)) {
          differ.parentLinks = { js: jsClaims, engine: eng.claims.map((claim) => `${claim.verdict}${claim.reason ? ` (${claim.reason})` : ''}`) };
        }
        rows.push({ corpus: suite.corpus, id: vector.id, kind: 'parent-links', expected: vector.parentLink.map((link) => link.result), verdict: { js: jsClaims, engine: engClaims }, differ, counts: null });
      }
    }
  } finally {
    engines.lane.free();
    engines.released.free();
  }
  return rows;
}

/**
 * Run every comparison.
 *
 * @param {{fht?: string}} [options]
 */
export async function runDifferential(options = {}) {
  await load(); // refuses an engine that is not the pinned build
  const { core } = await testing.defaultLoader();
  const engine = core.engine();
  const rows = [];
  /** @param {string} corpus @param {string} dir @param {Array<{id: string, file: string, format: string, expected?: string}>} vectors */
  const files = (corpus, dir, vectors) => {
    for (const vector of vectors) {
      const container = containerFor(vector.format);
      if (container === null) continue;
      const raw = new Uint8Array(readFileSync(join(dir, vector.file)));
      const parentLink = Array.isArray(vector.parentLink) ? vector.parentLink.map((link) => link.result) : undefined;
      rows.push({ corpus, id: vector.id, kind: 'file', container, expected: vector.expected, parentLink, ...compareFile(engine, raw, /** @type {'fasta'|'gfa'|'gff3'} */ (container)) });
    }
  };
  try {
    const shared = JSON.parse(readFileSync(join(ROOT, 'conformance', 'manifest.json'), 'utf8'));
    files('conformance', join(ROOT, 'conformance'), shared.vectors);
    const fhtReleased = JSON.parse(readFileSync(join(ROOT, 'conformance', 'fht-v0.7.0', 'manifest.json'), 'utf8'));
    files('fht-v0.7.0', join(ROOT, 'conformance', 'fht-v0.7.0'), fhtReleased.vectors);
    const counterparts = JSON.parse(readFileSync(join(ROOT, 'reader-policy', 'counterparts.json'), 'utf8'));
    files('reader-policy-counterparts', join(ROOT, 'reader-policy', 'counterparts'), counterparts.vectors);
    const cases = JSON.parse(readFileSync(join(ROOT, 'reader-policy', 'cases.json'), 'utf8')).cases;
    files('reader-policy-file', join(ROOT, 'reader-policy'), cases.filter((entry) => entry.operation === 'file'));
    for (const entry of cases.filter((c) => c.operation === 'metadata')) {
      const raw = new Uint8Array(readFileSync(join(ROOT, 'reader-policy', entry.file)));
      const format = entry.serialization === 'yaml' || entry.file.endsWith('.yaml') ? 'yaml' : 'json';
      rows.push({ corpus: 'reader-policy-metadata', id: entry.id, kind: 'metadata', expected: entry.expected, ...compareMetadata(engine, raw, format) });
    }
    for (const name of ['minimal.fhr.json', 'minimal-predicted.fhp.json', 'minimal-reference.fhgff3.json']) {
      rows.push({ corpus: 'examples', id: name, kind: 'metadata', expected: 'valid', ...compareMetadata(engine, new Uint8Array(readFileSync(join(ROOT, 'examples', name))), 'json') });
    }
  } finally {
    engine.free();
  }
  if (options.fht !== undefined) rows.push(...parentLinkCases(core, options.fht));
  return rows;
}

/** @param {{verdict: {js: unknown, engine: unknown}}} row */
const bothReject = (row) => row.verdict.js !== 'valid' && row.verdict.engine !== 'valid';

/**
 * What each declared class may cover. A declared id that does not satisfy its
 * class's condition is a problem, so an id list cannot absorb a disagreement of
 * another kind.
 *
 * @type {Record<string, (row: any, values: {js: any, engine: any}, field: string) => boolean>}
 */
export const CONDITIONS = Object.freeze({
  // The JavaScript path stops at the first framing, YAML or checksum-line error
  // and reports empty values; the engine reports what it read. Only on an input
  // both paths reject.
  // The engine's side must equal the oracle: the SHA-512/256 of every byte but
  // the one checksum line (and a stated value taken from that line), the header
  // block's own parse, and the selection that parse cites.
  'js-empty-on-rejection': (row, values, field) => {
    if (!bothReject(row) || row.oracle === null || row.oracle === undefined) return false;
    const o = row.oracle;
    if (field === 'checksum') {
      if (values.js?.stated !== null || values.js?.computed !== null) return false;
      if (o.checksumLines !== 1) return values.engine?.computed === null;
      const stated = values.engine?.stated;
      return values.engine?.computed === o.computed && (stated === null || (typeof stated === 'string' && stated.length > 0 && o.checksumLine.includes(stated)));
    }
    if (field === 'metadata') return canonical(values.js) === '{}' && sameMetadata(values.engine, o.metadata);
    if (field === 'selection') {
      if (values.js !== null) return false;
      // Not derivable independently: hold the engine to the manifest instead.
      if (o.selection === 'none') return typeof o.selectionReason === 'string' && row.expected === 'invalid' && row.verdict.engine !== 'valid';
      return canonical(values.engine) === canonical(o.selection);
    }
    return false;
  },
  // For an unsupported release the JavaScript reading carries a placeholder
  // selection {type: FHR, release: '', rule: V4}; the engine reports none.
  'js-v4-placeholder': (row, values) =>
    row.verdict.js === 'unsupported' && row.verdict.engine === 'unsupported' && values.js?.rule === 'V4' && values.js?.release === '' && values.engine === null,
  // OD-5: the engine strips a block whose checksum line breaks R2, R5 or R6.
  // The engine's output must be the input minus its leading header block.
  'od5-engine-strips-malformed-checksum-line': (row, values) =>
    bothReject(row) && values.js?.refused === true && typeof values.engine?.stripped === 'string' && row.oracle?.strip === values.engine.stripped,
  // OD-5: the engine refuses to strip a GFF3 file without a valid G1 version line.
  'od5-engine-refuses-without-g1': (row, values) => bothReject(row) && row.container === 'gff3' && values.engine?.refused === true && typeof values.js?.stripped === 'string',
  // OD-2 (a): released FHT exists in the engine's bundle, not in the reference.
  'released-fht-not-in-reference': (row, values, field) => {
    if (row.corpus !== 'fht-v0.7.0') return false;
    // The engine's verdict must be the manifest's (unsupported is a rejection).
    if (field === 'verdict') {
      const matchesManifest = row.expected === 'valid' ? values.engine === 'valid' : values.engine === 'invalid' || values.engine === 'unsupported';
      return values.js === 'invalid' && (values.engine === 'valid' || values.engine === 'unsupported') && matchesManifest;
    }
    if (field === 'selection') return values.js?.type === 'FHR' && values.js?.rule === 'V5' && (values.engine === null || values.engine.type === 'FHT');
    return false;
  },
  // Released FHT whose manifest verdict comes only from a C3 checked-fail claim
  // against a parent file the suite does not publish: no single-file read can
  // reach it, so the engine reads the file alone as valid. Acceptance declares
  // the same vectors not-run (PARENT_FILES_REASON); --fht compares their claims.
  'released-fht-c3-needs-parent-files': (row, values, field) =>
    field === 'verdict' &&
    row.corpus === 'fht-v0.7.0' &&
    row.expected === 'invalid' &&
    Array.isArray(row.parentLink) &&
    row.parentLink.includes('checked-fail') &&
    values.js === 'invalid' &&
    values.engine === 'valid',
  // C3: the engine identifies a parent's type by reading it.
  // Exactly one claim of exactly one vector: JavaScript checked-fail (the
  // manifest's verdict), the engine not-checked; every other claim agrees.
  'parent-type-read-from-parent': (row) => {
    if (row.kind !== 'parent-links' || row.corpus !== PARENT_TYPE_CASE.corpus || row.id !== PARENT_TYPE_CASE.id) return false;
    const { js: a, engine: b } = row.verdict;
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    const differing = a.map((_, index) => index).filter((index) => a[index] !== b[index]);
    return (
      differing.length === 1 &&
      a[differing[0]] === PARENT_TYPE_CASE.js &&
      b[differing[0]] === PARENT_TYPE_CASE.engine &&
      row.expected?.[differing[0]] === PARENT_TYPE_CASE.js
    );
  },
});

/**
 * Hold the rows against the declared differences.
 *
 * @param {Awaited<ReturnType<typeof runDifferential>>} rows
 * @param {{classes: Array<{field: string, condition: string, reason: string, ids: string[]}>}} declared
 * @param {{fht?: boolean}} [scope] which optional corpora ran
 */
export function judge(rows, declared, scope = {}) {
  /** @type {Map<string, {condition: string}>} key `${field} ${corpus}:${id}` */
  const allowed = new Map();
  const problems = [];
  for (const entry of declared.classes) {
    if (typeof entry.reason !== 'string' || entry.reason.length < 80) problems.push(`differences file: class ${entry.condition} (${entry.field}) has no real reason`);
    if (!(entry.condition in CONDITIONS)) problems.push(`differences file: unknown condition ${JSON.stringify(entry.condition)}`);
    for (const id of entry.ids) {
      const key = `${entry.field} ${id}`;
      if (allowed.has(key)) problems.push(`differences file: ${key} is declared twice`);
      allowed.set(key, entry);
    }
  }
  const seen = new Set();
  const undeclared = [];
  const misfiled = [];
  for (const row of rows) {
    for (const [field, values] of Object.entries(row.differ)) {
      const key = `${field} ${row.corpus}:${row.id}`;
      const entry = allowed.get(key);
      if (entry === undefined) {
        undeclared.push(`${key}: JavaScript ${JSON.stringify(values.js)}, engine ${JSON.stringify(values.engine)}`);
        continue;
      }
      seen.add(key);
      const condition = CONDITIONS[entry.condition];
      if (condition !== undefined && !condition(row, values, field)) {
        misfiled.push(`${key}: declared as ${entry.condition}, but the difference is not of that kind (JavaScript ${JSON.stringify(values.js)}, engine ${JSON.stringify(values.engine)})`);
      }
    }
  }
  const ran = new Set(rows.map((row) => row.corpus));
  const stale = [];
  for (const key of allowed.keys()) {
    const corpus = key.slice(key.indexOf(' ') + 1, key.indexOf(':'));
    if (!ran.has(corpus)) {
      if (corpus.startsWith('parent-links') && !scope.fht) continue;
      stale.push(`${key}: declared for a corpus that did not run`);
      continue;
    }
    if (!seen.has(key)) stale.push(`${key}: declared, but the two paths now agree; remove it from test/engine-differences.json`);
  }
  problems.push(
    ...undeclared.map((line) => `undeclared difference: ${line}`),
    ...misfiled.map((line) => `misfiled declaration: ${line}`),
    ...stale.map((line) => `stale declaration: ${line}`),
  );
  return { problems, declaredHits: seen.size, undeclared: undeclared.length, misfiled: misfiled.length, stale: stale.length };
}

/** @param {Awaited<ReturnType<typeof runDifferential>>} rows */
export function summarise(rows) {
  /** @type {Record<string, {inputs: number, verdictEqual: number, fieldsDiffer: Record<string, number>}>} */
  const byCorpus = {};
  for (const row of rows) {
    const entry = (byCorpus[row.corpus] ??= { inputs: 0, verdictEqual: 0, fieldsDiffer: {} });
    entry.inputs += 1;
    if (!('verdict' in row.differ) && !('parentLinks' in row.differ)) entry.verdictEqual += 1;
    for (const field of Object.keys(row.differ)) entry.fieldsDiffer[field] = (entry.fieldsDiffer[field] ?? 0) + 1;
  }
  return byCorpus;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const fhtAt = process.argv.indexOf('--fht');
  const fht = fhtAt >= 0 ? resolve(process.argv[fhtAt + 1] ?? '') : undefined;
  if (fht !== undefined && !existsSync(join(fht, 'conformance', 'manifest.json'))) {
    console.error(`--fht ${process.argv[fhtAt + 1] ?? '(missing)'} has no conformance/manifest.json`);
    process.exit(2);
  }
  const rows = await runDifferential({ fht });
  const declared = JSON.parse(readFileSync(DIFFERENCES, 'utf8'));
  const verdict = judge(rows, declared, { fht: fht !== undefined });
  console.log(`engine differential: ${rows.length} inputs, engine @fair-bioheaders/core vs the JavaScript reference`);
  for (const [corpus, entry] of Object.entries(summarise(rows))) {
    const fields = Object.entries(entry.fieldsDiffer).map(([field, count]) => `${field} ${count}`).join(', ') || 'none';
    console.log(`  ${corpus.padEnd(28)} ${String(entry.inputs).padStart(4)} inputs, verdict equal ${entry.verdictEqual}, fields differing: ${fields}`);
  }
  console.log(`declared differences observed: ${verdict.declaredHits}; undeclared: ${verdict.undeclared}; misfiled: ${verdict.misfiled}; stale declarations: ${verdict.stale}`);
  for (const line of verdict.problems.slice(0, 40)) console.log(`  ${line}`);
  if (verdict.problems.length > 40) console.log(`  … ${verdict.problems.length - 40} more`);
  const jsonAt = process.argv.indexOf('--json');
  if (jsonAt >= 0) writeFileSync(resolve(process.argv[jsonAt + 1] ?? 'engine-differential.json'), `${JSON.stringify({ rows, verdict }, null, 1)}\n`);
  process.exitCode = verdict.problems.length === 0 ? 0 : 1;
}

