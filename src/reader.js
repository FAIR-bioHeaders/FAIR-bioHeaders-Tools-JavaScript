/**
 * Reading, checking and stripping FAIR-bioHeaders files with the shared engine.
 *
 * Every function here that reads a file is asynchronous and runs in
 * `@fair-bioheaders/core`, the FAIR-bioHeaders-Tools Rust engine built as one
 * WebAssembly module, loaded once by `src/engine.js` (spec 001, decisions of
 * 2026-12-15). The engine finds the header block, recomputes the SHA-512/256
 * checksum, reads the YAML, selects the contract by rules V1 to V6 from its
 * bundle of Specification v0.8.0 and validates the record; this module passes it
 * the container explicitly, feeds it bytes from memory, a stream or a file, and
 * turns its report into a `Reading`. There is no fallback: when the engine cannot
 * be loaded the call rejects with an `EngineError`.
 *
 * One path does not run in the engine: a call with an explicit `drafts` option
 * opens the rule-V7 lane, which reads the FHT draft and historical FHGM with the
 * JavaScript rules in `src/js-reader.js` (OD-4 staged), and its reading says so
 * (`backend: 'javascript-v7-lane'`).
 *
 * What this library is **not**: it is not the browser tooling on the FAIR
 * bioHeaders website, and it is not `gff3-validator`'s Pyodide build; no CPython
 * runs here, and no result from this library may be described as the website's
 * validation (fair-bioheaders.github.io#23). It performs no GFF3 feature or
 * biology validation: that belongs to `gff3-validator`.
 *
 * @module reader
 */

import { randomUUID } from 'node:crypto';
import { open as openFile, rename, rm } from 'node:fs/promises';

import { FhStripRejected } from '@fair-bioheaders/core';

import { withEngine } from './engine.js';
import { HeaderError } from './errors.js';
import * as js from './js-reader.js';
import { enabledDrafts } from './selection.js';

export { containerOf } from './js-reader.js';

/** The containers an engine-backed call takes. FHP FASTA is `fasta`. */
export const CONTAINERS = Object.freeze(['fasta', 'gfa', 'gff3']);

/** Bytes read from disk at a time by the file functions. */
const CHUNK = 1 << 20;

/**
 * Open `path` for reading as a stream of 1 MiB chunks. The file is opened first,
 * so a missing or unreadable file rejects here rather than as an `'error'` event
 * nobody listens to yet (the engine may still be loading). The stream's later
 * errors reach the consumer through its async iterator; the listener added here
 * only keeps an error emitted before iteration starts from becoming uncaught.
 *
 * @param {string} path
 * @returns {Promise<import('node:fs').ReadStream>}
 */
async function openInput(path) {
  const handle = await openFile(path, 'r');
  const stream = handle.createReadStream({ highWaterMark: CHUNK });
  stream.on('error', () => {});
  return stream;
}

/**
 * A header block the engine's strip refused. It is a `HeaderError`, so code that
 * caught the former strip's errors still catches it; `diagnostic` is the engine's
 * structured finding and `rule` its rule id (null when the finding names none).
 */
export class StripRejected extends HeaderError {
  /**
   * @param {{code: string, rule: string|null, message: string}|null} diagnostic
   * @param {number} [writtenBytes] payload bytes a streamed strip had already released
   */
  constructor(diagnostic, writtenBytes = 0) {
    super(`strip refused (${diagnostic?.code ?? 'unknown'}): ${diagnostic?.message ?? 'no diagnostic'}`, { rule: diagnostic?.rule ?? undefined });
    this.name = 'StripRejected';
    this.diagnostic = diagnostic;
    this.code = diagnostic?.code ?? null;
    this.writtenBytes = writtenBytes;
  }
}

/**
 * @typedef {object} Diagnostic
 * @property {'error'|'warning'} severity
 * @property {string} code the engine's code, for example `CHECKSUM.mismatch`, or `JS` on a V7-lane reading
 * @property {string|null} rule the rule id, for example `R5`
 * @property {string} layer `framing`, `yaml`, `selection`, `schema`, `family`, `checksum`, ...
 * @property {string} message
 * @property {number|null} headerLine
 * @property {number|null} byteOffset
 * @property {number|null} byteLength
 * @property {string|null} jsonPointer
 */

/**
 * @typedef {object} Reading
 * @property {'valid'|'invalid'|'unsupported'|'limit'} outcome `unsupported` is
 *   V4 (a release this build has no contract for); `limit` is a reader limit
 * @property {boolean} valid `outcome === 'valid'`
 * @property {'fasta'|'gfa'|'gff3'|'metadata-json'|'metadata-yaml'} container
 * @property {Record<string, unknown>|null} metadata the parsed header; numbers
 *   past 2^53 are doubles here and exact in `json`
 * @property {{stated: string|null, computed: string|null, matches: boolean|null, coveredBytes: number|null}|null} checksum
 * @property {{type: string, release: string|null, rule: string, schemaFile: string|null, schemaSha256: string|null, draft: boolean, schemaVersion?: unknown}|null} selection
 * @property {Diagnostic[]} diagnostics
 * @property {string[]} errors `${code}: ${message}` of every error diagnostic
 * @property {string[]} warnings the same for warnings, with the R13 precision warning
 * @property {Array<{layer: string, status: string, not_run_reason: string|null}>|null} layers
 * @property {{version: string, engineVersion: string, abiVersion: string, wasmInterface: string, bundleId: string, specCommit: string, wasmSha256: string}|null} engine
 * @property {string|null} json the engine's exact result text
 * @property {'engine'|'javascript-v7-lane'} backend
 * @property {object} [fhgm] V7 lane only: the FHGM draft verdict
 * @property {object} [parentLinks] V7 lane only: the C3 verdicts
 */

/**
 * @param {string} caller
 * @param {{container?: string, name?: string}} options
 * @returns {'fasta'|'gfa'|'gff3'}
 */
function containerFor(caller, options) {
  const container = options.container ?? (options.name !== undefined ? js.containerOf(options.name) : undefined);
  if (container === undefined) throw new HeaderError(`${caller} needs {container: 'fasta'|'gfa'|'gff3'} or a {name} to infer it from`);
  if (!CONTAINERS.includes(container)) throw new HeaderError(`${caller}: container must be one of ${CONTAINERS.join(', ')}, got ${JSON.stringify(container)}`);
  return /** @type {'fasta'|'gfa'|'gff3'} */ (container);
}

/** @param {object} options */
function laneOpen(options) {
  return enabledDrafts(options).size > 0;
}

/**
 * Integer literals of the metadata that a JavaScript number does not hold
 * exactly, found in the engine's exact result text (FR-011). The engine reports
 * no such diagnostic and `JSON.parse` rounds silently, so the wrapper reads the
 * number tokens of the `metadata` member itself.
 *
 * Each finding carries the member path as segments (object keys as strings,
 * array indices as numbers), a readable `path` and the RFC 6901 `pointer` built
 * from the segments, so a key holding `.`, `[0]`, `/` or `~` is not misread.
 *
 * @param {string} text the engine's result JSON
 * @returns {Array<{segments: Array<string|number>, path: string, pointer: string, digits: string}>}
 */
export function inexactIntegers(text) {
  /** @type {Array<{segments: Array<string|number>, path: string, pointer: string, digits: string}>} */
  const found = [];
  let at = 0;
  const space = () => {
    while (at < text.length && ' \t\n\r'.includes(text[at])) at += 1;
  };
  const string = () => {
    const start = at;
    at += 1;
    while (text[at] !== '"') at += text[at] === '\\' ? 2 : 1;
    at += 1;
    return JSON.parse(text.slice(start, at));
  };
  /** @param {Array<string|number>} path @param {boolean} inMetadata */
  const value = (path, inMetadata) => {
    space();
    const c = text[at];
    if (c === '{') {
      at += 1;
      space();
      if (text[at] === '}') {
        at += 1;
        return;
      }
      for (;;) {
        space();
        const key = string();
        space();
        at += 1; // ':'
        const next = [...path, key];
        value(next, inMetadata || (path.length === 0 && key === 'metadata'));
        space();
        if (text[at] === ',') at += 1;
        else {
          at += 1; // '}'
          return;
        }
      }
    }
    if (c === '[') {
      at += 1;
      space();
      if (text[at] === ']') {
        at += 1;
        return;
      }
      for (let index = 0; ; index += 1) {
        value([...path, index], inMetadata);
        space();
        if (text[at] === ',') at += 1;
        else {
          at += 1;
          return;
        }
      }
    }
    if (c === '"') {
      string();
      return;
    }
    const match = /^-?\d+(\.\d+)?([eE][+-]?\d+)?|^(true|false|null)/.exec(text.slice(at, at + 400));
    if (match === null) throw new Error(`unexpected character ${JSON.stringify(c)} at ${at} in the engine result`);
    at += match[0].length;
    if (inMetadata && match[1] === undefined && match[2] === undefined && match[3] === undefined && !Number.isSafeInteger(Number(match[0]))) {
      const segments = path.slice(1);
      found.push({
        segments,
        path: segments.map((s, i) => (typeof s === 'number' ? `[${s}]` : i === 0 ? s : `.${s}`)).join(''),
        pointer: segments.map((s) => `/${String(s).replace(/~/g, '~0').replace(/\//g, '~1')}`).join(''),
        digits: match[0],
      });
    }
  };
  value([], false);
  return found;
}

/**
 * @param {import('@fair-bioheaders/core').Report} report
 * @param {import('./engine.js').EngineIdentity} identity
 * @returns {Reading}
 */
function readingFromReport(report, identity) {
  /** @type {Diagnostic[]} */
  const diagnostics = report.diagnostics.map((d) => ({
    severity: d.severity,
    code: d.code,
    rule: d.rule,
    layer: d.layer,
    message: d.message,
    headerLine: d.header_line,
    byteOffset: d.byte_offset,
    byteLength: d.byte_len,
    jsonPointer: d.json_pointer,
  }));
  if (report.metadata !== null && report.metadata !== undefined) {
    for (const { path, pointer, digits } of inexactIntegers(report.json)) {
      diagnostics.push({
        severity: 'warning',
        code: 'PRECISION.integer',
        rule: 'R13',
        layer: 'host',
        message: `precision warning: ${path} is the integer ${digits}, outside the range a JavaScript number holds exactly (${Number.MAX_SAFE_INTEGER}); metadata holds it rounded, json holds the exact digits`,
        headerLine: null,
        byteOffset: null,
        byteLength: null,
        jsonPointer: pointer,
      });
    }
  }
  const selection = report.selection
    ? {
        type: report.selection.header_type,
        release: report.selection.release,
        rule: report.selection.rule,
        schemaFile: report.selection.schema_file,
        schemaSha256: report.selection.schema_sha256,
        draft: report.selection.draft,
      }
    : null;
  return {
    outcome: report.outcome,
    valid: report.outcome === 'valid',
    container: /** @type {Reading['container']} */ (report.container),
    metadata: /** @type {Record<string, unknown>|null} */ (report.metadata ?? null),
    checksum: report.checksum
      ? { stated: report.checksum.stated, computed: report.checksum.computed, matches: report.checksum.matches, coveredBytes: report.checksum.covered_bytes }
      : null,
    selection,
    diagnostics,
    errors: diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.code}: ${d.message}`),
    warnings: diagnostics.filter((d) => d.severity === 'warning').map((d) => `${d.code}: ${d.message}`),
    layers: report.layers,
    engine: identity,
    json: report.json,
    backend: 'engine',
  };
}

/**
 * The reading of the rule-V7 lane, in the same shape. The JavaScript lane
 * reports strings, so each becomes a diagnostic with code `JS` and the rule its
 * text names, if any.
 *
 * @param {ReturnType<typeof js.inspectBytes>} reading
 * @returns {Reading}
 */
function readingFromLane(reading) {
  const ruleOf = (/** @type {string} */ message) => /\b([RVCGPK]\d{1,2}|B1)\b/.exec(message)?.[1] ?? null;
  /** @type {(severity: 'error'|'warning') => (message: string) => Diagnostic} */
  const diagnostic = (severity) => (message) => ({
    severity,
    code: 'JS',
    rule: ruleOf(message),
    layer: 'javascript-v7-lane',
    message,
    headerLine: null,
    byteOffset: null,
    byteLength: null,
    jsonPointer: null,
  });
  const unsupported = reading.schema.rule === 'V4';
  /** @type {Reading} */
  const result = {
    outcome: unsupported ? 'unsupported' : reading.valid ? 'valid' : 'invalid',
    valid: reading.valid,
    container: reading.container,
    metadata: reading.metadata,
    checksum: {
      stated: reading.checksum.stated === '' ? null : reading.checksum.stated,
      computed: reading.checksum.computed === '' ? null : reading.checksum.computed,
      matches: reading.checksum.stated === '' ? null : reading.checksum.matches,
      coveredBytes: null,
    },
    selection: {
      type: reading.schema.type,
      release: reading.schema.release === '' ? null : reading.schema.release,
      rule: reading.schema.rule,
      schemaVersion: reading.schema.schemaVersion,
      schemaFile: null,
      schemaSha256: null,
      draft: reading.schema.rule === 'V7',
    },
    diagnostics: [...reading.errors.map(diagnostic('error')), ...reading.warnings.map(diagnostic('warning'))],
    errors: reading.errors,
    warnings: reading.warnings,
    layers: null,
    engine: null,
    json: null,
    backend: 'javascript-v7-lane',
  };
  if (reading.fhgm !== undefined) result.fhgm = reading.fhgm;
  if (reading.parentLinks !== undefined) result.parentLinks = reading.parentLinks;
  return result;
}

/**
 * Read and check the bytes of a FAIR-bioHeaders file.
 *
 * Nothing rejects for a non-conforming file: findings come back in the reading.
 * The promise rejects only for a caller error (`HeaderError`: no container, an
 * unknown draft) or an engine failure (`EngineError`).
 *
 * @param {Uint8Array} data the file's exact bytes, plain or gzip/BGZF (decoded by the engine)
 * @param {object} [options]
 * @param {'fasta'|'gfa'|'gff3'} [options.container] required without `name`; FHP FASTA is `fasta`
 * @param {string} [options.name] a file name used only to infer the container
 * @param {string[]|true} [options.drafts] opens the rule-V7 lane (JavaScript): draft
 *   type ids, or `true` for every pinned draft. Absent, the engine reads the file.
 * @param {object} [options.fhgm] FHGM lane options, read only with the lane open for FHGM
 * @param {Function} [options.parents] the C3 parent resolver of a V7 reading
 * @returns {Promise<Reading>}
 */
export async function inspectBytes(data, options = {}) {
  const container = containerFor('inspectBytes', options);
  if (laneOpen(options)) return readingFromLane(js.inspectBytes(data, { ...options, container }));
  return withEngine((engine, identity) => readingFromReport(engine.verify(data, { container }), identity));
}

/**
 * Read and check a stream of bytes without holding it: memory stays the size of
 * the header block, and gzip/BGZF is decoded by the engine as it arrives.
 *
 * @param {AsyncIterable<Uint8Array>|Iterable<Uint8Array>} source a Node `Readable`,
 *   a web `ReadableStream`, or any iterable of byte chunks
 * @param {Parameters<typeof inspectBytes>[1]} [options] as for `inspectBytes`
 * @returns {Promise<Reading>}
 */
export async function inspectStream(source, options = {}) {
  const container = containerFor('inspectStream', options);
  if (laneOpen(options)) return readingFromLane(await js.inspectStream(source, { ...options, container }));
  return withEngine(async (engine, identity) => readingFromReport(await engine.verifyChunks(source, { container }), identity));
}

/**
 * Read and check a file by path, streamed in 1 MiB chunks: no size limit,
 * gzip/BGZF included, memory the size of the header block.
 *
 * @param {string} path
 * @param {Parameters<typeof inspectBytes>[1]} [options] as for `inspectBytes`;
 *   `container` overrides the guess from the file name
 * @returns {Promise<Reading>}
 */
export async function inspectFile(path, options = {}) {
  const merged = { ...options, name: path };
  const container = containerFor('inspectFile', merged);
  if (laneOpen(merged)) return readingFromLane(await js.inspectFileAsync(path, { ...merged, container }));
  const stream = await openInput(path);
  try {
    return await inspectStream(stream, { container });
  } finally {
    stream.destroy();
  }
}

/**
 * Validate a metadata document (no sequence, no checksum) against the contract
 * it cites, as the engine selects it.
 *
 * @param {string|Uint8Array|Record<string, unknown>} metadata JSON or YAML text,
 *   or a plain object (serialised as JSON)
 * @param {{format?: 'json'|'yaml'}} [options] default `json`
 * @returns {Promise<Reading>}
 */
export async function validateMetadata(metadata, options = {}) {
  const format = options.format ?? 'json';
  if (format !== 'json' && format !== 'yaml') throw new HeaderError(`validateMetadata: format must be 'json' or 'yaml', got ${JSON.stringify(format)}`);
  const text = typeof metadata === 'string' || metadata instanceof Uint8Array ? metadata : JSON.stringify(metadata);
  return withEngine((engine, identity) => readingFromReport(engine.validate(text, { container: `metadata-${format}` }), identity));
}

/**
 * Remove the header block from a FAIR-bioHeaders file, as the engine's strip
 * defines it: every header line of the leading block goes, with its terminator;
 * everything else stays byte for byte. Strip names no contract and does not
 * verify the checksum (OD-5: a block whose checksum line breaks R2, R5 or R6 is
 * still stripped; a GFF3 file without a valid G1 version line is refused).
 *
 * @param {Uint8Array} data the file's exact bytes, plain or gzip/BGZF (the output is plain)
 * @param {{container?: 'fasta'|'gfa'|'gff3', name?: string}} [options]
 * @returns {Promise<Uint8Array>}
 * @throws {StripRejected} when the engine refuses the header block
 */
export async function stripBytes(data, options = {}) {
  const container = containerFor('stripBytes', options);
  return withEngine((engine) => {
    const result = engine.strip(data, { container });
    if (result.status !== 'stripped') throw new StripRejected(result.diagnostic);
    return result.payload;
  });
}

/**
 * Strip a file by path and return the stripped bytes (read in chunks; the result
 * is one buffer). `stripFileTo` writes it as a stream instead.
 *
 * @param {string} path
 * @param {{container?: 'fasta'|'gfa'|'gff3'}} [options]
 * @returns {Promise<Uint8Array>}
 */
export async function stripFile(path, options = {}) {
  const container = containerFor('stripFile', { ...options, name: path });
  /** @type {Uint8Array[]} */
  const pieces = [];
  const stream = await openInput(path);
  try {
    await withEngine((engine) => engine.stripChunks(stream, (piece) => void pieces.push(piece), { container }));
  } catch (error) {
    if (error instanceof FhStripRejected) throw new StripRejected(error.diagnostic, error.written_bytes);
    throw error;
  } finally {
    stream.destroy();
  }
  return pieces.length === 1 ? pieces[0] : Buffer.concat(pieces);
}

/**
 * Strip a file to another file, as a stream: no size limit, gzip/BGZF input
 * included (the output is uncompressed), memory bounded by the engine's pieces.
 *
 * The output appears only when the whole input was stripped: the engine may
 * release payload before it finds a late header line or a corrupt gzip member,
 * so the bytes go to a temporary file beside `output`, renamed into place on
 * success and removed on any failure.
 *
 * @param {string} input
 * @param {string} output
 * @param {{container?: 'fasta'|'gfa'|'gff3'}} [options] overrides the guess from `input`
 * @returns {Promise<{bytesWritten: number}>}
 */
export async function stripFileTo(input, output, options = {}) {
  const container = containerFor('stripFileTo', { ...options, name: input });
  // The input is opened before the temporary file exists, so an unreadable input
  // leaves nothing behind; the random part keeps two calls apart within one
  // millisecond.
  const stream = await openInput(input);
  const temporary = `${output}.${process.pid}.${randomUUID()}.partial`;
  let handle;
  try {
    handle = await openFile(temporary, 'wx');
  } catch (error) {
    stream.destroy();
    throw error;
  }
  let bytesWritten = 0;
  try {
    await withEngine((engine) =>
      engine.stripChunks(
        stream,
        async (piece) => {
          bytesWritten += await writeAll(handle, piece);
        },
        { container },
      ),
    );
    await handle.close();
    await rename(temporary, output);
    return { bytesWritten };
  } catch (error) {
    await handle.close().catch(() => {});
    await rm(temporary, { force: true });
    if (error instanceof FhStripRejected) throw new StripRejected(error.diagnostic, error.written_bytes);
    throw error;
  } finally {
    stream.destroy();
  }
}

/**
 * Write every byte of `bytes`; `FileHandle.write` may write fewer.
 *
 * @param {import('node:fs/promises').FileHandle} handle
 * @param {Uint8Array} bytes
 * @returns {Promise<number>}
 */
async function writeAll(handle, bytes) {
  let offset = 0;
  while (offset < bytes.length) {
    const { bytesWritten } = await handle.write(bytes, offset, bytes.length - offset, null);
    if (!(bytesWritten > 0)) throw new Error(`writing the stripped output made no progress after ${offset} of ${bytes.length} bytes`);
    offset += bytesWritten;
  }
  return offset;
}
