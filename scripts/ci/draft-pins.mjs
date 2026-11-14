#!/usr/bin/env node
/**
 * CI glue for the draft-lane job: read the pins this build carries, and check the
 * draft bytes of a checked-out development repository against them.
 *
 * The substantive checks live here rather than in inline shell, so they can be
 * run - and their failure messages read - the same way locally:
 *
 *     node scripts/ci/draft-pins.mjs --github-output
 *     node scripts/ci/draft-pins.mjs --check .upstream/FHT-Specification .upstream/FHGM-Specification
 *     node scripts/ci/draft-pins.mjs --check-suite .upstream/FHT-Specification .upstream/FHGM-Specification
 *     node scripts/ci/draft-pins.mjs
 *
 * `--check` compares the contract file at the given checkout against the pinned digest and
 * exits 1 on drift. It does not fetch anything and does not care which branch the
 * checkout is on: the job checks out the pinned commit, and this confirms it.
 *
 * `--check-suite` asks the other question, at the other revision: does the development
 * suite manifest in that checkout match the suite pin, declare the vector count this build
 * quotes, and use the current rule ids? Contract bytes and suite move independently, so the
 * two checks are run against two checkouts of the same repository.
 */

import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DRAFT_TYPES, draftEntry, verifySuiteManifest } from '../../src/drafts.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Where each draft contract sits, relative to a checkout of its owning repository. */
function pathInCheckout(type) {
  return draftEntry(type).sourcePath;
}

const args = process.argv.slice(2);

if (args.includes('--github-output')) {
  const lines = [];
  for (const type of DRAFT_TYPES) {
    const entry = draftEntry(type);
    const key = type.toLowerCase();
    lines.push(`${key}-commit=${entry.commit}`);
    lines.push(`${key}-repo=${entry.repository}`);
    lines.push(`${key}-path=${entry.sourcePath}`);
    lines.push(`${key}-sha256=${entry.sha256}`);
    // The suite moves on its own revision. For FHT the contract pin predates the
    // C1-C3 rename, so checking the suite out at the contract commit would run
    // retired labels while this build's prose quotes the current ones.
    lines.push(`${key}-suite-commit=${entry.suiteCommit}`);
    lines.push(`${key}-suite-manifest=${entry.suiteManifest}`);
    lines.push(`${key}-suite-sha256=${entry.suiteManifestSha256}`);
    lines.push(`${key}-suite-vectors=${entry.suiteVectors}`);
  }
  const output = process.env.GITHUB_OUTPUT;
  console.log(lines.join('\n'));
  if (output) {
    // Appending rather than writing: a step may already have put keys in the file.
    appendFileSync(output, `${lines.join('\n')}\n`);
  }
  process.exitCode = 0;
} else if (args[0] === '--check') {
  const targets = args.slice(1);
  if (targets.length !== DRAFT_TYPES.length) {
    console.error(`--check wants one checkout path per pinned draft (${DRAFT_TYPES.join(', ')}), got ${targets.length}`);
    process.exit(2);
  }
  let drift = 0;
  DRAFT_TYPES.forEach((type, index) => {
    const entry = draftEntry(type);
    const path = join(resolve(targets[index]), pathInCheckout(type));
    if (!existsSync(path)) {
      console.error(`${type}: ${path} is not in that checkout`);
      drift += 1;
      return;
    }
    const actual = createHash('sha256').update(readFileSync(path)).digest('hex');
    const same = actual === entry.sha256;
    console.log(`${type}: pinned ${entry.sha256.slice(0, 16)}… at ${entry.commit.slice(0, 12)}, checkout ${actual.slice(0, 16)}… ${same ? 'MATCH' : 'DRIFT'}`);
    if (!same) drift += 1;
  });
  if (drift > 0) {
    console.error(`${drift} draft pin(s) do not match the checked-out bytes: the lane would read something other than what it names`);
    process.exit(1);
  }
  console.log('every checked-out draft byte string matches the pin this build states');
} else if (args[0] === '--check-suite') {
  // The suite question is separate from the contract question and is asked at a different
  // revision: `--check` confirms the bytes the lane compiles, this confirms the manifest whose
  // rule ids and vector count this build quotes. The logic is src/drafts.js verifySuiteManifest().
  const targets = args.slice(1);
  if (targets.length !== DRAFT_TYPES.length) {
    console.error(`--check-suite wants one checkout path per pinned draft (${DRAFT_TYPES.join(', ')}), got ${targets.length}`);
    process.exit(2);
  }
  let drift = 0;
  DRAFT_TYPES.forEach((type, index) => {
    const entry = draftEntry(type);
    const check = verifySuiteManifest(resolve(targets[index]), type);
    const digest = check.actual === null ? 'unreadable' : `${check.actual.slice(0, 16)}…`;
    console.log(
      `${type}: suite ${entry.suiteManifest} pinned ${entry.suiteManifestSha256.slice(0, 16)}… at ${entry.suiteCommit.slice(0, 12)}, checkout ${digest}, vectors ${check.vectors ?? '-'} of ${entry.suiteVectors}, rules ${check.rules.join(',') || '-'}`,
    );
    for (const problem of check.problems) {
      console.error(`  ${problem}`);
    }
    drift += check.problems.length;
  });
  if (drift > 0) {
    console.error(`${drift} suite problem(s): the draft-lane evidence would not describe the suite it ran`);
    process.exit(1);
  }
  console.log('every checked-out suite manifest matches the suite pin this build states, in the current rule labels');
} else {
  for (const type of DRAFT_TYPES) {
    const entry = draftEntry(type);
    console.log(`${type}\t${entry.repository}\tcontract ${entry.commit}\t${entry.sha256}\t${entry.sourcePath}`);
    console.log(`${type}\t${entry.repository}\tsuite    ${entry.suiteCommit}\t${entry.suiteManifestSha256}\t${entry.suiteManifest} (${entry.suiteVectors} vectors, rules ${entry.suiteRules.join(',')})`);
  }
}
