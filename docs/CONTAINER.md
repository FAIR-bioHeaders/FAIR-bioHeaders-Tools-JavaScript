# Container candidate (Node.js Alpine runtime)

Local candidate for [FAIR-bioHeaders-Tools-JavaScript#32](https://github.com/FAIR-bioHeaders/FAIR-bioHeaders-Tools-JavaScript/issues/32). This is a focused Dockerfile/test/documentation candidate. It does **not** publish an image, create a release, push to a registry, or authorize deployment.

## Scope and boundaries

- The package's rule engine is the shared FAIR-bioHeaders-Tools Rust core compiled to WebAssembly, installed from npm as the exact-pinned `@fair-bioheaders/core` (spec 001). It is a `.wasm` module run by Node; the runtime image contains no Rust, Cargo, Python, or Python-wrapper runtime.
- The package is a library; it provides no CLI. The default container command reports the installed package identity only.
- The image installs the actual `fair-bioheaders` npm package tarball (`npm pack` output) with production dependencies and the package's required schema/resource/license files.
- Build/test tooling is separated from runtime. The final runtime image contains Node.js, required Alpine runtime libraries, and the installed package; it does not contain npm/corepack/yarn, build caches, or source checkout files.

## Supported base identity

| Input | Value |
| --- | --- |
| Node image (build/test/node binary source) | `node:24-alpine3.22@sha256:191c9f0080fcbbc6547a85dc0ff7988072214a355aabdc1d2ec55a7dae5eea8a` |
| Runtime OS image | `alpine:3.22@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f` |
| Node.js (observed in built image) | `v24.16.0` |
| Alpine (observed in built image) | `3.22.8` |
| Package | `fair-bioheaders@0.0.0` (from repository `package.json`) |
| Package engines | `node >=20` |

The Node 24 line is in the repository CI matrix (`20`, `22`, `24` on `ubuntu-latest`). This candidate records the exact image digests above; a different Node patch/base digest is a different artifact identity.

## Build

From the repository root:

```sh
docker build -t fbh-js-issue32:runtime .
```

The build has separate stages:

1. `build` - installs lockfile dependencies and runs `npm pack --ignore-scripts`.
2. `install` - runs `npm ci --omit=dev --ignore-scripts` from the reviewed `package-lock.json`, then installs the actual packed package into `node_modules/fair-bioheaders` without re-resolving transitive dependencies.
3. `test` - verifies installed production dependency identity against `package-lock.json`, checks the installed engine against `.github/engine-pin.json` (`scripts/check-engine-pin.mjs --installed`: npm version and integrity, Wasm interface, engine and ABI version, `.wasm` SHA-256, bundled Specification commit), then runs exact-name smoke checks against the installed package outside the source checkout.
4. `runtime` - depends on `test` and copies only the tested Node binary, installed package, and lock metadata into a clean Alpine runtime with `libstdc++`/`libgcc`.

Build fails if the smoke-test guard fails.

## Installed-package checks

The container smoke tests import from `fair-bioheaders` (bare package specifier) and are executed from `/opt/fair-bioheaders`, outside any source checkout.

`container/check-installed-lock.mjs` verifies that installed production dependencies match the reviewed `package-lock.json` production set exactly (missing, extra, or version-mismatched packages fail).

`container/run-smoke.mjs` executes `node --test --test-reporter=tap` and requires the exact four required checks by name and count. It fails if the TAP summary is missing, count differs, any required test is missing, any unexpected test appears, or any fail/skip/cancelled/todo occurs.

Required smoke checks:

- **Bytes/checksum**: `await inspectBytes` accepts a self-consistent FHR fixture (its checksum is the one the engine computes) and reports `backend: 'engine'`, a matching checksum and the current release; `await stripBytes` preserves exact payload bytes.
- **Structured errors**: tampered bytes resolve to `valid === false`, `outcome: 'invalid'`, an `errors` array naming the checksum, and checksum fields, without rejecting.
- **Bundle provenance/resources**: installed package includes `LICENSE`, `package.json`, `schemas/provenance.json`, `drafts/provenance.json`, `conformance/provenance.json`; provenance objects include expected current release/types and manifest fields; `load()` resolves to the pinned engine identity (`ENGINE_PIN`) and the installed `@fair-bioheaders/core` is the pinned version.
- **Guard negative controls** (repo test `test/container-smoke-guard.test.mjs`): missing required check, empty test file, skipped required check, failed required check, and unexpected replacement tests with matching count are rejected.

To run the smoke tests against the built runtime image:

```sh
docker run --rm -v "$PWD/container:/tmp/smoke:ro" -w /opt/fair-bioheaders \
  fbh-js-issue32:runtime \
  sh -c 'cp /tmp/smoke/smoke.mjs /tmp/smoke/run-smoke.mjs . && node run-smoke.mjs smoke.mjs'
```

## Runtime contents check

Observed in the built runtime image:

```text
/usr/local/bin/node
no-npm
no-npx
no-corepack
no-python
no-python3
no-cargo
no-rustc
no-gcc
license-ok
schemas-ok
drafts-ok
conformance-ok
```

## Size and layer evidence (arm64 local build)

Measured on 2026-12-01 from a local Docker build on an `arm64` host, before spec 001 added the engine (`fhcore.wasm` is 5,147,444 bytes), so the installed package layer is now larger; not re-measured. These are local artifact measurements, not published image sizes. On 2026-12-15 a local `linux/amd64` build of the spec 001 tree passed the test stage (installed lock: 9 production packages; engine pin verified; 4 of 4 smoke checks).

| Measurement | Value |
| --- | --- |
| Architecture executed | `linux/arm64` (`aarch64` host) |
| Unpacked image size (`docker image inspect .Size`) | `197328565` bytes (~188.2 MiB) |
| Compressed `docker save | gzip` size | `52481056` bytes (~50.0 MiB) |
| Installed package layer (`/opt/fair-bioheaders`) | ~7.49 MB |
| Node binary layer (`/usr/local/bin/node`) | ~125 MB |
| Alpine runtime libs layer (`libstdc++`, `libgcc`, user setup) | ~2.99 MB |
| Alpine minirootfs base | ~9.20 MB |

Layer details were recorded with `docker history --no-trunc fbh-js-issue32:runtime`.

## CI execution evidence

- `.github/workflows/ci.yml` includes `Container candidate - Docker build and installed-package smoke (linux/amd64)`.
- Green on PR head `2f6a466`: build test/runtime, lock check, installed-package smoke outside source checkout, runtime contents/image evidence recorded as workflow artifacts.

## Architecture support

Support is claimed only for architectures actually executed: **linux/arm64** (local build/run, 2026-12-01) and **linux/amd64** (GitHub Actions container job, green on `2f6a466`). No other architecture execution evidence is recorded here. Cross-build success alone would not be sufficient.

## Not claimed

- No image push, registry publication, npm release, GitHub Release, or deployment.
- No CLI (package does not provide one).
- No Rust toolchain or cross-language wrapper behavior; the engine is the pinned WebAssembly module run by Node.
- No change to FH semantics, frozen contracts, package versions, or supported pins.
- No other-architecture runtime evidence beyond what is explicitly executed and recorded.

### Installed dependency path guard

`container/check-installed-lock.mjs` enumerates installed package paths recursively, including nested `node_modules` and every scoped child, and compares the complete production path/version set with `package-lock.json`. Only the separately packed application at `node_modules/fair-bioheaders` is exempt from the dependency lock; dependencies beneath it are still checked. Symlinked package trees are refused. `test/container-installed-lock.test.mjs` covers exact nested/scoped installations, missing/extra/version-mismatched paths, application-local extras, and an injected AJV-local `fast-uri` that Node actually resolves ahead of the locked top-level package. These controls supplement the unchanged four required installed smoke checks.
