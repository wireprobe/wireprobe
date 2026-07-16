/**
 * Component tree flattening (M2 §5): mirrored registry array order is the
 * agent's document order; nesting comes from parentId. Defensive against
 * transiently dangling parents (an init observed before its parent's) —
 * those render at root instead of vanishing, and self-heal when the
 * parent's snapshot arrives.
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
