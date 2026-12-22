// SPDX-License-Identifier: MPL-2.0
// T029 candidate. The caller supplies the qualified engine and exact carrier
// bytes. Parsed predecessor headers cannot establish a snapshot's checksum.
import { decompress } from './js-reader.js';

export function checkFhgmBytes(engine, data, options = {}) {
  for (const key of Reflect.ownKeys(options)) {
    if (key !== 'predecessors' && key !== 'maxDecompressedBytes') {
      throw new TypeError(`Unsupported FHGM byte-check option: ${String(key)}`);
    }
  }
  const { predecessors = [] } = options;
  if (!Array.isArray(predecessors)) throw new TypeError('Expected predecessor byte arrays');
  function decode(input) {
    if (!(input instanceof Uint8Array)) throw new TypeError('Expected exact FHGM carrier bytes');
    return decompress(input, options);
  }
  const result = engine.fhgmCheckModels(decode(data), Array.from(predecessors, decode), {
    enabled: true,
    contract: 'draft',
  });
  if (result.status !== 'report') return result;
  const { rules, model, pointers } = result.report;
  if (!rules.B1) throw new Error('The installed engine lacks FHGM B1 evidence (Tools #326)');
  return {
    ...result,
    status: model === 'not-run' ? 'not-checked' : 'checked',
    valid: model === 'pass',
    rules: Object.fromEntries(Object.entries(rules).map(([id, rule]) => {
      if (id === 'K6' && rule.status === 'pass') return [id, pointers.length ? 'resolvable' : 'none'];
      return [id, rule.status === 'not-run' ? 'skipped' : rule.status];
    })),
  };
}
