/**
 * Metadata-only validation, shared by the Node entry and the browser entry.
 *
 * `validateMetadata` runs in the engine exactly as `src/reader.js` exposes it;
 * moving it here keeps the browser import graph free of Node-only modules while
 * both entries call the same function and the same result mapping.
 *
 * @module metadata
 */

import { withEngine } from './engine.js';
import { HeaderError } from './errors.js';
import { readingFromReport } from './report.js';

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
