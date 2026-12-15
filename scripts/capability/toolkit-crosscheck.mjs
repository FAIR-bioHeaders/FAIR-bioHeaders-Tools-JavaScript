#!/usr/bin/env node
/**
 * Cross-check this library's checksum, verify and strip results against the
 * released Python toolkit's own command line.
 *
 * The reference is the installed `fair-bioheaders` distribution: its
 * `fhr-fasta-validate`, `fhr-gfa-validate` and `fhr-gff3-validate` commands
 * decide validity, and its `*-strip` commands decide the bytes a stripped file
 * holds. This script compares those outputs with this library's, file by file,
 * and prints every disagreement.
 *
 * Without the toolkit it exits 3 and says so; it never reports a pass it did
 * not compute.
 *
 * Known gaps of the published toolkit come from the suite itself, not from this
 * script: the `knownGaps` object of the vendored `toolkit-pin.json` (the same list
 * the Specification's own conformance job passes to `check_conformance.py
 * --known-gaps`). A listed vector is accepted only when the installed toolkit is
 * the pinned version, the toolkit gets the manifest verdict wrong and this
 * library gets it right; a listed vector the toolkit now gets right, a listed id
 * the manifest does not have, or a different installed version is a failure.
 *
 *     FHR_TOOLKIT_BIN=/path/to/.venvs/converter-0.12.0/bin \
 *       node scripts/capability/toolkit-crosscheck.mjs [path/to/conformance ...]
 *
 * Recorded output: `docs/CAPABILITY.md`.
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { inspectFile, stripFile } from '../../src/index.js';
import { accountForGaps, judgeKnownGap, knownGapsFromPin } from './known-gaps.mjs';

const BIN = process.env.FHR_TOOLKIT_BIN ?? null;
if (BIN === null || !existsSync(join(BIN, 'fhr-fasta-validate'))) {
  console.error('set FHR_TOOLKIT_BIN to a bin directory with the released fair-bioheaders installed');
  process.exit(3);
}

const suites = process.argv.slice(2);
if (suites.length === 0) {
  console.error('usage: FHR_TOOLKIT_BIN=... node scripts/capability/toolkit-crosscheck.mjs <conformance dir> [...]');
  process.exit(2);
}

const COMMAND = { fasta: 'fhr-fasta', gfa: 'fhr-gfa', 'fhp-fasta': 'fhr-fasta', fhgff3: 'fhr-gff3' };
// The released toolkit this compares against (0.12.0) reads FHT only as a draft,
// so the released-FHT sub-suite (fht-v0.7.0/) is not compared here.
const CONTAINER = { fasta: 'fasta', gfa: 'gfa', 'fhp-fasta': 'fasta', fhgff3: 'gff3' };
const WORK = mkdtempSync(join(tmpdir(), 'fhr-crosscheck-'));

let compared = 0;
let stripCompared = 0;
const problems = [];
const policyChanges = new Map(JSON.parse(readFileSync(fileURLToPath(new URL('../../reader-policy/retirement-crosswalk.json',import.meta.url)),'utf8')).cases.filter(x=>x.expected==='valid').map(x=>[x.id,x.oldSha256]));
const policyObserved=[];
const expectedPolicy=new Set();
const knownGapsObserved = [];
/** @type {Array<{id: string, reason: string}>} */
const knownGapsNotApplicable = [];

/** The installed toolkit's version, read from the environment the CLI runs in. */
function installedToolkitVersion() {
  const python = ['python', 'python3'].map((name) => join(BIN, name)).find((path) => existsSync(path));
  if (python === undefined) return null;
  try {
    return execFileSync(python, ['-c', "import importlib.metadata as m; print(m.version('fair-bioheaders'))"], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}
const installedVersion = installedToolkitVersion();

/**
 * The suite's gap list for the pinned toolkit release, or none.
 *
 * @param {string} suite
 * @param {Array<{id: string}>} vectors
 * @returns {Record<string, string>}
 */
function knownGapsOf(suite, vectors) {
  const path = join(suite, 'toolkit-pin.json');
  const pin = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
  const { gaps, problems: listProblems } = knownGapsFromPin(pin, installedVersion, new Set(vectors.map((vector) => vector.id)));
  problems.push(...listProblems.map((line) => `${suite}/${line}`));
  return gaps;
}

for (const suite of suites) {
  const manifest = JSON.parse(readFileSync(join(suite, 'manifest.json'), 'utf8'));
  const knownGaps = knownGapsOf(suite, manifest.vectors);
  /** @type {Set<string>} gaps this run compared, whatever the outcome */
  const reached = new Set();
  for (const vector of manifest.vectors) {
    if (!(vector.format in COMMAND)) continue;
    const path = join(suite, vector.file);
    if (vector.compressed) continue; // the toolkit reads plain and BGZF; this pair is checked by the vectors themselves
    if (vector.id in knownGaps) reached.add(vector.id);
    const byteQualified = policyChanges.get(vector.id) === createHash('sha256').update(readFileSync(path)).digest('hex');
    if(byteQualified)expectedPolicy.add(vector.id);
    const prefix = COMMAND[vector.format];
    compared += 1;

    let toolkitSaysValid;
    try {
      execFileSync(join(BIN, `${prefix}-validate`), [path], { stdio: ['ignore', 'pipe', 'pipe'] });
      toolkitSaysValid = true;
    } catch (error) {
      if (error && typeof error.status === 'number') toolkitSaysValid = false;
      else {
        problems.push(`${vector.id}: could not run ${prefix}-validate: ${String(error.message).split('\n')[0]}`);
        continue;
      }
    }
    const reading = await inspectFile(path, { container: CONTAINER[vector.format] });
    if (vector.id in knownGaps) {
      const judged = judgeKnownGap(vector, toolkitSaysValid, reading.valid);
      if (judged.observed) knownGapsObserved.push(vector.id);
      else problems.push(`${judged.problem} (${reading.errors.join('; ')})`);
    } else if (reading.valid !== toolkitSaysValid) {
      if(byteQualified&&toolkitSaysValid&&!reading.valid&&reading.diagnostics.some(d=>d.severity==='error'&&d.rule==='R4')){
        policyObserved.push(vector.id);
      }else problems.push(`${vector.id}: toolkit valid=${toolkitSaysValid}, this library valid=${reading.valid} (${reading.errors.join('; ')})`);
    }

    if (toolkitSaysValid) {
      const out = join(WORK, `${vector.id}.stripped`);
      execFileSync(join(BIN, `${prefix}-strip`), [path, out]);
      const theirs = new Uint8Array(readFileSync(out));
      const ours = await stripFile(path, { container: CONTAINER[vector.format] });
      stripCompared += 1;
      if (theirs.length !== ours.length || !theirs.every((byte, index) => byte === ours[index])) {
        problems.push(`${vector.id}: strip differs (toolkit ${theirs.length} bytes, this library ${ours.length} bytes)`);
      }
    }
  }
  const accounted = accountForGaps(knownGaps, manifest.vectors, reached, new Set(Object.keys(COMMAND)));
  knownGapsNotApplicable.push(...accounted.notApplicable);
  problems.push(...accounted.problems);
}

for(const id of expectedPolicy)if(!policyObserved.includes(id))problems.push(`${id}: pinned historical reader no longer exhibits the recorded D9 difference; revise dated differential evidence`);
rmSync(WORK, { recursive: true, force: true });

console.log(`adopted D9 differences against the pinned historical reader (${policyObserved.length}): ${policyObserved.join(', ')}`);
console.log(`known gaps of the pinned toolkit ${installedVersion ?? '(version unknown)'} from the suite's toolkit-pin.json, observed (${knownGapsObserved.length}): ${knownGapsObserved.join(', ')}`);
for (const { id, reason } of knownGapsNotApplicable) console.log(`  known gap not applicable here: ${id}: ${reason}`);
console.log(`validity compared on ${compared} vectors; strip compared on ${stripCompared} valid vectors`);
if (problems.length === 0) console.log('no unexplained disagreements with the pinned historical toolkit; D9 differences are explicit above');
else {
  console.log(`disagreements (${problems.length}):`);
  for (const line of problems) console.log(`  ${line}`);
}
process.exitCode = problems.length === 0 ? 0 : 1;
