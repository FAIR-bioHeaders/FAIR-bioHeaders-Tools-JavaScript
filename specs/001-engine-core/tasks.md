# Tasks: Route the toolkit's checks through the shared engine (`@fair-bioheaders/core`)

**Input**: [spec.md](spec.md) (decisions of 2026-12-15), [plan.md](plan.md),
[research.md](research.md), [contracts/engine-api.md](contracts/engine-api.md)

**Tests**: required (spec FR-005 to FR-008, SC-001 to SC-007).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency)
- **[Story]**: US1 check, US2 strip, US3 differential, US4 pin, US5 async loading

## Phase 1: Setup

- [x] T001 Resolve the [NEEDS CLARIFICATION] markers of spec.md and plan.md from the 2026-12-15 decisions (FR-009, FR-012 to FR-014; JS rules kept in place; default gate) and write this file.
- [x] T002 Add `@fair-bioheaders/core` 0.9.0 as an exact dependency (`npm install --ignore-scripts --save-exact`) in package.json and package-lock.json; record its licence (MPL-2.0 plus third-party notices) in `scripts/check-license.mjs` and docs/CAPABILITY.md.

## Phase 2: Foundational (blocks every story)

- [x] T003 [US4] `.github/engine-pin.json` with the contract's keys: repository, Tools commit `0775c13938aec9081d613eb976de7e9775bf2f3c`, tag `core-v0.9.0`, package, version, npm integrity, Wasm interface `0.10`, engine `0.9.0`, ABI `0.7`, `.wasm` SHA-256, bundle Specification commit.
- [x] T004 [US4] `scripts/check-engine-pin.mjs` (native JavaScript): key set and shapes, package.json exact version, lockfile version and integrity, installed package resolved from `--checkout` or `--installed`, `WASM_INTERFACE`, `info()` engine/ABI/interface/spec commit, `fhcore.wasm` SHA-256; `npm run check:engine-pin`.
- [x] T005 [US5] `src/engine.js`: one shared load promise, identity check against the pin values compiled in, rejected loads not cached, poisoned instance dropped, `EngineError` with `FH_E_*` code and name.
- [x] T006 [P] [US4] `test/engine-pin.test.mjs`: the check passes on the checkout and fails on a wrong version, an altered `.wasm` copy, a missing key and a lockfile integrity mismatch; the loader's constants equal the pin file.
- [x] T007 [P] [US5] `test/engine-loader.test.mjs`: 100 concurrent calls cause one `FhCore.load()`; a failed load is retried; a poisoned instance is replaced; import does not load the engine.
- [x] T008 Re-vendor `conformance/` and `schemas/` byte-exact from Specification tag v0.8.0 (`72cb46b`), with `conformance/provenance.json` and `schemas/provenance.json` updated in the same commit (OD-2; FHT `fht-1.0.json` added); `scripts/check-vendoring.mjs` covers the new tree (`fht-v0.7.0/`, `reader-policy/`).

## Phase 3: User Story 1 - check a file with the engine (P1)

- [x] T009 [US1] Rename `src/reader.js` to `src/js-reader.js` (JavaScript reading: V7 lane and differential reference); update imports in tests and scripts.
- [x] T010 [US1] New `src/reader.js`: async `inspectBytes`, `inspectFile`, `inspectStream`, `validateMetadata` on `verify`/`stream`/`validate`, explicit containers, Reading v2, R13 precision warning from `report.json` (FR-011), `drafts` routed to the JavaScript lane with `backend: 'javascript-v7-lane'`.
- [x] T011 [US1] `src/index.js`: async-first exports; rule-level helpers removed from the public API; `load`, `EngineError`, `StripRejected` added.
- [x] T012 [US1] `test/conformance.test.mjs`: one test per vector of the 319-vector suite and of the 93 `fht-v0.7.0` vectors through the engine path (JSON-LD/microdata declared not-run); `scripts/check-test-report.mjs` accounts both manifests.
- [x] T013 [US1] `scripts/run-conformance.mjs`: engine path, per-format table including `fht-fasta`.
- [x] T014 [US1] Convert the public-API tests (`reader`, `reader-policy`, `streaming`, `gzip-framing`, `policy-overrides`, `draft-lane`, `fhgm`) to the async API, or point the JavaScript-rule tests at the modules they test.
- [x] T015 [US1] `test/goldens/default-gate.json` regenerated from the engine path in its own commit naming this feature; `test/goldens/default-gate-js-reference.json` for the lane-off JavaScript reading (FR-016).

## Phase 4: User Story 2 - strip with the engine (P1)

- [x] T016 [US2] `stripBytes`, `stripFile` on `Engine.strip`/`stripChunks`; `stripFileTo` writes through `stripChunks` to a temporary file, renamed on success and removed after any failure including `FhStripRejected` (OD-5).
- [x] T017 [US2] Tests: refused input leaves no output and no `.partial` file; streamed and in-memory strip bytes equal.

## Phase 5: User Story 3 - differential CI (P1)

- [x] T018 [US3] `scripts/engine-differential.mjs`: engine vs JavaScript reference on `conformance/` (319 + 93), `reader-policy/counterparts`, `reader-policy/cases.json` (file and metadata operations), `examples/`; verdict, checksum, metadata, selection type/release/rule, stripped bytes; engine chunk independence (1, 7, 4096 bytes); `--fht <checkout>` adds the parent-link cases.
- [x] T019 [US3] `test/engine-differences.json`: declared difference classes, each with field, ids and reason; an undeclared difference and a declared id that no longer differs both fail.
- [x] T020 [US3] `test/engine-differential.test.mjs` runs the differential in `npm test`; CI step in the native job and the parent-link run in the `draft-lane` job; `test/workflow.test.mjs` requires both and the pin check.

## Phase 6: User Story 4 and 5 wiring (P2)

- [x] T021 [US4] CI: `node scripts/check-engine-pin.mjs` in the native job; container stage runs it against the installed package; `container/check-installed-lock.mjs` covers the new dependency.
- [x] T022 [US5] `container/smoke.mjs` uses the async API and asserts the engine identity.

## Phase 7: OD-4 staged

- [x] T023 Parent-link differential over the 10 FHT-suite and 10 `fht-v0.7.0` parent-link cases; move C3 only if every claim agrees, otherwise keep C3 in JavaScript and record the differences.
- [x] T024 `src/types.js`: FHT released (engine) with its V7 draft lane kept; FHGM stays draft; matrix regenerated (`npm run matrix`); `scripts/check-docs.mjs` draft guard applies to drafts without a released contract.

## Phase 8: Documentation

- [x] T025 README.md, AGENTS.md, docs/CONFORMANCE.md, docs/USAGE.md, docs/GETTING-STARTED.md, docs/CAPABILITY.md, docs/CONTAINER.md, SECURITY.md, llms.txt, package.json description, skill, Dockerfile comments: no remaining "no WebAssembly / independent of the Rust core" claim; async API; counts.
- [x] T026 List the out-of-repository follow-ups for the PR body (Specification `docs/REPOSITORY-CONTEXT.md` row, website `_pages/tools-javascript.md`, Tools spec 017 T015 status).
  - FAIR-bioHeaders-Specification `docs/REPOSITORY-CONTEXT.md`: the FAIR-bioHeaders-Tools-JavaScript row ("Independent JavaScript implementation." / "Does not use the Rust backend.") and the Tools row ("Consumers are Python/R/Julia/Perl") predated this feature; when T026 was written, AGENTS.md here kept the copied row verbatim with a dated note. On 2026-12-16, after PR #36 and Specification PR #327, this repository's AGENTS.md rows and source pointer were synced to Specification source commit `e88002f1` (PR #37).
  - fair-bioheaders.github.io `_pages/tools-javascript.md`: its synchronous `inspectFile` example and any "native JavaScript, no WebAssembly" wording.
  - FAIR-bioHeaders-Tools `specs/017-wasm-core/tasks.md` T015 (JavaScript consumer): status once this branch is merged.
  - FAIR-bioHeaders-Tools: the FHGM engine gaps (prepared as a note outside the repository) for T029.

## Phase 9: Verification

- [x] T027 `npm test`, `npm run test:ci`, `npm run conformance`, every `check:*` script and the differential on Node 20, 22 and 24.
- [x] T028 Logical commits on `spec/engine-core`; nothing pushed, published or posted.

## Later (not in this feature)

- [ ] T029 OD-4 (3): FHGM through the engine once its report is complete (every failing rule, B1, the feature layer); tracked in FAIR-bioHeaders-Tools#326.
  - Candidate: `src/fhgm-engine.js` delegates exact file-local bytes and predecessor bytes. Run
    `node scripts/capability/fhgm-report.mjs FHGM_CHECKOUT WASM_CRATE MODULE` against the reviewed manifest and matching host/module.
  - The FHGM evidence workflow pins the development suite and the paired Tools host/module source. It checks all 92 selected model verdicts (24 pass, 63 reject, 5 not-run), independently of the public package pin.
  - Keep the JS reference and public V7 path until the evidence-capable package is pinned, external K4 inputs and parsed-history callers are covered, and record-level diagnostics and streaming have passed differential checks.
- [ ] T030 OD-4 (2) again: C3 through the engine once the parent-link difference is resolved.
- [ ] T031 OD-4 (4): retire the V7 FHT draft lane in favour of released FHT.
- [ ] T032 OD-6: delete the JavaScript rule path and `ajv`, `ajv-formats`, `js-yaml` once decided with David.
