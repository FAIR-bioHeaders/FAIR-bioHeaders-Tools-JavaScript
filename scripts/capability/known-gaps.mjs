/**
 * Known gaps of the published Python toolkit, as the vendored suite lists them.
 *
 * `conformance/toolkit-pin.json` (vendored byte-exact from the Specification)
 * names the toolkit release its conformance job installs and, in `knownGaps`, the
 * vectors that release is known to get wrong, each with a reason; the
 * Specification's `check_conformance.py --known-gaps` accepts the wrong outcome
 * for exactly those vectors and fails if the toolkit gets one right. The toolkit
 * crosscheck (`toolkit-crosscheck.mjs`) applies the same list the same way, so a
 * re-vendored suite brings its own gap list and nothing is hard-coded here.
 *
 * Native JavaScript; pure functions, no Python.
 */

/**
 * The gaps that apply to the installed toolkit, and what is wrong with the list.
 *
 * @param {{package?: string, version?: string, knownGaps?: Record<string, string>}|null} pin
 * @param {string|null} installedVersion
 * @param {Set<string>} vectorIds the ids of the suite's manifest
 * @returns {{gaps: Record<string, string>, problems: string[]}}
 */
export function knownGapsFromPin(pin, installedVersion, vectorIds) {
  const listed = pin?.knownGaps ?? {};
  if (pin === null || Object.keys(listed).length === 0) return { gaps: {}, problems: [] };
  if (installedVersion !== pin.version) {
    return { gaps: {}, problems: [`toolkit-pin.json: its knownGaps are for ${pin.package} ${pin.version}, the installed toolkit is ${installedVersion ?? 'of unknown version'}; no gap applied`] };
  }
  const problems = Object.keys(listed)
    .filter((id) => !vectorIds.has(id))
    .map((id) => `toolkit-pin.json: known gap ${id} names no vector of the manifest`);
  return { gaps: listed, problems };
}

/**
 * Judge one listed vector: the toolkit must get the manifest verdict wrong and
 * this library must get it right.
 *
 * @param {{id: string, expected: string}} vector
 * @param {boolean} toolkitValid
 * @param {boolean} libraryValid
 * @returns {{observed: true} | {observed: false, problem: string}}
 */
export function judgeKnownGap(vector, toolkitValid, libraryValid) {
  const manifestValid = vector.expected === 'valid';
  if (toolkitValid === manifestValid) {
    return { observed: false, problem: `${vector.id}: listed as a known gap of the pinned toolkit, but the toolkit now gets it right (valid=${toolkitValid}); the gap list is stale` };
  }
  if (libraryValid !== manifestValid) {
    return { observed: false, problem: `${vector.id}: known toolkit gap, but this library is wrong too: valid=${libraryValid}, manifest ${vector.expected}` };
  }
  return { observed: true };
}

/**
 * Account for every listed gap after a crosscheck run. A gap that was compared
 * has already been judged (`reached`). Any other gap must be one this crosscheck
 * cannot compare, and the reason is stated: its format is not compared, or the
 * vector is compressed (the crosscheck feeds the toolkit plain files only).
 * A gap that is none of these was skipped for no stated reason, and is a
 * failure: otherwise a pin bump that fixes it would go unnoticed.
 *
 * @param {Record<string, string>} gaps
 * @param {Array<{id: string, format: string, compressed?: boolean}>} vectors the suite's manifest
 * @param {Set<string>} reached ids the crosscheck compared (observed or refused)
 * @param {Set<string>} comparedFormats
 * @returns {{notApplicable: Array<{id: string, reason: string}>, problems: string[]}}
 */
export function accountForGaps(gaps, vectors, reached, comparedFormats) {
  const byId = new Map(vectors.map((vector) => [vector.id, vector]));
  const notApplicable = [];
  const problems = [];
  for (const id of Object.keys(gaps)) {
    if (reached.has(id)) continue;
    const vector = byId.get(id);
    if (vector === undefined) continue; // knownGapsFromPin already refused an id with no vector
    if (!comparedFormats.has(vector.format)) notApplicable.push({ id, reason: `format ${vector.format} is not compared by this crosscheck (it runs only the toolkit's fhr-fasta, fhr-gfa and fhr-gff3 validators)` });
    else if (vector.compressed) notApplicable.push({ id, reason: 'compressed vectors are not compared by this crosscheck' });
    else problems.push(`${id}: listed as a known gap of the pinned toolkit, but the crosscheck never compared it`);
  }
  return { notApplicable, problems };
}
