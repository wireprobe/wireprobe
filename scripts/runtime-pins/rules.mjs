/**
 * The three comparison rules (M5.4 §2) — pure, so the build-time verifier and
 * the unit tests exercise the same code rather than two descriptions of it.
 *
 * Our sets are supersets of the OLDEST releases (15 Alpine magics against
 * 3.0.0's 13), so an equality check would fail on day one and teach everyone
 * to ignore it. The directions are not symmetric:
 *
 *   1. A name in ANY release that is not in our set  -> FAILURE.
 *      The silent-leak direction: an unknown magic leaks into captured scope
 *      data, an unknown `$wire` alias sends a `cmd:call` down the fallback and
 *      fires a real commit, an unknown lifecycle event never appears at all.
 *
 *   2. A name of ours absent from OLDER releases      -> NOTE.
 *      `$js` did not exist before 3.6.0. Filtering it on 3.0.0 costs nothing:
 *      `$`-prefixed names are Alpine's namespace, not an application's. It is
 *      reported because ADR-0009 §5 wants version-scoped features visible.
 *
 *   3. A name of ours absent from the NEWEST release  -> FAILURE.
 *      A removal. Distinct from rule 2, and the reason rule 2 is safe to allow.
 */

export const majorOf = (version) => Number(version.split('.')[0]);

export const bySemver = (a, b) => {
  const [x, y] = [a.split('.').map(Number), b.split('.').map(Number)];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};

/**
 * @param label     what the set is called in a failure message
 * @param ours      the constant from `src/`, as a Set
 * @param releases  corpus `releases` map, version -> facts
 * @param factOf    reads this set out of one release's facts
 * @param majors    which majors to compare against; the `$wire` denylists are
 *                  per-major by design, since `dirty` is a legitimate component
 *                  method on Livewire 3 and a reserved alias on Livewire 4
 * @param extras    names of ours the runtime never published as such, each
 *                  mapped to the reason — rule 3 skips them. An extra with no
 *                  reason cannot be told apart from a set that went stale.
 */
export function checkClosedSet({ label, ours, releases, factOf, majors = [3, 4], extras = {} }) {
  const failures = [];
  const notes = [];
  const versions = Object.keys(releases).sort(bySemver);
  const scopedTo = (major) => versions.filter((version) => majorOf(version) === major);

  // Rule 1 — anything the runtime has that we do not know about.
  const firstSeen = new Map();
  for (const version of versions) {
    if (!majors.includes(majorOf(version))) continue;
    for (const name of factOf(releases[version])) {
      if (!ours.has(name) && !firstSeen.has(name)) firstSeen.set(name, version);
    }
  }
  for (const [name, version] of firstSeen) {
    failures.push(`${label}: the runtime has '${name}' (since ${version}) and we do not — add it`);
  }

  for (const major of majors) {
    const scoped = scopedTo(major);
    if (scoped.length === 0) continue;
    const newest = scoped.at(-1);
    const current = new Set(factOf(releases[newest]));

    for (const name of ours) {
      if (name in extras) continue;

      // Rule 3 — ours, gone from the newest release.
      if (!current.has(name)) {
        failures.push(`${label}: we carry '${name}' and ${newest} does not — removed upstream`);
        continue;
      }

      // Rule 2 — ours, absent from the older releases of this major.
      const since = scoped.find((version) => factOf(releases[version]).includes(name));
      if (since && since !== scoped[0]) {
        notes.push(`${label}: '${name}' exists from ${since} (${major}.x)`);
      }
    }
  }

  return { failures, notes };
}

/**
 * Hook names, checked the other way round: ours must EXIST, or the listener is
 * registered, accepted, and never called — `Livewire.hook()` validates nothing.
 * That silence is why `morphed` was fine on 3.8.6 and dead on 3.5.10.
 */
export function checkRegisteredHooks({ names, releases, major, source }) {
  const failures = [];
  const notes = [];
  const scoped = Object.keys(releases).sort(bySemver).filter((version) => majorOf(version) === major);
  if (scoped.length === 0) return { failures, notes };
  const newest = scoped.at(-1);

  for (const name of new Set(names)) {
    if (!releases[newest].hooks.includes(name)) {
      failures.push(`hook '${name}' (${source}) does not exist in ${newest} — it would never fire`);
      continue;
    }
    const since = scoped.find((version) => releases[version].hooks.includes(name));
    if (since && since !== scoped[0]) {
      notes.push(`hook '${name}' exists from ${since} — absent on ${major}.x below that`);
    }
  }
  return { failures, notes };
}
