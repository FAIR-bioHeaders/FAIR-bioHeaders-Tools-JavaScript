# FAIR-bioHeaders in JavaScript

Read, check and strip [FAIR-bioHeaders](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Specification)
metadata headers — FHR in reference-genome FASTA and GFA, FHP in protein FASTA,
FHGFF3 in GFF3, FHT in transcriptome FASTA — from JavaScript on Node.js, with a browser-safe entry for metadata validation (see Browser use).

A FAIR-bioHeaders header is a block of YAML lines at the top of a data file
(`;~key: value` in FASTA, `#~key: value` in GFA and GFF3). The metadata validates
against a per-type JSON Schema, and a SHA-512/256 checksum of the file's exact
bytes covers everything except the checksum line itself. This library is the
reader side of those rules for Node.js: parse the header, recompute the checksum,
select the contract the record cites, validate against it, and take the header out
again. The rules run in the shared FAIR-bioHeaders engine, the
[FAIR-bioHeaders-Tools](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Tools)
Rust core compiled to WebAssembly and installed from npm as
[`@fair-bioheaders/core`](https://www.npmjs.com/package/@fair-bioheaders/core) 0.9.0
(exact pin, `.github/engine-pin.json`). The API is asynchronous.

```js
import { inspectFile, stripFileTo } from 'fair-bioheaders';

const reading = await inspectFile('genome.fhr.fasta');
if (!reading.valid) {
  console.error(reading.outcome);      // 'invalid', 'unsupported' (V4) or 'limit'
  console.error(reading.errors);       // e.g. 'R3.checksum-mismatch: Checksum verification failed'
} else {
  console.log(reading.selection);      // { type: 'FHR', release: 'v0.8.0', rule: 'V3', schemaFile: 'fhr-2.1.json', schemaSha256, draft: false }
  console.log(reading.checksum);       // { stated, computed, matches: true, coveredBytes }
  console.log(reading.engine);         // the pinned engine build that produced this reading
  await stripFileTo('genome.fhr.fasta', 'genome.plain.fasta');
}
```

## What this is, and what it is not

**It is a Node.js library around the shared engine.** Reading, validation,
checksum verification and stripping run in `@fair-bioheaders/core`, the same Rust
engine the FAIR-bioHeaders-Tools CLI and the Python package use, here as one
WebAssembly module loaded once per process (spec 001, decided 2026-12-15). There is
no JavaScript fallback: if the engine cannot be loaded, or the installed build is
not the pinned one, every call rejects with an `EngineError`. No Python, no Rust
toolchain and no subprocess is involved, and nothing is fetched at run time.

Three things still run in JavaScript: the opt-in rule-V7 draft lane (the FHT draft
and the historical FHGM extension, `{drafts: [...]}`), the FHGM model rules, and the
FHT C3 parent-link check. The former JavaScript rule implementation
(`src/js-reader.js`) is kept as the lane and as the reference the CI differential
compares the engine with; it is not a fallback.

**It is not the website's tooling.** The browser tools on
[fhref.org](https://fhref.org) (the metadata viewer, the table builder, the
GFF3 validator page) are a different codebase with different guarantees. The
family has already ruled ([fair-bioheaders.github.io#23](https://github.com/FAIR-bioHeaders/fair-bioheaders.github.io/issues/23))
that the website's FH\* validation must not be claimed as validation performed
by JavaScript, because that path runs the Python toolkit under Pyodide. Nothing
here inherits, wraps or replaces that page, and the website is not prior art for
this library: those tools are not built on it, and no claim about them is made
here. Conversely, this library's results are not the website's results.

**It is not `gff3-validator`.** This library reads and checks the FHGFF3 *header*.
GFF3 syntax, sequence-ontology terms and biological consistency belong to
[`gff3-validator`](https://github.com/FAIR-bioHeaders/gff3-validator), and a valid
FHGFF3 header says nothing about the features below it.

**It is not a writer.** There is no `combine`: nothing here computes a new
checksum or emits a header. See [What is not implemented](#what-is-not-implemented).

**It is not a Python wrapper.** The primary CI job installs no Python and runs no
foreign runtime; it checks the engine pin and runs the engine differential. The
reference-toolkit differentials are a separate, labelled
supplemental job, and the check that the pinned drafts still match the owning
repositories' live default branch is a third job, advisory and non-gating. See
[Conformance](#conformance).

## Install

Nothing is published yet. This repository's `package.json` is set up for it —
`name: fair-bioheaders`, `license: MPL-2.0` — but publication to npm is a
maintainer action and has not happened; `npm view fair-bioheaders` returned 404
(name unclaimed) on 2026-11-14, re-verified against the npm registry on
2026-11-20 (both `fair-bioheaders` and `@fair-bioheaders/javascript` still
404), and no ownership of that name is asserted here.
Until then, install from the repository. Pin the exact tested revision in
automation; omit the fragment to follow the default branch. This installs the
wrapper from Git and its exact-pinned `@fair-bioheaders/core` 0.9.0 dependency
from npm:

```sh
npm install 'git+https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Tools-JavaScript.git#e5b52cb6ff78720d6c5b743d266c5a9ad4720468'
```

Requires Node.js 20 or later (`node:crypto`'s `sha512-256`, `node:test` for the
test suite). Development is on Node.js 24 (`.nvmrc`).

## Browser use: metadata validation

One operation is exposed for browsers, through a separate entry so the Node API
and its import graph stay exactly as they are:

```js
import { configureEngine, validateMetadata } from 'fair-bioheaders/browser';

// The page serves both files from its own origin: no CDN, no runtime fetch by
// this library, nothing leaves the browser.
const wasm = new Uint8Array(await (await fetch('./vendor/fhcore.wasm')).arrayBuffer());
await configureEngine({ wasm, coreVersion: '0.9.0' }); // must be the pinned pair

const reading = await validateMetadata(record);   // JSON or YAML text, or an object
if (reading.outcome === 'valid') { /* reading.selection names the contract */ }
```

`configureEngine` runs the same identity check as Node — npm version, Wasm
interface, engine and ABI versions, bundled Specification commit and the
SHA-256 of the bytes — against `.github/engine-pin.json`, and rejects anything
else with an `EngineError` (code `8`); a rejected load is forgotten, so a later
correct pair still works. `validateMetadata` returns the same `Reading` the Node
entry returns, produced by the same code (`src/metadata.js`, `src/report.js`):
validation runs in the shared Rust/Wasm engine, with no JavaScript fallback and
no second validator, and `unsupported` (rule V4) stays distinct from `invalid`.
The browser entry is `validateMetadata` only: file reading, streams, checksum
verification of real files, strip, and the rule-V7 draft lane remain Node-side
until each gets its own browser audit. `test/browser-graph.test.mjs` fails if a
Node-only module ever enters this entry's static import graph.

A page with no bundler resolves the two bare specifiers with an import map:

```html
<script type="importmap">
{ "imports": {
    "fair-bioheaders/browser": "/vendor/fair-bioheaders/src/browser.js",
    "@fair-bioheaders/core":   "/vendor/core/index.js"
} }
</script>
```

with the `@fair-bioheaders/core` files (`index.js`, `fhcore.wasm`) and this
package's `src/` copied from the exact pinned releases. This is the wrapper's
browser entry, not the website's validator: what a page does with the result —
including the table-builder integration — belongs to
[fair-bioheaders.github.io#114](https://github.com/FAIR-bioHeaders/fair-bioheaders.github.io/issues/114).

## Container candidate

A local minimal Node.js Alpine runtime image candidate is documented in
[`docs/CONTAINER.md`](docs/CONTAINER.md). It is a build/test/documentation
candidate only: no image push, registry publication, npm release, or deployment
is authorized by that document. The runtime contains the installed JavaScript
package (with the pinned `@fair-bioheaders/core` WebAssembly engine, checked
against `.github/engine-pin.json` while the image is built) and required
schema/resource/license files; it does not include Rust, Cargo, Python,
npm/corepack, or build caches.

## Supported contracts

| Type | File | Contract | `schemaVersion` | Supported here |
| --- | --- | --- | --- | --- |
| FHR | reference genome FASTA, GFA | `fhr.json` | `'2.1'` (2.0, 1 historically) | yes (engine) |
| FHP | protein FASTA | `fhp.json` | `'1.2'` (1.0, 1.1) | yes (engine) |
| FHGFF3 | GFF3 annotation | `fhgff3.json` | `'1.2'` (1.0, 1.1) | yes (engine) |
| FHT | transcriptome FASTA | `fht.json` | `'1.0'` | yes (engine), released in v0.7.0; C3 parent links stay JavaScript |
| FHGM | gene-model records inside an FHGFF3 header | — | — | **no native FHGM.** The historical draft is read only through the opt-in rule-V7 lane, against bytes pinned by commit and SHA-256 |

Versions were read from the shared registry, not assumed: `schemas/provenance.json`
records `schemas/versions.json` at tag `v0.8.0` of FAIR-bioHeaders-Specification
(commit `72cb46b98160ecc7a7f20ef579a6879d5030c40b`), which states FHR `'2.1'`, FHP
`'1.2'`, FHGFF3 `'1.2'` and FHT `'1.0'`. The current citations are
`https://w3id.org/fair-bioheaders/fhr/v0.8.0`, `https://w3id.org/fair-bioheaders/fhp/v0.8.0`,
`https://w3id.org/fair-bioheaders/fhgff3/v0.8.0` and
`https://w3id.org/fair-bioheaders/fht/v0.8.0`. The engine bundles the same v0.8.0
contracts (`bundle_id` `fhb-e4069b5663d5922e`); the copies under `schemas/` are kept
for the JavaScript reference and the V7 lane. The contracts declare
`"$schema": "https://json-schema.org/draft/2020-12/schema"`; see
[`docs/CAPABILITY.md`](docs/CAPABILITY.md).

The shared project published FHT in `v0.7.0` and native FHGM in `v0.8.0`. Released
FHT is read by the engine. Native FHGM is not implemented here: the engine's model
checks and this library's JavaScript FHGM rules disagree on some vectors (a
follow-up outside this repository), so FHGM stays on the JavaScript lane. This
library also keeps its consumer development pins of 2026-11-20 for the FHT draft and
the historical FHGM extension inside FHGFF3; neither pin is a released selection,
and neither draft pin has a w3id alias or a row in `schemas/provenance.json`.

The reader lane rule V7 defines is also implemented, in JavaScript, and the lane is
a caller decision rather than a capability that switches itself on:

```js
import { inspectFile } from 'fair-bioheaders';

// default: no lane, the engine. A draft (raw-main) citation is "any other value" under V5 and is read as FHR.
await inspectFile('rna.fht.fasta');                  // backend: 'engine'

// explicit: recognise the pinned FHT draft, and be told on every record that it is a draft.
const draft = await inspectFile('rna.fht.fasta', { drafts: ['FHT'] });
draft.backend;   // 'javascript-v7-lane'
draft.selection; // { type: 'FHT', release: null, schemaVersion: null, rule: 'V7', schemaFile: null, schemaSha256: null, draft: true }
draft.warnings;  // ['FHT: warning: schema …/FHT-Specification/main/fht.json is an unreleased draft (commit …, sha256 … of those bytes); read against that pinned draft, not a released schema']

// FHGM: records ride inside an FHGFF3 header; the verdict is reported beside the file's own.
const withModels = await inspectFile('annotation.fhgff3.gff3', { drafts: ['FHGM'] });
withModels.valid;      // the FHGFF3 result - unchanged by any draft verdict
withModels.fhgm.valid; // the draft verdict on x-fhgm-models
```

The lane is never the default: only a non-empty `drafts` option opens it, and
`{drafts: []}` stays on the engine.

The draft bytes are vendored under `drafts/` and pinned in `drafts/provenance.json`
to the commit and SHA-256 below; the digest is re-verified before anything reads
them, and a draft that moved under this build is reported instead of being read
quietly. The re-pin of 2026-11-18 **moved these contract bytes** — unlike the suite-only
re-pin of 2026-11-16, whose narrative claimed the contracts had not moved and is now
superseded in `drafts/provenance.json` with the superseded digests kept on the record.

| Draft | Owning repository | Pinned commit | SHA-256 of the pinned bytes |
| --- | --- | --- | --- |
| FHT | FHT-Specification | `eb6c36d37771918a754d12719a29cad1876fb73c` | `b62c4e227042e162b43d2c461cfe6c3ece3806636ca88a4cf9b0b2f902fb1fc3` |
| FHGM | FHGM-Specification | `06176262f9824f26d974a15d8feeebde1fbeb0a8` | `b7075e5872e0a5ffce5ae61c590ce182f1f219fa269413cad3b1a966753cfeae` |

Those are the **contract** bytes the lane compiles. The **development suites** are a
separate pair of pins, because a suite and its contract move at different times:

| Draft | Suite commit | Suite manifest | SHA-256 | Vectors |
| --- | --- | --- | --- | --- |
| FHT | `e6ba1c737c9caddc53b99a4a107825d7a16a4765` | `conformance/manifest.json` | `d0147d3ad97c0fad0ede94ae76340632a86a160f566b01129e592e643fd77492` | 93 |
| FHGM | `42862d9dcbeec8e40b127c1bbf1120f21fe16128` | `development/conformance/manifest.json` | `9827a8749264228578c60b89fb6189ac9a7643edfac8431a6be615eac8cf0cd4` | 92 |

A count is a note about a digest, never the thing being pinned: `scripts/ci/suite-pin.mjs`
refuses a manifest that does not digest to the recorded value, and refuses one that does
digest while disagreeing with the count above.

FHGM is not a header type at all: its records carry no `schema`, no
`schemaVersion` and no checksum, and travel in the `x-fhgm-models` extension key of
an FHGFF3 header, so the file keeps its released FHGFF3 citation and routing. The
implemented model rules are B1 (the boundary), K1 (transport), K2 (record contract),
K3 (unique `modelId`), K4 (feature-target resolution) and K5 (reference agreement)
and K6 (predecessor verdicts against snapshots the caller supplies). K4 resolves a
`featureId` as written against the percent-decoded `ID` and `type` of the GFF3 feature rows —
exactly one gene row passes. The layer is an injected resolver: by default the lane
indexes the file's own rows through `src/features.js`, a caller holding the feature
layer elsewhere can inject `options.features` (row facts or GFF3 content) or the
older `{ fhgm: { geneIds } }` shorthand, and `features: null` closes the check.
Indexing two columns of a row resolves a pointer and validates no feature: SO terms,
coordinates and biology stay with
[`gff3-validator`](https://github.com/FAIR-bioHeaders/gff3-validator). Without a
layer K4 is `not-checked`; with an untrustworthy one (a row without nine fields) it
is `unchecked` — never a pass, never a rejection.

[`docs/MATRIX.md`](docs/MATRIX.md) is the full type x operation x serialization
matrix, generated from the same registry the reader uses; it states every hole with
its reason.

## API

All functions are named exports of the package root. The library is ESM only, and
every function that reads or strips a file returns a promise. The engine is loaded on
the first call (one load per process, however many calls are in flight); importing
the package loads nothing.

| Function | What it does |
| --- | --- |
| `inspectBytes(bytes, {container})` | check a file's bytes (a `Uint8Array`); resolves to a `Reading` |
| `inspectStream(asyncIterable, {container})` | the same over chunks, any size, gzip and BGZF included |
| `inspectFile(path, opts)` | the same for a file on disk, streamed in 1 MiB chunks; the container is inferred from the name unless `container` is given |
| `validateMetadata(text \| bytes \| object, {format: 'json' \| 'yaml'})` | contract selection and validation of a metadata document with no data file |
| `stripBytes(bytes, {container})`, `stripFile(path, opts)` | remove the header block, byte-exact; resolve to the payload bytes |
| `stripFileTo(input, output, opts)` | the same, streamed to `output` through a temporary `.partial` file that is renamed only on success |
| `load()` | load the engine now; resolves to its identity (`version`, `engineVersion`, `abiVersion`, `wasmInterface`, `bundleId`, `specCommit`, `wasmSha256`) |
| `ENGINE_PIN`, `EngineError`, `StripRejected`, `HeaderError` | the pinned engine identity and the three error classes |
| `digest(bytes)` | base64 SHA-512/256 of exactly those bytes |
| `containerOf(path)`, `READ_CONTAINERS` | the container a file name implies; the containers the engine takes (`fasta`, `gfa`, `gff3`) |
| `TYPES`, `TYPE_IDS`, `RELEASED_TYPES`, `DRAFT_TYPE_IDS`, `capability(...)`, `capabilityRows()`, `headerTypesByContainer(...)`, `describeType(...)` | the five-type registry the capability matrix is rendered from |
| `draftSupport()`, `draftEntry(type)`, `draftSuitePin(type)`, `loadDraft(type)`, `draftProvenance` | the rule-V7 pin: what it is, where the bytes are, and which development-suite revision this build's draft evidence names |
| `checkFhgmModels(header, {base, overlay, predecessors, features, geneIds})` | the FHGM draft verdict (JavaScript): B1, K1, K2, K3, K5, K6, and K4 against `features` (row facts or GFF3 content) or `geneIds` |
| `verifyParentLinks(record, {resolveParent})` | FHT rule C3 (JavaScript): checked-pass / checked-fail / unchecked, against parent bytes the caller hands over |

A `Reading` is `{outcome, valid, container, metadata, checksum: {stated, computed,
matches, coveredBytes}, selection: {type, release, rule, schemaFile, schemaSha256,
draft}, diagnostics, errors, warnings, layers, engine, json, backend}`.
`outcome` is `valid`, `invalid`, `unsupported` (V4: a release this build has no
contract for; the record is never checked against a different schema) or `limit`
(a reader limit, such as more than 10,000 header lines). `diagnostics` are the
engine's structured findings (`severity`, `code`, `rule`, `layer`, `message`,
`headerLine`, `byteOffset`, `byteLength`, `jsonPointer`); `errors` and `warnings`
are the same as `code: message` strings. `json` is the engine's exact result text,
and `engine` names the build that produced it. A reading taken with the V7 lane open
has `backend: 'javascript-v7-lane'`, `engine: null`, `json: null`, the lane's
`selection.schemaVersion`, and `fhgm` / `parentLinks` blocks where they apply.

Nothing rejects for a non-conforming file. A promise rejects for a caller error (a
`TypeError` for input that is not bytes, a `HeaderError` for a missing or unknown
container), for an engine that cannot be loaded or is not the pinned build
(`EngineError`, `code` 8 for an incompatible build), and in strip for a header block
the engine refuses (`StripRejected`, with the engine's `diagnostic`).

The rules each finding names are the shared identifiers: `R1`-`R17`
([`docs/FORMAT.md`](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Specification/blob/main/docs/FORMAT.md)),
`P1`-`P2` (`docs/FHP.md`), `G1`-`G3` (`docs/FHGFF3.md`), `C1`-`C3` (`docs/FHT.md`)
and `V1`-`V7` (`docs/SCHEMA-VERSIONS.md`).

## Conformance

Acceptance is the shared suite: FAIR-bioHeaders-Specification's `conformance/`
vectors at tag `v0.8.0`, vendored byte-for-byte and pinned in
`conformance/provenance.json`, including the released FHT sub-suite
`conformance/fht-v0.7.0/`. No JavaScript-specific test suite is defined, and none
is needed — the vectors are language-neutral by design.

```sh
npm test                     # unit tests + the shared vectors (not-run vectors are skipped with a reason)
npm run test:ci              # the same suite, accounted: zero tests / missing vector / unexplained skip fails
npm run conformance          # per-format table over all 412 vectors (319 shared + 93 FHT)
npm run check:engine-pin     # the installed @fair-bioheaders/core is the pinned build
npm run check:vendoring      # the vendored copies and the pinned drafts still match their provenance
npm run check:drafts         # just the draft pins
npm run check:matrix         # docs/MATRIX.md still matches src/types.js (`npm run matrix` regenerates it)
npm run check:docs           # README/llms.txt state the registry's versions and real counts
npm run check:license        # LICENSE and package.json agree, body is canonical MPL-2.0, dependency licences as installed
node scripts/engine-differential.mjs   # the engine against the JavaScript reference, over every input
```

Current result on the pinned suite of 319 vectors: **254 of 254 runnable vectors
pass** — fasta 107/107, gfa 58/58, fhp-fasta 43/43, fhgff3 46/46 — and **65 vectors
are not run** (jsonld 38, microdata 27) because those reader paths are not
implemented. Of the 93 released FHT vectors, **89 pass and 4 are not run**: they
expect a C3 `checked-fail` against parent files the v0.8.0 suite does not publish.
Not-run vectors are reported as skipped with a reason, never as passes.

**The engine differential.** CI also reads every input through the engine and
through the JavaScript reference (`src/js-reader.js`) and compares verdict,
checksum, metadata, selection and strip, and the engine's result over 1-, 7- and
4096-byte chunks: 492 inputs, or 512 with the 20 C3 parent-link cases where the FHT
suite is checked out. Every difference must be declared, with a reason, in
`test/engine-differences.json`; an undeclared difference, a declaration whose
condition does not hold and a declaration nothing exercises all fail. The declared
classes are where the reference stops early on input both reject, the V4
placeholder, the strip decisions of OD-5, released FHT (which the reference does
not have, and 4 of whose vectors need parent files the suite does not publish) and
one parent-link case. Each class's condition also checks the engine's own value
against an expectation computed independently of both readers; see [`docs/CONFORMANCE.md`](docs/CONFORMANCE.md).

With the V7 lane requested, the JavaScript lane is exercised against the two
development suites that own the drafts, each verified against its own pin before
anything is scored: **182 pass, 0 fail, 3 not-run across 185 development vectors**,
measured locally 2026-12-22 with Node 24. FHT is **93/93** at suite `e6ba1c737c9c`;
FHGM is **89 pass / 0 fail / 3 not-run** at suite `42862d9dcbee`. The abstentions
name unavailable K4 evidence, a GFF3-validator-owned rejection, and upstream B1
selection rejection that this reader instead attributes to its historical K1
overlay. None is counted as a pass. These
results never add to the 319. Full breakdown, and the list of what is not implemented
or claimed: [`docs/CONFORMANCE.md`](docs/CONFORMANCE.md), and
[`docs/USAGE.md`](docs/USAGE.md) for recipes.

A requested draft suite without a complete pin is refused before any suite is
scored (issue #8, reaffirmed 2026-11-16). Missing or partial suite provenance exits
2 with `NOTHING SCORED`; no supplied existing suite path exits 3. Shipped pins and
default released behavior are unchanged.

## Limits you should know about

- **Integers beyond 2^53-1 are inexact in `metadata`.** The engine reads them
  exactly, and `reading.json` carries the exact text; `reading.metadata` is that
  text parsed by JavaScript, whose numbers are IEEE-754 doubles. The reader reports
  every such integer with an R13 warning (`PRECISION.integer`, with its JSON
  pointer) rather than hiding it. The V7 lane reads through `js-yaml` and warns the
  same way.
- **Node only, for now.** The engine module is read from the installed package with
  `node:fs`, and `digest` uses `node:crypto`. Browser, Deno and Bun support is not
  claimed.
- **Asynchronous only.** There is no synchronous API (decided 2026-12-15).
- **Streaming, bounded memory, except where the result is one buffer.**
  `inspectFile`, `inspectStream` and `stripFileTo` feed the engine 1 MiB chunks, and
  the engine keeps only the header lines (at most 1 MiB and 10,000 lines, the
  limits of `docs/FORMAT.md`; beyond them the outcome is `limit`). A file over 2 GiB
  is tested. `stripFile` reads in chunks too, but returns the whole stripped file as
  one buffer, and `inspectBytes` / `stripBytes` take the whole input in memory: use
  `stripFileTo` for a file of any size. gzip and BGZF input is
  decompressed by the engine. The FHGM draft lane on a GFF3 file also keeps the
  file's own feature index for K4 (each row's `type` and `ID`, and at most 20
  listed malformed rows); a FASTA or GFA file is never indexed.
- **A streamed strip can be refused after it started.** The engine refuses some
  header blocks only once it reaches them (for example a header that starts after
  data). `stripFileTo` writes to a temporary file and removes it on refusal, so
  `output` is either complete or absent; `StripRejected` reports `writtenBytes`.
- **A draft reading is not a released-contract reading.** It is labelled in three
  machine-checkable places (`rule: 'V7'`, `release: null`, the warning naming the
  commit and digest), and it never changes what the same bytes produce with the
  lane shut. FHGM verdicts are reported in a separate block for the same reason.

## What is not implemented

Stated as a list so it can be checked against, and each cell carries the same reason
in [`docs/MATRIX.md`](docs/MATRIX.md):

- **no writer.** No `combine`, no checksum emission, no YAML/JSON/JSON-LD/microdata
  output for any type. Creating or editing a header means a tool that writes one.
- **no JSON-LD or HTML microdata reader.** All 65 vectors of those two formats are
  reported not-run with their reasons (`docs/JSONLD.md` J3-J5 need a JSON-LD 1.1
  processor; `docs/MICRODATA.md` M2 needs HTML parsing with implied end tags).
  Nothing here reads a `.jsonld` or `.html` file.
- **no GFF3 feature validation**, and deliberately so: `gff3-validator` owns feature
  lines, SO terms and biology. The FHGM lane's K4 reads two columns of each feature
  row (`type` and `ID`) to resolve a `featureId` pointer; it judges none of them.
- **no parent-link verification by default.** A record's parent checksum is
  metadata this library reports without recomputing. C3 recomputation runs in
  JavaScript, through `verifyParentLinks` or the FHT lane, only against parent bytes
  the caller hands over, and an unsupplied parent leaves the link `unchecked` - never
  `verified`. It was not moved to the engine: on 1 of the 20 parent-link cases the
  engine's verdict differs (it reads a draft-citing parent as FHR).
- **no gzip writing, no browser, Deno or Bun build** (the engine module is read
  with `node:fs` and `digest` uses `node:crypto`), no synchronous API, and no
  TypeScript declaration files.
- **no native FHGM implementation.** Released FHT is read by the engine; FHGM is
  read only by the JavaScript V7 lane, which recognises pinned draft bytes behind an
  explicit caller decision and warns on every record, which rule V7 calls
  recognition rather than adoption.
- **no release of this library.** No npm publication, no tag, no DOI, and
  `package.json` says `0.0.0`.

## Setup and API guide

See [the complete installed-package quickstart and API guide](docs/GETTING-STARTED.md)
for prerequisites, positive and rejection examples, errors, side effects and
resource boundaries. The pinned draft lane is opt-in through `{drafts: [...]}`;
its exact commits and digests remain recorded above and in `drafts/provenance.json`.

## Repository layout

| Path | What it holds |
| --- | --- |
| `src/` | the library: `engine.js` (loads and checks the pinned engine), `reader.js` (the engine-backed API), `js-reader.js` (the JavaScript reader: the V7 lane and the differential reference), `lines.js` (R1, R6, R7, R10, G1 block scan), `checksum.js` (R2-R5), `yaml.js` (R8, R12, R13, limits), `scalars.js` (the two YAML dialect tables), `types.js` (the five-type registry), `selection.js` (V1-V7), `drafts.js` (the V7 pin), `validate.js` (contract validation, format assertion, R14), `fhgm.js` (B1, K1, K2, K3, K5, K6), `parent-links.js` (C3), `serializations.js` (what is scored and what is declared not-run) |
| `schemas/` | vendored released contract copies plus `provenance.json` (source tag, commit, SHA-256 per file) |
| `drafts/` | the rule-V7 draft contracts, pinned by commit and SHA-256 in their own `provenance.json`; released-contract-only is `schemas/`, and that split is the point |
| `conformance/` | vendored shared vectors plus `provenance.json` (source commit, per-file digests) |
| `examples/` | vendored shared minimal examples used as valid fixtures |
| `scripts/` | `run-conformance.mjs`, `check-test-report.mjs` (the accounting guard), `check-engine-pin.mjs`, `engine-differential.mjs`, `make-matrix.mjs`, `golden-default-off.mjs`, `check-vendoring.mjs`, `check-docs.mjs`, `check-license.mjs`, `capability/` (the dependency study, the differential checks against the toolkit and the draft-lane runner), `ci/` (`engine-provenance.mjs`: the pinned engine's tag, commit and npm tarball; `draft-pins.mjs`: pinned contract bytes against a checkout at that commit; `suite-pin.mjs`: the pinned development suite against a checkout at the suite commit; `draft-pin-freshness.mjs`: pinned digests against the owning repository's live default branch, advisory and non-gating) |
| `test/` | unit tests, the vector-driven acceptance test, the default-gate goldens (engine and JavaScript reference), the declared engine differences and the workflow guard |
| `testutil/` | test fixture builders, kept out of `test/` because `node --test` treats every file under `test/` as a test file |
| `docs/` | `MATRIX.md` (the generated capability matrix), `CAPABILITY.md` (dependency and dialect findings), `CONFORMANCE.md` (vector results and boundaries), `USAGE.md` (recipes and the warning taxonomy) |
| `skills/` | a skill for coding agents working with this library |

## Licensing

MPL-2.0, in both places that matter: the `LICENSE` file and the `license` field of
`package.json` (`MPL-2.0`, a valid SPDX id; `npm pack --dry-run` output is recorded
in [`docs/CAPABILITY.md`](docs/CAPABILITY.md)). `LICENSE` carries the project's
provenance split — historical USDA-ARS material stays public domain within the
United States, contributions from March 2025 onward are MPL-2.0, third-party
material keeps its own licenses, previously distributed versions keep the terms they
were distributed under, and a file's modification date does not settle its parts.
This repository holds no historical USDA-ARS material today; the terms are stated
so that an import cannot silently drop them. The vendored contract copies keep the
licensing of the specification repository, recorded per file in
`schemas/provenance.json`. Runtime dependencies are distributed as separate
modules: `@fair-bioheaders/core` is MPL-2.0 and ships its own third-party notices
(`THIRD-PARTY-LICENSES.yaml` and supplements), and `ajv`, `ajv-formats` and
`js-yaml` (used by the V7 lane and the reference) are MIT; `npm run check:license`
checks each installed licence and notice file.

## Citing

The specification is what should be cited, at a version:
FAIR-bioHeaders-Specification v0.8.0, and the 2024 FHR paper
[doi:10.1093/bib/bbae122](https://doi.org/10.1093/bib/bbae122). This library has
no release, no DOI and no citation record of its own yet; see
[FHR-Citation](https://github.com/FAIR-bioHeaders/FHR-Citation) for the family's
citation guidance.
