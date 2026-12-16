---
name: fair-bioheaders-javascript
description: Read, check and strip FAIR-bioHeaders metadata headers from JavaScript on Node.js - FHR headers in reference genome FASTA or GFA, FHP headers in protein FASTA, FHGFF3 headers in GFF3, FHT headers in transcriptome FASTA - through the shared engine (@fair-bioheaders/core, WebAssembly), with an async API. Use when the user wants to verify a `;~` or `#~` header and its SHA-512/256 checksum in a Node.js or JavaScript project, parse header metadata into a JavaScript object, or strip a header so samtools/htslib, Picard, bedtools or Biopython will open the file. Do NOT use it to write a header (this library has no writer), to validate GFF3 features (use gff3-validator), to claim native FHGM support (only the historical FHGM extension is read, through the V7 draft lane, which is recognition, not support), or to describe the fhref.org browser tools as JavaScript validation (they run CPython under Pyodide).
---

# FAIR-bioHeaders in JavaScript

A FAIR-bioHeaders header is a block of YAML lines at the top of a data file:
`;~key: value` in FASTA, `#~key: value` in GFA and GFF3 (after `##gff-version 3`).
The metadata validates against a per-type JSON Schema (draft 2020-12), and a
SHA-512/256 checksum covers every byte of the file except the root checksum line.
This library reads that, checks it, and can take it out again. The checks run in
the shared FAIR-bioHeaders engine - the FAIR-bioHeaders-Tools Rust core as
WebAssembly, `@fair-bioheaders/core` 0.9.0, exact-pinned - so every function that
reads or strips is `async`. No Python, no Rust toolchain, no fallback: if the engine
cannot load, calls reject with `EngineError`.

Specification: [FAIR-bioHeaders-Specification](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Specification),
rules R1-R17 in `docs/FORMAT.md`, P1-P2 in `docs/FHP.md`, G1-G3 in `docs/FHGFF3.md`,
C1-C3 in `docs/FHT.md`, V1-V7 in `docs/SCHEMA-VERSIONS.md`.

## Supported contracts, as released

| Header | File | Schema to cite in `schema` | `schemaVersion` | This library |
| --- | --- | --- | --- | --- |
| FHR | reference genome FASTA or GFA | `https://w3id.org/fair-bioheaders/fhr/v0.8.0` | `'2.1'` | yes |
| FHP | protein FASTA | `https://w3id.org/fair-bioheaders/fhp/v0.8.0` | `'1.2'` | yes |
| FHGFF3 | GFF3 annotation | `https://w3id.org/fair-bioheaders/fhgff3/v0.8.0` | `'1.2'` | yes |
| FHT | transcriptome FASTA | `https://w3id.org/fair-bioheaders/fht/v0.8.0` | `'1.0'` | yes (released in v0.7.0); C3 parent links are checked in JavaScript against parents you supply |
| FHGM | gene-model records inside an FHGFF3 header | - | - | **no native FHGM.** The historical draft is readable only through the opt-in `{drafts: ['FHGM']}` lane against pinned bytes; K4 resolves a `featureId` against the file's own feature rows (or an injected resolver) and states `not-checked`/`unchecked` without a usable layer |

Read versions from this consumer's vendored provenance (`schemas/provenance.json`,
Specification `v0.8.0`, the bundle the engine carries). Do not invent support, repin
schemas or add registry rows during documentation cleanup. The V7 lane stays
explicitly opt-in through `{drafts: [...]}` and bound to the pinned commits and
digests (FHT draft `eb6c36d37771918a754d12719a29cad1876fb73c`, sha256
`b62c4e227042e162b43d2c461cfe6c3ece3806636ca88a4cf9b0b2f902fb1fc3`; FHGM
`06176262f9824f26d974a15d8feeebde1fbeb0a8`, sha256
`b7075e5872e0a5ffce5ae61c590ce182f1f219fa269413cad3b1a966753cfeae`).

What this library *does* have is the reader lane V7 defines, which is recognition and
not adoption, and runs in JavaScript: `await inspectBytes(bytes, {container, drafts: ['FHT']})`. Use it only when the
user explicitly asked to read a draft - never to make a default reading "just work" -
and keep the three properties intact: the lane is opt-in per call, the bytes are the
ones `drafts/provenance.json` pins by commit and SHA-256, and every record read that
way carries the warning naming them. A V7 reading reports `release: null`,
`schemaVersion: null` and `backend: 'javascript-v7-lane'`; say "read against a pinned
draft", never "validated against the FHT contract" (released FHT, read without the
lane, is a different thing). FHGM verdicts arrive in a separate `reading.fhgm` block: the file's own
FHGFF3 result is untouched, and K4 resolves a `featureId` against the file's own
feature rows - two columns, `type` and `ID`, nothing judged; feature and biology
validation belong to `gff3-validator`, and a reading without a usable layer leaves
K4 `not-checked` or `unchecked`, never a pass.

## Rules for using it

- **Never invent metadata.** Species, authors, ORCIDs, accessions, versions, dates,
  SeqCol digests and parent checksums come from the user or from files they point at.
  Ask for anything missing.
- **Never write or edit a checksum by hand, and do not add a writer to this library
  as a side effect.** It is read/check/strip only. To create or change a header, use
  the Python toolkit (`pip install fair-bioheaders`, `bioheaders combine`). Any header
  edit requires recomputation and can break downstream parent links.
- **A valid header is not validated data.** FHGFF3 checking says nothing about GFF3
  features, sequence-ontology terms or biology: that is
  [`gff3-validator`](https://github.com/FAIR-bioHeaders/gff3-validator). And a checksum
  is integrity, not authentication: it identifies bytes, not an author.
- **`inspectFile`/`inspectBytes` do not reject on a bad file.** Await them, check
  `reading.valid` (or `reading.outcome`), then read `reading.errors` / `reading.diagnostics`
  (each names its rule) and `reading.warnings`.
- **An unavailable contract is `unsupported`, not a failure of another schema.** V4:
  `reading.outcome === 'unsupported'` and the error lists what this build bundles.
  Never fall back to the current schema to make the error go away.
- **Report warnings, do not silently upgrade them to errors.** R11 (raw `>`/`@`),
  R14 (link scheme), the non-empty-required warnings and the R13
  `PRECISION.integer` warning keep a file valid. Refusing them would reject records the
  released contracts accept.
- **Do not describe the fhref.org browser tools as JavaScript validation.** They run
  the Python toolkit under Pyodide; the family has ruled
  ([fair-bioheaders.github.io#23](https://github.com/FAIR-bioHeaders/fair-bioheaders.github.io/issues/23))
  that validation must not be claimed as performed in JavaScript for that path. This
  library is separate; do not present one as evidence for the other.
- **Pass the container when the file name does not say.** `container: 'fasta' | 'gfa' |
  'gff3'`. FHR, FHP and FHT share the FASTA container: `container: 'fasta'` is correct
  for all three, and the record's `schema` URL decides which contract applies.

## Recipes

Check a file, reporting the rule each finding comes from:

```js
import { inspectFile } from 'fair-bioheaders';

const reading = await inspectFile('genome.fhr.fasta');
if (!reading.valid) {
  for (const d of reading.diagnostics.filter((d) => d.severity === 'error')) console.error('invalid:', d.rule, d.code, d.message);
  process.exitCode = 1;
} else {
  console.log(`${reading.selection.type} against ${reading.selection.release} (${reading.selection.rule}, ${reading.selection.schemaFile})`);
  console.log(`checksum ${reading.checksum.computed} matches: ${reading.checksum.matches}`);
  for (const warning of reading.warnings) console.warn(warning);
}
```

Strip a header so a strict tool can open the file:

```js
import { stripFileTo } from 'fair-bioheaders';

await stripFileTo('genome.fhr.fasta', 'genome.plain.fasta');   // StripRejected if the engine refuses the block
```

Ordinary comments, blank lines, GFF3 directives and all data bytes are preserved
byte for byte; gzip or BGZF input comes back uncompressed. In Biopython the
alternative to stripping is `SeqIO.parse(path, "fasta-pearson")`.

Take the checksum of bytes you already have:

```js
import { inspectBytes } from 'fair-bioheaders';

const { checksum } = await inspectBytes(new Uint8Array(buffer), { container: 'fasta' });
if (checksum.matches !== true) console.error('the file does not match its own header');
```

Validate a metadata document with no data file:

```js
import { validateMetadata } from 'fair-bioheaders';

const result = await validateMetadata(record);            // or JSON/YAML text with {format: 'yaml'}
// result.outcome, result.selection, result.errors, result.warnings
```

## Verifying your change

Acceptance is the shared vector suite, vendored byte-for-byte with provenance:

```sh
npm test                    # unit tests + one case per vector (69 reported skipped)
npm run conformance         # per-format table: fasta 107, gfa 58, fhp-fasta 43, fhgff3 46 pass; fht-fasta 89 of 93
npm run check:engine-pin    # the installed engine is the pinned build
node scripts/engine-differential.mjs   # the engine against the JavaScript reference
npm run check:vendoring     # vendored bytes still match their recorded SHA-256
```

Optional, and skipped with exit 3 rather than passing silently, when the reference
toolkit is not installed:

```sh
FHR_PYTHON=…/python npm run capability:yaml -- --sweep   # R12/R13 against bioheaders.load_yaml
FHR_TOOLKIT_BIN=…/bin npm run capability:toolkit         # validity and strip bytes against the CLI
```

If a vector fails, treat it as a bug in this library or in the vector - and report
it, per the suite's own README. Never edit a file under `conformance/` or `schemas/`
to make a check pass: those are other repositories' published bytes. Never claim a
format passes that the runner reports as not-run.
