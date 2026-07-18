/**
 * Canonical property-path notation (M2 §2) — ONE notation shared by the
 * serializer, type-badge metadata, and the future M3 inspector.
 *
 * Dot-separated segments; `\` and `.` inside a key are escaped (`\\`, `\.`)
 * so distinct source paths can never collapse to the same string:
 * `{"a.b": 1}` → `a\.b` while `{a: {b: 1}}` → `a.b`.
 */

export function escapePathSegment(segment: string): string {
  return segment.replace(/\\/g, '\\\\').replace(/\./g, '\\.');
}

/** Append a key or array index to a parent path ('' = root). */
export function joinPath(parent: string, segment: string | number): string {
  const escaped = typeof segment === 'number' ? String(segment) : escapePathSegment(segment);
  return parent === '' ? escaped : `${parent}.${escaped}`;
}

/** Inverse of joinPath: unescaped segments in order. */
export function splitPath(path: string): string[] {
  if (path === '') return [];
  const segments: string[] = [];
  let current = '';
  for (let i = 0; i < path.length; i += 1) {
    const ch = path[i]!;
    if (ch === '\\' && i + 1 < path.length) {
      current += path[i + 1]!;
      i += 1;
    } else if (ch === '.') {
      segments.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  segments.push(current);
  return segments;
}

/**
 * Convert the canonical escaped notation to Livewire's dot notation.
 * Livewire has no escape syntax for a literal dot inside a property segment,
 * so those paths (and empty segments) must fail locally rather than writing a
 * different property. A round-trip check also rejects non-canonical escapes.
 */
export function canonicalPathToLivewireDot(path: string): string | null {
  if (path.length === 0) return null;
  const segments = splitPath(path);
  if (segments.some((segment) => segment.length === 0 || segment.includes('.'))) return null;
  const canonical = segments.map(escapePathSegment).join('.');
  if (canonical !== path) return null;
  return segments.join('.');
}
