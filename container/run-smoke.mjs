/**
 * Run container smoke tests and enforce missing/zero/skipped required-test guards.
 *
 * Usage: node /opt/fair-bioheaders/run-smoke.mjs /path/to/smoke.mjs
 */

import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const smokePath = resolve(process.argv[2] ?? 'smoke.mjs');
const requiredTests = [
  'installed package inspects valid bytes and reports checksum/release',
  'installed package strip preserves exact payload bytes',
  'invalid bytes produce structured errors without throwing',
  'bundle provenance and required resource files are present',
];

const childEnv = { ...process.env };
for (const key of Object.keys(childEnv)) {
  if (key.startsWith('NODE_TEST')) delete childEnv[key];
}

const result = spawnSync(process.execPath, ['--test', '--test-reporter=tap', smokePath], {
  encoding: 'utf8',
  env: childEnv,
});

if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);

if (result.error) {
  console.error(`smoke runner failed to start: ${result.error.message}`);
  process.exit(1);
}

const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;

function readSummaryField(name) {
  const tap = new RegExp(`^# ${name} (\\d+)$`, 'm').exec(output)?.[1];
  if (tap !== undefined) return Number(tap);
  const spec = new RegExp(`^ℹ ${name} (\\d+)$`, 'm').exec(output)?.[1];
  if (spec !== undefined) return Number(spec);
  const specTree = new RegExp(`^[\\s│]*[ℹ#] ${name} (\\d+)$`, 'mu').exec(output)?.[1];
  if (specTree !== undefined) return Number(specTree);
  return NaN;
}

const summary = {
  tests: readSummaryField('tests'),
  pass: readSummaryField('pass'),
  fail: readSummaryField('fail'),
  skipped: readSummaryField('skipped'),
  cancelled: readSummaryField('cancelled'),
  todo: readSummaryField('todo'),
};

const problems = [];
for (const [key, value] of Object.entries(summary)) {
  if (!Number.isFinite(value)) problems.push(`missing summary field: ${key}`);
}
if (summary.tests !== requiredTests.length) {
  problems.push(`expected ${requiredTests.length} smoke tests, got ${summary.tests}`);
}
if (summary.pass !== requiredTests.length) {
  problems.push(`expected ${requiredTests.length} passing smoke tests, got ${summary.pass}`);
}
if (summary.fail > 0) problems.push(`failing tests: ${summary.fail}`);
if (summary.skipped > 0) problems.push(`skipped tests: ${summary.skipped}`);
if (summary.cancelled > 0) problems.push(`cancelled tests: ${summary.cancelled}`);
if (summary.todo > 0) problems.push(`todo tests: ${summary.todo}`);

const observed = new Set();
for (const line of output.split(/\r?\n/)) {
  const m = /^ok \d+ - (.+)$/.exec(line);
  if (m) observed.add(m[1].trim());
  const notOk = /^not ok \d+ - (.+)$/.exec(line);
  if (notOk) observed.add(notOk[1].trim());
}
for (const name of requiredTests) {
  if (!observed.has(name)) problems.push(`missing required test: ${name}`);
}
for (const name of observed) {
  if (!requiredTests.includes(name)) problems.push(`unexpected test: ${name}`);
}

if (result.status !== 0) problems.push(`node --test exit status: ${result.status}`);

if (problems.length > 0) {
  console.error(`CONTAINER SMOKE GUARD FAILED: ${problems.join('; ')}`);
  process.exit(1);
}

console.log(`CONTAINER SMOKE GUARD OK: ${summary.pass}/${summary.tests} passed, 0 skipped, 0 failed`);
