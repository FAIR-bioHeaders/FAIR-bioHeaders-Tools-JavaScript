# Implementation Plan: Route the toolkit's checks through `@fair-bioheaders/core`

**Branch**: `spec/engine-core` | **Date**: 2026-12-15 | **Spec**: [spec.md](spec.md)
**Input**: spec.md, [research.md](research.md), [contracts/engine-api.md](contracts/engine-api.md)

## Summary

Add `@fair-bioheaders/core` (exact pin) as the package's rule engine. Replace
the synchronous reader with an async-first API whose inspect, stream and
strip functions call the engine (`verify`, `stream`, `validate`, `strip`,
`stripChunks`), loaded once through a shared promise. Keep the current
JavaScript rule path, unexported, as the reference of a differential CI job
that compares both on every vector and fails on any undeclared difference,
until the maintainers retire it (OD-6). Pin the engine in
`.github/engine-pin.json` and check it with a native JavaScript script, as
Tools-Python does. OD-1 to OD-6 were answered on 2026-12-15 (spec.md,
Clarifications); phases 1 to 6 below are implemented on this branch as
separate commits, phase 7 (OD-6) is deferred.

## Technical Context

**Language/Version**: JavaScript (ESM), Node.js >= 20 (tested 20.19.4, 22.24.0, 24.22.2)
**Primary Dependencies**: `@fair-bioheaders/core` 0.9.0 (Wasm interface 0.10);
`ajv` 8.20.0, `ajv-formats` 3.0.1, `js-yaml` 5.5.0 only while the JS
reference and the V7 lane remain
**Storage**: files; the engine never touches them
**Testing**: `node --test`, `scripts/check-test-report.mjs` accounting,
`scripts/run-conformance.mjs`, new `scripts/engine-differential.mjs`
**Target Platform**: Node on Linux/macOS/Windows; the Alpine container
**Performance Goals**: first use < 100 ms; streaming >= 80% of current
throughput (research R7, R8)
**Constraints**: no Python in primary acceptance; no build step; no run-time
fetch; `package.json` version stays 0.0.0; vendored directories read-only
**Scale/Scope**: 80 current exports; 254 + 228 + 78 + 64 + 3 compared inputs

## Constitution Check

The repository has no `.specify/memory/constitution.md`; AGENTS.md governs.

| AGENTS.md rule | Status |
| --- | --- |
| "nothing shells out to Python or loads WebAssembly" | rewritten in the same change (OD-1 (a), FR-015) |
| Federation table "Does not use the Rust backend" | owned by Specification; not edited here, listed as a follow-up for the PR body |
| Native language boundary: shared Rust core permitted | compatible (the engine is the shared Rust core as Wasm, no Rust toolchain needed) |
| Vendored `schemas/`, `conformance/`, `examples/`, `drafts/`, `reader-policy/` read-only | kept; the v0.8.0 re-vendor (OD-2) is its own commit, byte-exact, with provenance |
| Default-gate golden regeneration needs its own reason | FR-016: one commit naming this feature |
| V7 lane rules (opt-in, pinned, loud, no release form) | kept for FHGM; FHT is released (OD-2), so the release-form guard no longer applies to FHT, while the FHT draft lane keeps its pin, opt-in and warning |
| Test accounting, declared not-run JSON-LD/microdata | kept (FR-007) |
| `package.json` version 0.0.0, no publication | kept |
| Licences verified from installed packages | MPL-2.0 + notices recorded (research R0); `scripts/check-license.mjs` extended to list the dependency |

## Design

### Engine loader (`src/engine.js`)

- `let pending = null; export function load() { return (pending ??= start()); }`
  where `start()` awaits `FhCore.load()`, checks the identity against
  constants generated from `.github/engine-pin.json` (version, Wasm
  interface, engine, ABI, spec commit), creates one `Engine` with the default
  options and resets `pending` to `null` if any step rejects.
- `withEngine(fn)`: awaits `load()`, runs `fn(engine)`; on `FhError` 9 it
  frees the instance and clears `pending`, then rethrows as `EngineError`.
- A second engine with `draft_lanes: ['fht']` is created lazily only if OD-4
  routes the FHT draft lane through the engine.

### Readers (`src/reader.js`, rewritten)

- `inspectBytes`: `verify(bytes, {container})` → `Reading` v2.
- `inspectStream`/`inspectFile`: `engine.stream({container})`; each chunk is
  fed with `feed()` (stop on `complete`), then `finish()`, `free()` in
  `finally`. Gzip/BGZF is the engine's (no `node:zlib` in this path).
- `stripBytes`: `strip()`; `rejected` → `StripRejected`.
- `stripFileTo`: temp file opened `wx`, `stripChunks(createReadStream(input),
  piece => handle.write(piece))`, rename on success, remove on any failure
  (also after `FhStripRejected`, which may follow partial output).
- `validateMetadata`: `validate(text, {container: metadata-json|yaml})`.
- R13 precision warning: scan integer tokens of `report.json` outside
  strings; any with more than 15 significant digits whose parsed value is not
  a safe integer adds the warning (FR-011).
- The V7 lane (OD-4(a)): a reading with `drafts` keeps calling the JS lane
  code, which keeps its own pins and evidence jobs.

### JS reference (kept in place, not exported for engine operations)

Decided during implementation: the rule modules (`scan.js`, `lines.js`,
`checksum.js`, `yaml.js`, `scalars.js`, `selection.js`, `validate.js`,
`registry.js`) stay where they are, because the rule-V7 lane, FHGM and C3,
which remain JavaScript run-time code in this feature (OD-4 staged), import
them; moving them under `src/reference/` would only add cross-directory
imports in both directions. The former `reader.js` becomes
`src/js-reader.js`: the JavaScript reading used by the V7 lane and by the
differential, reachable from the public API only through an explicit
`drafts` option. The rule-level helpers leave `src/index.js`. Deleting the
JavaScript rule path is OD-6.

### Pin and supply chain

- `.github/engine-pin.json` and `scripts/check-engine-pin.mjs` as in
  contracts/engine-api.md; a generated `src/engine-pin.js` (constants) is
  avoided by reading the pin file at check time and asserting the loader's
  constants equal it in a unit test (no build step, no generated files).
- `npm ci --ignore-scripts` keeps install scripts off; the engine package has
  none.
- CI step `Engine provenance` (network, separate from acceptance):
  `npm audit signatures`, tag-to-commit check with `git ls-remote`, release
  asset sha512 equals the pinned integrity, and its SLSA attestation is
  verified (`gh attestation verify` with `--repo
  FAIR-bioHeaders/FAIR-bioHeaders-Tools`).
- Bumping the pin is a PR that changes `package.json`, the lockfile and the
  pin file together and states the differential result; the check refuses
  any one of them alone.

## Test strategy

1. **Acceptance (primary native job, Node 20/22/24)**: `npm test` and
   `npm run test:ci` run the engine path on every vector of `conformance/`
   (accounting unchanged: one test per vector, JSON-LD/microdata declared
   not-run), plus `reader-policy` counterparts and cases.
2. **Differential (new job `engine-differential`, required)**:
   `node scripts/engine-differential.mjs` runs `src/reference` and the engine
   path on: vendored `conformance/`, `reader-policy/counterparts`,
   `reader-policy/cases.json` (file and metadata operations), `examples/`
   (after OD-2 the vendored `conformance/` is the Specification suite at the
   engine's `specCommit`, so nothing is fetched), and, when a checkout of
   the pinned FHT development suite is given (`--fht`, the `draft-lane` CI
   job), the parent-link cases, with 1-, 7- and
   4096-byte chunked feeds for the stream path. Compared per vector: verdict,
   checksum stated/computed, metadata (canonical JSON), selection
   type/release/rule, stripped bytes or refusal (error and warning rule sets
   are reported, not gated: the JavaScript path stops at the first framing
   error and its messages carry no structured rule).
   Expected differences live in `test/engine-differences.json` as
   `{field, ids[], reason}` classes (initially research R3-R5: early-stop
   fields, release label `v0.6.0`/`v0.8.0`, V6 advice text, strip R2/R5/R6/G1,
   FHT v0.7.0 under OD-2); an undeclared difference fails, and a declared id
   that no longer differs fails (as Specification's `knownGaps`). Message text
   is not compared (Reading v2 uses the engine's text).
3. **Pin check**: `scripts/check-engine-pin.mjs` in the primary job and
   against a packed install in the container job; a negative control
   (altered `fhcore.wasm` copy, wrong version) must fail.
4. **Loader tests**: one load under 100 concurrent calls; a failed load is
   retried; a poisoned instance is replaced; an incompatible module rejects
   with `incompatible`.
5. **Resource tests**: the existing >2 GiB sparse-file test through
   `inspectFile`; peak memory bounded; strip atomicity after
   `FhStripRejected`.
6. **Default gate**: `test/goldens/default-gate.json` regenerated from the
   engine path in one commit naming this feature (FR-016). The old golden
   digested the v0.6.0 vectors, which the OD-2 re-vendor removes from the
   tree, so it cannot be kept as a comparison; instead
   `test/goldens/default-gate-js-reference.json` digests the lane-off
   JavaScript reading of the new vectors, so a V7-lane change that moves the
   reference's default reading still fails a test.
7. **Workflow guard** (`test/workflow.test.mjs`): extended to require the
   differential and pin-check steps, and to keep Python out of both.

## Phases

| Phase | Content | Blocked by |
| --- | --- | --- |
| 0 | Answers to OD-1..OD-6; issue #35 answered by David (dependency OK, who opens PRs) | maintainers |
| 1 | Dependency + lockfile + pin file + `check-engine-pin.mjs` + loader + loader tests; no behaviour change yet | OD-1 |
| 2 | Move the JS rules to `src/reference/`; differential script and differences file; differential CI job running against the reference only | 1 |
| 3 | Async-first API and Reading v2 on the engine; sync engine-backed functions removed; default-gate golden regenerated; container smoke updated | 2, OD-3, OD-5 |
| 4 | OD-2: re-vendor Specification v0.8.0 `conformance/` and `schemas/` (own PR, provenance), registry/matrix from engine capabilities | OD-2 |
| 5 | OD-4: draft lane / FHGM / parent links per decision | OD-4 |
| 6 | Docs (below); follow-up issues for the website page and the federation table | 3 |
| 7 | OD-6: delete `src/reference/`, drop `ajv`, `ajv-formats`, `js-yaml` if the V7 lane no longer needs them, retire the differential job | OD-6 |

Phases 1 to 6 are implemented on `spec/engine-core` as logical commits (one
PR with `Refs #35` and independent cross-family review per AGENTS.md);
nothing here merges, publishes or tags.

## Documentation to update

- `README.md`: "What this is" (no longer "no WebAssembly"), API table (async),
  limits (engine limits, `limit` outcome), supported contracts (OD-2),
  conformance counts.
- `AGENTS.md`: library boundary bullets, local scope, verification commands
  (pin check, differential), V7 section if OD-2/OD-4 change it (FR-015).
- `package.json` `description`; `llms.txt`; `skills/fair-bioheaders-javascript/SKILL.md`.
- `docs/GETTING-STARTED.md`, `docs/USAGE.md` (13 references to sync
  functions), `docs/CONFORMANCE.md` (engine path, differential, counts),
  `docs/CAPABILITY.md` (engine identity, dependency licences, retired ajv
  study when OD-6), `docs/MATRIX.md` via `npm run matrix`, `docs/CONTAINER.md`
  and `Dockerfile` comments ("JavaScript remains independent of the Rust
  core").
- `SECURITY.md`: the engine as a supply-chain component and how its pin is
  verified.
- Outside this repository (follow-up issues, not edits here): the website's
  `_pages/tools-javascript.md` (sync `inspectFile` example); Specification
  `docs/REPOSITORY-CONTEXT.md` row; Tools `specs/017-wasm-core/tasks.md`
  T015 status.

## Project Structure

```text
specs/001-engine-core/
├── spec.md
├── research.md
├── plan.md
└── contracts/engine-api.md

src/
├── index.js            # async-first exports
├── engine.js           # loader, identity check, error mapping   (new)
├── reader.js           # engine-backed readers and strip          (rewritten)
├── js-reader.js        # former reader.js: V7 lane + differential reference (renamed)
├── types.js, features.js, drafts.js, fhgm.js, parent-links.js    (kept)
├── scan.js, lines.js, checksum.js, yaml.js, scalars.js, selection.js,
│   validate.js, registry.js   # JS rules, no longer exported, until OD-6
scripts/
├── check-engine-pin.mjs        (new)
├── engine-differential.mjs     (new)
.github/
├── engine-pin.json             (new)
└── workflows/ci.yml            (differential + pin-check steps)
test/
├── engine-loader.test.mjs, engine-pin.test.mjs, engine-differential.test.mjs (new)
└── engine-differences.json      (new; data, like test/goldens/*.json)
```

## Complexity Tracking

| Addition | Why | Simpler alternative rejected because |
| --- | --- | --- |
| Keeping the JS rules as a reference | the differential is the only evidence that results did not move | deleting them now leaves no check against silent drift before OD-6 |
| Differences file with ids | declared, reviewable exceptions; a fixed difference must be removed | a tolerance flag would hide new differences |
| Pin file beside the lockfile | records the Tools commit, interface and `.wasm` digest the lockfile does not | the lockfile alone cannot say which engine build or Specification bundle is inside |
