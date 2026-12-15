/**
 * FAIR-bioHeaders in JavaScript: read, check and strip FHR, FHP, FHGFF3 and FHT
 * headers in Node.js, with the shared FAIR-bioHeaders engine.
 *
 * The checks run in `@fair-bioheaders/core`, the FAIR-bioHeaders-Tools Rust
 * engine built as one WebAssembly module and pinned in `.github/engine-pin.json`
 * (spec 001). The API is asynchronous: {@link inspectBytes}, {@link inspectFile}
 * and {@link inspectStream} read a file, recompute its checksum and validate the
 * record against the contract it cites; {@link validateMetadata} validates a
 * metadata document; {@link stripBytes}, {@link stripFile} and
 * {@link stripFileTo} take the header out again. The engine is loaded once, on
 * first use or by {@link load}; there is no fallback when it cannot be.
 *
 * Supported contracts: the releases the engine bundles, Specification v0.8.0 -
 * FHR, FHP and FHGFF3 from v0.3.0 to v0.8.0 and FHT (v0.7.0, v0.8.0) - selected
 * per record by rules V1 to V6.
 *
 * The rule-V7 lane stays JavaScript: an explicit `{drafts: [...]}` option reads
 * the pinned FHT draft and the historical FHGM draft with this repository's own
 * rules (`src/js-reader.js`), loudly and opt-in only; FHGM is a draft here and
 * no support claim is made for it. Parent links (C3) are verified by
 * {@link verifyParentLinks} in JavaScript.
 *
 * This library is not the browser tooling on the FAIR bioHeaders website and not
 * `gff3-validator`'s Pyodide build; nothing here runs CPython. It validates
 * headers, not GFF3 features: feature and biology checks belong to
 * `gff3-validator`.
 *
 * @module
 */

// The engine-backed API (asynchronous).
export { ENGINE_PIN, EngineError, load } from './engine.js';
export { CONTAINERS as READ_CONTAINERS, StripRejected, containerOf, inspectBytes, inspectFile, inspectStream, stripBytes, stripFile, stripFileTo, validateMetadata } from './reader.js';
export { HeaderError } from './errors.js';
export { digest } from './checksum.js';

// The type registry: what this build knows, and what it can do with it.
export {
  CONTAINERS,
  DRAFT_TYPE_IDS,
  RELEASED_TYPES,
  SUPPORT,
  TYPES,
  TYPE_IDS,
  capability,
  capabilityRows,
  describeType,
  headerTypesByContainer,
} from './types.js';

// The rule-V7 draft lane (JavaScript). Nothing here is reachable without an
// explicit `{drafts: ...}` decision by the caller.
export {
  DRAFT_TYPES,
  citationIndex as draftCitations,
  draftEntry,
  draftProvenance,
  draftSuitePin,
  draftSupport,
  draftWarning,
  hasDraft,
  loadDraft,
} from './drafts.js';
export { VERDICTS as PARENT_LINK_VERDICTS, parentLinkWarning, verifyParentLinks } from './parent-links.js';
export { FHGM_K4_BOUNDARY, FHGM_RULES, MODELS_KEY, VERDICTS as FHGM_VERDICTS, admitsExtensionFields, checkFhgmModels, fhgmRuleCoverage } from './fhgm.js';
// The two-column feature-row index FHGM K4 resolves against. Exposed so a caller
// with the feature layer from elsewhere can build its own resolver, and used by
// gff3-validator's feature-index agreement script; it reads no feature and
// judges nothing.
export { FeatureRowIndexer, GENE_ROW_TYPES, indexGff3FeatureRows, isGeneRowType } from './features.js';
