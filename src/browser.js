/**
 * Browser-safe entry: metadata validation in the shared engine, no Node APIs.
 *
 * This module is the whole browser import graph for the operation it exposes:
 * it imports the pinned `@fair-bioheaders/core` WebAssembly glue (browser-safe
 * statically; its only Node import is a lazy path never taken when the Wasm is
 * supplied as bytes), the engine identity machinery in `src/engine.js`, and the
 * one result mapping in `src/report.js` - exactly what the Node API uses, so
 * the same input gives the same `Reading` on both entries. There is no
 * JavaScript fallback and no second validator (spec 001); the engine is still
 * checked against `.github/engine-pin.json` before anything is validated.
 *
 * A page keeps all metadata local: it supplies the pinned `.wasm` bytes from
 * its own origin (no CDN, no runtime fetch by this module) and the npm version
 * of the core package it bundled, which the identity check compares with the
 * pin before the instance is used.
 *
 * ```js
 * import { configureEngine, validateMetadata } from 'fair-bioheaders/browser';
 *
 * const wasm = new Uint8Array(await (await fetch('./vendor/fhcore.wasm')).arrayBuffer());
 * await configureEngine({ wasm, coreVersion: '0.9.0' }); // pinned identity
 * const reading = await validateMetadata(record);        // or { format: 'yaml' }
 * ```
 *
 * Bare specifiers resolve through a bundler or an import map; the Wasm bytes
 * come from wherever the host serves them. This library is not the website's
 * validator: it is the same wrapper, the same engine, the same result shape,
 * loaded in a browser instead of Node (fair-bioheaders.github.io#114).
 *
 * @module browser
 */

import { FhCore } from '@fair-bioheaders/core';

import { installLoader, load, sha256Hex } from './engine.js';
import { validateMetadata } from './metadata.js';

export { ENGINE_PIN, EngineError, load } from './engine.js';
export { HeaderError } from './errors.js';
export { validateMetadata } from './metadata.js';

/**
 * Supply the pinned engine bytes and load the shared instance now (every call
 * would otherwise load it on first use). The identity check that follows is
 * the one in `src/engine.js`: npm version, Wasm interface, engine and ABI
 * version, bundled Specification commit and the SHA-256 of these bytes, all
 * against `ENGINE_PIN`. A mismatch rejects with an `EngineError` (code 8) and
 * nothing is instantiated for use; a rejected load is forgotten, so a later
 * call with different bytes tries again.
 *
 * @param {{wasm: Uint8Array, coreVersion: string}} source
 *   `wasm`: the exact bytes of `@fair-bioheaders/core/fhcore.wasm`;
 *   `coreVersion`: the npm version of the `@fair-bioheaders/core` whose glue
 *   and bytes were bundled together with this entry.
 * @returns {Promise<import('./engine.js').EngineIdentity>} the checked identity
 * @throws {TypeError} on a missing argument of the wrong type
 * @throws {EngineError} when the instance is not the pinned engine build
 */
export async function configureEngine(source) {
  const { wasm, coreVersion } = source ?? {};
  if (!(wasm instanceof Uint8Array)) throw new TypeError('configureEngine needs the Wasm bytes as a Uint8Array');
  if (wasm.byteLength === 0) throw new TypeError('configureEngine needs non-empty Wasm bytes');
  if (typeof coreVersion !== 'string' || coreVersion.length === 0) {
    throw new TypeError('configureEngine needs the coreVersion of the bundled @fair-bioheaders/core');
  }
  const bytes = wasm;
  installLoader(async () => ({
    core: await FhCore.load(bytes),
    wasmSha256: await sha256Hex(bytes),
    version: coreVersion,
  }));
  return load();
}
