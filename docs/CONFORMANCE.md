# Round 15 runtime policy update

See [ROUND15-READINESS.md](ROUND15-READINESS.md) for the explicit D9/D10 runtime
change, preserved historical291 ledger, separate canonical counterparts and
64-case policy receipt. Older measured counts below remain dated evidence.

# Conformance: what the shared vectors say about this build

Acceptance is FAIR-bioHeaders-Specification's own conformance suite — 319 vectors
at tag `v0.8.0`, plus its 93 released FHT vectors in `conformance/fht-v0.7.0/`,
reader-neutral by design, each a real file plus the outcome a conforming
implementation must produce. This repository adds no second suite and defines no
JavaScript-specific expectations; it vendors the shared bytes and runs them.

Since spec 001 (decisions of 2026-12-15) the vectors are read by the shared engine,
`@fair-bioheaders/core` 0.9.0 (the FAIR-bioHeaders-Tools Rust core as WebAssembly,
pinned in `.github/engine-pin.json`, bundling Specification `v0.8.0`). The former
JavaScript rules are kept as the rule-V7 lane and as the reference the engine is
compared with (see [The engine differential](#the-engine-differential)).

```sh
npm run conformance        # per-format table over all 412 vectors (319 shared + 93 FHT)
npm test                   # unit tests + one test per vector (69 reported skipped)
npm run test:ci            # the same suite, accounted (see "Accounting the suite")
npm run check:vendoring    # the vendored copies AND the pinned drafts match their provenance
npm run check:engine-pin   # the installed engine is the pinned build
node scripts/engine-differential.mjs   # the engine against the JavaScript reference
```

## Where the vectors come from

| Field | Value |
| --- | --- |
| repository | [FAIR-bioHeaders-Specification](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Specification) |
| ref | tag `v0.8.0` |
| commit | `72cb46b98160ecc7a7f20ef579a6879d5030c40b` |
| path | `conformance/` |
| retrieved | 2026-12-15 |
| manifest SHA-256 | `7c10fb83bbac5c5739240bff695e5469730ac26a066a51a44d5275598b2df3f6` |
| FHT manifest SHA-256 | `238682707a799c274b24388159d392e74c42d16ef96593b49bb483db3f642e3a` (`fht-v0.7.0/manifest.json`, 93 vectors) |
| combined digest | `fe22c65045d638fc…`, recomputed by `npm run check:vendoring` |

Every file (562) is byte-identical to `conformance/` at tag `v0.8.0`, the
Specification commit the pinned engine bundles (OD-2 (a)). It replaces the copy of
tag `v0.6.0` (commit `0ae18b00ee4bd71ab2dc28bae706b0f9d195076b`, 291 vectors,
retrieved 2026-11-18); in `v0.8.0` the 78 retired non-canonical-parent payloads are
gone from the manifest. The tests read the vector count from
`conformance/provenance.json` instead of restating it. Every file carries its SHA-256 in
`conformance/provenance.json`; `.gitattributes` keeps line endings untouched, and
`conformance/**` is never edited here — vectors are generated and reviewed
upstream by `scripts/make_conformance.py`.

## Result on this build

```text
format      total  pass  fail  not-run
fasta         107   107     0        0
fhgff3         46    46     0        0
fhp-fasta      43    43     0        0
fht-fasta      93    89     0        4
gfa            58    58     0        0
jsonld         38     0     0       38
microdata      27     0     0       27
TOTAL         412   343     0       69
```

**254 of 254** runnable shared vectors pass, 0 fail, and 89 of the 93 released FHT
vectors pass, 0 fail. The split by expectation:

| format | valid | invalid | runnable |
| --- | --- | --- | --- |
| fasta | 39 | 68 | 107 |
| gfa | 20 | 38 | 58 |
| fhp-fasta | 16 | 27 | 43 |
| fhgff3 | 20 | 26 | 46 |
| fht-fasta | 34 | 59 | 89 (4 not run) |
| jsonld | 17 | 21 | 0 — not implemented |
| microdata | 15 | 12 | 0 — not implemented |

Every reading is required to come from the engine (`backend: 'engine'`). For a
valid vector the run asserts all of: the file is accepted, the recomputed checksum
equals the manifest digest, each metadata value the manifest names parses to the
stated value and type, and a warning is present where the manifest lists one under
`warnings`. For an invalid vector it asserts the file is rejected, and for a V4
vector it additionally requires the outcome `unsupported` rather than a check of the
record against another schema. Each valid vector is also put through `strip`, which
must remove the header lines and nothing else.

## Rules the runnable vectors exercise

`R1` byte-exact lines and transport (LF, CRLF, lone CR, mixed, no final newline,
gzip, BGZF, multi-member gzip split inside the checksum line),
`R2` exactly one root-level checksum line (quoted key, missing, doubled, nested
only), `R3` coverage (metadata, sequence, comment and terminator tampering),
`R4` SHA-512/256 and canonical base64 (truncated SHA-512, SHA-256, a set unused
bit), `R5` the checksum line's grammar (tab, block scalars, continuations, trailing
comment, explicit tag, a comment holding a raw `>`), `R6` UTF-8 and YAML line-break
characters, `R7` byte order mark, `R8` duplicate keys, anchors, aliases, merge keys,
`R10` header placement and concatenation, `R11` `\x3E`/`\x40` escaping and the
raw-marker warning, `R12` YAML 1.1/1.2 portability (leading zero, `_`, sexagesimal,
boolean words, explicit tag) including in extension values, `R13` NaN and Infinity,
`R14` the accepted-scheme warning, `R15` extension fields (key shapes, nested
refusal, older-version and older-release gates, duplicate extension key),
`P1`/`P2` FHP metadata and FHP-vs-FHR selection, `G1`/`G2`/`G3` the GFF3 version
line and block end, the genome link, and FHGFF3-vs-FHR selection, `C1`/`C2` and the
C3 parent-link claims of released FHT, and `V1`–`V6` schema selection including the
FHR 1 compatibility path and `unsupported`.

`V7` has no vector by design: rule V7 changes no default outcome and publishes no
draft contract in the shared suite ("This suite publishes no draft contract, so no
vector is valid or invalid under V7"). This build implements the lane in
JavaScript, so it is accounted for in two other places: `test/default-gate.test.mjs`
proves the lane-off readings (engine and JavaScript reference) are exactly the
recorded goldens, and the lane-on behaviour is proved against the pinned FHT draft,
the pinned FHGM record contract and the two development suites (below).

## Vectors not run, and why

**69 vectors: 65 shared vectors of two formats, and 4 released FHT vectors.** They
are reported as skipped with the reason, by both `npm run conformance` and
`npm test`; none is counted as a pass.

- **`microdata`, 27 vectors** (`microdata-*`): the HTML microdata binding of
  `docs/MICRODATA.md` (rules M1-M5) is a separate reader path. It needs HTML
  parsing with the microdata item/token-list/first-wins/implicit-end-tag rules, and
  it has no checksum coverage rule at all — a microdata vector pins a whole
  extracted metadata object. Nothing in this build reads HTML.
- **`jsonld`, 38 vectors** (`jsonld-*`): the canonical JSON-LD form of
  `docs/JSONLD.md` (rules J1-J9). **J3, J4 and J5 are explicitly JSON-LD
  *processor* vectors** (framing/compacting against a context other than the FHR
  context alone, `@nest`, `@import`, remapped and remote contexts), which needs a
  JSON-LD implementation this library does not have, so the whole format is
  reported not run rather than partly passed.
- **`fht-fasta`, 4 vectors**: each expects a C3 parent-link claim to be
  `checked-fail` against parent files that the `v0.8.0` suite does not publish, so
  no reader can reach that verdict from the vendored bytes. The same C3 cases are
  exercised by the engine differential with `--fht` against the FHT suite checkout.

Also unexercised by the suite, so untested by anything here rather than merely
"not failed":

- the reader's byte/node/depth limits beyond what the vectors' headers reach (the
  10,000-line `limit` outcome is a unit test here);
- 64 MiB metadata-file handling. Streaming is tested here rather than by the
  suite: the differential reads every input through the engine in 1-, 7- and
  4096-byte chunks and requires the same result, and `test/engine-reader.test.mjs`
  reads a sparse file over 2 GiB;
- writers of every kind: no combine, no YAML/JSON/JSON-LD/microdata output, so J7,
  J8 and M5-class writer obligations are not exercised here at all;
- integers beyond `Number.MAX_SAFE_INTEGER`, which the suite never uses (the R13
  precision warning is a unit test here);
- FHGM K4 (feature-target resolution) when a reading has no feature layer, or one
  whose rows cannot be trusted: the default lane indexes the enclosing file's own
  rows for their `ID` and `type`, and without usable rows the verdict is
  `not-checked` or `unchecked` - a declared gap, never a pass and never a
  rejection;
- parent-link recomputation beyond the supplied cases: `verifyParentLinks` runs in
  JavaScript, against parent bytes the caller hands over.

## The engine differential

`scripts/engine-differential.mjs` reads every input through the engine and through
the JavaScript reference (`src/js-reader.js`) and compares, per input: the verdict,
the checksum (stated, computed, matches), the metadata, the selection (type,
release, rule), the stripped bytes, and the engine's own result over 1-, 7- and
4096-byte chunks. With `--fht <FHT-Specification checkout>` it adds 20 C3
parent-link cases, comparing the engine's `verifyParentLinks` with the JavaScript
one. It runs in the primary CI job (and with `--fht` in the draft-lane job, where
that checkout exists).

Measured 2026-12-15 with `--fht` (FHT-Specification at `e6ba1c737c9c`):

```text
engine differential: 512 inputs, engine @fair-bioheaders/core vs the JavaScript reference
  conformance                   254 inputs, verdict equal 254
  fht-v0.7.0                     93 inputs, verdict equal 53
  reader-policy-counterparts     78 inputs, verdict equal 78
  reader-policy-file             32 inputs, verdict equal 32
  reader-policy-metadata         32 inputs, verdict equal 32
  examples                        3 inputs, verdict equal 3
  parent-links-fht-suite         10 inputs, verdict equal 10
  parent-links-fht-v0.7.0        10 inputs, verdict equal 9
declared differences observed: 322; undeclared: 0; misfiled: 0; stale declarations: 0
```

Every difference has to be declared in `test/engine-differences.json` with its
field, a condition the script checks, the input ids and a reason. The run fails on
an undeclared difference, on a declared one whose condition does not hold
(misfiled), and on a declaration no input exercises any more (stale). Because a
declared difference says the JavaScript reference is the incomplete side, each
condition also holds the engine's value against an expectation the script computes
without either reader (`oracle()`): the input minus its leading header block for a
strip, the SHA-512/256 of every byte but the single checksum line, the header block
parsed by `js-yaml` directly and the selection it cites, and the manifest's verdict.
The declared classes:

| Field | Class | Inputs | Why it is not a disagreement to fix |
| --- | --- | --- | --- |
| checksum | `js-empty-on-rejection` | 80 | both reject; the reference stops before hashing and reports empty values; the engine's computed checksum equals the independent digest and its stated value is the one on the checksum line |
| metadata | `js-empty-on-rejection` | 39 | both reject; the reference reports `{}` after a framing or YAML error; the engine's metadata equals the header block's own parse |
| selection | `js-empty-on-rejection` | 28 | both reject; the reference stopped before selecting; the engine's selection is the one that parse cites |
| selection | `js-v4-placeholder` | 7 | both answer `unsupported` (V4); the reference fills a placeholder selection, the engine reports none |
| strip | `od5-engine-strips-malformed-checksum-line` | 48 | OD-5: strip follows the engine, which strips a block whose checksum line breaks R2, R5 or R6; the reference refused; the engine's output equals the input minus its header block |
| strip | `od5-engine-refuses-without-g1` | 6 | OD-5: the engine refuses to strip GFF3 without a valid G1 line; the reference stripped it; both readers reject these inputs |
| verdict | `released-fht-not-in-reference` | 36 | OD-2: released FHT is read by the engine; the reference has no released FHT and reads the citation as FHR (V5). The engine's verdict equals the manifest's |
| verdict | `released-fht-c3-needs-parent-files` | 4 | the manifest's `invalid` comes only from a C3 `checked-fail` against a parent file v0.8.0 does not publish; the engine reads the file alone as valid. Acceptance declares the same 4 not-run; `--fht` compares their claims |
| selection | `released-fht-not-in-reference` | 73 | the same cause, on selection |
| parentLinks | `parent-type-read-from-parent` | 1 | exactly one claim of that one vector: JavaScript `checked-fail` (the manifest's), engine `not-checked`; see below |

**C3 parent links stayed in JavaScript (OD-4 stage 2).** The decision was to move
them only if every case agreed. 19 of 20 agree; on
`fht-v070-fasta-parent-mixed-verdicts` claim 1 the engine answers `not-checked`
(no supplied parent of the type) where the JavaScript check and the manifest answer
`checked-fail`: the supplied parent cites the FHT draft by its raw-main URL, which
the engine (no draft lane) reads as FHR. With the released counterpart parent the
engine answers `checked-fail`. `verifyParentLinks` therefore stays JavaScript, and
the difference is declared so that a change in either is noticed.

## Draft-lane evidence — remeasured locally 2026-12-22 (Node 24)

These consumer development lanes run in JavaScript, require explicit V7 opt-in and
stay out of the shared 319-vector ledger. Family publication does not adopt a released selection
in this library. Native FHGM differs from the historical `x-fhgm-models` extension.

| Artifact | Last-touch commit | SHA-256 | Downloaded bytes | Vectors / result |
| --- | --- | --- | --- | --- |
| FHT contract | `eb6c36d37771918a754d12719a29cad1876fb73c` | `b62c4e227042e162b43d2c461cfe6c3ece3806636ca88a4cf9b0b2f902fb1fc3` | 35,293 | C1/C2/C3 development lane |
| FHT suite | `e6ba1c737c9caddc53b99a4a107825d7a16a4765` | `d0147d3ad97c0fad0ede94ae76340632a86a160f566b01129e592e643fd77492` | 89,146 | 93 pass / 0 fail / 0 not-run |
| FHGM record | `06176262f9824f26d974a15d8feeebde1fbeb0a8` | `b7075e5872e0a5ffce5ae61c590ce182f1f219fa269413cad3b1a966753cfeae` | 11,522 | unchanged bytes |
| FHGM overlay | `019bc29e32ce225791053dd2ce323bb91f304ce1` | `533b3120f4a86590f1b60a2175487597c99b646b3d092b7818b1f682c6cecf9b` | 3,191 | unchanged bytes; own last-touch revision |
| FHGM suite | `42862d9dcbeec8e40b127c1bbf1120f21fe16128` | `9827a8749264228578c60b89fb6189ac9a7643edfac8431a6be615eac8cf0cd4` | 113,794 | 92 vectors; 89 pass / 0 fail / 3 not-run |

Total: **182 pass / 0 fail / 3 not-run**. The [previous CI run](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Tools-JavaScript/actions/runs/51114381513/job/157842914698) at `e2dc041` reported 90 FHGM passes / 2 not-run, but counted the B1/K1 attribution difference as a pass. The corrected scorer uses the FHGM result's structured rule verdicts, not concatenated diagnostic text. The three named FHGM abstentions are:

- `carrier-cites-raw-main`: upstream requires B1 rejection; this reader reports B1 pass and K1 reject. No B1 pass credit is awarded.

- `feature-inventory-complete-empty`: K4 is not checked without a usable feature layer.
- `feature-target-bare-parent`: `layers.gff3: reject` belongs to gff3-validator.

FHT C1 now checks all five supplied integer BUSCO counts using exact integer
summation, including integral floating point inputs. This reader rejects counts
outside `Number.isSafeInteger` (absolute value above 2^53−1): YAML/JSON Number
parsing cannot preserve their source precision. This is a consumer limitation,
not a new owning-contract range constraint. Schema validation owns partial,
boolean, fractional and out-of-range counts. C2 URL closure and C3 exact parent-file
identity retain their existing boundaries. The four former FHT promotion candidates
carry upstream D3 `accepted-file-identity-only` reviews; those establish no biological
derivation. FHGM B1/K1–K6 checks retain their existing implementation and K4 abstention
boundary; this refresh adds no GFF3 syntax, ontology or biology validator.

The user requested CI repair after freshness reported three moved artifacts: FHT
contract, FHT suite and FHGM suite. Contents API base64 bytes were checked against
Git blobs, downloaded lengths and SHA-256. The FHT contract changed from 34,396 to
35,293 bytes; FHT suite from 82 to 93 vectors; FHGM suite from 62 to 92. The unchanged
FHGM overlay now records its own last-touch commit instead of the common historical
snapshot. Previous measurements remain in provenance history. Historical November
18/19 scores of FHT82/FHGM62 describe the superseded pins, not this build.

Every requested suite requires a complete pin. Missing, partial or mismatching
provenance refuses scoring; absent suite paths fail. That measurement predates spec
001 and was taken against the v0.6.0 shared payloads. Runtime performs no
upstream fetch, and freshness errors/404 controls remain failures rather than passes.

## Accounting the suite

`npm run test:ci` (`scripts/check-test-report.mjs`) runs Node's own test runner with
the TAP reporter and then refuses to call the run a success unless the suite is
still the whole suite. It fails on:

- zero leaf tests, or a discovered test file that contains none - an empty harness
  reports success without the guard;
- a vector of the pinned manifest with no test, or with two;
- a skip for anything other than the declared not-run formats, with a reason that is
  not the declared one, or a declared not-run format that ran anyway - so a hole
  cannot be filled by silence in either direction;
- any failing test.

Two demonstrations that the guard bites, both local and both reverted: silencing one
runnable vector (`{ skip: ... }` on `gfa-lf`) left `node --test` reporting
`pass 369, fail 0` while the guard exited 1 with
`gfa-lf (gfa): skipped with "silenced on purpose", and it is not a declared not-run
format`; pointing it at a file with no tests exited 1 with
`the runner reported 1 file(s) and no leaf test at all`. The cross-repository
demonstration - a deliberate bad vector expectation making the CI job red - is
recorded with the PR, because that one only counts on CI.

The guard also checks the workflow itself (`test/workflow.test.mjs`): the primary
`native` job must install and invoke no foreign runtime, must run every acceptance
command (including the engine pin check and the engine differential), must contain no step allowed to fail softly, and any job that does install
Python must say `supplemental` in its name. Adding a `setup-python` step to the
primary job fails the test suite locally before CI ever runs it.

## Cross-checks beyond the vectors

The suite is a pass/fail contract, not a differential, so three extra comparisons
run against the released Python toolkit (`fair-bioheaders` 0.12.0 from PyPI, the
version CI's `reference` job installs; last run 2026-11-18, before spec 001, on the
JavaScript reader and the v0.6.0 vectors):

```text
npm run capability:toolkit
  validity compared on 217 vectors; strip compared on 77 valid vectors
  no disagreements with the toolkit

npm run capability:digest
  valid sequence vectors recomputed: 87; mismatches: 0
  R1/R3/R4 tamper vectors recomputed: 21; stated==computed: 0

npm run capability:yaml -- --sweep
  80709 scalars compared against fair-bioheaders 0.12.0, 0 disagreements
```

The first compares this library's verdict with the toolkit's on every uncompressed
sequence vector and compares stripped bytes exactly. The second recomputes the
digests the manifest states. The third compares the YAML stage — R8, R12, R13 — on
a 90-scalar named corpus plus a deterministic 80k combination sweep, which is where
the divergence between `js-yaml`'s YAML 1.1 tag table and PyYAML's resolver was
found and fixed (see [`CAPABILITY.md`](CAPABILITY.md)).

## What this result does not mean

- It is not a claim that the website's browser tools, or `gff3-validator`'s Pyodide
  build, validate anything in JavaScript: they run CPython under Pyodide, and
  [fair-bioheaders.github.io#23](https://github.com/FAIR-bioHeaders/fair-bioheaders.github.io/issues/23)
  rules on how that may be described. This library is separate, and its results
  are its own (computed by the shared engine it pins).
- It is not GFF3 feature validation. The FHGFF3 vectors cover the header and the
  container rules; feature lines, SO terms and biology belong to
  `gff3-validator`.
- It is not FHGM support, at any version, and not support for the FHT draft pin.
  Released FHT (v0.7.0) is read by the engine and counted above. The rule-V7 lane
  recognises the pinned draft bytes behind an explicit caller decision and warns on
  every record it reads that way; recognition is what V7 calls it, and the
  draft-lane counts above are never merged into this one.
- It is not a release. Nothing here is published, tagged or merged by this work, and
  `version` in `package.json` is `0.0.0` to say so.

## Missing suite provenance (#8)

The maintainer reaffirmed option 1 on 2026-11-16: every requested draft suite must
state a complete pin before any suite is scored. A missing or partial pin exits 2
with `NOTHING SCORED`, no per-type counts and no total. The separate suite-check
CLI also fails on an absent pin, including when invoked through a symlink. A run
with no existing requested suite path exits 3 instead of reporting success.
Historical `UNPINNED` measurements above describe earlier behavior, not the current
posture. The shared ledger is 319 vectors since the v0.8.0 re-vendoring (spec 001); development pins were deliberately refreshed on 2026-11-20 as recorded above.
