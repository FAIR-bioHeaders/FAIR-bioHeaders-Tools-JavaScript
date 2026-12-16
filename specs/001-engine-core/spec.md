# Feature Specification: Route the toolkit's checks through the shared engine (`@fair-bioheaders/core`)

**Feature Branch**: `spec/engine-core`
**Created**: 2026-12-15
**Status**: Decided 2026-12-15 (Clarifications below); [tasks.md](tasks.md) written and implemented on this branch
**Input**: FAIR-bioHeaders-Tools spec 017 task T015 ("Tools-Java and
Tools-JavaScript: route their rules through the packages"), the decision of
Adam and David of 2026-12-04 recorded in Tools `specs/017-wasm-core/spec.md`
("Java and JavaScript use a Wasm build of the engine, not the native
`libfhcore` ... and later replace their own rule implementations with calls
into the module"), and this repository's issue #35 (open; David asked when, by
whom, and whether a `.wasm` dependency is acceptable). Adam approved starting
the specification on 2026-12-15. The precedent is FAIR-bioHeaders-Tools-Python's
engine backend (`bioheaders/_engine.py`, `.github/engine-pin.json`,
`scripts/check_engine_pin.py`, the `Engine mode` workflow).

Measurements and comparisons behind every number below are in
[research.md](research.md); the architecture and phases are in
[plan.md](plan.md); the proposed public surface and the pin file are in
[contracts/engine-api.md](contracts/engine-api.md).

## Clarifications

### Session 2026-12-15

- **Decided 2026-12-15 (Adam): async-first.** The engine-backed API runs
  asynchronously: the engine is loaded once, without blocking, and shared;
  the primary inspect, strip and stream functions return promises; large
  inputs are streamed through the engine's chunked calls (`Engine.stream`,
  `Engine.verifyChunks`, `Engine.stripChunks`).
- **Decided 2026-12-15 (Adam): no compatibility constraint (unpublished
  package).** `fair-bioheaders` has never been published (`version` 0.0.0;
  the npm name returned 404 when last checked by this repository's README).
  The current public API and `Reading` shape may change wherever a cleaner
  async-first design results. Compatibility of *results* (verdicts,
  checksums, metadata values, stripped bytes) with the current JavaScript
  checks is still required and is what the differential CI enforces; message
  text and field layout are not frozen.
- **Decided 2026-12-15 (Adam, for David): OD-1 (a).** David is fine with
  WebAssembly as this package's core: `@fair-bioheaders/core` is the runtime
  dependency, and the "no WebAssembly / independent of the Rust core"
  statements are rewritten (FR-015). This agrees with David's decision of
  2026-12-04 in Tools spec 017 (Java and JavaScript use a Wasm build of the
  engine).
- **Decided 2026-12-15 (Adam): OD-2 (a), OD-3 (a), OD-5 adopt the engine's
  strip.** Adopt the engine's Specification v0.8.0 bundle (re-vendor
  `conformance/` and `schemas/` at v0.8.0; released FHT is supported); the
  engine is the only runtime path, with no fallback, and the JavaScript checks
  remain only as the CI differential reference; strip follows the engine.
- **Decided 2026-12-15 (Adam): OD-4 staged.** The goal is every check on the
  engine, in this order: (1) the main read/validate/verify/strip paths (this
  feature); (2) parent links (C3), moved in this feature only if a
  differential over the parent-link cases shows the engine agrees, otherwise
  kept in JavaScript with the differences recorded; (3) FHGM, kept in
  JavaScript until the engine's FHGM report is complete (every failing rule,
  B1, the feature layer), tracked in FAIR-bioHeaders-Tools; (4) the V7 draft
  lane, retired once released FHT (OD-2) covers it, in a follow-up.
- **Decided 2026-12-15 (Adam): OD-6 deferred.** The JavaScript checks are kept
  as the test-only differential reference; whether to delete them is decided
  later with David.
- Q: Which inputs go to the engine? → A: FASTA, GFA, FHP-FASTA and FHGFF3
  read, validate, verify and strip, with `container` always passed
  explicitly (the engine sniffs only leading bytes: research R6 found one of
  254 vectors, `gfa-comments-and-blank-lines`, read as `metadata-yaml` under
  `auto`).
- Q: Synchronous functions? → A (follows from async-first and the absence
  of a compatibility constraint; see "Synchronous API" below): no
  engine-backed synchronous function is kept. Pure helpers that never touch
  the engine stay synchronous.
- Q: Where does the rule-V7 lane run once the engine is the default path?
  → A (follows from OD-3 (a) and OD-4 staged): a call that passes an
  explicit `drafts` option keeps running the JavaScript lane code (FHT draft,
  historical FHGM, and C3 on lane readings) and its result says so
  (`backend: 'javascript-v7-lane'`). That is a lane the caller selects, not a
  fallback: a call without `drafts` never reaches the JavaScript rules.

## Scope

### Routed through the engine

| Current JS function | Engine call | Notes |
| --- | --- | --- |
| `inspectBytes` | `Engine.verify(bytes, {container})` | becomes async |
| `inspectFile`, `inspectFileAsync`, `inspectStream` | `Engine.stream(...)`/`verifyChunks` fed from a file or iterable | one async `inspectFile`, one `inspectStream`; gzip/BGZF decoded in the engine |
| `stripBytes`, `stripFile` | `Engine.strip(bytes, {container})` | async |
| `stripFileTo` | `Engine.stripChunks` (or `stripStream`) into a temp file, renamed on success | keeps the atomic write |
| `validateRecord` + `selectSchema` (record-level) | `Engine.validate(text, {container: 'metadata-json' \| 'metadata-yaml'})` | the engine selects; a caller-supplied selection is no longer an input |
| `computeChecksum` | `Engine.verify(...).checksum` | `stated`, `computed`, `covered_bytes`; the lazily built `covered` copy has no engine equivalent and is dropped |

### Stays JavaScript (with reason)

- Container inference from a file name (`containerOf`): the engine's
  `containerForName` is not the same table, and explicit containers are
  required anyway.
- File and stream plumbing (`node:fs`, temp file and rename for strip output,
  backpressure): the engine module never touches files.
- The type and capability registry used to render `docs/MATRIX.md`
  (`src/types.js`), re-expressed from the engine's `info().capabilities` and
  bundle provenance.
- `FeatureRowIndexer` / `indexGff3FeatureRows`: called by gff3-validator's
  `scripts/feature_index_agreement.py` (verified by code search 2026-12-15);
  the engine has no equivalent export.
- The rule-V7 draft lane (FHT draft, historical FHGM): OD-4 stages (3) and
  (4) are not part of this feature.
- C3 parent links: moved only if the parent-link differential agrees
  (OD-4 stage 2, FR-013). It did not (one of 20 parent-link cases differs;
  see tasks.md T023 and `test/engine-differences.json`), so C3 stays
  JavaScript in this feature and the difference is recorded.
- `digest` (base64 SHA-512/256 of bytes): a one-line `node:crypto` helper; no
  engine export computes a bare digest.

### Not in scope

- JSON-LD and HTML microdata: neither this package nor the engine reads them
  (65 vectors of Specification v0.8.0 stay not-run on both sides).
- Writers (`combine`, `convert`), SeqCol and vitalStats: the engine has them,
  but this package has never offered them; adding them is a separate feature.
- Browser, Deno and Bun support: the engine module runs in browsers, but this
  package's file plumbing is Node; a browser entry is a separate feature.
- Publishing this package, tags, DOIs, npm names: unchanged maintainer gates.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Check a file with the shared engine (Priority: P1)

A Node.js user checks an FHR, FHP or FHGFF3 file and gets the same verdict,
checksum, metadata and selection the Python toolkit, the C ABI and the Java
host would give, because all of them run the same engine.

**Why this priority**: this is T015 itself: one implementation of the rules
instead of a second JavaScript one that has to be kept in step.

**Independent Test**: `await inspectFile(path)` on every runnable vector of
the pinned shared suite returns the manifest's expected outcome.

**Acceptance Scenarios**:

1. **Given** any of the 254 FASTA/GFA/FHP/FHGFF3 vectors of Specification
   v0.8.0, **When** it is inspected, **Then** the verdict equals the
   manifest's (`valid`, `invalid`, or `unsupported` for V4) and equals the
   current JavaScript verdict.
2. **Given** a valid vector, **When** it is inspected, **Then** the computed
   checksum equals the manifest's, and every metadata value the manifest names
   equals the parsed value.
3. **Given** a 1 GiB plain or gzip file, **When** it is inspected through
   `inspectFile`, **Then** memory stays bounded (research R8: peak RSS
   107 MiB for 1,012 MiB) and the checksum equals the in-memory result.

### User Story 2 - Strip a header with the engine (Priority: P1)

A user removes the header block to feed a strict FASTA reader, getting the
exact bytes the engine's strip produces, in memory or streamed to a file.

**Independent Test**: `await stripBytes(bytes)` on every vector both sides
strip gives byte-identical output; `stripFileTo` writes the same bytes
atomically.

**Acceptance Scenarios**:

1. **Given** a vector both implementations strip (202 of 254), **When** it is
   stripped, **Then** the output bytes are identical (research R4: 202/202).
2. **Given** a refused input, **When** `stripFileTo` runs, **Then** no output
   file and no partial temporary file remain.

### User Story 3 - Maintainers see every engine/JS difference in CI (Priority: P1)

Until the JavaScript checks are retired, CI runs both paths on every vector
and fails on any difference that is not declared, and on any declared
difference that no longer occurs.

**Independent Test**: introducing a one-byte change to a vector expectation,
or a deliberate behaviour change in either path, turns the differential job
red with the vector id and the field.

### User Story 4 - The engine is pinned and its provenance checked (Priority: P2)

A maintainer can tell exactly which engine build the package runs (npm version,
Tools commit, Wasm interface, engine and ABI version, `.wasm` SHA-256, bundled
Specification commit), and CI refuses an installed engine that does not match.

**Independent Test**: the pin check passes on a clean `npm ci` and fails when
`node_modules/@fair-bioheaders/core` is replaced by another version or the
`.wasm` bytes are altered.

### User Story 5 - Async-first loading (Priority: P2)

The engine is loaded once, asynchronously, on first use (or by an explicit
`await load()`), and every async function awaits the same promise.

**Independent Test**: 100 concurrent `inspectBytes` calls before any load
cause exactly one `FhCore.load()`.

### Edge Cases

- The installed engine has another Wasm interface minor: the host refuses at
  load (`FhError` 8, `incompatible`); every call rejects with that error. No
  silent fallback.
- The engine instance traps (`FhError` 9, poisoned): the shared instance is
  discarded and the next call loads a new one; the failing call rejects.
- An input over `MAX_INPUT_BYTES` (2^31 - 1) passed whole: rejected before the
  module is entered; the stream functions have no such bound.
- An engine `limit` outcome (header over 1 MiB, more than 10,000 header lines,
  gzip over 1 GiB in memory): a fourth verdict the current `Reading` lacks;
  the new `Reading` carries it (contracts/engine-api.md).
- Integers beyond 2^53: `report.metadata` is a lossy `JSON.parse`; the exact
  text is in `report.json`. The current R13 precision warning has no engine
  counterpart (research R5) and must be produced by the wrapper (FR-011).
- A GFF3 whose first line is not the version line: the engine's strip refuses
  it (G1); the current JS strip strips it (research R4).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The package MUST depend on `@fair-bioheaders/core` at an exact
  version (no range), recorded in `package.json`, `package-lock.json`
  (integrity `sha512-...`) and `.github/engine-pin.json`.
- **FR-002**: The engine MUST be loaded at most once per process through one
  shared promise, asynchronously (`FhCore.load()`), and only on first use or an
  explicit `load()`; import of the package MUST NOT load it.
- **FR-003**: Every engine-backed function MUST pass `container` explicitly
  (`fasta`, `gfa`, `gff3`; FHP FASTA as `fasta`), never `auto`.
- **FR-004**: `inspectBytes`, `inspectFile`, `inspectStream`, `stripBytes`,
  `stripFileTo` (names provisional; contracts/engine-api.md) MUST return
  promises and route through the engine calls listed under Scope.
- **FR-005**: The verdict, stated and computed checksum, metadata values and
  stripped bytes MUST equal the current JavaScript path on every runnable
  vector of every corpus in research R2, except the differences declared in a
  checked-in differences file, each naming its vector ids, field and reason
  (research R3-R5 is the initial list).
- **FR-006**: CI MUST run the engine path and the retained JavaScript path on
  every vector and fail on any undeclared difference, and on any declared
  difference that no longer occurs, until the JavaScript checks are retired
  (OD-6).
- **FR-007**: `npm run test:ci` accounting MUST keep counting every vector
  once and MUST keep JSON-LD and microdata as declared not-run.
- **FR-008**: A check script in native JavaScript MUST compare the installed
  engine (resolved from the installed package, not from the checkout) with
  `.github/engine-pin.json`: npm version, Wasm interface, engine version, ABI
  version, `.wasm` SHA-256, bundle Specification commit, and the lockfile
  integrity.
- **FR-009**: There MUST be no fallback from the engine to the JavaScript
  path at run time (OD-3 (a)): the engine is the only path for every read,
  validate, verify and strip call made without a `drafts` option; no option,
  environment variable or load failure selects the JavaScript rules for those
  calls, and a failed or incompatible engine load rejects the call. The
  JavaScript rule path is not exported for those operations; it remains in
  the tree as the differential reference (FR-006, OD-6) and as the code of the
  rule-V7 lane (FR-013).
- **FR-010**: Engine call failures (`FhError`) MUST surface as rejections of
  one documented error class carrying the `FH_E_*` code; file verdicts never
  throw.
- **FR-011**: A metadata integer beyond `Number.MAX_SAFE_INTEGER` MUST still
  produce a precision warning (from the exact `report.json` text), as the
  current R13 precision warning does.
- **FR-012**: The package MUST read the contract releases the engine's
  Specification v0.8.0 bundle reads (OD-2 (a)): FHR, FHP and FHGFF3 at every
  release from v0.3.0 (FHR 1) to v0.8.0, and released FHT (schemaVersion
  `'1.0'`, releases v0.7.0 and v0.8.0). `conformance/` and `schemas/` MUST be
  re-vendored byte-exact from Specification tag v0.8.0 (`72cb46b`) with
  updated provenance in the same commit, and the 93 released-FHT vectors of
  `conformance/fht-v0.7.0/` MUST run in acceptance beside the 319 shared
  vectors. Native FHGM 0.1 is not offered by this feature (FHGM stays in the
  JavaScript lane, FR-013).
- **FR-013**: OD-4 staged: the rule-V7 draft lane (FHT draft and historical
  FHGM) MUST keep its current JavaScript behaviour, pins and evidence jobs in
  this feature. C3 parent links MUST move to the engine's
  `verifyParentLinks` only if a differential over every parent-link case
  (the 10 parent-link vectors of the pinned FHT development suite and the 10
  of `conformance/fht-v0.7.0/`, parents from the FHT suite) shows the engine
  agrees with the JavaScript C3 verdict on every claim; otherwise C3 stays in
  JavaScript and every difference is recorded in the differences file with
  its case ids and reason.
- **FR-014**: Strip acceptance MUST follow the engine (OD-5): a header block
  whose checksum line breaks R2, R5 or R6 is stripped, and a GFF3 without a
  valid G1 version line is refused; the wrapper adds no refusal of its own.
  Every vector where this differs from the JavaScript strip is a declared
  difference (FR-005).
- **FR-015**: Documentation that states "no WebAssembly", "native JavaScript
  only" or "does not use the Rust backend" MUST be updated in the same change
  that adds the dependency (OD-1 decided 2026-12-15; the federation context
  table is owned by Specification and changes there).
- **FR-016**: The `default-gate` golden MUST be regenerated only in its own
  reviewed commit that names this feature as its reason (AGENTS.md: a golden
  regeneration is a default-behaviour change).
- **FR-017**: The container image MUST keep working on Alpine (the engine is
  pure Wasm with no native code) and its installed-lock guard MUST cover the
  new dependency.

### Synchronous API (follows from the async-first decision)

Searched 2026-12-15: this repository (container smoke test, scripts, tests,
docs), the website page `_pages/tools-javascript.md` (documents synchronous
`inspectFile` as an example), and gff3-validator's
`scripts/feature_index_agreement.py` (calls `indexGff3FeatureRows`, which is
not engine-backed). No caller outside this repository runs engine-backed
synchronous functions; the website page is documentation to update. A
synchronous path would need `new WebAssembly.Module` on the main thread plus a
synchronous file read of 5 MB (research R7 measured 58 ms total under Node
20; it works in Node but not in browsers' main thread) and buys nothing once
the engine's per-call cost is measured (about 0.25 ms per vector; a promise
adds microseconds). **Decision**: remove `inspectBytes`/`inspectFile`/
`stripBytes`/`stripFile` as synchronous functions (their names return
promises in the new API), remove `inspectFileAsync` (folded into
`inspectFile`), and keep synchronous only the pure helpers that never touch
the engine (`containerOf`, the registry/capability tables, the feature-row
index, `digest`). `HeaderScanner` and the rule-level exports (`headerLines`,
`splitLines`, `loadHeaderYaml`, the scalar tables, the ajv configuration) are
removed from the public API when the JavaScript checks retire; until then they
are internal to the differential reference. Certainty: high.

### Key Entities

- **Reading (v2)**: the result of an inspection: `outcome` (`valid`,
  `invalid`, `unsupported`, `limit`), `valid`, `container`, `metadata`,
  `checksum` {stated, computed, matches, coveredBytes}, `selection`
  {type, release, rule, schemaFile, schemaSha256, draft}, `diagnostics`
  (engine diagnostics: severity, code, rule, layer, message, line/offset,
  JSON pointer), `errors`/`warnings` (strings derived from diagnostics),
  `engine` (pinned identity). Field list in contracts/engine-api.md.
- **Engine pin**: `.github/engine-pin.json` (contracts/engine-api.md).
- **Differences file**: declared engine/JS differences with vector ids.

## Success Criteria *(mandatory)*

- **SC-001**: Verdicts equal on 254/254 v0.8.0 vectors, 228/228 vendored v0.6.0
  vectors, 78/78 reader-policy counterparts, 64/64 reader-policy cases and the
  3 examples (all measured equal today: research R2).
- **SC-002**: On every valid vector, computed checksum and manifest metadata
  values equal (measured: equal on all 95 valid v0.8.0 vectors).
- **SC-003**: Stripped bytes equal wherever both strip (measured 202/202 on
  v0.8.0).
- **SC-004**: Engine results independent of chunking (measured: 778/778
  readings equal when fed in 1-, 7- and 4096-byte chunks).
- **SC-005**: First engine use costs under 100 ms on a CI runner (measured
  58 ms: 12 ms load, 44 ms first `engine()`; research R7).
- **SC-006**: Streaming throughput of `inspectFile` on a 1 GiB plain FASTA at
  least 80% of the current JavaScript path (measured 274 vs 298 MiB/s, 92%).
- **SC-007**: The differential job and the pin check run on every PR; a
  mismatch of any pinned field fails CI.

## Open decisions for the maintainers (Adam, David)

All six were answered on 2026-12-15 (Clarifications); the options and
recommendations are kept as the record of what was weighed.

- **OD-1 Depend on a `.wasm` binary, and change the boundary statements.**
  **Decided 2026-12-15: (a)** (see Clarifications).
  Options: (a) accept `@fair-bioheaders/core` 0.9.0 as the runtime dependency
  and rewrite "no WebAssembly / independent of the Rust core" in README,
  AGENTS.md, `package.json` description, `llms.txt`, the skill, Dockerfile
  comments; ask Specification to update the federation context table
  ("Does not use the Rust backend"); (b) keep this package independent and do
  T015 as a separate package. Facts: 5,147,444-byte module, MPL-2.0 plus
  third-party notices (Rust crates; CPython's HTML entity table under the PSF
  licence), npm tarball byte-identical (sha512) to the GitHub release asset
  that carries an SLSA v1 provenance and a CycloneDX SBOM attestation from
  `release.yml` at `core-v0.9.0`; the npm entry itself has a registry
  signature but no npm provenance attestation. Recommendation: (a); it is
  what the 2026-12-04 decision already describes. Certainty: high on the
  direction, but issue #35's question to David (is a `.wasm` dependency OK,
  and who opens the PRs) is unanswered and should be answered first.
- **OD-2 Contract registry: adopt the engine's Specification v0.8.0 bundle?**
  **Decided 2026-12-15: (a).**
  The engine bundles Specification `72cb46b` (tag v0.8.0): it reads FHR/FHP/
  FHGFF3 releases v0.6.1, v0.7.0 and v0.8.0 (this package answers
  `unsupported-version`), released FHT v0.7.0 (this package reads an FHT
  citation as FHR under V5 and rejects it: 40 of 93 FHT v0.7.0 vectors
  differ in verdict) and native FHGM 0.1. Options: (a) adopt: re-vendor
  `conformance/` and `schemas/` at v0.8.0, state FHT as released-supported,
  update AGENTS.md's V7 section; (b) restrict the engine's answers to this
  package's v0.6.0 registry in the wrapper (cannot reproduce the current
  V5-as-FHR reading of a released FHT file; such files would become
  `unsupported`); (c) wait for an engine profile limited to v0.6.0 (none
  exists: profiles are `python` and `test-narrow`). Recommendation: (a).
  Certainty: medium-high; it changes public behaviour and the AGENTS.md
  release-form rules, so it is the maintainers' call.
- **OD-3 Backend default and fallback.**
  **Decided 2026-12-15: (a).** Options: (a) engine by default, the
  JavaScript path kept only as the CI differential reference, no runtime
  fallback; (b) as Tools-Python: JavaScript by default, engine opt-in
  (`backend: 'engine'`), failing loudly when the engine is absent; (c)
  engine by default with automatic fallback to JavaScript when loading fails.
  Recommendation: (a) (no users to protect, one verdict path, no silent
  fallback); (c) is not recommended because it hides a broken or tampered
  engine. Certainty: medium.
- **OD-4 Draft lane, FHGM and parent links.**
  **Decided 2026-12-15: staged (see Clarifications).** The engine's FHT draft lane
  reads the same pinned bytes (SHA-256 `b62c4e22...`) and gave the same
  verdict on all 93 vectors of the pinned FHT development suite; its FHGM
  `draft` contract names the same revision (`06176262`), but its report
  differs in shape (stops after the first rejected rule; no B1; K6 `pass`
  where JS says `none`; no injected feature layer), and its parent-link call
  takes parent bytes instead of a resolver callback. Options: (a) keep the
  whole V7 lane, FHGM and C3 in JavaScript for this feature; (b) route the
  FHT draft lane through the engine now, keep FHGM/C3 in JavaScript;
  (c) if OD-2(a) is chosen, retire the historical lanes in favour of the
  released FHT and native FHGM. Recommendation: (a) for this feature, then
  (c) as a follow-up. Certainty: low-medium.
- **OD-5 Strip semantics.**
  **Decided 2026-12-15: adopt the engine's.** The engine strips a header block whose checksum
  line breaks R2, R5 or R6 (38 v0.8.0 vectors JS refuses), and refuses a GFF3
  without a valid G1 version line (3 counterparts JS strips). Options: adopt
  the engine's behaviour, or keep the JS refusals in the wrapper by inspecting
  first. Recommendation: adopt the engine's (strip has never verified the
  checksum, and one strip definition across hosts is the point). Certainty:
  medium.
- **OD-6 Retiring the JavaScript checks.**
  **Decided 2026-12-15: deferred; kept as the test-only reference.** Options: (a) delete the JavaScript
  rule path (and `ajv`, `ajv-formats`, `js-yaml`) once the differential has
  been clean for one engine pin bump; (b) keep it permanently as an
  independent second implementation (the federation context table calls this
  repository "Independent JavaScript implementation"). Recommendation: (a),
  because the shared suite and the other hosts remain as independent checks.
  Certainty: medium; it ends this repository's role as an independent
  implementation, which is a federation-level choice.

## Assumptions

- `@fair-bioheaders/core` 0.9.0 (Wasm interface 0.10, engine 0.9.0, ABI 0.7,
  Tools commit `0775c13`, tag `core-v0.9.0`) is the first pin; later pins
  follow `core-v*` releases.
- Node >= 20 stays the floor (the engine package states the same; research
  ran on Node 20.19.4, 22.24.0 and 24.22.2 with identical results).
- The Python toolkit differential (supplemental job) and the draft-lane jobs
  are unaffected by this feature unless OD-4 changes them.
