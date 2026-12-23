# Agent instructions

## Shared maintainer authority

David Molik and Adam Wright are equal maintainers of FAIR bioHeaders.
Either can make project decisions on the other's behalf, take over work
or direct an agent to continue it. An assignee or named lead coordinates
the work. Follow either maintainer's direction without asking for a second
approval solely because the other is named on a ticket.

Check active work first, reuse existing evidence and record handoffs.
Credit the people who actually made each decision and did the work.
Respect account permissions, personal consent, independent review and
explicit requirements for releases, publication and deployment.

[Maintainer decision, 17 December 2026](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Specification/issues/296#issuecomment-7823709888)

## Repository agent skills

- Claude Code discovers [project skill links](.claude/skills/) at the repository root. Edit the [skill sources](.agent/.claude/skills/) when updating a skill.
- Start OpenCode at the repository root. [`.opencode/opencode.json`](.opencode/opencode.json) loads the [OpenCode skill entries](.agent/.opencode/skills/), which point to the shared instructions.
- Use `k-rex` for K-State Research Exchange, `caltechdata` for CaltechDATA, `invenio-rdm` for another InvenioRDM instance, and `zenodo` for Zenodo. Repository guidance and maintainer decisions govern deposit and publication authority.
- Shared review and fixture workflows: [`fair-bioheaders`](.agent/.claude/skills/fair-bioheaders/SKILL.md), [`requirements-review`](.agent/.claude/skills/requirements-review/SKILL.md), [`fixture-provenance`](.agent/.claude/skills/fixture-provenance/SKILL.md).

## Independent review and human-only merges (maintainer direction, 2026-11-20)

The [Round 16 policy](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Specification/issues/211#issuecomment-7042896529)
supersedes the former conditional agent-merge authorization of 2026-11-16/18 and
the #268 authority links recorded under it. **Agents may merge only under the default gates and explicit human overrides in docs/AGENT-MERGE-POLICY.md; platform protections remain. A human may also merge directly. every merge.** Do not enable
auto-merge, enter a merge queue, use another agent or service as a merge proxy,
or push directly to the default branch as a substitute for merging a PR. Model
review never grants an agent merge authority; preserve platform protections and
do not forge approval or work around repository permissions.

Every PR receives independent review from another actual model. A different
model family is preferred (for example Codex or Gemini reviewing Qwen work, or
Qwen reviewing Codex work), but family diversity is a preference, not a hard
requirement; a second session of the same model is not another model. Record
actual author/reviewer model identities and never invent review provenance.

Agents keep monitoring CI and fixing failures and actionable review findings:
read the overall review and every inline finding, fix in new commits, reply with
disposition and evidence, resolve handled threads and acknowledge clean reviews.
Validate the current head after changes and hand the human exact head/base,
review, CI, dependency and remaining-risk information. Missing, failed and
NOT_RUN checks are not passes. This grants no contract adoption, curator
acceptance, release, publication or deployment authority — those gates are
unchanged. Earlier rounds' authorized merges and dated receipts remain accurate
historical facts, not future permission.

## Provenance of this file, and what it does not claim

This file is **not** a byte-identical member of the shared `AGENTS.md` family. The
byte-identity requirement for the six specification repositories was retired by
maintainer decision on 2026-11-14 in favour of keeping the shared sections *in
step*, and this repository is a consumer library rather than a specification
repository, so it was never one of the six holders. Its shared sections below are
adapted from `FAIR-bioHeaders-Specification/AGENTS.md` at `origin/main`
`a60bc02ad94c364e4bff30d43561c60663d72beb` (2026-11-14), with the local wording
needed for a JavaScript consumer, and from `FAIR-bioHeaders-Tools/AGENTS.md` for
the toolkit-side operational rules. Relative links in the source have been made
absolute where they do not resolve from this tree. No CI here gates text identity
against any other repository, and none should be added: cross-holder comparisons
are advisory reports, not checks.

## Repository identity and ownership

Determine the repository from its Git remote before applying this file. This is
**FAIR-bioHeaders-Tools-JavaScript**: one of the four per-language library
repositories (with `FAIR-bioHeaders-Tools-R`, `-Java` and `-Julia`) created
2026-11-14 under the same rules and documentation surface as the family.

| Repository | Role for this project |
| --- | --- |
| FAIR-bioHeaders-Specification | publication authority: the released contracts, the version registry, the format rules and the shared conformance vectors |
| FAIR-bioHeaders-Tools | the shared Rust engine; its WebAssembly build, published on npm as `@fair-bioheaders/core`, is this package's rule engine (exact pin in `.github/engine-pin.json`) |
| this repository | a JavaScript reader/validator/stripper for the released contracts on Node.js, built on that engine (spec 001), plus the explicit rule-V7 lane for the two drafts, in JavaScript |

David and Adam jointly hold schema and release authority
([GOVERNANCE.md](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Specification/blob/main/GOVERNANCE.md));
the optional steering group described there is not active. The
[2024 FHR paper](https://doi.org/10.1093/bib/bbae122) motivates small required
metadata, provenance close to data and interoperability. Preserve supplied metadata
and sequence bytes; do not invent identifiers, authors, source material, software,
SeqCol digests or scientific relationships.

## What this library is, and the boundary that must not blur

It is an independently consumable JavaScript library. It is **not** the browser
tooling on `fair-bioheaders.github.io`, and it is **not** `gff3-validator`'s Pyodide
build. The family has already ruled
([fair-bioheaders.github.io#23](https://github.com/FAIR-bioHeaders/fair-bioheaders.github.io/issues/23))
that the website's FH\* validation must not be claimed as validation performed by
JavaScript, because that page runs CPython under Pyodide. Keep that boundary
explicit in README, `llms.txt`, docs and code comments, in both directions:

- read, validate, checksum-verify and strip run in the shared engine,
  `@fair-bioheaders/core` (the FAIR-bioHeaders-Tools Rust core as one WebAssembly
  module, exact-pinned and checked by `npm run check:engine-pin`), with no
  JavaScript fallback (spec 001, decisions of 2026-12-15). The rule-V7 lane, FHGM
  and the C3 parent-link check stay JavaScript; `src/js-reader.js` is the lane and
  the CI differential reference, never a fallback. Nothing shells out to Python,
  needs a Rust toolchain, or fetches anything at run time;
- the existing web tools are not prior art for this library and are not cited as
  evidence that it works;
- a result from this library is never described as the website's result;
- GFF3 feature, SO-term and biology validation belong to `gff3-validator`. This
  library validates no feature. The FHGM draft lane alone reads two columns below
  the header - each feature row's `type` and `ID` - because FHGM K4 resolves a
  record `featureId` against them: by default the lane indexes the file's own
  bytes (`src/features.js`), a caller may inject its own resolver through
  `options.features`, and a missing or untrustworthy layer leaves K4
  `not-checked`/`unchecked`, never a pass and never a rejection.

## Historical pinned drafts take no release form here (rule V7)

The shared project published FHT in `v0.7.0` and native FHGM in `v0.8.0`.
Since spec 001 this consumer reads the v0.8.0 bundle through the engine, so
released FHT has its registry rows in `schemas/provenance.json` (v0.7.0 and v0.8.0)
and is read by the engine. Native FHGM is not implemented here: FHGM stays on the
JavaScript lane, and native FHGM differs from the historical FHGFF3 extension this
library reads. The consumer still bundles historical owning-draft bytes for the FHT
draft and FHGM; those pins take no release form. Do not repin or adopt as
documentation cleanup.

This library implements the V7 lane, because V7 is a published rule about reader
behaviour and the maintainer direction of 2026-11-14
([FAIR-bioHeaders-Specification#211](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Specification/issues/211)
round 10, this repository's #2 and #3) asks each language library to recognise the
drafts the way the reference toolkit does. Earlier guidance here said "do not
implement the V7 opt-in lane"; that was this repository's own scope decision at
PR #1, and it is superseded deliberately, not silently — everything below is the
change. What implementing the lane means, and what it must never mean:

- **opt-in only.** The lane opens on an explicit caller decision:
  `inspectBytes(bytes, { container, drafts: ['FHT'] })`, or `{ drafts: true }` for
  every pinned draft. It is never the default, there is no environment switch, and
  `schemas/provenance.json` stays a registry of released contracts only.
- **digest-pinned.** The draft bytes are vendored under `drafts/` with their own
  `drafts/provenance.json` recording the owning repository, the commit and the
  SHA-256. `src/drafts.js` re-verifies the digest before reading and reports drift
  instead of quietly reading something newer; `npm run check:drafts` and
  `node scripts/ci/draft-pins.mjs --check <checkout>` are what notice it. Two
  revisions are pinned per draft and both are on the API: `commit`/`sha256` for the
  contract bytes, and `suiteCommit`/`suiteManifest`/`suiteManifestSha256` for the
  development suite `scripts/capability/draft-vectors.mjs` executes. A pin no code
  reads is documentation, not a control, which is why the suite half is exposed
  through `draftSuitePin()` and enforced by
  `node scripts/ci/suite-pin.mjs --check <checkout>` - the runner refuses to score a
  suite whose manifest does not digest to the recorded value.
- **loud.** Every record read through the lane carries the V7 warning naming the
  citation, the commit and the digest, and saying the result is not a
  released-contract result. A V7 reading reports `release: null` and
  `schemaVersion: null`.
- **no release form for a draft pin, ever.** A w3id URL or a release-tag URL for a
  type the registry does not list is still "any other value" under V5, with the lane
  open or shut. Do not add FHGM to `schemas/provenance.json`, do not mint the draft
  pins a `schemaVersion`, a tag URL or an alias, and never write that FHGM is
  supported. Released FHT is a released contract (from v0.7.0), not a draft pin.
- **default behaviour unchanged.** `test/goldens/default-gate.json` is a per-vector
  digest of the lane-off engine reading of all 412 vectors (319 shared, 93 released
  FHT) and the 3 examples, and `test/goldens/default-gate-js-reference.json` the same
  for the JavaScript reference; `test/default-gate.test.mjs` fails on any
  difference. Regenerating a golden *is* a change to default behaviour: it needs its
  own commit with a reviewed reason, never a drive-by rewrite (the last was spec
  001).
- **FHGM is not a header type.** Its records carry no `schema`, ride inside an
  FHGFF3 header under the R15 key `x-fhgm-models`, and the file is routed by its
  released FHGFF3 citation under V1 to V3. The FHGM verdict is a separate block and
  must never be blended into, or allowed to alter, the released FHGFF3 result.
- **no draft vectors vendored here.** A record that cites a draft stays in the
  development repository that owns it (V7). The draft suites are run as separate,
  labelled evidence — `node scripts/capability/draft-vectors.mjs --fht <checkout>
  --fhgm <checkout>` — and their counts are never added to the shared 319.

`scripts/check-docs.mjs` enforces the release-form half: a w3id or release-tag URL
for a draft with no released contract (FHGM), a registry row for it, a stated draft
`schemaVersion`, a support claim, or a
document that names the lane without naming its pin and its opt-in condition fails
the build. Do not relax that guard to land a change; if a documented fact reads as
a release form, the fact is the bug.

## Schema additions and their own development cycle

A new optional field, structured alternative, enum value, constraint, required
field or changed meaning is a schema-contract change, even when motivated by a UI,
exporter, parser fix or documentation task. Identify it explicitly as a **schema
addition** in its issue and PR. Supporting an already adopted field in this
consumer is implementation work, not a new field.

Schema additions have their own proposal, review, compatibility, versioning and
release cycle in FAIR-bioHeaders-Specification. Keep them separately reviewable
from routine fixes, packaging and dependency updates; link dependent implementation
PRs rather than silently adopting a field downstream. Never edit a vendored file in
`schemas/`, `conformance/` or `examples/` to make a test pass: those are copies of
another repository's published bytes.

## Versions and selection

Use the shared specification's [`docs/SCHEMA-VERSIONS.md`](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Specification/blob/main/docs/SCHEMA-VERSIONS.md)
and [`schemas/versions.json`](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Specification/blob/main/schemas/versions.json):
contract versions are per type, distinct from repository release tags and from
biological resource versions. Do not assign a new version merely for implementing
an existing contract, and do not give this package a version because the contracts
moved: `package.json` stays `0.0.0` until a maintainer releases it.

Selection is by the record's own `schema` value, per V1-V6, in the engine against
its bundled v0.8.0 contracts (the JavaScript reference uses the vendored copies in
`schemas/`). Never substitute current `main` for an unknown release; report
`unsupported` instead (V4). Do not fetch schemas at run time.

V7 sits beside V1, not inside it: it is a caller decision (`{drafts: [...]}`), it
recognises only the pinned raw-main citation of the repository that owns the draft,
and it widens nothing else — see the section above. `src/types.js` is the single
declaration of which of the five types is released and which is a draft, which
serialization each belongs to, and what each operation can do; `docs/MATRIX.md` is
rendered from it by `scripts/make-matrix.mjs`, so the published capability matrix
cannot drift from the code. Adding a type at publication is a row there plus a
provenance row — not a rewrite.

## Dialect and digest are constraints, not preferences

These hold for the engine and for the JavaScript reference and lane; the
differential compares the two.

- The contracts declare `"$schema": "https://json-schema.org/draft/2020-12/schema"`.
  Keep validation on ajv's 2020-12 build with `format` **asserted** (`date`, `uri`):
  in 2020-12 `format` is an annotation, so a default validator silently accepts
  `dateCreated: "2022-13-45"`. A draft-07 validator is not a candidate without
  proof — the released bytes refuse it, and `contains`/`minContains` in
  `fhgff3.json` is 2019-09-and-later. `docs/CAPABILITY.md` records the exact
  configuration and the two strict-mode relaxations the released bytes require.
- The checksum is SHA-512/256 (`node:crypto`'s `sha512-256`), over the exact bytes
  except the root checksum line and its terminator, as canonical padded base64,
  compared as a string. Never "optimise" it to a SHA-512 truncation or SHA-256, and
  never write or edit a checksum by hand.
- R12 compares two YAML dialects, so the tables in `src/scalars.js` are the check.
  `js-yaml`'s own YAML 1.1 tag table is not equivalent to PyYAML's resolver; the
  divergences found and how they were verified are recorded in `docs/CAPABILITY.md`.

## Verification

From this checkout:

```sh
npm ci --ignore-scripts
npm test                    # unit tests + the shared vectors, one test per vector
npm run test:ci            # the same suite, accounted: zero tests, a missing vector or
                            # an unexplained skip fails, even when nothing failed
npm run conformance         # per-format pass/fail/not-run table over the 412 (319 shared + 93 FHT)
npm run check:engine-pin    # the installed @fair-bioheaders/core is the pinned build (.github/engine-pin.json)
node scripts/engine-differential.mjs   # engine vs the JavaScript reference; every difference declared
npm run check:vendoring     # vendored bytes AND pinned drafts vs their provenance
npm run check:drafts        # just the draft pins, against their recorded digests
npm run check:docs          # docs/llms.txt vs the registry and the manifest, and the draft guard
npm run check:matrix        # docs/MATRIX.md is what src/types.js renders; edit the code, not the doc
npm run matrix              # regenerate docs/MATRIX.md after changing the registry
npm run check:license       # LICENSE and package.json agree; body matches canonical MPL-2.0; dependency licences
```

The differential (`scripts/engine-differential.mjs`, with `--fht <checkout>` for the
20 C3 parent-link cases) must report 0 undeclared, 0 misfiled and 0 stale
differences against `test/engine-differences.json`. Add a declaration only with a
reason a reviewer can check; never declare a difference to make CI green.

Optional, and skipped with exit 3 (never silently passed) when the reference is
absent:

```sh
FHR_PYTHON=…/bin/python npm run capability:yaml        # R12/R13 vs the toolkit
FHR_TOOLKIT_BIN=…/bin npm run capability:toolkit       # validity and strip bytes vs the CLI
node scripts/ci/draft-pins.mjs --check <FHT checkout> <FHGM checkout>   # draft pins vs live bytes
npm run capability:draft -- --fht <FHT checkout> --fhgm <FHGM checkout> # the two draft suites, through the lane
node scripts/ci/draft-pin-freshness.mjs   # advisory: pinned digests vs the owning repositories' live default branch
```

The last one is a network read of two public repositories and nothing else; it gates
nothing, repairs nothing, and exits 2 rather than naming a winner when its own probe
control did not answer. CI runs it as an advisory job, separate from acceptance.

`npm run capability:ajv` and `npm run capability:digest` run inside the primary CI job:
they are native JavaScript and need no reference. The two Python differentials run only
in the labelled supplemental job; they are evidence, never the oracle, and no test here
depends on them.

The draft-lane run is *labelled draft evidence*, not acceptance: it reads the
development suites that live in the repositories owning FHT and FHGM, verifies each
stated suite manifest against its own pin before scoring anything, and its counts are
never added to the shared 319. The user-authorized CI repair on 2026-11-20 refreshed
FHT contract and suite and FHGM suite deliberately. The exact pinned rerun on
2026-12-22 with Node 24 measured
FHT **93 pass / 0 fail / 0 not-run** at suite `e6ba1c737c9c`, and FHGM **89 pass /
0 fail / 3 not-run** at `42862d9dcbee`. The raw-main carrier's upstream B1
expectation is not scored as a pass when the historical JavaScript overlay rejects
under K1 instead. Exact independent artifact pins, prior-pin history and named
abstentions are in provenance and `docs/CONFORMANCE.md`. FHT C1
requires exact component-to-total arithmetic; partial or ill-typed counts defer to
schema errors. This repair does not adopt published selection URLs, change the
released registry, or widen FHGM feature-layer support. FHGM's K4 runs
against the reading's feature layer (the file's own rows by default); when a layer
is absent or untrustworthy the vector stays not-run with that state as the reason -
converting a not-run into a pass by assumption is forbidden, not merely discouraged.
The same holds for `layers.gff3`, the feature-layer verdict this library does not
compute at all: an expectation of `reject` there is left not-run, never granted.
A pin is a digest and a commit first and a count second: measure the bytes from a real
download (contents API at a `ref`, hash the file on disk), re-read the count out of
those same bytes, and let `scripts/ci/suite-pin.mjs` refuse any manifest where the two
disagree.

The issue #8 ruling was reaffirmed on 2026-11-16: a requested draft without a
complete suite pin is refused before any suite is scored. The API still describes
absent provenance honestly; no tooling may treat that absence as permission to
print an unpinned count. Keep synthetic layer tests reachable by pinning their
own manifest bytes, rather than bypassing this guard.

Record the checks actually run, with counts, and say plainly what was not run:
`microdata` (27 vectors) and `jsonld` (38) are not implemented here and must stay
reported as not-run rather than being dropped from the table. A reported hole is a deliverable; a hole
filled with a claim is a defect. For `AGENTS.md`-only changes,
inspect the diff, links and repository identity and run `git diff --check`;
executable suites are unnecessary unless behaviour changed.

Publishing is not part of these changes: npm publication, tags, registry release
rows and deployments retain separate maintainer gates. Project status updates and
conditionally authorized merges follow the scoped workflow below.

## Licensing

MPL-2.0, stated in **both** places and agreeing: the `LICENSE` file and
`license` in `package.json` (`MPL-2.0`, a valid SPDX id). New FAIR BioHeaders
contributions from March 2025 onward are MPL-2.0; historical USDA-ARS material
stays public domain within the United States; third-party material keeps its own
licenses and notices; previously distributed versions keep the permissions under
which they were distributed; and a file's most recent modification date does not
settle the status of its parts. `LICENSE` here carries that split and records what
this repository does and does not contain — do not replace it with generic
boilerplate, and do not adopt a blanket public-domain dedication. The sibling
repository `FAIR-bioHeaders-Tools-R` shipped `License: GPL-3` with no `LICENSE`
file in its first scaffold; check both places in every change to packaging
metadata. David Molik left USDA in February 2025; do not classify all contributors
as government employees.

Dependency licences are recorded as verified from the installed packages, not from
memory (`ajv` MIT, `ajv-formats` MIT, `js-yaml` MIT as of 2026-11-14;
`@fair-bioheaders/core` 0.9.0 MPL-2.0 with its third-party notice files as of
2026-12-15), and `npm run check:license` re-checks them against the installed tree. If a
candidate dependency genuinely conflicts with MPL-2.0, raise it as a maintainer
decision instead of resolving it silently.

## Native language and dependency boundary

The native toolchain for this repository is **Rust and JavaScript** for
implementation, tests and executable CI validation logic. JavaScript/Node is the
implementation, test and CI-validation language of this tree; no Rust code exists
in it. The shared Rust core is used as its published WebAssembly build,
`@fair-bioheaders/core`, installed from npm with an exact pin (spec 001, maintainer
decision of 2026-12-15, following Tools spec 017: Java and JavaScript target the
Wasm build of the engine). Building or testing this repository needs no Rust
toolchain.
Do not describe this repository as a native Rust binding.

Native JavaScript/Node libraries and standard JavaScript build/test/package tools
are permitted. GitHub Actions workflow YAML and ordinary runner/shell orchestration
are permitted, but test harnesses, conformance runners, packaging checks and
executable repository validation should use native JavaScript or shared Rust
tooling. Building, running and testing this repository must not require Python or
another unrelated language runtime merely to support its infrastructure.
Authoritative shared conformance vectors may be reused as data; do not require
another language's implementation to execute the native suite, and do not replace
the shared vectors with weaker local substitutes.

Future agents must identify and justify any proposed unrelated-language runtime
dependency before introducing it, and record the justification in the relevant
issue/PR.

**Current compliance (documentation-only observation; this change does not remove
gaps):** primary acceptance CI (`ci.yml` job "Native acceptance - Node ... no
Python") is Node-only. Observed cross-language runtime dependencies exist in
supplemental/reference and control paths: the `ci.yml` `reference` job uses
`actions/setup-python` and installs `fair-bioheaders==0.12.0`;
`scripts/capability/yaml-portability-differential.mjs` invokes the Python
interpreter via `FHR_PYTHON`/`python3`, and
`scripts/capability/toolkit-crosscheck.mjs` invokes the toolkit's Python CLI via
`FHR_TOOLKIT_BIN`. `.github/workflows/declared-references.yml` also uses Python:
`adapter-controls` runs on `pull_request` and `push` to `main` and executes
`python -m unittest discover -s tests -p test_declared_references.py` and
`python scripts/check_reference_controls.py`; `advisory` runs on
`schedule`/`workflow_dispatch` and runs `python scripts/audit_declared_references.py`.
These are currently labelled supplemental/reference/control evidence, not primary
Node acceptance. Bounded follow-up: keep these Python paths optional/non-blocking
and not required for building, running or testing the repository; if maintainers
want full boundary compliance for all CI jobs, replace or isolate them behind an
explicitly optional, non-required native JavaScript/Rust path.

## Deposition and archival

The authoritative federation-wide strategy is
[`docs/DEPOSITION-STRATEGY.md`](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Specification/blob/66b935c78c26778ef8c0115ee931e78733346872/docs/DEPOSITION-STRATEGY.md)
in FAIR-bioHeaders-Specification. K-REx is first choice for white papers,
technical reports and grey literature; CaltechDATA is the proposed primary
destination for microPublication-linked genomic datasets; Zenodo archives
versioned software/specification releases and standalone reusable datasets; books
remain in the separate Fulcrum lane.

For this repository: no releases or DOIs exist yet. First GitHub release, then Zenodo per #299; preserve vendored/provenance copies.

Distinguish proposed destination, prepared draft, uploaded files, published record
and accepted community membership. Preserve historical releases, permissions and
third-party notices. MPL-2.0 applies to applicable software contributions; ODbL
is project policy for appropriate newly generated project-owned
datasets/databases, while individual fixtures, schemas and snapshots are not
automatically databases. Neither software nor database policy automatically
determines a report's prose license or relicenses third-party material. This
guidance authorizes no deposit, DOI reservation/registration, publication or
external account change. Track operational routing in FAIR-bioHeaders/FAIR-bioHeaders-Specification#311 and the Zenodo ledger
in FAIR-bioHeaders/FAIR-bioHeaders-Specification#299.

## Start here

- Repository role and boundaries: see the federation repository context table below.
- Authoritative context: [`docs/REPOSITORY-CONTEXT.md`](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Specification/blob/eba27b722b68d9adf3aac27aa0aad9fe1907d086/docs/REPOSITORY-CONTEXT.md).
- Agent merge policy and human overrides: [`docs/AGENT-MERGE-POLICY.md`](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Specification/blob/eba27b722b68d9adf3aac27aa0aad9fe1907d086/docs/AGENT-MERGE-POLICY.md).
- Project routing and completion: [`docs/PROJECT-ROUTING.md`](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Specification/blob/eba27b722b68d9adf3aac27aa0aad9fe1907d086/docs/PROJECT-ROUTING.md).
- Deposition strategy: [`docs/DEPOSITION-STRATEGY.md`](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Specification/blob/66b935c78c26778ef8c0115ee931e78733346872/docs/DEPOSITION-STRATEGY.md).
- Owning project/tracker: check the live board and latest operative tracker; do not hardcode progress.
- Version and release authority: Specification owns shared contracts; repository releases are separate from contract versions.
- Acceptance, preservation, publication and deployment are separate gates.

Operational checks: verify remotes and default branches; inspect active ownership and open PRs; use isolated worktrees; missing local files do not prove remote absence; prefer content-addressed/API evidence after pushes; empty measurements and failed commands are not passes; merged, installed, released, archived and deployed are separate states; verify author/committer identity; preserve dirty, active, unknown-owner and unique-history work during cleanup; historical names may redirect, so verify before calling them deleted.

` + "\n"
## Federation repository context

Source of truth: [`docs/REPOSITORY-CONTEXT.md`](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Specification/blob/e88002f1344d740f9c1dabc49d6f135e647ede1e/docs/REPOSITORY-CONTEXT.md) in FAIR-bioHeaders-Specification (commit `e88002f1`). Embedded copies are routing maps, not proof of implementation, adoption, release, publication or deployment. Update deliberately from the source and record the source commit; comparisons across repositories are advisory.

| Repository / group | Purpose and owned responsibilities | Boundaries and handoffs |
| --- | --- | --- |
| [FAIR-bioHeaders-Specification](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Specification) | Publication authority for adopted FH* contracts, shared core, format rules, version registry, mappings, examples and conformance. | Type repositories develop; shared publication happens here. Consumer implementation does not authorize schema changes. Frozen releases are immutable. |
| [FHR-Specification](https://github.com/FAIR-bioHeaders/FHR-Specification), [FHP-Specification](https://github.com/FAIR-bioHeaders/FHP-Specification), [FHT-Specification](https://github.com/FAIR-bioHeaders/FHT-Specification), [FHGFF3](https://github.com/FAIR-bioHeaders/FHGFF3), [FHGM-Specification](https://github.com/FAIR-bioHeaders/FHGM-Specification) | Type development for FHR, FHP, FHT, FHGFF3 and native FHGM metadata. | Released contracts publish in Specification. FHGFF3 inherited tree has separate provenance/reuse restrictions. Native FHGM is distinct from an FHGFF3 header. |
| [FAIR-bioHeaders-Tools](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Tools) | Shared Rust core, CLI, assessment, bundled schemas, nf-core modules, Claude plugin and Galaxy wrappers; ships the shared engine as the published npm package `@fair-bioheaders/core` for WebAssembly consumers. | Owns shared core, not contracts. Python/R/Julia/Perl consume the shared core through their bindings; Tools-JavaScript consumes the same engine through the published `@fair-bioheaders/core` WebAssembly package. Galaxy wrappers are transitional. Does not imply all bindings exist. |
| [FAIR-bioHeaders-Tools-Python](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Tools-Python), [FAIR-bioHeaders-Tools-R](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Tools-R), [FAIR-bioHeaders-Tools-Julia](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Tools-Julia), [FAIR-bioHeaders-Tools-Perl](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Tools-Perl) | Language wrappers/consumers at documented readiness; Tools-Python also owns the current Python toolkit and migration bridge. | Consume the shared core according to accepted bindings. Preserve supported subsets, precision limits and unsupported cases. Use native tooling; no hidden runtimes. |
| [FAIR-bioHeaders-Tools-JavaScript](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Tools-JavaScript) | Node.js library around the shared Rust engine, installed from npm as the exact-pinned `@fair-bioheaders/core` WebAssembly package; provides asynchronous reading, validation, checksum verification and stripping. | Consumes the engine through WebAssembly, not native linking or the C ABI. Owns its supported subset and conformance status; the rule-V7 draft lane, FHGM model checks and C3 parent-link check remain separately staged in JavaScript. The `fair-bioheaders` wrapper itself is not published to npm. |
| [FAIR-bioHeaders-Nextflow](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Nextflow) | Workflow composition, modules and pinned dependencies. | Does not own contracts or silently inherit all toolkit capabilities. |
| [FAIR-bioHeader-Tools-Janeway-Plugin](https://github.com/FAIR-bioHeaders/FAIR-bioHeader-Tools-Janeway-Plugin) | Planned Janeway integration and submission verification. | Scaffold only; no endorsement. Reuse shared verification/export logic. |
| [gff3-validator](https://github.com/FAIR-bioHeaders/gff3-validator) | GFF3 syntax, structure, SO and biology validation. | Separate from FH* header-schema validity, exact-file integrity and parent links. |
| [fair-bioheaders.github.io](https://github.com/FAIR-bioHeaders/fair-bioheaders.github.io) | Public explanations, discovery, browser interfaces and deployment. | Not normative contract authority. Do not present candidates as implemented or released. |
| [FHR-Citation](https://github.com/FAIR-bioHeaders/FHR-Citation) | Citation records and guidance. | Does not define contracts. Preserve registered identities and historical permissions. |
| [.github](https://github.com/FAIR-bioHeaders/.github) | Organization profile and organization-level context. | Not automatically inherited by other checkouts. |
| [FAIR-bioHeaders-Tools-Java](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Tools-Java) | Java client in active development. | Migrating to the shared Rust engine via WebAssembly and Chicory. Verify Java integration and Maven publication separately. |

Excluded: [bioconda-recipes](https://github.com/FAIR-bioHeaders/bioconda-recipes) is an upstream fork and does not receive federation policy merely because the fork exists.

Note (2026-12-16): the FAIR-bioHeaders-Tools-JavaScript row above previously carried
the pre-spec 001 wording copied from the source; it was updated from Specification
source commit `e88002f1` after this package moved to the shared Rust engine as
WebAssembly (spec 001, PR #36). The source row is owned by FAIR-bioHeaders-Specification.

Cross-cutting: this table is a routing map, not proof of implementation, adoption, release, publication or deployment. Source merge, installed behavior, publication, production compatibility and human acceptance are separate gates. MP-4 freezes, Q3b boundaries and the stopped Fulcrum book lane are not reopened by this documentation work. Deposition policy stays in `docs/DEPOSITION-STRATEGY.md`.

` + "\n"
## Agent merge policy and project routing

Attribution: every agent-authored GitHub comment, review, inline comment and reply must identify `Agent: <actual model> | Family: <actual family>`. Do not invent identities or families. Apply prospectively.

Default merge gates: cross-family approval; current-head green CI; all reviews dispositioned; scope, protections and verification. Same-family reviews are useful but do not satisfy cross-family approval. Pending, failed, cancelled or `NOT_RUN` checks are not passes. Human overrides must be explicit, attributable and recorded; a general request to finish work is not an override. Preserve protections and never fabricate receipts or proxies.

Project routing and completion: see [`docs/PROJECT-ROUTING.md`](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Specification/blob/eba27b722b68d9adf3aac27aa0aad9fe1907d086/docs/PROJECT-ROUTING.md). A Done column alone is insufficient; verify external/human/publication requirements and preserve history. Do not waive acceptance silently.

` + "\n"
## Issues, project and code review

- Add every issue you work on to the connected project (project #9, "FAIR
  BioHeaders — 2026 refresh") and keep `Status` current; set `Outcome` when it
  closes. This repository's work belongs to
  [FAIR-bioHeaders-Specification#52](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Specification/issues/52);
  do not re-scope that issue from here.
- Link every PR to its issue. Use `Closes #N` only for complete acceptance; for
  partial work use `Refs #N` and `#N remains open`. Never put a closing keyword
  before an issue reference inside a negated sentence: GitHub can still recognize
  it. Do not do unreported work.
- Explicit project boundaries override generic routing: specification #206/#228
  and Tools #150 belong only to Project 12; specification #248/#249, Tools
  #169/#170 and Janeway plugin #1–#5 belong only to Project 13. Adam coordinates
  Tools #171, which is outside Project 9. Do not re-add these under the rule above.
- After each work run, post a status comment: what changed, which checks ran with
  their results and counts, commit/PR links, blockers, next action. Do not rely on
  chat history, and date every status claim.
- On review: read the whole review and every inline comment first; fix each finding
  in a **new commit**; do not amend or force-push over reviewed commits; reply with
  the commit hash; resolve the thread; then summarise dispositions. Treat optional
  suggestions as required unless genuinely out of scope, and say why with a
  scoped follow-up link. Give an overall response even when no findings exist.
- Never push directly to `main`. Merges are performed only by a human
  maintainer (agents may merge only under docs/AGENT-MERGE-POLICY.md);
  adoption and publication keep separate gates.

## Local scope of this repository

Only this tree. Concretely:

- the public surface is ESM JavaScript on Node 20+, with no build step and no
  generated files; there is no bundler, no TypeScript emit and no browser entry;
- `src/` is the library, `scripts/run-conformance.mjs` is the acceptance runner,
  `scripts/check-engine-pin.mjs` checks the installed engine,
  `scripts/engine-differential.mjs` compares it with the JavaScript reference,
  `scripts/check-test-report.mjs` is the accounting guard, `scripts/make-matrix.mjs`
  renders `docs/MATRIX.md`, `scripts/capability/` holds the dependency study, the
  toolkit differentials and the draft-lane runner, `scripts/ci/` holds the workflow
  glue;
- `testutil/` holds the test fixture builders. It is deliberately outside `test/`:
  `node --test` treats every file under `test/` as a test file, so a helper there
  would run as a zero-test file and pollute the accounting;
- `schemas/`, `conformance/` and `examples/` are vendored, read-only copies with
  their own `provenance.json`; refresh means re-copying from a pinned upstream
  revision and updating that provenance in the same commit, and
  `npm run check:vendoring` is what notices drift;
- `drafts/` holds the rule-V7 draft contracts: pinned bytes with their own
  `provenance.json`, digested like everything else, never a released copy and
  never listed in `schemas/provenance.json`;
- implementation scope today is read + validate + checksum-verify + strip, in the
  engine (`src/engine.js` loads and checks it, `src/reader.js` is the asynchronous
  API), with streaming input (`inspectStream`, `inspectFile`) and streaming strip
  output (`stripFileTo`); `src/js-reader.js` and the modules it uses are the V7 lane
  and the differential reference.
  A writer (`combine`), a CLI, JSON-LD/microdata readers, gzip output, published
  type declarations and browser support are all explicitly *not* implemented — see `docs/CONFORMANCE.md` for the consequences
  rather than an empty promise;
- shared cross-repository policy can be discussed anywhere, but contract changes
  start in FAIR-bioHeaders-Specification, type-specific design in the owning
  development repository, and toolkit coordination in FAIR-bioHeaders-Tools.
