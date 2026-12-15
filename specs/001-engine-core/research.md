# Research: routing the toolkit through `@fair-bioheaders/core`

All runs on 2026-12-15, on Linux x86-64 (Intel i7-1165G7, 8 threads), Node
v20.19.4 unless stated, from this checkout at `6c88adc` (branch
`spec/engine-core`, from `main`) and `@fair-bioheaders/core@0.9.0` installed
with `npm install --ignore-scripts` in a scratch directory outside the
repository. Scratch scripts (not part of the repository) were kept under
`~/.cache/p14impl/js-t015-scratch/tools/`: `diff.mjs` (per-vector
differential), `summ.mjs` (summary), `meta.mjs` (record-level validation),
`fhtlane.mjs`, `fhtdev.mjs`, `fhgm.mjs`, `rel.mjs` (targeted probes),
`bench.mjs`, `big.mjs` (timing). Baseline of this checkout:
`node scripts/check-test-report.mjs` reported 761 leaf tests, 698 passed,
0 failed, 63 declared not-run, 291/291 vectors accounted.

## R0. The engine package

| Fact | Value | How it was established |
| --- | --- | --- |
| npm version | 0.9.0 (`latest`); 0.0.0-stage, 0.7.0, 0.8.0 earlier | `npm view` |
| tarball integrity | `sha512-OOQ+8u5j...KWt7A==` | lockfile; equals the sha512 of `fair-bioheaders-core-0.9.0.tgz` on the GitHub release `core-v0.9.0` |
| release attestations | 2 on the tarball's SHA-256 `e9ee3e47...`: SLSA provenance v1 (workflow `.github/workflows/release.yml`, ref `refs/tags/core-v0.9.0`) and CycloneDX SBOM | GitHub attestations API |
| npm provenance | none (`dist.attestations` absent); registry signature verified | `npm view`, `npm audit signatures` |
| module | `fhcore.wasm`, 5,147,444 bytes, SHA-256 `058ed7eb...79b8`, equal to the release asset `fhcore-0.9.0.wasm` (also attested) | `sha256sum` |
| interface | Wasm 0.10 (host refuses any other minor at load, `FhError` 8); engine 0.9.0; C ABI 0.7 | `WASM_INTERFACE`, `engine().info()` |
| bundle | `fhb-e4069b5663d5922e`, Specification commit `72cb46b` (= tag v0.8.0), profile `python` | `info().provenance` |
| Tools commit | `0775c13938ae...` (`core-v0.9.0^{}`), the same commit Tools-Python pins | `git ls-remote`, Tools-Python `.github/engine-pin.json` |
| licence | MPL-2.0; third-party notices for ~208 Rust crates (MIT/Apache-2.0 mostly, Zlib, MPL-2.0, Unicode-3.0, BSL-1.0 options) and CPython 3.13.16's HTML entity table (PSF licence) | package files |
| dependencies | none; no native code; `engines.node >= 20` | `package.json` |
| capabilities | containers fasta, fhp-fasta, gfa, gff3, metadata-yaml, metadata-json; draft lanes `fht`; rules C1 C3 G1 G2 P1 R1-R8 R10-R15 R17 V4-V7 | `info().capabilities` |
| limits | header 1 MiB, 10,000 lines, 20,000 YAML nodes, depth 64, in-memory gzip 1 GiB (all as this package), plus scalar 1 MiB and metadata file 64 MiB | `provenance.limits_applied` |
| sync load | `FhCore.fromModule(new WebAssembly.Module(bytes))` is synchronous; `FhCore.load()` is async | `index.js` |

The host's calls are synchronous once an instance exists; only loading and
the `*Chunks` helpers are async. A trap poisons the instance (`FhError` 9);
memory exhaustion is `FhError` 4 and leaves it usable (interface 0.10).

## R1. Function-to-engine mapping (all 80 exports of `src/index.js`)

| Export(s) | Engine call | Disposition |
| --- | --- | --- |
| `inspectBytes` | `Engine.verify(bytes, {container})` | engine, async |
| `inspectFile`, `inspectFileAsync`, `inspectStream` | `Engine.stream({container})` fed chunks / `verifyChunks` | engine, async; one `inspectFile` |
| `stripBytes`, `stripFile` | `Engine.strip(bytes, {container})` | engine, async |
| `stripFileTo` | `Engine.stripChunks(chunks, onPayload)` / `stripStream` | engine; temp file + rename stays JS |
| `validateRecord`, `selectSchema` | `Engine.validate(text, {container: metadata-json/yaml})` | engine (selection is the engine's; 35/35 verdicts equal, R2) |
| `computeChecksum` | `verify(...).checksum` | engine; `covered` copy dropped |
| `HeaderScanner` | `Engine.stream` | replaced; internal to the JS reference until retired |
| `containerOf` | (`containerForName` differs) | stays JS |
| `digest` | none | stays JS (`node:crypto`) |
| `decompress` | engine decodes gzip/BGZF itself | internal / removed |
| `sha512_256Available` | not needed by the engine | removed |
| `headerLines`, `splitLines`, `headerText`, `findChecksumLine`, `assertNoByteOrderMark`, `isGff3VersionLine`, `LIMITS`, `PREFIXES` | no engine export exposes line ranges | JS reference only, then retired |
| `loadHeaderYaml`, `plainScalarIsPortable`, `plainScalarOverflows`, `resolveCore`, `resolveYaml11` | `validate(..., metadata-yaml)` covers the YAML stage | JS reference only, then retired |
| `AJV_CONFIG`, `AJV_ENTRY`, `AJV_FORMATS`, `createCompiler`, `validator`, `emptyValueWarnings`, `hasAcceptedLinkScheme`, `linkSchemeWarnings`, `isFhr1VersionNumber` | engine schema layer | JS reference only, then retired |
| `CURRENT_RELEASE`, `FHR1_RELEASE`, `DIALECT`, `SOURCE`, `releasesFor`, `hasSchema`, `loadSchema`, `schemaEntry`, `describeSupport` | `info().provenance` / `capabilities` (bundle is v0.8.0, not v0.6.0: OD-2) | re-derived from the engine or kept as docs data |
| `TYPES`, `TYPE_IDS`, `RELEASED_TYPES`, `DRAFT_TYPE_IDS`, `CONTAINERS`, `SUPPORT`, `capability`, `capabilityRows`, `describeType`, `headerTypesByContainer` | none | stays JS (renders `docs/MATRIX.md`) |
| `DRAFT_TYPES`, `draftCitations`, `draftEntry`, `draftProvenance`, `draftSuitePin`, `draftSupport`, `draftWarning`, `hasDraft`, `loadDraft` | engine draft lane `fht` (same FHT bytes) | stays JS (OD-4) |
| `checkFhgmModels`, `FHGM_*`, `MODELS_KEY`, `admitsExtensionFields`, `fhgmRuleCoverage` | `Engine.fhgmCheckModels(data, preds, {enabled, contract: 'draft'})` | stays JS (OD-4; report shapes differ, R5) |
| `verifyParentLinks`, `PARENT_LINK_VERDICTS`, `parentLinkWarning` | `Engine.verifyParentLinks(target, parents)` (bytes, not a resolver) | stays JS (OD-4) |
| `FeatureRowIndexer`, `indexGff3FeatureRows`, `GENE_ROW_TYPES`, `isGeneRowType` | none | stays JS (used by gff3-validator) |
| `HeaderError` | `FhError` | one wrapper error class carrying the `FH_E_*` code |

## R2. Verdict comparison: both implementations actually run

Every vector of each corpus was read with `inspectBytes(raw, {container})`
(this checkout) and `engine.verify(raw, {container})`, containers `fasta`,
`gfa`, `gff3` (FHP FASTA as `fasta`). "Verdict" maps the JS reading to
`unsupported` when `schema.rule === 'V4'` or an error says
`unsupported schema version`, else `valid`/`invalid`.

| Corpus | Vectors run | Verdict equal | Notes |
| --- | --- | --- | --- |
| Specification v0.8.0 `conformance/` (`72cb46b`) | 254 (65 JSON-LD/microdata not run on either side) | **254** | `npm run conformance -- --suite <v0.8.0>` also passes 254/0/65 |
| this repository's vendored v0.6.0 `conformance/` | 228 (63 not run) | **228** | includes the retired non-canonical-parent payloads |
| `reader-policy/counterparts` | 78 | **78** | |
| `reader-policy/cases.json`, file operations | 32 | **32** | incl. 6 gzip |
| `reader-policy/cases.json`, metadata operations, + 3 `examples/` | 35 | **35** | `selectSchema`+`validateRecord` vs `Engine.validate` (metadata-json/yaml) |
| Specification v0.8.0 `conformance/fht-v0.7.0/` (released FHT) | 93 | **53** | 40 differ: JS has no released FHT (38 engine `valid` / JS `invalid`, 2 engine `unsupported` / JS `invalid`); identical with the V7 lane open or shut |
| FHT-Specification development suite at `e6ba1c7` (this package's pin), V7 lane open | 93 | **93** | verdict only, no parent resolver: both match the expected verdict on 89 |

Additional probes:

- Citation releases (synthetic, `examples/minimal.fhr.json` re-cited):
  w3id `fhr/v0.6.1`, `v0.7.0`, `v0.8.0` are `unsupported` in JS and `valid`
  in the engine; `v0.6.0` is valid in both. (OD-2.)
- Container sniffing: with `auto`, 1 of 254 v0.8.0 vectors changes verdict
  (`gfa-comments-and-blank-lines`, sniffed as `metadata-yaml`). With
  `fhp-fasta` instead of `fasta` for the 123 FHP rows of all corpora only the
  echoed `container` changes.
- Node 22.24.0 and 24.22.2 produced byte-identical comparison output to Node
  20.19.4 over all 778 sequence-file rows.

## R3. Field-level differences, Specification v0.8.0 (254 vectors)

| Field | Equal | Differ | What differs |
| --- | --- | --- | --- |
| checksum stated/computed | 201 | 53 | all invalid: JS stops before hashing and reports `''` (43 where the engine has both values, 10 where it has `computed` only); equal on all 95 valid |
| metadata | 224 | 30 | all invalid/unsupported: JS reports `{}` after a framing or YAML failure, the engine reports what it parsed |
| selection type | 196 | 0 | 58 have no engine selection (framing failure) |
| selection release | 219 | 35 | 13: JS `v0.6.0` vs engine `v0.8.0` for raw-main and V5 "other value" citations (the bundled current release; 7 of them valid vectors); 22: JS `''` where the engine still selected (`v0.4.0` 19, `v0.5.0` 3) |
| selection rule | 232 | 22 | the same 22: JS `''`, engine `V3` |
| error message text | 0 of 159 invalid | 159 | no message is textually equal |
| error count | 221 | 33 | the engine reports every schema error and every failing layer; JS stops at the first framing error and reports one schema error per record |
| error rule ids | 163 | 91 | JS tags (`R4 and R5`, `R3, R4`) vs engine `rule`; engine adds P1 (17), R15 (13), G2 (10), V4 (5), R17 (6), R8 (7) where JS messages name no rule; engine `SCHEMA.*` codes have `rule: null` |
| warnings | 246 | 8 | 4 V6 FHR 1 notices advise `"2.0"` (JS) vs `"2.1"` (engine); R11 and R14 worded differently (1 each); 2 R11 warnings only in the engine (JS stopped at R5 first) |

The same classes appear in the other corpora: vendored v0.6.0 (checksum 52,
metadata 26, release 32, rule 19, warnings 8 differ), counterparts (checksum
2, metadata 2, release 5), policy file cases (checksum 16 differ, nothing
else).

## R4. Strip

| Corpus | Both stripped, bytes equal | Both refused (equal text) | JS refuses, engine strips | JS strips, engine refuses |
| --- | --- | --- | --- | --- |
| v0.8.0 (254) | 202/202 | 11 (0) | 38 (R5 17, R2 13, R6 8) | 3 (G1 bad version line) |
| vendored v0.6.0 (228) | 179/179 | 11 (0) | 35 | 3 |
| counterparts (78) | 68/68 | 5 (0) | 2 (R2) | 3 (G1) |
| policy file cases (32) | 30/30 | 2 (0) | 0 | 0 |

The JS strip runs the R2/R5/R6 checks that locate the checksum line; the
engine strip frames the block but does not require a well-formed checksum
line, and applies G1 to GFF3 (OD-5). Error shapes differ: JS throws
`HeaderError` with `rule`; `Engine.strip` returns `{status: 'rejected',
diagnostic}`; `stripChunks` throws `FhStripRejected` after possibly releasing
payload (so the temp-file-and-rename step must stay).

## R5. Other behaviour differences

- **Precision (R13)**: for `x-big: 9007199254740993` JS reports
  `9007199254740992` plus a precision warning; the engine's parsed
  `metadata` is the same double, no diagnostic, and `report.json` holds the
  exact digits. Node 20 has no `JSON.parse` source-text access, so FR-011
  needs a token scan of `report.json`.
- **Outcomes**: the engine has a fourth outcome, `limit`; JS reports limits as
  `invalid` with a `limits:` error.
- **Diagnostics**: engine diagnostics are structured (`code`, `rule`,
  `layer`, `header_line`, `byte_offset`, `byte_len`, `json_pointer`); JS
  errors are strings with an optional `R#:` prefix.
- **Selection info**: the engine reports `schema_file` and `schema_sha256`
  and `draft`; JS reports `schemaVersion` (derivable from metadata) and, on a
  V7 reading, `release: null` where the engine says `release: 'main'`.
- **Lane-off FHT draft citation**: the engine adds a `V5.near-miss` warning
  ("read as FHR, not FHT"); JS warns nothing.
- **Draft lane warning text**: both name SHA-256 `b62c4e22...`; JS names commit
  `eb6c36d`, the engine names `4ddda69` for the same bytes.
- **FHGM (draft contract)**, three synthetic carriers (valid; duplicate
  `modelId`; unresolvable `featureId`): verdicts agree (pass; K3 reject; K4
  reject), but the engine marks later rules `not-run` after a rejection, has no
  B1 entry, reports K6 `pass` where JS says `none`, and takes no injected
  feature layer. The engine also offers the released native FHGM 0.1
  contract (Specification v0.8.0), which JS does not.
- **Errors**: JS throws `HeaderError` for caller mistakes (no container,
  bad `maxDecompressedBytes`); the engine throws `FhError` with an `FH_E_*`
  code (3 invalid-argument, 4 range, 8 incompatible, 9 internal/poisoned).
- **Streaming**: the engine's verify, strip and gzip decoding are chunk
  independent: 778/778 readings equal when fed 1-, 7- and 4096-byte chunks.
  The JS repository's own streaming test asserts the same for JS.

## R6. Containers

The engine sniffs `auto` from at most the first 16 bytes; a GFA starting with
a plain `#` comment reads as YAML metadata (R2). Decision: always pass the
container; FHP FASTA as `fasta` (verdicts identical to `fhp-fasta`, R2).

## R7. Load and per-call cost (Node 20.19.4)

| Measurement (3 runs each, fresh process) | Result |
| --- | --- |
| import this package (ajv compile etc.) | 39-42 ms, RSS 54 MiB |
| import `@fair-bioheaders/core` | 2.3-2.5 ms |
| `await FhCore.load()` (read + compile + instantiate) | 11.8-12.1 ms |
| first `core.engine()` (bundle set-up) | 43-44 ms; RSS after 69-70 MiB |
| synchronous path: `readFileSync` 3.3-3.6 ms, `new WebAssembly.Module` 6.9-7.7 ms, `fromModule` 1.3-1.6 ms, first `engine()` 44-58 ms | works in Node |

Per call over the 254 v0.8.0 sequence vectors (3 warm-up passes, then 20
timed passes, mean per vector): JS `inspectBytes` 140 µs, engine `verify`
249 µs; JS `stripBytes` 20 µs, engine `strip` 9 µs. Cold first call: JS
60.9 ms (ajv compiles), engine 6.9 ms (after `engine()`).

## R8. Large inputs (1,061,667,581-byte synthetic FASTA, page cache warm, 2 runs)

| Path | Time | MiB/s | Peak RSS |
| --- | --- | --- | --- |
| JS `inspectFile` (sync) | 3.40 s | 297-298 | 92-95 MiB |
| JS `inspectFileAsync` | 3.40 s | 298 | 96-98 MiB |
| engine `verifyChunks` (1 MiB `createReadStream` chunks) | 3.69-3.71 s | 273-274 | 105-107 MiB (Wasm memory 6 MiB) |
| JS `stripFileTo` | 0.98-1.19 s | 854-1030 | 95 MiB |
| engine `stripChunks` to a file | 1.21-1.30 s | 778-839 | 110 MiB (Wasm 7 MiB) |

The same file gzip-compressed (`gzip -1`, 8.2 MB, 1,012 MiB decompressed):
JS `inspectFileAsync` 4.07 s, engine `verifyChunks` 4.11 s; JS `stripFileTo`
2.05 s, engine `stripChunks` 1.80 s. Checksums agreed in every run.

## R9. Precedent: Tools-Python

Read at Tools-Python `92eaa3b`: the engine is opt-in (`BIOHEADERS_ENGINE=rust`),
the Python path is the default, selecting a missing or wrong-ABI engine raises
(no silent fallback), deliberate fallbacks are traced and the `Engine mode`
workflow fails only on divergences. `.github/engine-pin.json` holds
`{repository, commit, version, abi}`; the workflow builds the wheel from that
commit (which must be on Tools main or a `core-v*` tag) and
`scripts/check_engine_pin.py` checks, from outside the checkout, that the
installed engine version and ABI equal the pin and the toolkit's
`REQUIRED_ABI`. For npm the artifact is already built and attested, so the JS
pin records the npm version and integrity and checks the installed bytes
instead of rebuilding (plan.md).

## R10. Callers of the synchronous API

Code search on 2026-12-15 (`gh search code`, organisation FAIR-bioHeaders):
inside this repository: `container/smoke.mjs` (`inspectBytes`, `stripBytes`),
scripts, tests, docs, the skill; outside: the website's
`_pages/tools-javascript.md` (documentation example of `inspectFile`) and
gff3-validator's `scripts/feature_index_agreement.py` (imports
`src/features.js` directly; not engine-backed). No outside code depends on a
synchronous engine-backed function.

## Not run

- JSON-LD (38) and microdata (27) v0.8.0 vectors: neither side reads them.
- The FHGM development suite through the engine: not run; only the three
  synthetic carriers above.
- The Python-toolkit differential and the draft-lane CI jobs were not
  re-run.
- Timing was measured on one laptop; CI-runner numbers will differ.
