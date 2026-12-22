#!/usr/bin/env node
/**
 * Draft-lane evidence: run the development suites of the two draft types through
 * this library's rule-V7 lane, natively, and report what each vector says.
 *
 * This is **not** acceptance, and it never will be. Acceptance is
 * FAIR-bioHeaders-Specification's shared suite - the 291 vectors vendored in
 * `conformance/`, reported by `npm run conformance` - and FHT and FHGM have no
 * part in it because no release registers them. V7 keeps a draft record in its
 * own development repository, so nothing here is vendored either: this script
 * reads a checkout the caller points at and labels every line as draft.
 *
 * What it measures is whether the lane behaves: does the pinned draft get read,
 * does every record read that way carry the V7 warning, does a release-shaped URL
 * for an unregistered type stay V5, does a checked-fail parent link drive a
 * rejection while an unsupplied one does not, and do the FHGM model rules report
 * beside the FHGFF3 result instead of inside it.
 *
 * Before it scores anything it verifies the **suite** pin (`drafts/provenance.json`'s
 * `suiteCommit` / `suiteManifest` / `suiteManifestSha256`, checked by
 * `scripts/ci/suite-pin.mjs`). A suite whose manifest does not digest to the recorded
 * value is refused, not scored: an evidence table naming a revision nobody checked is
 * how a draft claim goes quietly stale. A requested draft without a complete suite
 * pin is refused before any suite is scored (issue #8, reaffirmed 2026-11-16).
 *
 *     node scripts/capability/draft-vectors.mjs \
 *       --fht  /path/to/FHT-Specification \
 *       --fhgm /path/to/FHGM-Specification
 *
 * Exit status:
 *   0  every runnable draft vector agreed with this build's lane;
 *   1  at least one agreed to disagree - the lane is wrong somewhere;
 *   2  a given argument is unusable, this build's own `drafts/` copies disagree with
 *      `drafts/provenance.json`, or a supplied suite is not the suite this build pins
 *      (its manifest digest differs from `suiteManifestSha256`);
 *   3  no suite given, or a given path holds no suite. Nothing is reported as
 *      passed, because nothing ran.
 *
 * A vector whose verdict depends on FHGM K4 is scored when this build can reach
 * a K4 verdict for it - the lane resolves the `featureId` against the file's own
 * feature rows by default. It stays not-run, with the state that produced the
 * gap as the reason, when K4 comes back `not-checked` or `unchecked`: a layer
 * that was absent or untrustworthy is never scored as a pass and never scored as
 * a rejection either. The same discipline covers `layers.gff3`, the feature-layer
 * verdict this library does not compute at all: a vector expecting that layer to
 * `reject` is left not-run rather than passed by a build that cannot see the
 * reason, and one expecting `accept` is scored only on the layers this build
 * actually judges - see docs/CONFORMANCE.md for what that does and does not prove.
 */

import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

import { computeChecksum, digest } from '../../src/checksum.js';
import { HeaderError } from '../../src/errors.js';
import { draftEntry, draftSuitePin, verifyDraftBytes } from '../../src/drafts.js';
import { verifySuitePin } from '../ci/suite-pin.mjs';
import { decompress, inspectBytes } from '../../src/js-reader.js';
import { selectSchema } from '../../src/selection.js';
import { validateRecord } from '../../src/validate.js';
import { VERDICTS } from '../../src/parent-links.js';

/** The shared suite's vector count, read from the vendored copy's provenance rather than restated. */
const SHARED_VECTORS = JSON.parse(readFileSync(new URL('../../conformance/provenance.json', import.meta.url), 'utf8')).vectors;

/** Rules whose verdicts this build can still be unable to reach, per type. */
const NOT_RUN_RULES = {
  FHGM: {
    K4: 'K4 resolves a featureId against the GFF3 feature layer; the layer this reading reached was absent or untrustworthy, so no expectation that depends on K4 is scored',
  },
};

/**
 * Compare a manifest expectation with a parsed value: numbers compare by value,
 * and a string is never equal to a number (shared conformance README).
 *
 * @param {unknown} expected
 * @param {unknown} actual
 * @returns {boolean}
 */
function sameValue(expected, actual) {
  if (expected === null) return actual === null;
  if (Array.isArray(expected)) {
    return Array.isArray(actual) && actual.length === expected.length && expected.every((item, index) => sameValue(item, actual[index]));
  }
  if (typeof expected === 'object') {
    if (actual === null || typeof actual !== 'object' || Array.isArray(actual)) return false;
    const a = /** @type {Record<string, unknown>} */ (actual);
    const e = /** @type {Record<string, unknown>} */ (expected);
    return Object.keys(e).every((key) => key in a && sameValue(e[key], a[key]));
  }
  return expected === actual;
}

function parseArgs(argv) {
  /** @type {{fht: string|null, fhgm: string|null}} */
  const out = { fht: null, fhgm: null, verbose: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--fht') out.fht = resolve(argv[(i += 1)] ?? '');
    else if (arg === '--fhgm') out.fhgm = resolve(argv[(i += 1)] ?? '');
    else if (arg === '--verbose' || arg === '-v') out.verbose = true;
    else if (arg === '--help' || arg === '-h') {
      console.log('usage: node scripts/capability/draft-vectors.mjs [--fht DIR] [--fhgm DIR] [--verbose]');
      process.exit(0);
    } else {
      console.error(`unknown argument: ${arg}`);
      process.exit(2);
    }
  }
  return out;
}

/**
 * Resolve a suite-relative path inside the reach a suite is allowed.
 *
 * @param {string} from where the manifest's paths resolve from
 * @param {string} guard the directory no resolved path may leave
 * @param {string} path a path as the manifest states it
 * @returns {string|null} the absolute path, or null when it escapes `guard`
 */
function resolveWithin(from, guard, path) {
  if (typeof path !== 'string' || path === '' || isAbsolute(path)) return null;
  const target = resolve(from, path);
  const rel = relative(guard, target);
  if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return null;
  return target;
}

/**
 * Where a suite's paths resolve from, and how far they may reach.
 *
 * The FHT suite resolves inside `conformance/` and its C3 rule says so outright:
 * a parentLink path that escapes the suite is rejected without being read. The
 * FHGM suite resolves from `development/conformance/` and its own manifest names
 * bytes one level up, under `development/examples/`, so its reach is the
 * `development/` directory - no further.
 */
function layoutFor(type, repoPath) {
  if (type === 'FHT') {
    const suite = join(repoPath, 'conformance');
    return { type, suite, manifest: join(suite, 'manifest.json'), base: suite, guard: suite };
  }
  const suite = join(repoPath, 'development', 'conformance');
  return { type, suite, manifest: join(suite, 'manifest.json'), base: suite, guard: join(repoPath, 'development') };
}

/**
 * @param {string} path
 * @returns {Uint8Array}
 */
function bytesOf(path) {
  return new Uint8Array(readFileSync(path));
}

/**
 * The state of a file's own root checksum line, as the FHT suite's `selfChecksum`
 * field defines it: `matches`, `broken`, or `unreachable` when the line cannot be
 * located or compared at all.
 *
 * A file rejected by R6 or R7 never reaches the line, so its covered bytes are
 * taken directly: the line is locatable and comparable even where another rule
 * has already doomed the file, and the suite records that distinction on purpose
 * (the anti-accident rule: passing a vector by failing the comparison is not
 * evidence).
 *
 * @param {Uint8Array} raw file bytes, compressed or not
 * @param {'fasta'|'gfa'|'gff3'} container
 * @returns {'matches'|'broken'|'unreachable'}
 */
function selfChecksumState(raw, container) {
  let data;
  try {
    data = decompress(raw);
  } catch {
    return 'unreachable';
  }
  try {
    const { stated, computed } = computeChecksum(data, container);
    return stated === computed ? 'matches' : 'broken';
  } catch (error) {
    if (!(error instanceof HeaderError)) throw error;
    if (error.rule !== 'R6' && error.rule !== 'R7') return 'unreachable';
  }
  const lines = [];
  let start = 0;
  while (start < data.length) {
    let end = start;
    while (end < data.length && data[end] !== 0x0a && data[end] !== 0x0d) end += 1;
    if (end < data.length) end += data[end] === 0x0d && data[end + 1] === 0x0a ? 2 : 1;
    lines.push({ start, end });
    start = end;
  }
  const prefix = container === 'fasta' ? ';~' : '#~';
  const decode = new TextDecoder('utf-8', { fatal: false });
  const content = lines
    .map(({ start: from, end: to }) => decode.decode(data.subarray(from, to)))
    .filter((line) => line.startsWith(prefix) && line.slice(prefix.length).trim() !== '' && !/^[ \t]*(#|%)/.test(line.slice(prefix.length)));
  if (content.length === 0) return 'unreachable';
  const indent = (line) => /^[ \t]*/.exec(line)[0].length;
  const root = Math.min(...content.map((line) => indent(line.slice(prefix.length))));
  const candidates = lines.filter(({ start: from, end: to }) => {
    const line = decode.decode(data.subarray(from, to));
    if (!line.startsWith(prefix)) return false;
    const body = line.slice(prefix.length);
    return indent(body) === root && /^[ \t]*checksum[ \t]*:/.test(body);
  });
  if (candidates.length !== 1) return 'unreachable';
  const [candidate] = candidates;
  const body = decode.decode(data.subarray(candidate.start + prefix.length, candidate.end)).replace(/[\r\n]+$/, '');
  const value = /^[ \t]*checksum[ \t]*:[ \t]*(.+?)[ \t]*$/.exec(body)?.[1] ?? '';
  const quoted = value.length > 1 && ((value.startsWith("'") && value.endsWith("'")) || (value.startsWith('"') && value.endsWith('"')));
  if (!/^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/.test(quoted ? value.slice(1, -1) : value)) return 'unreachable';
  const covered = new Uint8Array(data.length - (candidate.end - candidate.start));
  let at = 0;
  for (const { start: from, end: to } of lines) {
    if (from === candidate.start) continue;
    covered.set(data.subarray(from, to), at);
    at += to - from;
  }
  return digest(covered) === (quoted ? value.slice(1, -1) : value) ? 'matches' : 'broken';
}

/**
 * One FHT draft vector through the lane.
 *
 * @param {object} vector
 * @param {{type: string, suite: string, manifest: string, base: string, guard: string}} layout the suite's paths and reach
 * @returns {{id: string, outcome: string, problems: string[], note: string}}
 */
function runFhtVector(vector, layout) {
  const { base: from, guard } = layout;
  const path = resolveWithin(from, guard, vector.file);
  if (path === null || !existsSync(path)) return { id: vector.id, outcome: 'not-run', problems: [], note: `unreadable path ${vector.file}` };
  const raw = bytesOf(path);
  const rows = Array.isArray(vector.parentLink) ? vector.parentLink : [];
  const reading = inspectBytes(raw, {
    container: 'fasta',
    drafts: ['FHT'],
    parents: rows.length === 0 ? undefined : (link, index) => {
      const named = rows[index];
      if (named === undefined || typeof named.file !== 'string') return null;
      const parentPath = resolveWithin(from, guard, named.file);
      if (parentPath === null || !existsSync(parentPath)) return null; // unchecked: no parent supplied
      return { bytes: bytesOf(parentPath) };
    },
  });

  const problems = [];
  const reachedContract = reading.schema.rule !== '';
  const draftWarned = reading.warnings.some((line) => line.includes('is an unreleased draft'));

  if (reachedContract) {
    if (reading.schema.rule === 'V7') {
      if (!draftWarned) problems.push('a record read through the lane must carry the V7 draft warning, and this one does not');
      if (reading.schema.release !== null) problems.push(`a draft reading names no release, got ${JSON.stringify(reading.schema.release)}`);
      if (reading.schema.schemaVersion !== null) problems.push(`a draft reading states no schemaVersion, got ${JSON.stringify(reading.schema.schemaVersion)}`);
    } else {
      // C2 and V7 agree here: a citation that is not the pinned raw-main URL
      // never selects FHT, so the draft warning must be absent, not merely unused.
      if (draftWarned) problems.push(`the reading selected ${reading.schema.rule}, yet the draft warning is present: the lane reached a record it should not have`);
    }
  }

  if (vector.expected === 'valid') {
    if (!reading.valid) problems.push(`expected valid, got: ${reading.errors.join('; ')}`);
  } else if (reading.valid) {
    problems.push(`expected invalid (${vector.rule ?? (vector.rules ?? []).join('+')}), got valid`);
  }
  if (typeof vector.checksum === 'string' && reading.checksum.computed !== '' && reading.checksum.computed !== vector.checksum) {
    problems.push(`expected checksum ${vector.checksum}, computed ${reading.checksum.computed}`);
  }
  for (const [key, want] of Object.entries(vector.metadata ?? {})) {
    const got = reading.metadata?.[key];
    if (!sameValue(want, got)) problems.push(`metadata.${key}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
  }
  for (const rule of vector.warnings ?? []) {
    if (!reading.warnings.some((line) => line.includes(rule))) problems.push(`expected a warning naming ${rule}`);
  }
  if (vector.selfChecksum !== undefined) {
    const got = selfChecksumState(raw, 'fasta');
    if (got !== vector.selfChecksum) problems.push(`selfChecksum: expected ${vector.selfChecksum}, got ${got}`);
  }
  rows.forEach((want, index) => {
    const got = reading.parentLinks?.links[index];
    if (got === undefined) {
      problems.push(`parentLink[${index}]: the record states no derivedFrom entry to judge`);
      return;
    }
    if (got.verdict !== want.result) problems.push(`parentLink[${index}]: expected ${want.result}, got ${got.verdict} (${got.detail ?? 'no detail'})`);
  });
  if (rows.some((want) => want.result === VERDICTS.checkedFail) && reading.parentLinks?.valid !== false) {
    problems.push('a checked-fail link must drive the rejection');
  }
  if (rows.length > 0 && rows.every((want) => want.result === VERDICTS.unchecked) && reading.valid === false) {
    problems.push(`an unchecked link must not reject the record: ${reading.errors.join('; ')}`);
  }
  return { id: vector.id, outcome: problems.length === 0 ? 'pass' : 'fail', problems, note: reachedContract ? reading.schema.rule : 'rejected before selection' };
}

/**
 * One FHGM draft vector. The file is routed as FHGFF3 under V1 to V3; the lane
 * judges the nested records and reports beside that result (rule B1).
 *
 * @param {object} vector
 * @param {{type: string, suite: string, manifest: string, base: string, guard: string}} layout the suite's paths and reach
 * @returns {{id: string, outcome: string, problems: string[], note: string}}
 */
function runFhgmVector(vector, layout) {
  const { base: from, guard } = layout;
  const cited = [vector.rule ?? null, ...(vector.rules ?? [])].filter((rule) => typeof rule === 'string');
  const dependsOnK4 = cited.includes('K4') || (vector.layers?.model === 'reject' && typeof vector.reason === 'string' && vector.reason.includes('gene row'));

  // `layers.gff3` is the feature-layer verdict, and this library does not evaluate it:
  // reading a header is where its boundary stops and `gff3-validator` begins. The
  // asymmetry is deliberate. An expectation of `accept` cannot be falsified here, so a
  // pass on such a vector says nothing about that layer (recorded in docs/CONFORMANCE.md
  // rather than silently credited); an expectation of `reject` would be *granted* by a
  // build that cannot see the reason for it, which is a false pass. Only the second can
  // be scored wrongly by accident, so that is the one this lane refuses to score - and it
  // refuses before the file is even opened, because the gap is in the expectation, not in
  // the bytes.
  const gff3Layer = (vector.layers ?? {}).gff3;
  if (gff3Layer !== undefined && gff3Layer !== 'accept') {
    return { id: vector.id, outcome: 'not-run', problems: [], note: `layers.gff3 = ${JSON.stringify(gff3Layer)}: the GFF3 feature layer is validated by gff3-validator, not by this library, so no expectation that depends on it is scored` };
  }
  const path = resolveWithin(from, guard, vector.file);
  if (path === null || !existsSync(path)) return { id: vector.id, outcome: 'not-run', problems: [], note: `unreadable path ${vector.file}` };
  const raw = bytesOf(path);

  const predecessors = [];
  for (const prior of vector.context?.predecessors ?? []) {
    const priorPath = resolveWithin(from, guard, prior);
    if (priorPath === null || !existsSync(priorPath)) continue; // not supplied: K6 leaves the claim unresolvable
    const priorReading = inspectBytes(bytesOf(priorPath), { container: 'gff3' });
    if (typeof priorReading.metadata?.checksum === 'string') predecessors.push({ checksum: priorReading.metadata.checksum, header: priorReading.metadata });
  }

  const base = inspectBytes(raw, { container: 'gff3', drafts: ['FHGM'], fhgm: { predecessors } });
  const fhgm = base.fhgm;
  // layers.base is the released FHGFF3 *schema* over the parsed header, checked
  // apart from the checksum: a tampered file has an acceptable header and a stale
  // digest, and conflating the two would let a checksum defect masquerade as a
  // schema one.
  const contract = validateRecord(base.metadata, selectSchema(base.metadata));
  if (fhgm === undefined) return { id: vector.id, outcome: 'fail', problems: ['the FHGM lane did not report on an FHGFF3 file'], note: 'missing result' };
  // The honesty gate: a vector whose expectation needs K4 is only scored when K4
  // reached a verdict against rows this reading actually got. `not-checked` and
  // `unchecked` mean the feature layer was absent or untrustworthy, and an
  // unscoreable expectation stays not-run with that state as the reason.
  if (dependsOnK4 && fhgm.rules.K4 !== 'pass' && fhgm.rules.K4 !== 'reject') {
    return { id: vector.id, outcome: 'not-run', problems: [], note: `K4 ${fhgm.rules.K4}: ${NOT_RUN_RULES.FHGM.K4}` };
  }

  const problems = [];
  // One pinned vector has a rule-attribution difference, declared rather than
  // hidden: the upstream manifest labels base selection as B1 for a carrier
  // citing raw main, while this library reports the V7 overlay rule K1. The
  // same difference is declared in scripts/capability/fhgm-report.mjs. Only
  // this exact vector may use the allowance, and the note records it.
  const DECLARED_RULE_ATTRIBUTION = new Map([
    ['carrier-cites-raw-main', { manifest: 'B1', observed: 'K1' }],
  ]);
  const declaredRule = DECLARED_RULE_ATTRIBUTION.get(vector.id);
  let usedDeclaredRule = false;
  const layers = vector.layers ?? {};
  if (layers.checksum === 'verify' && !base.checksum.matches) problems.push(`layers.checksum says verify, the recomputation disagrees: ${base.errors.join('; ')}`);
  if (layers.checksum === 'stale' && base.checksum.matches) problems.push('layers.checksum says stale, the recomputation agrees');
  if (layers.base === 'accept' && !contract.valid) problems.push(`layers.base says accept, the released FHGFF3 contract rejects the header: ${contract.errors.join('; ')}`);
  if (layers.base === 'reject' && contract.valid) problems.push('layers.base says reject, the released FHGFF3 contract accepted the header');
  if (layers.model === 'pass' && !(fhgm.valid || fhgm.status === 'absent')) problems.push(`layers.model says pass, the draft checker rejected: ${fhgm.errors.join('; ')}`);
  if (layers.model === 'reject') {
    if (fhgm.valid && base.valid) problems.push(`layers.model says reject (${vector.reason ?? ''}), nothing rejected this file`);
    else if (typeof vector.rule === 'string') {
      // The recorded `reason` is the upstream checker's own message text, not a
      // norm this library is asked to reproduce; the comparable claim is the rule
      // id, so the finding must name the same rule.
      const text = `${base.errors.join('\n')}\n${contract.errors.join('\n')}\n${fhgm.errors.join('\n')}`;
      const attributed = text.includes(vector.rule)
        || (vector.rule === 'B1' && (fhgm.status === 'not-checked' || !base.checksum.matches || !contract.valid))
        || (declaredRule && declaredRule.manifest === vector.rule && text.includes(declaredRule.observed));
      usedDeclaredRule = attributed && !text.includes(vector.rule) && !!declaredRule;
      if (!attributed) problems.push(`rejected, but no finding attributes the rejection to ${vector.rule}: ${text.replace(/\n/g, ' | ').slice(0, 240)}`);
    }
  }
  // The lane's own discipline, independent of any single vector: a draft verdict
  // never changes the released FHGFF3 result, and never travels without its warning.
  if (base.fhgm !== undefined && base.schema.type !== 'FHGFF3') problems.push(`the FHGM block appeared on a ${base.schema.type} reading`);
  if (fhgm.status === 'checked' && !fhgm.warnings.some((line) => line.includes('unreleased draft'))) problems.push('the FHGM verdict travelled without the V7 draft warning');
  return {
    id: vector.id,
    outcome: problems.length === 0 ? 'pass' : 'fail',
    problems,
    note: `base=${base.valid ? 'accept' : 'reject'},checksum=${base.checksum.matches ? 'verify' : 'stale'},model=${fhgm.status === 'checked' ? (fhgm.valid ? 'pass' : 'reject') : fhgm.status}`
        + (usedDeclaredRule ? ',declared-rule=B1/K1' : ''),
  };
}

/**
 * Run one draft suite and print its table.
 *
 * The suite pin is verified first, and a mismatch refuses the run rather than scoring
 * it: the numbers in the evidence table are a claim about `suiteCommit`, so they have to
 * be checked against the bytes being read before anything is counted.
 *
 * @param {'FHT'|'FHGM'} type
 * @param {string} repoPath a checkout of the owning development repository
 * @returns {{pass: number, fail: number, notRun: number, refused: boolean}}
 */
let VERBOSE = false;

/** @type {string[]} */
const refusals = [];

function runSuite(type, repoPath) {
  const entry = draftEntry(type);
  const layout = layoutFor(type, repoPath);
  const pin = verifySuitePin(type, repoPath);
  console.log(`\n=== ${type} draft suite ===`);
  console.log(`contract pinned: ${entry.repository} ${entry.commit.slice(0, 12)}, sha256 ${entry.sha256.slice(0, 12)}… (the bytes this build compiles)`);
  if (pin.state !== 'verified') {
    console.log(`suite:         REFUSED - ${pin.message}`);
    refusals.push(pin.message);
    return { pass: 0, fail: 0, notRun: 0, refused: true };
  } else {
    console.log(`suite:         ${pin.message.replace(/^[A-Z]+: /, '')}`);
    // The guard and the reader must be looking at the same file. `layoutFor()` is where
    // this runner's paths come from; the registry says where the pin's path comes from.
    // If those two ever disagree, the verified manifest is not the one being scored.
    if (resolve(pin.path) !== resolve(layout.manifest)) {
      const message = `${type}: the manifest this build verifies (${pin.path}) is not the one this runner reads (${layout.manifest}); one of the two is wrong and neither claim can be reported`;
      console.log(`suite:         REFUSED - ${message}`);
      refusals.push(message);
      return { pass: 0, fail: 0, notRun: 0, refused: true };
    }
  }
  if (!existsSync(layout.manifest)) {
    console.log(`${type}: no manifest.json at ${layout.manifest} - not run, nothing claimed`);
    return { pass: 0, fail: 0, notRun: 0, refused: false };
  }
  const manifest = JSON.parse(readFileSync(layout.manifest, 'utf8'));
  console.log(`manifest vectors: ${manifest.vectors.length} (a draft suite, separate from the shared ${SHARED_VECTORS})`);
  let pass = 0;
  let fail = 0;
  let notRun = 0;
  /** @type {string[]} */
  const failures = [];
  /** @type {string[]} */
  const skipped = [];
  for (const vector of manifest.vectors) {
    const result = type === 'FHT' ? runFhtVector(vector, layout) : runFhgmVector(vector, layout);
    if (VERBOSE) console.log(`  ${result.outcome.padEnd(7)} ${vector.id.padEnd(44)} ${result.note}`);
    if (result.outcome === 'pass') pass += 1;
    else if (result.outcome === 'not-run') {
      notRun += 1;
      skipped.push(`  not-run ${vector.id} [${type}]: ${result.note}`);
    } else {
      fail += 1;
      failures.push(`  ${vector.id} [${type}] ${vector.expected} (${result.note})\n    ${result.problems.join('\n    ')}`);
    }
  }
  const revision = ` (suite ${entry.suiteCommit.slice(0, 12)})`;
  console.log(`${type}: ${pass} pass, ${fail} fail, ${notRun} not-run${revision}`);
  // A draft suite can carry vectors whose *expectation* is not yet reviewed even though
  // the file and its digest are real: FHT-Specification marks its promoted pilot cases
  // `promotion: candidate-unreviewed` in the manifest. Printing the tally keeps a clean
  // sweep from reading as fully reviewed facts, and reads the field rather than a
  // hardcoded id list so the line stays true when the suite moves again.
  const unreviewed = manifest.vectors.filter((vector) => vector.promotion !== undefined && vector.promotion !== null);
  if (unreviewed.length > 0) {
    console.log(`of the ${manifest.vectors.length}, ${unreviewed.length} carry an upstream promotion marker, i.e. the owning repository has not finished reviewing the expectation itself:`);
    for (const vector of unreviewed) console.log(`  ${vector.id}: promotion=${typeof vector.promotion === 'string' ? vector.promotion : JSON.stringify(vector.promotion)}`);
    console.log('a pass on those vectors says this build agrees with the recorded expectation; it is not evidence that the expectation was reviewed');
  }
  if (skipped.length > 0) {
    console.log('not run, with the reason:');
    for (const line of skipped) console.log(line);
  }
  if (failures.length > 0) {
    console.log('failures:');
    for (const line of failures) console.log(line);
  }
  return { pass, fail, notRun, refused: false };
}

const args = parseArgs(process.argv.slice(2));
if (args.fht === null && args.fhgm === null) {
  console.log(
    'no draft suite given: this is supplemental draft-lane evidence, and it never runs blind.\n'
    + 'pass --fht /path/to/FHT-Specification and/or --fhgm /path/to/FHGM-Specification,\n'
    + 'e.g. git clone https://github.com/FAIR-bioHeaders/FHT-Specification',
  );
  process.exit(3);
}

VERBOSE = args.verbose;
console.log(`node ${process.version}`);
console.log('draft-lane evidence only. The shared acceptance run is `npm run conformance`;');
console.log('nothing below is a released-contract result, and no FHT or FHGM support is claimed.');

// The build's own bytes are checked first, once, before any vector is read.
//
// This is not redundant with `src/drafts.js` refusing a draft whose bytes disagree with
// `drafts/provenance.json`: that refusal happens *inside* a reading, so the runner catches
// it per vector and reports an invalid file. Demonstrated on 2026-11-16 by flipping one
// byte of `drafts/fhgm-model-draft.json`: the run exited 1, which is red, but it printed
// `FHGM: 4 pass, 39 fail` - four agreements with a contract this build no longer holds,
// scored anyway. A count in which some rows are right for the wrong reason is worse than
// no count, because it looks like evidence, so nothing is scored against bytes the
// registry does not recognise.
const localProblems = verifyDraftBytes();
if (localProblems.length > 0) {
  console.error('\nNOTHING SCORED: this build\'s own drafts/ copies do not match drafts/provenance.json.');
  for (const problem of localProblems) {
    console.error(`  ${problem.type} ${problem.part} (drafts/${problem.file}): ${problem.actual === null ? 'the pinned file is missing' : `sha256 ${problem.actual}, recorded ${problem.expected}`}`);
  }
  console.error('the draft bytes this lane would read are not the draft bytes this build names, so every');
  console.error('verdict below would be about something else. Re-pin deliberately (CONTRIBUTING.md,');
  console.error('"Changing the draft lane"); `npm run check:drafts` answers the same question on its own.');
  process.exit(2);
}
console.log('local check: every drafts/ copy matches the digest this build states (nothing is scored against other bytes)');

// Check every requested registry row before running even a different pinned suite.
// A future draft cannot turn missing provenance into labelled but scored evidence.
const requested = [['FHT', args.fht], ['FHGM', args.fhgm]].filter(([, path]) => path !== null);
const missingPins = requested.map(([type]) => draftSuitePin(type)).filter((pin) => !pin.stated || pin.partial);
if (missingPins.length > 0) {
  console.error('\nNOTHING SCORED: every requested draft suite requires a complete suite pin.');
  for (const pin of missingPins) console.error(`  ${pin.type}: ${pin.partial ? 'incomplete' : 'no'} suite pin in drafts/provenance.json`);
  console.error('Record the suite revision, manifest and digest deliberately before scoring; no pin is invented here.');
  process.exit(2);
}

if (requested.every(([, path]) => !existsSync(path))) {
  console.error('NOTHING SCORED: none of the requested suite paths exists.');
  process.exit(3);
}

let totals = { pass: 0, fail: 0, notRun: 0 };
for (const [type, path] of [['FHT', args.fht], ['FHGM', args.fhgm]]) {
  if (path === null) continue;
  if (!existsSync(path)) {
    console.log(`\n=== ${type}: ${path} does not exist - not run, nothing claimed ===`);
    continue;
  }
  const result = runSuite(/** @type {'FHT'|'FHGM'} */ (type), path);
  totals = { pass: totals.pass + result.pass, fail: totals.fail + result.fail, notRun: totals.notRun + result.notRun };
}

console.log(`\nTOTAL draft-lane evidence: ${totals.pass} pass, ${totals.fail} fail, ${totals.notRun} not-run (labelled draft; never counted with the shared ${SHARED_VECTORS})`);
if (refusals.length > 0) {
  console.error(`\n${refusals.length} suite(s) refused, nothing scored against them:`);
  for (const line of refusals) console.error(`  ${line}`);
  console.error('a refused suite means the checkout is not the revision this build pins. Verify it with');
  console.error('`node scripts/ci/suite-pin.mjs --check <checkout>`; re-pin deliberately, never here.');
  process.exitCode = 2;
} else {
  process.exitCode = totals.fail > 0 ? 1 : 0;
}
