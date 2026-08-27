/**
 * The anchor set: each major's first and last published release.
 *
 * Shared so the CI job that WARMS the bundle cache and the spec that READS it
 * cannot disagree — a job fetching one set while the spec expects another is a
 * silent skip, and a silent skip is the failure mode this milestone exists to
 * remove.
 *
 * Both demo pins currently fall inside it, which is deliberate: the tier that
 * sweeps everything still covers what the heavyweight e2e lanes test, so a
 * disagreement between the two is visible rather than theoretical.
 */

import { bySemver, majorOf } from './rules.mjs';

export function anchorVersions(versions) {
  const anchors = new Set();
  const sorted = [...versions].sort(bySemver);
  for (const major of [3, 4]) {
    const scoped = sorted.filter((version) => majorOf(version) === major);
    if (scoped.length === 0) continue;
    anchors.add(scoped[0]);
    anchors.add(scoped.at(-1));
  }
  return [...anchors].sort(bySemver);
}
