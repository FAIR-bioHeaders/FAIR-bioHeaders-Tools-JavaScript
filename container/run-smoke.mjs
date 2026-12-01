/**
 * Run container smoke tests and enforce missing/zero/skipped required-test guards.
 *
 * Usage: node /opt/fair-bioheaders/run-smoke.mjs /path/to/smoke.mjs
 */

import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const smokePath = resolve(process.argv[2] ?? 'smoke.mjs');
const result = spawnSync(process.execPath, ['--test', smokePath], {
  encoding: 'utf8',
  env: process.env,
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
const expectedSmokeTests = 4;
if (summary.tests !== expectedSmokeTests) {
  problems.push(`expected ${expectedSmokeTests} smoke tests, got ${summary.tests}`);
}
if (summary.pass !== expectedSmokeTests) {
  problems.push(`expected ${expectedSmokeTests} passing smoke tests, got ${summary.pass}`);
}
if (summary.fail > 0) problems.push(`failing tests: ${summary.fail}`);
if (summary.skipped > 0) problems.push(`skipped tests: ${summary.skipped}`);
if (summary.cancelled > 0) problems.push(`cancelled tests: ${summary.cancelled}`);
if (summary.todo > 0) problems.push(`todo tests: ${summary.todo}`);
if (result.status !== 0) problems.push(`node --test exit status: ${result.status}`);

if (problems.length > 0) {
  console.error(`CONTAINER SMOKE GUARD FAILED: ${problems.join('; ')}`);
  process.exit(1);
}

console.log(`CONTAINER SMOKE GUARD OK: ${summary.pass}/${summary.tests} passed, 0 skipped, 0 failed`);
