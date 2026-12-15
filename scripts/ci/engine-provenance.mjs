#!/usr/bin/env node
/**
 * Network provenance of the pinned engine (CI only; separate from acceptance).
 *
 * `scripts/check-engine-pin.mjs` proves, offline, that the installed
 * `@fair-bioheaders/core` is the build `.github/engine-pin.json` records. This
 * script asks the remaining question, which needs the network: is that build what
 * FAIR-bioHeaders-Tools released?
 *
 * - the pinned tag peels to the pinned commit (`git ls-remote`);
 * - the GitHub release of that tag carries `fair-bioheaders-core-<version>.tgz`,
 *   whose SHA-512 is the pinned npm integrity (the npm tarball and the release
 *   asset are the same bytes).
 *
 * The tarball is written to `--out DIR` so the workflow can verify its SLSA
 * provenance attestation with `gh attestation verify` (a separate step), and
 * `npm audit signatures` checks the registry signature.
 *
 *     node scripts/ci/engine-provenance.mjs --out "$RUNNER_TEMP/engine"
 *
 * Exit 0 when every fact holds, 1 when one does not, 2 when the network could not
 * answer (never a pass).
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const pin = JSON.parse(readFileSync(join(ROOT, '.github', 'engine-pin.json'), 'utf8'));
const outAt = process.argv.indexOf('--out');
const out = outAt >= 0 ? resolve(process.argv[outAt + 1]) : null;

const problems = [];
const facts = [];

let remote;
try {
  remote = execFileSync('git', ['ls-remote', `https://github.com/${pin.repository}.git`, `refs/tags/${pin.tag}`, `refs/tags/${pin.tag}^{}`], { encoding: 'utf8', timeout: 60000 });
} catch (error) {
  console.log(`could not reach ${pin.repository}: ${error.message.split('\n')[0]}`);
  process.exit(2);
}
const refs = new Map(remote.trim().split('\n').filter(Boolean).map((line) => line.split('\t').reverse()));
const peeled = refs.get(`refs/tags/${pin.tag}^{}`) ?? refs.get(`refs/tags/${pin.tag}`);
if (peeled === undefined) problems.push(`${pin.repository} has no tag ${pin.tag}`);
else if (peeled !== pin.commit) problems.push(`${pin.tag} peels to ${peeled}, pinned ${pin.commit}`);
else facts.push(`${pin.tag} peels to ${peeled}`);

const asset = `fair-bioheaders-core-${pin.version}.tgz`;
const url = `https://github.com/${pin.repository}/releases/download/${pin.tag}/${asset}`;
let bytes;
try {
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) {
    if (response.status === 404) problems.push(`the release ${pin.tag} has no asset ${asset}`);
    else {
      console.log(`${url} answered ${response.status}`);
      process.exit(2);
    }
  } else bytes = Buffer.from(await response.arrayBuffer());
} catch (error) {
  console.log(`could not download ${url}: ${error.message}`);
  process.exit(2);
}
if (bytes !== undefined) {
  const integrity = `sha512-${createHash('sha512').update(bytes).digest('base64')}`;
  if (integrity !== pin.integrity) problems.push(`release asset ${asset} is ${integrity}, pinned npm integrity ${pin.integrity}`);
  else facts.push(`release asset ${asset} (${bytes.length} bytes, SHA-256 ${createHash('sha256').update(bytes).digest('hex')}) has the pinned npm integrity`);
  if (out !== null) {
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, asset), bytes);
    facts.push(`written to ${join(out, asset)} for gh attestation verify`);
  }
}

for (const line of facts) console.log(`ok: ${line}`);
if (problems.length === 0) console.log(`engine provenance verified: ${pin.package} ${pin.version} is the ${pin.tag} release of ${pin.repository}`);
else for (const line of problems) console.log(`PROVENANCE MISMATCH: ${line}`);
process.exitCode = problems.length === 0 ? 0 : 1;
