#!/usr/bin/env node
/**
 * Check the installed engine against `.github/engine-pin.json`.
 *
 * `@fair-bioheaders/core` is the package's rule engine (spec 001). The pin file
 * records which build that is - the FAIR-bioHeaders-Tools commit and tag, the npm
 * version and integrity, the Wasm interface, the engine and ABI versions, the
 * SHA-256 of `fhcore.wasm` and the Specification commit the engine bundles - as
 * FAIR-bioHeaders-Tools-Python records its engine in its own
 * `.github/engine-pin.json`. This script fails unless every recorded fact holds
 * for the package actually installed:
 *
 *     node scripts/check-engine-pin.mjs                     # this checkout
 *     node scripts/check-engine-pin.mjs --checkout DIR      # another checkout
 *     node scripts/check-engine-pin.mjs --pin FILE --manifest FILE --lock FILE --installed DIR
 *
 * `--installed` is the `node_modules` directory the package is resolved from (the
 * container job passes the installed image's tree, outside any source checkout).
 * Offline and native: no network, no Python.
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const KEYS = ['repository', 'commit', 'tag', 'package', 'version', 'integrity', 'wasmInterface', 'engine', 'abi', 'wasmSha256', 'specCommit'];

/** @param {string} name */
function option(name) {
  const at = process.argv.indexOf(name);
  if (at < 0) return undefined;
  const value = process.argv[at + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`${name} needs a value`);
  return resolve(value);
}

const checkout = option('--checkout') ?? ROOT;
const paths = {
  pin: option('--pin') ?? join(checkout, '.github', 'engine-pin.json'),
  manifest: option('--manifest') ?? join(checkout, 'package.json'),
  lock: option('--lock') ?? join(checkout, 'package-lock.json'),
  installed: option('--installed') ?? join(checkout, 'node_modules'),
};

const problems = [];
const facts = [];

/** @param {string} path */
function readJson(path) {
  if (!existsSync(path)) {
    problems.push(`${path}: missing`);
    return null;
  }
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    problems.push(`${path}: not JSON (${error.message})`);
    return null;
  }
}

const pin = readJson(paths.pin);
if (pin !== null) {
  const keys = Object.keys(pin);
  const missing = KEYS.filter((key) => !keys.includes(key));
  const extra = keys.filter((key) => !KEYS.includes(key));
  if (missing.length > 0) problems.push(`pin: missing key(s) ${missing.join(', ')}`);
  if (extra.length > 0) problems.push(`pin: unknown key(s) ${extra.join(', ')}`);
  for (const key of KEYS) if (key in pin && typeof pin[key] !== 'string') problems.push(`pin: ${key} must be a string`);
  const shapes = {
    repository: /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/,
    commit: /^[0-9a-f]{40}$/,
    specCommit: /^[0-9a-f]{40}$/,
    tag: /^core-v\d+\.\d+\.\d+$/,
    package: /^@fair-bioheaders\/core$/,
    version: /^\d+\.\d+\.\d+$/,
    engine: /^\d+\.\d+\.\d+$/,
    wasmInterface: /^\d+\.\d+$/,
    abi: /^\d+\.\d+$/,
    integrity: /^sha512-[A-Za-z0-9+/]{86}==$/,
    wasmSha256: /^[0-9a-f]{64}$/,
  };
  for (const [key, shape] of Object.entries(shapes)) {
    if (typeof pin[key] === 'string' && !shape.test(pin[key])) problems.push(`pin: ${key} ${JSON.stringify(pin[key])} is not of the form ${shape}`);
  }
  if (typeof pin.tag === 'string' && typeof pin.version === 'string' && pin.tag !== `core-v${pin.version}`) {
    problems.push(`pin: tag ${pin.tag} does not name version ${pin.version}`);
  }
}

const manifest = readJson(paths.manifest);
const lock = readJson(paths.lock);

if (pin !== null && manifest !== null) {
  const declared = manifest.dependencies?.[pin.package];
  if (declared !== pin.version) {
    problems.push(`${paths.manifest}: dependencies["${pin.package}"] is ${JSON.stringify(declared)}; the pin requires exactly "${pin.version}" (no range)`);
  } else facts.push(`package.json depends on ${pin.package} ${declared} exactly`);
}

if (pin !== null && lock !== null) {
  const entry = lock.packages?.[`node_modules/${pin.package}`];
  if (entry === undefined) problems.push(`${paths.lock}: no node_modules/${pin.package} entry`);
  else {
    if (entry.version !== pin.version) problems.push(`${paths.lock}: ${pin.package} locked at ${entry.version}, pinned ${pin.version}`);
    if (entry.integrity !== pin.integrity) problems.push(`${paths.lock}: ${pin.package} integrity ${entry.integrity}, pinned ${pin.integrity}`);
    if (entry.dev === true) problems.push(`${paths.lock}: ${pin.package} is a dev dependency; it is the runtime engine`);
    if (entry.version === pin.version && entry.integrity === pin.integrity) facts.push(`lockfile: ${pin.package} ${entry.version}, integrity ${entry.integrity.slice(0, 19)}...`);
  }
}

if (pin !== null) {
  const root = join(paths.installed, ...pin.package.split('/'));
  const installedManifest = readJson(join(root, 'package.json'));
  if (installedManifest !== null) {
    if (installedManifest.name !== pin.package) problems.push(`installed package at ${root} is named ${installedManifest.name}`);
    if (installedManifest.version !== pin.version) problems.push(`installed ${pin.package} is ${installedManifest.version}, pinned ${pin.version}`);
    else facts.push(`installed ${pin.package} ${installedManifest.version} at ${root}`);
  }
  const wasmPath = join(root, 'fhcore.wasm');
  if (!existsSync(wasmPath)) problems.push(`${wasmPath}: missing`);
  else {
    const bytes = readFileSync(wasmPath);
    const digest = createHash('sha256').update(bytes).digest('hex');
    if (digest !== pin.wasmSha256) problems.push(`fhcore.wasm SHA-256 ${digest}, pinned ${pin.wasmSha256}`);
    else facts.push(`fhcore.wasm ${bytes.length} bytes, SHA-256 ${digest}`);
    const indexPath = join(root, 'index.js');
    if (!existsSync(indexPath)) problems.push(`${indexPath}: missing`);
    else {
      try {
        const host = await import(pathToFileURL(indexPath).href);
        const iface = `${host.WASM_INTERFACE.major}.${host.WASM_INTERFACE.minor}`;
        if (iface !== pin.wasmInterface) problems.push(`installed host WASM_INTERFACE ${iface}, pinned ${pin.wasmInterface}`);
        const core = await host.FhCore.load(bytes);
        const engine = core.engine();
        const info = engine.info();
        const compare = [
          ['info().wasm_interface', info.wasm_interface, pin.wasmInterface],
          ['info().engine_version', info.engine_version, pin.engine],
          ['info().abi_version', info.abi_version, pin.abi],
          ['info().provenance.spec_commit', info.provenance?.spec_commit, pin.specCommit],
        ];
        for (const [what, actual, expected] of compare) {
          if (actual !== expected) problems.push(`${what} is ${JSON.stringify(actual)}, pinned ${JSON.stringify(expected)}`);
        }
        if (compare.every(([, actual, expected]) => actual === expected)) {
          facts.push(`engine ${info.engine_version}, ABI ${info.abi_version}, Wasm interface ${info.wasm_interface}, bundle ${info.provenance.bundle_id} at Specification ${info.provenance.spec_commit.slice(0, 12)}`);
        }
        engine.free();
      } catch (error) {
        problems.push(`the installed engine could not be loaded: ${error.message}`);
      }
    }
  }
}

for (const line of facts) console.log(`ok: ${line}`);
if (problems.length === 0) {
  console.log(`engine pin verified: ${pin.package} ${pin.version} = ${pin.repository} ${pin.tag} (${pin.commit})`);
} else {
  console.log(`ENGINE PIN MISMATCH (${problems.length}):`);
  for (const line of problems) console.log(`  ${line}`);
}
process.exitCode = problems.length === 0 ? 0 : 1;
