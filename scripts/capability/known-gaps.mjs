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
