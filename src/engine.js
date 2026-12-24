/**
 * The shared FAIR-bioHeaders engine, loaded once.
 *
 * Every read, validate, verify and strip call made without a `drafts` option
 * runs in `@fair-bioheaders/core`: the FAIR-bioHeaders-Tools Rust engine built
 * as one WebAssembly module (Tools spec 017; this repository's spec 001). This
 * module owns the one instance the package uses:
 *
 * - it is loaded at most once per process, asynchronously, on first use or an
 *   explicit `load()`; importing the package loads nothing;
 * - before the instance is used, its identity (npm version, Wasm interface,
 *   engine and ABI version, bundled Specification commit and the SHA-256 of the
 *   `.wasm` bytes) is compared with `ENGINE_PIN`, the values of
 *   `.github/engine-pin.json` (a unit test keeps the two equal);
 * - a load that fails is not cached, so the next call tries again; an instance
 *   that trapped (`FhError` 9, poisoned) is dropped and the next call loads a
 *   new one;
 * - there is no fallback: when the engine cannot be loaded or does not match
 *   the pin, the call rejects with an `EngineError`, and nothing reads the file
 *   another way;
 * - the Node-only APIs above are reached only through `defaultLoader`, via
 *   dynamic import; `src/browser.js` installs a Wasm-bytes loader through
 *   {@link installLoader} and the identity check runs unchanged.
 *
 * @module engine
 */

import { FhCore, FhError, WASM_INTERFACE } from '@fair-bioheaders/core';

/**
 * The engine build this package is pinned to. Equal to `.github/engine-pin.json`
 * (test/engine-pin.test.mjs); `scripts/check-engine-pin.mjs` checks the installed
 * package against the same file.
 */
export const ENGINE_PIN = Object.freeze({
  package: '@fair-bioheaders/core',
  version: '0.9.0',
  commit: '0775c13938aec9081d613eb976de7e9775bf2f3c',
  tag: 'core-v0.9.0',
  wasmInterface: '0.10',
  engine: '0.9.0',
  abi: '0.7',
  wasmSha256: '058ed7eba15572e6ec3d1d48b023e5eb387b7a5e8c3ad0a426c28e4140ea79b8',
  specCommit: '72cb46b98160ecc7a7f20ef579a6879d5030c40b',
});

/**
 * A failure of the engine itself, never a verdict on a file: the module could not
 * be loaded, does not match the pin, was given an argument it refuses, or trapped.
 * `code` is the `FH_E_*` code and `name` its name (`invalid-argument`, `range`,
 * `incompatible`, `internal`, ...); a pin mismatch is code 8, `incompatible`.
 */
export class EngineError extends Error {
  /**
   * @param {string} message
   * @param {{code: number, error?: string, cause?: unknown}} details
   */
  constructor(message, { code, error, cause } = { code: 9 }) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'EngineError';
    this.code = code;
    this.error = error ?? (ERROR_NAMES[code] ?? 'unknown');
  }
}

const ERROR_NAMES = ['ok', 'null-arg', 'invalid-handle', 'invalid-argument', 'range', 'state', 'io', 'cancelled', 'incompatible', 'internal'];

/** How an instance is obtained; replaced by the loader tests, by Node wiring
 * through `src/index.js`, and by the browser entry's `configureEngine`. */
let loader = defaultLoader;
/** @type {Promise<EngineState>|null} */
let pending = null;
let loadCount = 0;

/**
 * @typedef {object} EngineIdentity
 * @property {string} version npm version of `@fair-bioheaders/core`
 * @property {string} engineVersion
 * @property {string} abiVersion
 * @property {string} wasmInterface
 * @property {string} bundleId
 * @property {string} specCommit the Specification commit the engine bundles
 * @property {string} wasmSha256 SHA-256 of the loaded `.wasm` bytes
 */

/**
 * @typedef {object} EngineState
 * @property {import('@fair-bioheaders/core').FhCore} core
 * @property {import('@fair-bioheaders/core').Engine} engine
 * @property {EngineIdentity} identity
 */

/**
 * Read, hash and instantiate the installed module.
 *
 * @returns {Promise<{core: import('@fair-bioheaders/core').FhCore, wasmSha256: string, version: string}>}
 */
async function defaultLoader() {
  // Node-only APIs, imported only on the Node path (the browser entry installs
  // its own loader before the engine is ever used, so this function is dead
  // code in the browser graph and the dynamic specifiers are never evaluated).
  const [{ readFile }, { createRequire }] = await Promise.all([
    import('node:fs/promises'),
    import('node:module'),
  ]);
  const require = createRequire(import.meta.url);
  const bytes = await readFile(require.resolve('@fair-bioheaders/core/fhcore.wasm'));
  const wasmSha256 = await sha256Hex(bytes);
  const { version } = require('@fair-bioheaders/core/package.json');
  const core = await FhCore.load(bytes);
  return { core, wasmSha256, version };
}

/** Lower-case hex SHA-256 of `bytes`, WebCrypto: identical in Node and browser. */
export async function sha256Hex(bytes) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Replace the engine loader (and forget any loaded instance). Used by
 * `src/browser.js` through `configureEngine`, and by the loader tests; a
 * general API, not only a test hook: it is how a host supplies its own
 * trusted bytes without Node APIs.
 *
 * @param {(() => Promise<{core: import('@fair-bioheaders/core').FhCore, wasmSha256: string, version: string}>) | null} next
 */
export function installLoader(next) {
  loader = next ?? defaultLoader;
  pending = null;
}

/**
 * @returns {Promise<EngineState>}
 */
async function start() {
  loadCount += 1;
  let loaded;
  try {
    loaded = await loader();
  } catch (error) {
    throw asEngineError(error, 'the engine could not be loaded');
  }
  const { core, wasmSha256, version } = loaded;
  let engine;
  try {
    engine = core.engine();
  } catch (error) {
    throw asEngineError(error, 'the engine could not be created');
  }
  const info = engine.info();
  const identity = Object.freeze({
    version,
    engineVersion: info.engine_version,
    abiVersion: info.abi_version,
    wasmInterface: info.wasm_interface,
    bundleId: info.provenance.bundle_id,
    specCommit: info.provenance.spec_commit,
    wasmSha256,
  });
  const expected = {
    version: ENGINE_PIN.version,
    engineVersion: ENGINE_PIN.engine,
    abiVersion: ENGINE_PIN.abi,
    wasmInterface: ENGINE_PIN.wasmInterface,
    specCommit: ENGINE_PIN.specCommit,
    wasmSha256: ENGINE_PIN.wasmSha256,
  };
  const host = `${WASM_INTERFACE.major}.${WASM_INTERFACE.minor}`;
  const mismatches = Object.entries(expected)
    .filter(([key, value]) => identity[key] !== value)
    .map(([key, value]) => `${key} ${JSON.stringify(identity[key])}, pinned ${JSON.stringify(value)}`);
  if (host !== ENGINE_PIN.wasmInterface) mismatches.push(`host Wasm interface ${host}, pinned ${ENGINE_PIN.wasmInterface}`);
  if (mismatches.length > 0) {
    try {
      engine.free();
    } catch {
      // the instance is discarded either way
    }
    throw new EngineError(`the installed @fair-bioheaders/core is not the pinned engine build: ${mismatches.join('; ')}`, { code: 8 });
  }
  return { core, engine, identity };
}

/**
 * The shared instance, loading it on first use. Concurrent callers wait for the
 * same load; a rejected load is forgotten so the next call tries again.
 *
 * @returns {Promise<EngineState>}
 */
function instance() {
  if (pending === null) {
    const current = start();
    pending = current;
    // Forget only this load: a newer one may have replaced it meanwhile.
    current.catch(() => {
      if (pending === current) pending = null;
    });
  }
  return pending;
}

/**
 * Load the engine (once) and return its identity. Optional: every engine-backed
 * function loads it on first use.
 *
 * @returns {Promise<EngineIdentity>}
 */
export async function load() {
  return (await instance()).identity;
}

/**
 * Run `fn` with the shared engine. An `FhError` becomes an `EngineError`; a
 * poisoned instance is dropped, so the next call loads a fresh one.
 *
 * @template T
 * @param {(engine: import('@fair-bioheaders/core').Engine, identity: EngineIdentity) => T | Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withEngine(fn) {
  const state = await instance();
  try {
    return await fn(state.engine, state.identity);
  } catch (error) {
    if (state.core.poisoned || (error instanceof FhError && error.code === 9)) {
      if (pending !== null && (await pending.catch(() => null)) === state) pending = null;
    }
    if (error instanceof FhError) throw asEngineError(error, 'the engine call failed');
    throw error;
  }
}

/**
 * @param {unknown} error
 * @param {string} context
 * @returns {EngineError}
 */
function asEngineError(error, context) {
  if (error instanceof EngineError) return error;
  if (error instanceof FhError) return new EngineError(`${context}: ${error.message}`, { code: error.code, error: error.error, cause: error });
  const message = error instanceof Error ? error.message : String(error);
  return new EngineError(`${context}: ${message}`, { code: 9, error: 'internal', cause: error });
}

/**
 * Test hooks: replace the loader, reset the shared instance, count loads. Not
 * exported from the package entry point.
 */
export const testing = Object.freeze({
  /** @param {typeof defaultLoader | null} next */
  setLoader(next) {
    installLoader(next);
  },
  reset() {
    pending = null;
    loadCount = 0;
  },
  get loads() {
    return loadCount;
  },
  defaultLoader,
});
