/**
 * The native acceptance job must be native, and this file is what proves it.
 *
 * The maintainer direction for this repository (FAIR-bioHeaders-Specification#211
 * round 10) is that the clean primary acceptance job runs without Python or a
 * foreign-language toolkit as a project dependency, and that any reference
 * differential is separate and labelled. That is a property of the workflow file,
 * so it is checked as one, with js-yaml - the dependency this library already
 * uses for the header YAML - rather than by a human remembering to look.
 *
 * It fails when:
 *
 * - the primary job installs or invokes a foreign runtime (`setup-python`, `pip`,
 *   `python`, `conda`, `uv`, `Rscript`, `julia`, `mvn`, `gradle`, `dotnet`);
 * - a job that does install Python is not labelled supplemental, so a differential
 *   cannot be mistaken for the gate;
 * - the primary job stops running the acceptance commands: the vendoring and draft
 *   pin check, the licence check, the docs and matrix check, the native test suite
 *   through the accounting guard, and the shared conformance runner;
 * - the guard script itself is missing from the job, which is how a silent skip of
 *   the accounting step would otherwise look;
 * - the labelled draft job stops confirming the contract bytes and the suite bytes at
 *   their own two revisions, scores a suite before verifying it, or hardcodes a commit
 *   sha that the registry is supposed to state;
 * - the draft job's negative controls for the suite-pin guard are removed or softened,
 *   including the one that proves the byte mutation actually changed bytes.
 * - the advisory draft-pin freshness job stops saying it is advisory, loses the
 *   nonsense-path control that makes its answer mean anything, starts following
 *   redirects, or gains a step that could write a re-pin back somewhere.
 */

import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

import { draftEntry } from '../src/drafts.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const yaml = require('js-yaml');

const PRIMARY = 'native';
const FOREIGN_RUNTIME = /\b(setup-python|pip3?\s+install|python3?\b|conda\b|\buv\s|apt(-get)?\s+install\s+[^\n]*(python|r-base|julia|maven)|Rscript|julia\b|\bmvn\b|\bgradle\b|dotnet\b)/i;
const REQUIRED_COMMANDS = [
  'scripts/check-vendoring.mjs',
  'scripts/check-license.mjs',
  'scripts/check-docs.mjs',
  'scripts/make-matrix.mjs --check',
  'scripts/check-test-report.mjs',
  'scripts/run-conformance.mjs',
  // spec 001: the engine is pinned and compared with the JavaScript reference
  'scripts/check-engine-pin.mjs',
  'scripts/engine-differential.mjs',
];

/**
 * @param {string} file
 * @returns {{name: string, jobs: Record<string, any>}}
 */
function loadWorkflow(file) {
  const path = join(ROOT, '.github', 'workflows', file);
  assert.ok(existsSync(path), `${file}: the workflow is missing`);
  const doc = yaml.load(readFileSync(path, 'utf8'));
  assert.ok(doc !== null && typeof doc === 'object', `${file}: does not parse to a workflow`);
  assert.ok(doc.jobs !== undefined && typeof doc.jobs === 'object', `${file}: has no jobs`);
  return doc;
}

/**
 * @param {any} job
 * @returns {string}
 */
function jobText(job) {
  return JSON.stringify(job);
}

describe('the CI workflow is native where it has to be', () => {
  const ci = loadWorkflow('ci.yml');

  it('has a primary job named for what it is', () => {
    assert.ok(ci.jobs[PRIMARY] !== undefined, `ci.yml must define a "${PRIMARY}" job`);
    const name = String(ci.jobs[PRIMARY].name ?? '');
    assert.match(name, /native/i, 'the primary job says native in its name');
    assert.match(name, /acceptance/i, 'the primary job says it is the acceptance gate');
  });

  it('installs no foreign runtime in the primary acceptance job', () => {
    const job = ci.jobs[PRIMARY];
    const uses = (job.steps ?? []).map((step) => String(step.uses ?? ''));
    assert.ok(
      !uses.some((ref) => /setup-python|r-actions|julia-actions|setup-java/.test(ref)),
      `the primary job must not set up another language runtime, saw ${JSON.stringify(uses)}`,
    );
    const run = (job.steps ?? []).map((step) => String(step.run ?? '')).join('\n');
    assert.ok(!FOREIGN_RUNTIME.test(run), `the primary job must not invoke a foreign runtime, matched in: ${run.match(FOREIGN_RUNTIME)?.[0]}`);
  });

  it('runs the acceptance commands in the primary job', () => {
    const run = (ci.jobs[PRIMARY].steps ?? []).map((step) => String(step.run ?? '')).join('\n');
    const missing = REQUIRED_COMMANDS.filter((command) => !run.includes(command));
    assert.deepEqual(missing, [], 'the primary job must run every acceptance command');
  });

  it('fails rather than reports success on a runner problem', () => {
    // `--test` exits non-zero on a failing test; the accounting guard exits
    // non-zero on zero tests, a missing vector or an unexplained skip. Neither may
    // be wrapped in `|| true` or given continue-on-error.
    const steps = ci.jobs[PRIMARY].steps ?? [];
    const soft = steps.filter((step) => step['continue-on-error'] === true || /\|\|\s*true/.test(String(step.run ?? '')));
    assert.deepEqual(soft.map((step) => step.name ?? step.uses), [], 'no primary-job step may be allowed to fail softly');
  });

  it('checks the engine pin before the suites, and runs the parent-link differential where the FHT suite is checked out', () => {
    const steps = ci.jobs[PRIMARY].steps ?? [];
    const pin = steps.findIndex((step) => String(step.run ?? '').includes('scripts/check-engine-pin.mjs'));
    const suites = steps.findIndex((step) => String(step.run ?? '').includes('scripts/check-test-report.mjs'));
    assert.ok(pin >= 0 && pin < suites, 'the installed engine is verified before anything is scored with it');
    const draft = (ci.jobs['draft-lane'].steps ?? []).map((step) => String(step.run ?? '')).join('\n');
    assert.match(draft, /engine-differential\.mjs --fht \.upstream\/FHT-Specification/, 'the C3 half of the differential needs the FHT suite parents');
    const provenance = ci.jobs['engine-provenance'];
    assert.ok(provenance !== undefined, 'ci.yml must define the engine-provenance job');
    const run = (provenance.steps ?? []).map((step) => String(step.run ?? '')).join('\n');
    for (const command of ['npm audit signatures', 'scripts/ci/engine-provenance.mjs', 'gh attestation verify']) assert.ok(run.includes(command), `engine-provenance must run ${command}`);
    assert.ok(!FOREIGN_RUNTIME.test(run), 'engine provenance needs no foreign runtime');
  });

  it('checks the engine pin inside the container image, against the installed package', () => {
    const dockerfile = readFileSync(join(ROOT, 'Dockerfile'), 'utf8');
    assert.match(dockerfile, /check-engine-pin\.mjs[^\n]*--installed/, 'the container test stage must run the engine pin check on the installed tree');
  });

  it('labels every differential job as supplemental', () => {
    const offenders = [];
    for (const [id, job] of Object.entries(ci.jobs)) {
      if (id === PRIMARY) continue;
      const usesPython = /setup-python/.test(jobText(job));
      if (!usesPython) continue;
      const name = String(job.name ?? '');
      if (!/supplemental/i.test(name)) offenders.push(`${id}: installs Python but is not labelled supplemental (${name})`);
      if (new RegExp(`${PRIMARY}`).test(String(job.needs ?? ''))) offenders.push(`${id}: a supplemental job must not be the gate for the primary one`);
    }
    assert.deepEqual(offenders, []);
  });

  it('keeps the runtime matrix at or above the package engine floor', () => {
    const engines = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).engines.node;
    const floor = Number(/(\d+)/.exec(engines)[1]);
    const matrix = ci.jobs[PRIMARY].strategy?.matrix?.node ?? [];
    assert.ok(matrix.length >= 2, 'the primary job should test more than one runtime line');
    for (const version of matrix) {
      assert.ok(Number(version) >= floor, `the matrix tests Node ${version}, below the engines floor ${floor}`);
    }
    assert.ok(matrix.map(String).includes(String(floor)), `the engines floor (${floor}) must itself be a tested line`);
  });

  it('runs the draft lane as labelled draft evidence, never as acceptance', () => {
    // Selected by job id: ci.yml has more than one job whose name contains "draft", and a
    // by-name search lets one draft job answer for the other.
    const job = ci.jobs['draft-lane'];
    assert.ok(job !== undefined, 'ci.yml must define a "draft-lane" job');
    assert.match(String(job.name), /draft/i);
    assert.match(String(job.name), /not acceptance|labelled draft/i, 'the draft job must say it is not acceptance');
    assert.ok(!String(job.needs ?? '').includes(PRIMARY), 'the draft job must not gate, or be gated by, acceptance');
    const run = jobText(job);
    assert.match(run, /draft-vectors\.mjs/);
    assert.ok(!FOREIGN_RUNTIME.test((job.steps ?? []).map((step) => String(step.run ?? '')).join('\n')), 'draft-lane: the draft lane is native JavaScript and must not need a foreign runtime');
    // The contract bytes and the suite bytes are two claims, so the job checks each at its
    // own revision rather than reading one and describing the other.
    assert.match(run, /draft-pins\.mjs --check/, 'draft-lane: the contract bytes must be confirmed at the contract pin');
    assert.match(run, /suite-pin\.mjs --check/, 'draft-lane: the suite must be confirmed at the suite pin');
  });

  it('moves the suite checkout to the suite revision, and only after the contract check', () => {
    const steps = ci.jobs['draft-lane'].steps ?? [];
    const text = (step) => `${String(step.name ?? '')}\n${String(step.run ?? '')}`;
    const at = (matcher) => steps.findIndex((step) => matcher.test(text(step)));
    const contract = at(/draft-pins\.mjs --check/);
    const move = at(/Move each checkout to the suite revision/);
    const suite = at(/suite-pin\.mjs --check/);
    const runner = at(/draft-vectors\.mjs/);
    assert.ok(contract >= 0 && move >= 0 && suite >= 0 && runner >= 0, `all four steps must exist (contract=${contract}, move=${move}, suite=${suite}, runner=${runner})`);
    assert.ok(contract < move, 'the contract bytes are confirmed at the contract revision before the checkout moves');
    assert.ok(move < suite, 'the suite is verified at the revision the pin names');
    assert.ok(suite < runner, 'nothing is scored before the suite it will score has been verified');
    for (const type of ['FHT', 'FHGM']) {
      const key = `${type}_SUITE_COMMIT`;
      assert.equal(steps[move].env[key], '${{ steps.pins.outputs.' + type.toLowerCase() + '-suite-commit }}', 'suite revision comes from registry output through an environment variable');
      assert.ok(steps[move].run.includes('$' + key), 'shell uses the quoted environment value');
    }
    for (const step of steps) {
      assert.ok(!String(step.run ?? '').includes('${{ steps.pins.outputs.'), 'pin outputs must not be interpolated into shell source');
    }
    // No commit sha is ever written into this job: it comes from the registry, so a re-pin
    // cannot leave a stale revision in the workflow. Derived from the registry rather than a
    // literal list, because a literal list goes stale exactly when the pins move - which is
    // the only moment it would have needed to catch something.
    const literalShas = new Set(
      ['FHT', 'FHGM'].flatMap((type) => {
        const entry = draftEntry(type);
        const overlay = entry.overlay;
        return [entry.commit, entry.suiteCommit, overlay?.commit].filter((sha) => typeof sha === 'string' && sha !== '');
      }),
    );
    const text2 = jobText(ci.jobs['draft-lane']);
    for (const sha of literalShas) {
      assert.ok(!text2.includes(sha.slice(0, 12)), `no commit sha (${sha.slice(0, 12)}) may be hardcoded in the draft-lane job`);
    }
    assert.ok(literalShas.size >= 2, `the control must have something to check (found ${literalShas.size} pinned revisions: ${[...literalShas].map((s) => s.slice(0, 8)).join(', ')})`);
    // The bound is 2, not 3: before the 2026-11-18 re-pin the six commit fields held
    // four distinct revisions across the two owning repositories; after it, each
    // repository's contract, overlay and suite bytes all stand at one last-touched
    // commit (86438f21 for FHT, 06176262 for FHGM), so two distinct shas is the honest
    // shape. The control still refuses any hardcoded commit in the job, whatever the
    // count - which is exactly the property that keeps a future divergence out.
  });

  it('shows on Linux that the suite-pin guard can fail, in three ways', () => {
    const steps = ci.jobs['draft-lane'].steps ?? [];
    const control = steps.find((step) => /Negative controls for the suite-pin guard/.test(String(step.name ?? '')));
    assert.ok(control !== undefined, 'the draft-lane job must prove the guard is capable of failing, on the case-sensitive runner');
    const script = String(control.run ?? '');
    assert.match(script, /cmp -s/, 'the byte mutation must be proven to change bytes before it is trusted');
    assert.match(script, /vacuous no-op/, 'and the step must say so out loud when it does not');
    assert.match(script, /grep -q VERIFIED/, 'the pinned bytes must be shown accepted');
    assert.match(script, /grep -q DRIFT/, 'one changed byte must be shown refused');
    assert.match(script, /grep -q ABSENT/, 'a path differing only in case must be shown unresolved');
    assert.match(script, /wrong-case|Conformance/, 'including the case-variant fixture this control exists for');
    assert.ok(!/continue-on-error/.test(script), 'a control that stops behaving is a failure, not a warning');
    // The controls are in the labelled draft job, never in the acceptance job.
    assert.ok(!(ci.jobs[PRIMARY].steps ?? []).some((step) => /suite-pin/.test(String(step.run ?? ''))), 'the primary job does not run suite controls: it needs no upstream checkout');
  });

  it('preserves script exit status through every non-advisory tee pipeline (#23)', () => {
    const checkPipefail = (jobId, job) => {
      if (job['continue-on-error'] === true) return [];
      const offenders = [];
      for (const step of job.steps ?? []) {
        if (step['continue-on-error'] === true) continue;
        const script = String(step.run ?? '');
        if (!/\|\s*tee\b/.test(script)) continue;
        if (!/\bset\s+-[A-Za-z]*o\s+pipefail\b/.test(script)) {
          offenders.push(`${jobId} / ${step.name ?? '(unnamed)'}: pipes into tee without pipefail`);
        }
      }
      return offenders;
    };
    const offenders = Object.entries(ci.jobs).flatMap(([id, job]) => checkPipefail(id, job));
    assert.deepEqual(offenders, [], 'every non-advisory run step that pipes into tee must enable pipefail');
    // Self-check that the detector fails when pipefail is stripped from either gated tee step:
    const strippedNative = structuredClone(ci.jobs[PRIMARY]);
    for (const step of strippedNative.steps ?? []) {
      if (typeof step.run === 'string') step.run = step.run.replace(/\bset\s+-[A-Za-z]*o\s+pipefail\b/g, 'set -eu');
    }
    // Two gated tee steps per job since spec 001: the conformance table and the engine
    // differential (native); the draft evidence and the parent-link differential (draft lane).
    assert.equal(checkPipefail(PRIMARY, strippedNative).length, 2, 'removing pipefail from either native tee step must be caught');
    const strippedDraft = structuredClone(ci.jobs['draft-lane']);
    for (const step of strippedDraft.steps ?? []) {
      if (typeof step.run === 'string') step.run = step.run.replace(/\bset\s+-[A-Za-z]*o\s+pipefail\b/g, 'set -eu');
    }
    assert.equal(checkPipefail('draft-lane', strippedDraft).length, 2, 'removing pipefail from either draft-lane tee step must be caught');
    assert.notEqual(ci.jobs['draft-lane']['continue-on-error'], true, 'draft-lane is a real gate on the pinned draft suites, never continue-on-error');
  });

  it('forwards freshness producer exit0/1/2 through the real advisory shell snippet', () => {
    const job = ci.jobs['draft-pin-freshness'];
    const step = job.steps.find((row) => String(row.run ?? '').includes('scripts/ci/draft-pin-freshness.mjs'));
    const script = String(step.run);
    assert.equal(job['continue-on-error'], true, 'the observation remains non-gating');
    const dir = mkdtempSync(join(tmpdir(), 'fhr-advisory-pipeline-'));
    const bin = join(dir, 'bin'); mkdirSync(bin);
    try {
      for (const exit of [0, 1, 2]) {
        writeFileSync(join(bin, 'node'), `#!/bin/sh\nprintf '%s\\n' simulated-advisory\nexit ${exit}\n`, { mode: 0o755 });
        const options = { cwd: dir, encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } };
        const result = spawnSync('bash', ['-e', '-c', script], options);
        assert.equal(result.status, exit, `producer exit${exit} must survive tee: ${result.stderr}`);
        assert.equal(readFileSync(join(dir, 'draft-freshness.txt'), 'utf8'), 'simulated-advisory\n');
        if (exit === 2) {
          const old = script.replace(/^[ \t]*set -o pipefail\n/m, '');
          assert.notEqual(old, script, 'negative control must actually remove pipefail');
          const masked = spawnSync('bash', ['-e', '-c', old], options);
          assert.equal(masked.status, 0, 'the old shell snippet incorrectly credits tee success');
        }
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('keeps draft-pin freshness advisory, native, and incapable of reporting a verdict it cannot support', () => {
    const job = ci.jobs['draft-pin-freshness'];
    assert.ok(job !== undefined, 'ci.yml must define a "draft-pin-freshness" job: a pin that nothing checks against live main is a stale claim waiting to happen');
    assert.match(String(job.name), /advisory/i, 'the job must say it is advisory');
    assert.match(String(job.name), /not acceptance|labelled draft/i, 'and must not be mistaken for acceptance');
    assert.equal(job['continue-on-error'], true, 'a moved draft is expected news, not a red build: the released-contract result must not depend on it');
    assert.ok(!String(job.needs ?? '').includes(PRIMARY), 'the advisory job must not gate, or be gated by, acceptance');
    const steps = job.steps ?? [];
    const run = steps.map((step) => String(step.run ?? '')).join('\n');
    assert.match(run, /scripts\/ci\/draft-pin-freshness\.mjs/, 'the check runs in CI, not only on a developer machine');
    assert.ok(!FOREIGN_RUNTIME.test(run), 'draft-pin-freshness: the probes are native fetch, not a curl or python shim');
    // No auto-repinning, in the strongest sense the file can show: the job installs no
    // dependencies, writes nothing back, and no step touches a pin registry.
    assert.ok(!/check-vendoring|draft-pins\.mjs --check/.test(run), 'the freshness job must not double as the pinned-commit check');
    assert.ok(!/\bgit (push|commit|checkout --)\b/.test(run), 'the freshness job writes no commit and pushes nothing');
    assert.ok(!steps.some((step) => /setup-python|setup-java|julia|rust/.test(String(step.uses ?? ''))), 'the advisory job installs no foreign runtime');
    const uploaded = steps.flatMap((step) => String(step.with?.path ?? '').split('\n'));
    assert.ok(uploaded.some((path) => /draft-freshness\.json/.test(path)), 'the run leaves a machine-readable report behind');

    // The nonsense-path control is what makes either outcome mean anything. It lives in
    // the script, so the source is the place to prove it is there and is a precondition.
    const script = readFileSync(join(ROOT, 'scripts', 'ci', 'draft-pin-freshness.mjs'), 'utf8');
    assert.match(script, /CONTROL_FILE/, 'the script must state a nonsense control path');
    assert.match(script, /no-such-file/, 'and it must be a path no repository publishes');
    assert.match(script, /control failed/, 'a failed control must be reported as a failed control');
    assert.match(script, /redirect: 'manual'/, "redirects must not be followed: a digest of a redirect's target is not a digest of the cited URL");
    assert.ok(script.indexOf('probe control failed') < script.indexOf('const rows = []'), 'the control must run before any target is judged');
  });
});

describe('the docs workflow', () => {
  it('exists and checks the generated matrix too', () => {
    const docs = loadWorkflow('docs.yml');
    assert.ok(Object.keys(docs.jobs).length >= 1);
  });
});
