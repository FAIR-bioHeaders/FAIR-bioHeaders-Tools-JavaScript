# Contract (proposed): engine-backed public API, Reading v2 and the engine pin

Proposed for review; names are provisional. Async-first and free of
compatibility constraints (spec.md, decisions of 2026-12-15).

## Loading

```js
import { load } from 'fair-bioheaders';
await load();            // optional: loads the engine once; later calls reuse it
```

- One module-level promise. The first call of any engine-backed function (or
  `load()`) starts `FhCore.load()`; concurrent callers await the same promise.
- A rejected load is not cached as success: the error is rethrown to every
  waiting caller, and the next call tries again (an incompatible module fails
  the same way each time).
- A poisoned instance (`FhError` 9) is dropped; the next call loads a new one.
- `load()` resolves to `{ engineVersion, abiVersion, wasmInterface,
  bundleId, specCommit, wasmSha256 }` (the pinned identity, checked at load
  against the values compiled into the package from `.github/engine-pin.json`).

## Engine-backed functions (all return promises)

| Function | Input | Result | Engine call |
| --- | --- | --- | --- |
| `inspectBytes(bytes, {container})` | `Uint8Array` | `Reading` | `verify` |
| `inspectFile(path, {container?})` | path (container from the name when omitted) | `Reading` | `stream` fed 1 MiB chunks |
| `inspectStream(source, {container})` | async iterable of bytes | `Reading` | `stream` |
| `validateMetadata(text, {format: 'json' \| 'yaml'})` | metadata document | `Reading` (no checksum) | `validate` with `metadata-json`/`metadata-yaml` |
| `stripBytes(bytes, {container})` | `Uint8Array` | `Uint8Array` or throws `StripRejected` | `strip` |
| `stripFileTo(input, output, {container?})` | paths | `{bytesWritten}`; atomic | `stripChunks` into `output.<pid>.<time>.partial`, renamed on success, removed on failure |

Synchronous helpers kept (never touch the engine): `containerOf`, `digest`,
the type/capability registry, `indexGff3FeatureRows`/`FeatureRowIndexer`,
and the V7 draft lane exports (OD-4 staged: the lane stays JavaScript in this
feature). `inspectBytes`/`inspectFile`/`inspectStream` with an explicit
`drafts` option run the JavaScript lane and return a `Reading` with
`backend: 'javascript-v7-lane'`, `engine: null` and `json: null`.

## Reading v2

```ts
interface Reading {
  outcome: 'valid' | 'invalid' | 'unsupported' | 'limit';
  valid: boolean;                       // outcome === 'valid'
  container: 'fasta' | 'gfa' | 'gff3';
  metadata: Record<string, unknown> | null;
  checksum: { stated: string | null; computed: string | null; matches: boolean | null; coveredBytes: number } | null;
  selection: { type: string; release: string; rule: string; schemaFile: string; schemaSha256: string; draft: boolean } | null;
  diagnostics: { severity: 'error' | 'warning'; code: string; rule: string | null; layer: string;
                 message: string; headerLine: number | null; byteOffset: number | null;
                 byteLength: number | null; jsonPointer: string | null }[];
  errors: string[];                     // `${code}: ${message}` of error diagnostics
  warnings: string[];                   // the same for warnings, plus the R13 precision warning (FR-011)
  engine: { version: string; wasmInterface: string; bundleId: string; specCommit: string } | null;
  json: string | null;                  // the engine's exact result text (lossless numbers)
  backend: 'engine' | 'javascript-v7-lane';
  fhgm?: object; parentLinks?: object;  // V7 lane only, as before
}
```

Errors: one class, `EngineError extends Error`, with `code` (`FH_E_*`
number) and `name` (`invalid-argument`, `range`, `incompatible`,
`internal`, ...). File verdicts never throw. `StripRejected` carries the
engine's diagnostic.

## `.github/engine-pin.json`

```json
{
  "repository": "FAIR-bioHeaders/FAIR-bioHeaders-Tools",
  "commit": "0775c13938aec9081d613eb976de7e9775bf2f3c",
  "tag": "core-v0.9.0",
  "package": "@fair-bioheaders/core",
  "version": "0.9.0",
  "integrity": "sha512-OOQ+8u5jk/n6QNd9KE+J1+C0QUCpS7itSAsEdBkRqM6nSlf8IBsUatn4i8WraPCuRlMx4YSo3vAAjWDIjKWt7A==",
  "wasmInterface": "0.10",
  "engine": "0.9.0",
  "abi": "0.7",
  "wasmSha256": "058ed7eba15572e6ec3d1d48b023e5eb387b7a5e8c3ad0a426c28e4140ea79b8",
  "specCommit": "72cb46b98160ecc7a7f20ef579a6879d5030c40b"
}
```

The first four keys mirror Tools-Python's pin (`repository`, `commit`,
`version`, `abi`); the rest are what an npm artifact adds. Every value above
was read from the installed package or the release on 2026-12-15
(research R0).

`scripts/check-engine-pin.mjs --pin .github/engine-pin.json --checkout DIR`
(native JavaScript) fails unless:

- the key set is exactly the above, `commit` is 40 hex digits, versions are
  `N.N(.N)`;
- `package.json` `dependencies["@fair-bioheaders/core"]` equals `version`
  exactly, and `package-lock.json` has that version with `integrity`;
- the package is resolved from an installed `node_modules` outside `DIR`
  when run against a packed install (as Tools-Python's check refuses the
  checkout), or from `DIR/node_modules` in the primary job;
- the installed `package.json` version, `WASM_INTERFACE`, `info().engine_version`,
  `info().abi_version`, `info().wasm_interface` and
  `info().provenance.spec_commit` equal the pin, and the SHA-256 of the
  installed `fhcore.wasm` equals `wasmSha256`.

Network checks (CI only, separate step): `npm audit signatures`; `git
ls-remote` shows `tag` peels to `commit`; the GitHub release asset
`fair-bioheaders-core-<version>.tgz` has the pinned sha512 and an SLSA
provenance attestation from `release.yml` at that tag.
