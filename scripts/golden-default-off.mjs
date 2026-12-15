#!/usr/bin/env node
/**
 * Capture the behaviour of the DEFAULT (draft lane off) reading paths.
 *
 * Rule V7 says the opt-in lane changes nothing when it is not chosen. That is a
 * claim about bytes, so it is checked as one: this script runs every vector of
 * the vendored suite (and the three examples) through the default path, hashes
 * each result canonically and writes a golden file; `test/default-gate.test.mjs`
 * recomputes and fails on any difference. Since spec 001 there are two goldens:
 * the engine path of the public API (`test/goldens/default-gate.json`) and the
 * lane-off JavaScript reference (`test/goldens/default-gate-js-reference.json`);
 * see `testutil/default-gate.mjs`.
 *
 *     node scripts/golden-default-off.mjs write     # write both goldens
 *     node scripts/golden-default-off.mjs print     # print the aggregate digests
 *
 * Regenerating a golden is a change to default behaviour: it belongs in its own
 * commit that names the reason (AGENTS.md).
 */

import { writeFileSync } from 'node:fs';

import { DESCRIPTIONS, GOLDENS, compute } from '../testutil/default-gate.mjs';

for (const path of /** @type {Array<'engine'|'js-reference'>} */ (['engine', 'js-reference'])) {
  const { aggregate, vectors, examples } = await compute(path);
  const document = {
    goldenVersion: 2,
    path,
    description: DESCRIPTIONS[path],
    aggregate,
    counts: { vectors: vectors.length, examples: examples.length },
    vectors,
    examples,
  };
  if (process.argv[2] === 'write') writeFileSync(GOLDENS[path], `${JSON.stringify(document, null, 2)}\n`);
  console.log(`${path}: aggregate ${aggregate}, vectors ${vectors.length}, examples ${examples.length}`);
}
