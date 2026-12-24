/**
 * The engine report mapping shared by every entry point of this package.
 *
 * `src/reader.js` builds its `Reading` values here, and so does the browser
 * entry (`src/browser.js`): one mapping, one precision rule (R13), one
 * diagnostic shape, no second implementation to drift. Nothing in this module
 * imports a Node-only API.
 *
 * @module report
 */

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
export function readingFromReport(report, identity) {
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
