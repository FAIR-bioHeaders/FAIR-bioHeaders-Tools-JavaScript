# Using this library

Everything below was run against the tree as committed; the outputs are real.
Every function that reads or strips a file is asynchronous: the checks run in the
shared engine, `@fair-bioheaders/core` (WebAssembly), which is loaded on the first
call and reused.

## Reading and checking a file

```js
import { inspectFile } from 'fair-bioheaders';

const reading = await inspectFile('genome.fhr.fasta');

reading.outcome;          // 'valid' | 'invalid' | 'unsupported' (V4) | 'limit'
reading.valid;            // outcome === 'valid' — nothing rejects for a bad file
reading.errors;           // ['R3.checksum-mismatch: Checksum verification failed', …]
reading.warnings;         // ["R14.link-scheme: relatedLink[1] uses the URI scheme 'javascript'; …", …]
reading.diagnostics;      // the same findings, structured: severity, code, rule, layer, message, headerLine, byteOffset, jsonPointer
reading.metadata;         // the header block as a plain object
reading.checksum;         // { stated, computed, matches, coveredBytes }
reading.selection;        // { type: 'FHR', release: 'v0.8.0', rule: 'V3', schemaFile: 'fhr-2.1.json', schemaSha256, draft: false }
reading.container;        // 'fasta'
reading.engine;           // { version: '0.9.0', wasmInterface: '0.10', bundleId: 'fhb-e4069b5663d5922e', specCommit: '72cb46b9…', … }
reading.backend;          // 'engine'
```

The container is taken from the extension (`.fasta`, `.fa`, `.fna`, `.faa`,
`.fas` → `fasta`; `.gfa` → `gfa`; `.gff3`, `.gff` → `gff3`, with `.gz`/`.bgz`
transport removed first). `inspectFile` takes the same options as `inspectBytes`
(`container`, and for the V7 lane `drafts`, `fhgm`, `parents`). Pass the container
explicitly when the name says nothing:

```js
import { readFileSync } from 'node:fs';
import { inspectBytes } from 'fair-bioheaders';

const reading = await inspectBytes(new Uint8Array(readFileSync('stdin-copy')), { container: 'gfa' });
```

A release this build has no contract for is `outcome: 'unsupported'`, with no
selection and an error naming what is available — the record is never checked
against a different contract (V4):

```text
V4.unsupported-version: unsupported schema version: 'https://w3id.org/fair-bioheaders/fhr/v9.9.9' (this tool has FHR schemas for main (v0.8.0), v0.3.0, v0.3.1, v0.4.0, v0.4.1, v0.4.2, v0.5.0, v0.6.0, v0.6.1, v0.7.0, v0.8.0)
```

## Large files and streams

The engine makes one pass and keeps only the header lines, so memory does not grow
with the file. `inspectFile` streams a file in 1 MiB chunks and has no size limit;
files over 2 GiB are read like any other. gzip and BGZF input is decompressed by the
engine as it streams. (The FHGM draft lane on a GFF3 file also keeps the feature
index its K4 check resolves against; FASTA and GFA bodies are never indexed, even
with `{ drafts: true }`.)

```js
import { inspectFile, inspectStream, stripFileTo } from 'fair-bioheaders';

const reading = await inspectFile('genome.fhr.fa.gz');                       // name gives the container
const fromStdin = await inspectStream(process.stdin, { container: 'fasta' }); // any async iterable of bytes
await stripFileTo('genome.fhr.fa.gz', 'genome.fa');                          // written uncompressed, atomically
```

A streaming reading equals the reading `inspectBytes` gives for the same bytes, in
whatever chunks they arrive (the differential checks 1-, 7- and 4096-byte chunks
on every input). `stripFileTo` writes to a temporary `.partial` file beside the
output and renames it into place only after the whole input is stripped, so a
refused input leaves no file behind.

`gfa` means "a GFA file with an FHR header". FHR, FHP and FHT share the FASTA
container, so `container: 'fasta'` covers all three and the record's own `schema`
URL decides which contract it is checked against — that is rule P2, and it is why a
protein file citing `fhr.json` fails as FHR rather than being relabelled.

## Checking a metadata document

`validateMetadata` selects and validates a metadata record with no data file: a
JSON or YAML text, its bytes, or an object. There is no checksum to check.

```js
import { readFileSync } from 'node:fs';
import { validateMetadata } from 'fair-bioheaders';

const result = await validateMetadata(JSON.parse(readFileSync('examples/minimal.fhr.json', 'utf8')));
result.outcome;    // 'valid'
result.container;  // 'metadata-json'
result.selection;  // { type: 'FHR', release: 'v0.6.0', rule: 'V3', schemaFile: 'fhr-2.1.json', … }
result.checksum;   // null
await validateMetadata(yamlText, { format: 'yaml' });
```

## What `warnings` holds, and why it is not `errors`

Things a conforming validator must report without rejecting the file. Each entry is
`code: message`; the same finding is in `diagnostics` with its rule and position.

| Warning | Why it is a warning |
| --- | --- |
| `R11.record-marker: …` | a raw `>` or `@` in a FASTA header line. kseq-based readers (BWA, minimap2, seqtk, `samtools dict`) start a record there. The file stays valid; writers escape it as `\x3E`/`\x40` |
| `R14.link-scheme: …` | a `format: uri` value whose scheme is not `http`, `https`, `ftp`, `urn:`, `doi:` or `info:`. Rejecting it would invalidate records the released schemas accept, so it waits for the next major `schemaVersion` |
| `PRECISION.integer: …` | an integer beyond 2^53-1: the engine reads it exactly (`reading.json`), but `reading.metadata` holds a JavaScript number, so the reader says so (rule R13, with the JSON pointer) instead of being quietly wrong |
| `V6.fhr1-citation: schemaVersion 1 via the raw-main schema URL is read as FHR 1 (v0.3.1); …` | the V6 compatibility path: deprecated, not invalid |
| `<TYPE>: warning: schema … is an unreleased draft (commit …, sha256 … of those bytes); read against that pinned draft, not a released schema` | the V7 lane (JavaScript): the record was read against a pinned draft, and the result is not a released-contract result |
| `derivedFrom[i]: unchecked - the parent file was not supplied (rule C3)` | an FHT draft parent link nobody recomputed (V7 lane); the record stays valid and the link is not called verified |

Plus the non-empty-required warnings of
[`docs/SCHEMA-VERSIONS.md`](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Specification/blob/main/docs/SCHEMA-VERSIONS.md):
`genome`, `version`, `proteome`, `annotation` empty, `taxon` with neither `name`
nor `uri`, an empty author list or an author with no name. Such a record is
schema-valid and does not describe the data, so validators warn.

## Checking only the checksum

The reading's `checksum` block is the R2-R5 result: `stated` and `computed` (base64
SHA-512/256), `matches`, and `coveredBytes`, the number of bytes R3 says are hashed
(everything but the checksum line). `diagnostics` name the line when the checksum
line itself is wrong (R2, R5). `digest(bytes)` gives the base64 SHA-512/256 of any
byte string, if you want the primitive directly.

## Which contract was selected

Selection (V1-V6) is the engine's, by the record's own `schema` value matched
exactly; `reading.selection` names the type, the release, the rule that decided,
and the bundled schema file and its SHA-256. Released types and releases are in
`schemas/provenance.json`; the engine bundles the same v0.8.0 contracts
(`reading.engine.bundleId`). Rule V7 is not part of default selection: see the
draft lane below.

## Stripping

```js
import { writeFile } from 'node:fs/promises';
import { stripFile, stripFileTo } from 'fair-bioheaders';

await writeFile('genome.plain.fasta', await stripFile('genome.fhr.fasta'));
await stripFileTo('genome.fhr.fasta', 'genome.plain.fasta');   // the same, streamed
```

Every `;~`/`#~` line of the leading header block goes, with its terminator.
Ordinary comments, blank lines, `##gff-version 3`, other GFF3 directives and all
data bytes are preserved byte for byte. Gzip or BGZF input is stripped as its
decompressed bytes and returned **uncompressed** — this library does not
re-compress. A strict FASTA reader (htslib, Picard, bedtools, the Bowtie2/HISAT2/
STAR index builders, Biopython's default `fasta` format) needs exactly this; in
Biopython the alternative is `SeqIO.parse(path, "fasta-pearson")`.

Stripping needs no contract, so it works on a file citing a release this build
does not bundle. It follows the engine (decision OD-5 of 2026-12-15): a header
block with a missing, duplicated or malformed checksum line is still stripped,
while a block the engine cannot delimit safely is refused with a `StripRejected`
carrying the engine's diagnostic — for example a header line after sequence data:

```text
StripRejected: strip refused (R10.late-header): FHR header line after sequence data at line 3
```

or a GFF3 file whose first line is not a valid `##gff-version 3` (G1).

## The rule-V7 draft lane

Released FHT is read by the engine like the other released types. This library
also keeps historical FHT/FHGM draft pins, with no registry row or released contract
claim for either pin. The lane below is the one way this library recognises them,
it runs in JavaScript (`src/js-reader.js`), and it is a caller decision: a reading
taken through it has `backend: 'javascript-v7-lane'`, `engine: null` and
`json: null`.

```js
import { inspectFile, draftSupport, draftSuitePin, verifyParentLinks } from 'fair-bioheaders';

draftSupport();
// [{ type: 'FHT', citation: '…/FHT-Specification/main/fht.json', commit: 'eb6c36d3…', sha256: 'b62c4e22…', status: 'draft' }, …]

// The suite is a separate pin from the contract, and it is the one that names the
// development suite `scripts/capability/draft-vectors.mjs` scores. Both drafts state one
// as of the re-pin of 2026-11-16; the re-pin of 2026-11-18 moved the contract bytes too,
// and the 2026-11-20 repair pins independent last-touch contract/suite revisions.
// A draft that stated no pin would report `stated: false`, and the runner refuses before
// scoring any requested suite. It never invents a revision.
// The values below are printed, not transcribed: `node -e` over `draftSuitePin`.
draftSuitePin('FHT');
// { type: 'FHT', repository: 'FHT-Specification', stated: true, partial: false,
//   commit: 'e6ba1c73…', manifest: 'conformance/manifest.json', sha256: 'd0147d3a…',
//   bytes: 89146, vectors: 93, rules: ['C1', 'C2', 'C3'] }
draftSuitePin('FHGM');
// { type: 'FHGM', repository: 'FHGM-Specification', stated: true, partial: false,
//   commit: 'e8e26d7c…', manifest: 'development/conformance/manifest.json',
//   sha256: 'd42b6211…', bytes: 113389, vectors: 92,
//   rules: ['B1', 'K1', 'K2', 'K3', 'K4', 'K5', 'K6'] }

const reading = await inspectFile('rna.fht.fasta', { drafts: ['FHT'] });
reading.selection; // { type: 'FHT', release: null, rule: 'V7', schemaVersion: null, schemaFile: null, schemaSha256: null, draft: true }
reading.warnings // ['FHT: warning: schema … is an unreleased draft (commit …, sha256 … of those bytes); read against that pinned draft, not a released schema']

// C3, only with parents you hand over: nothing here goes looking for a file.
verifyParentLinks(reading.metadata, {
  type: 'FHT',
  resolveParent: (link) => ({ bytes: myParentBytesByName[link.checksum] ?? null }),
}); // links[i].verdict is 'checked-pass' | 'checked-fail' | 'unchecked'

// FHGM: not a header type. The file stays a released FHGFF3 file.
const annotation = await inspectFile('models.fhgff3.gff3', { drafts: ['FHGM'] });
annotation.valid;      // the released FHGFF3 result — no draft verdict touches it
annotation.fhgm.valid; // the draft verdict on x-fhgm-models
annotation.fhgm.rules; // { B1, K1, K2, K3, K4: 'pass'|'reject'|'not-checked'|'unchecked', K5, K6 }
```

What the lane will not do:

- **open itself.** With no `drafts` option (or `drafts: []`), the engine reads the
  file and a draft citation is "any other value" under V5, read as FHR.
  `{drafts: true}` means "every draft this build pins", and `{drafts: ['FHX']}` is
  an error rather than a no-op — a caller that asked for a lane it did not get must
  hear about it.
- **read a moved draft.** `src/drafts.js` re-verifies the vendored bytes against
  `drafts/provenance.json` before compiling them, and a digest mismatch is reported
  (`the draft moved and this build was not re-pinned`) instead of being read.
- **score a suite it cannot check.** `scripts/capability/draft-vectors.mjs` first checks
  this build's own `drafts/` copies against `drafts/provenance.json` and exits 2 printing
  `NOTHING SCORED` if any digest disagrees, then verifies the development suite against
  `suiteCommit` / `suiteManifestSha256` (through `scripts/ci/suite-pin.mjs`) and exits 2 on
  a mismatch, so a draft count never names a revision nobody checked and never counts
  vectors read through bytes the registry rejects. Every requested draft needs a complete
  suite pin: absence or partial metadata stops the entire run before any vector or total
  is scored (issue #8, reaffirmed 2026-11-16). The pin-view API still reports absence
  honestly; it is never permission to score.
- **grant a verdict it cannot reach.** A vector whose expectation needs FHGM K4 and whose
  reading has no usable feature layer, or one whose `layers.gff3` expectation asks for a
  feature-layer rejection this library does not compute, stays not-run with that reason
  printed. Neither is ever passed by assumption, and neither is quietly dropped from the
  table.
- **take a release form.** A w3id URL or a release-tag URL for either type is not
  recognised with the lane open; it falls through to V5. A draft reading reports
  `release: null` and `schemaVersion: null` and names the commit and digest it was
  actually taken against.

K6 resolves predecessor pointers only against snapshots the caller supplies:
`{ fhgm: { predecessors: [{ checksum, header }] } }`. A pointer with no supplied
history is `unresolvable`, which is a rejection under the draft rule - and it is
never reported as verified. K4 resolves a `featureId` against the GFF3 feature
layer: by default the lane indexes the file's own rows for their `ID` and `type`
(`src/features.js`); a caller holding the layer elsewhere passes
`{ fhgm: { features } }` (row facts `[{id, type}]` or GFF3 content) or the older
`{ fhgm: { geneIds } }` shorthand, and `{ fhgm: { features: null } }` closes it.
Without a usable layer K4 reports `not-checked` or `unchecked` — never a pass,
never a rejection. That is also what happens to an FHGFF3 header read in a
container that holds no feature rows: with `{container: 'gfa'}` or
`{container: 'fasta'}` the reader indexes nothing, so the reading comes back with
its `does not belong in a … file` finding, `fhgm.rules.K4` unevaluated and a
warning naming the missing layer, and no feature target is claimed either way (#19).
A readable GFF3 file whose feature section holds no rows at all gets the same
answer from the lane: zero feature rows is the absence of a layer, not a missed
match, so `K4` reports `not-checked` with a naming warning and no per-record
verdict — while rows that carry no `ID` are a layer whose pointer simply does
not match, and still reject (#11, aligning with `gff3-validator`'s
`absent-layer`). An empty layer the lane cannot characterize is a different
case: a prebuilt feature index or row-fact array that carries no `featureRows`
count cannot tell "the file had no rows" from "its rows carry no identifiers",
so it answers `unchecked` with that ambiguity stated — never a silence that
reads as absence, and never a rejection that reads as a counted miss (#21).

To run the owning repositories' development suites through the lane - separate,
labelled draft evidence, never counted with the shared 319:

```sh
node scripts/capability/draft-vectors.mjs --fht ../FHT-Specification --fhgm ../FHGM-Specification
node scripts/ci/draft-pins.mjs --check ../FHT-Specification ../FHGM-Specification   # are the pins still live?
```

Both exit 3 with a message when nothing is given; neither reports a pass it did not
compute.

## Writing headers is out of scope

There is no `combine` and no checksum-to-write. If you need to create or edit a
header, use the Python toolkit (`pip install fair-bioheaders`, `bioheaders
combine metadata.yaml genome.fa -o genome.fhr.fa`) or implement the write side
here in its own reviewed change. **Never write or edit a checksum by hand**, and
re-run whatever produced the file after any edit: header edits invalidate the
checksum and can invalidate downstream parent links in other files.

## Testing your own integration

Point the runner at the vectors rather than trusting a hand-written case:

```sh
node scripts/run-conformance.mjs --format fhp-fasta
node scripts/run-conformance.mjs --id fasta-extension-fields --id fhgff3-both-links
node scripts/run-conformance.mjs --suite /path/to/FAIR-bioHeaders-Specification/conformance
```

`--id` and `--format` select; the table always reports `not-run` with a reason for
`microdata` and `jsonld`, so a future reader path cannot half-land silently.

To check that the whole suite actually ran - that no vector lost its test and that
nothing was skipped outside the declared set:

```sh
npm run test:ci            # scripts/check-test-report.mjs --json test-report.json
```

It exits 1 on zero tests, on a manifest vector with no test, on a duplicate, and on
any skip that is not the declared not-run reason. The same declaration
(`src/serializations.js`) is what the runner, `npm test`, the acceptance matrix and
this guard all read, so a format cannot be implemented in one table and forgotten in
another.

To see what the default (lane-off) behaviour is, and to prove a lane change did not
move it:

```sh
node scripts/golden-default-off.mjs print   # recomputes both aggregate digests (engine, JavaScript reference)
npm run test                                # test/default-gate.test.mjs compares them to the goldens
node scripts/engine-differential.mjs        # the engine against the JavaScript reference, every difference declared
```

Regenerating the goldens (`... write`) is a change to default behaviour: do it in its
own commit, and say so in the PR, with the reason.
