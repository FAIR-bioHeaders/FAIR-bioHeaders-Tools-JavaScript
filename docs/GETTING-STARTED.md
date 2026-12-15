# Install and use the JavaScript library

Use Node.js 20 or newer (Node 24 is the development line) and npm. The checks run
in the shared engine, `@fair-bioheaders/core` 0.9.0 (WebAssembly, installed as an
exact-pinned npm dependency; `npm run check:engine-pin` checks it); the API is
asynchronous. Browser, Deno and Bun builds are not supplied.
This is source installation, not an npm-registry release claim.

```sh
git clone https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Tools-JavaScript.git
cd FAIR-bioHeaders-Tools-JavaScript
npm ci --ignore-scripts
node scripts/check-test-report.mjs --json test-report.json
```

For a separate consumer, run `npm pack`, then install the resulting tarball with
`npm install /absolute/path/to/fair-bioheaders-0.0.0.tgz`. The package is ESM; use
`.mjs` files or `"type": "module"`. This avoids claiming ownership of a registry name.

## Complete example

From the source checkout, run this as an `.mjs` file. It uses a vendored valid
shared vector, requires a passing header/checksum result, then deliberately
changes a body byte and requires rejection. It writes no input or output file.

```js
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectBytes, stripBytes } from 'fair-bioheaders';

const bytes = new Uint8Array(readFileSync('conformance/valid/fasta-quoted-value.fhr.fasta'));
const options = { container: 'fasta' };
const result = await inspectBytes(bytes, options);
assert.equal(result.valid, true);
assert.equal(result.checksum.matches, true);
const body = await stripBytes(bytes, options);
assert.ok(body.length > 0);
const changed = bytes.slice();
changed[changed.length - 2] ^= 1;
assert.equal((await inspectBytes(changed, options)).valid, false);
console.log(result.selection.type, result.selection.release, body.length);
```

## Important operations and failures

| API | Inputs, result and side effects |
| --- | --- |
| `inspectBytes(bytes, options)` | Uint8Array plus explicit `container` (or `name` for inference); resolves to a Reading with `outcome`, `valid`, diagnostics, errors, warnings, metadata, checksum, selection and the engine identity. Does not write files. |
| `inspectFile(path, options)` / `inspectStream(source, options)` | The same, streamed in 1 MiB chunks (gzip and BGZF included); `inspectFile` infers the container from the extension unless overridden. A stream must be an async iterable of bytes. Caller controls deadlines and input size. |
| `validateMetadata(metadata, {format})` | A metadata document (JSON or YAML text, bytes, or an object) with no data file: selection and validation, no checksum. |
| `stripBytes(bytes, options)` / `stripFile(path, options)` | Resolve to uncompressed bytes without the header. Reject with `StripRejected` (the engine's diagnostic) for a block the engine cannot delimit safely; do not establish schema/checksum validity. Validate first when that is required. |
| `stripFileTo(input, output, options)` | Streams to a sibling temporary `.partial` file and renames over `output` on success; removes it on refusal; may replace an existing output. Structural stripping only. |
| `load()` / `ENGINE_PIN` | Load the engine now and resolve to its identity / the pinned identity. A missing or different engine build rejects with `EngineError`. |
| `digest(bytes)` | Primitive SHA-512/256. A checksum provides integrity, not author authentication. |

See [USAGE](USAGE.md) for warning/error fields, helper APIs, draft pins and parent
resolvers. Injected `features` row facts use GFF3-encoded IDs, decoded once;
use `geneIds` for already-decoded gene IDs. Preserve `%25` for literal percent
characters in encoded row facts. See [MATRIX](MATRIX.md) for formats, and [SECURITY](../SECURITY.md) for private
reporting. Invalid records produce Reading errors and never reject; a promise
rejects for a caller error (`TypeError` for input that is not bytes, `HeaderError`
for a missing or unknown container), a filesystem failure, an engine that cannot be
loaded or is not the pinned build (`EngineError`), or a refused strip
(`StripRejected`). A failed Reading can have a null selection or checksum when the
engine stopped before that layer; `layers` says which layers ran. Always require
`valid === true` before interpreting fields as validated; `matches: null` means no
comparison was made.

## Limits and maintenance

The engine keeps only the header (at most 1 MiB and 10,000 lines; beyond that the
outcome is `limit`); streaming provides no total decompressed-byte or
execution-time cap. Historical FHGM K4 (V7 lane) keeps a feature index that grows
with feature count; do not describe it as bounded by header size. Bound untrusted
workloads externally. No GFF3 biology checks, writer, HTML or JSON-LD reader is
provided. The historical draft lane is opt-in through `{drafts: [...]}`, runs in
JavaScript and never adopts current upstream publications.

Maintainers should start at `src/engine.js` (loading and pinning the engine),
`src/reader.js` (the engine-backed API and the Reading), and `src/js-reader.js`
(the JavaScript V7 lane and differential reference, with `scan.js`, `yaml.js`,
`selection.js`, `registry.js` and `checksum.js` behind it).
Run the accounted suite, the engine pin check, the engine differential and the
vendoring/matrix/docs checks before a PR;
another actual model reviews, CI must pass, and a human performs the merge.
