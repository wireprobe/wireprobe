/**
 * Component tree flattening (M2 §5): nesting comes from parentId, sibling
 * order from each snapshot's document-order index — incremental upserts
 * land in DOM order between full syncs (array position alone would leave a
 * later-initialized sibling appended at the end). Ties fall back to array
 * position. Defensive against transiently dangling parents (an init
 * observed before its parent's) — those render at root instead of
 * vanishing, and self-heal when the parent's snapshot arrives.
 */

import type { ComponentSnapshot } from '../../../protocol';

export interface TreeRow {
  component: ComponentSnapshot;
  depth: number;
}

export function flattenTree(components: readonly ComponentSnapshot[]): TreeRow[] {
  const ids = new Set(components.map((c) => c.id));
  const childrenOf = new Map<string | null, ComponentSnapshot[]>();
  for (const component of components) {
    const key =
      component.parentId !== null && ids.has(component.parentId) ? component.parentId : null;
    const siblings = childrenOf.get(key) ?? [];
    siblings.push(component);
    childrenOf.set(key, siblings);
  }
  for (const siblings of childrenOf.values()) {
    siblings.sort((a, b) => a.order - b.order); // stable: ties keep array position
  }

  const rows: TreeRow[] = [];
  const visited = new Set<string>();
  const visit = (parent: string | null, depth: number): void => {
    for (const component of childrenOf.get(parent) ?? []) {
      if (visited.has(component.id)) continue; // malformed parent cycle guard
      visited.add(component.id);
      rows.push({ component, depth });
      visit(component.id, depth + 1);
    }
  };
  visit(null, 0);

  // Anything unreachable through a malformed cycle still renders at root.
  for (const component of components) {
    if (!visited.has(component.id)) rows.push({ component, depth: 0 });
  }
  return rows;
}

/**
 * Live name filter (M5 §2). A row survives when it matches, or when one of
 * its descendants does — an ancestor is context, not a result, so the tree
 * never collapses into a flat list of orphans. Depth is preserved exactly, so
 * a filtered tree still reads as a tree.
 */
export function filterTree(rows: readonly TreeRow[], query: string): TreeRow[] {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return [...rows];

  const matches = (row: TreeRow): boolean =>
    row.component.name.toLowerCase().includes(needle) ||
    row.component.id.toLowerCase().includes(needle);

  const keep = new Array<boolean>(rows.length).fill(false);
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index]!;
    if (matches(row)) keep[index] = true;
    if (!keep[index]) continue;
    // Walk back to the nearest shallower row at each level — those ancestors
    // are kept as context.
    let depth = row.depth;
    for (let back = index - 1; back >= 0 && depth > 0; back -= 1) {
      if (rows[back]!.depth < depth) {
        keep[back] = true;
        depth = rows[back]!.depth;
      }
    }
  }
  return rows.filter((_, index) => keep[index]);
}

/**
 * Hide the descendants of collapsed components. Collapse state is
 * panel-local and keyed by component id; an id that has left the registry
 * simply stops mattering.
 */
export function collapseTree(
  rows: readonly TreeRow[],
  isCollapsed: (componentId: string) => boolean,
): TreeRow[] {
  const out: TreeRow[] = [];
  let hiddenBelow: number | null = null;
  for (const row of rows) {
    if (hiddenBelow !== null) {
      if (row.depth > hiddenBelow) continue;
      hiddenBelow = null;
    }
    out.push(row);
    if (isCollapsed(row.component.id)) hiddenBelow = row.depth;
  }
  return out;
}

/** True when the next row is a child of this one — i.e. it gets a caret. */
export function hasChildren(rows: readonly TreeRow[], index: number): boolean {
  const row = rows[index];
  const next = rows[index + 1];
  return row !== undefined && next !== undefined && next.depth > row.depth;
}
