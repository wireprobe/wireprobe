/**
 * The Server tab, as the panel reads it (M6.3 §1).
 *
 * The panel RENDERS, SORTS and LABELS; it never regroups or recounts. The
 * collector grouped the queries and counted them, and only it could keep
 * those numbers exact under its caps.
 *
 * The two labels are panel constants (rule 3 — the payload is data, never
 * policy): nothing in a payload moves a threshold.
 *
 * - "N+1 suspected" — a row whose `sql` begins with `select` (a first-keyword
 *   check, not parsing: a loop of writes is a different problem with a
 *   different fix) and whose `distinct` is at least 5.
 * - "Repeated query" — a variant run at least twice; summarised on its row
 *   when the row is not N+1-labelled. Where both apply, N+1 wins at the row:
 *   eager loading removes the repeats too.
 *
 * A row with no `sql` (withheld, nothing literal-free to send) is never
 * N+1-labelled: the first-keyword check has nothing to read, and absent
 * knowledge makes no claim.
 */

import type {
  CompanionAcrossEntry,
  CompanionComponent,
  CompanionDataEvent,
  CompanionLifecyclePhase,
  CompanionPayload,
  CompanionQueryRow,
  CompanionTimings,
  NormalizedEvent,
} from '../../../protocol';

export const N_PLUS_ONE_DISTINCT = 5;
export const REPEATED_COUNT = 2;

const SELECT_RE = /^\s*\(?\s*select\b/i;

export const isSelect = (sql: string | undefined): boolean => sql !== undefined && SELECT_RE.test(sql);

export const isNPlusOne = (row: Pick<CompanionQueryRow, 'sql' | 'distinct'>): boolean =>
  isSelect(row.sql) && row.distinct >= N_PLUS_ONE_DISTINCT;

/** Variants of an open row that ran more than once. */
export function repeatedVariants(row: CompanionQueryRow): { count: number }[] {
  if (row.withheld !== undefined) return [];
  return row.variants.filter((variant) => variant.count >= REPEATED_COUNT);
}

export type RowLabel =
  | { kind: 'n+1'; chip: string; why: string }
  | { kind: 'repeated'; chip: string; why: string };

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The one label a row carries, if any. */
export function rowLabel(row: CompanionQueryRow): RowLabel | null {
  if (isNPlusOne(row)) {
    return {
      kind: 'n+1',
      chip: 'N+1 suspected',
      why: `same query, ${row.distinct} different values (threshold ${N_PLUS_ONE_DISTINCT})`,
    };
  }
  const repeated = repeatedVariants(row);
  if (repeated.length === 1) {
    return { kind: 'repeated', chip: 'Repeated query', why: `identical query ran ${repeated[0]!.count}×` };
  }
  if (repeated.length > 1) {
    return {
      kind: 'repeated',
      chip: 'Repeated query',
      why: `${repeated.length} repeated — ${repeated.length} identical queries each ran more than once`,
    };
  }
  return null;
}

/** The rollup's own label: the same two rules, and always the component count. */
export function acrossLabel(entry: CompanionAcrossEntry): RowLabel | null {
  const where = plural(entry.components, 'component');
  if (isNPlusOne(entry)) {
    return {
      kind: 'n+1',
      chip: `N+1 suspected across ${where}`,
      why: `same query, ${entry.distinct} different values (threshold ${N_PLUS_ONE_DISTINCT})`,
    };
  }
  if (entry.count > entry.distinct) {
    return {
      kind: 'repeated',
      chip: `Repeated across ${where}`,
      why: `${plural(entry.count, 'run')} of ${plural(entry.distinct, 'different value')}`,
    };
  }
  return null;
}

/** Whether a payload carries any N+1 label — the list's warning glyph. */
export function hasNPlusOne(data: CompanionPayload): boolean {
  if ((data.request?.queries?.across ?? []).some((entry) => isNPlusOne(entry))) return true;
  return allRows(data).some((row) => isNPlusOne(row));
}

export function allRows(data: CompanionPayload): CompanionQueryRow[] {
  return [...(data.components ?? []).flatMap((c) => c.queries ?? []), ...(data.queries ?? [])];
}

// ---------------------------------------------------------------------------
// The master list

export interface ServerListRow {
  key: string;
  event: CompanionDataEvent;
  /** The page load, or the components the update touched. */
  title: string;
  queryCount: number | null;
  durationMs: number | null;
  warn: boolean;
}

/**
 * Every payload this document has produced, newest first. A payload is keyed
 * by its own id (the companion's dedupe key) plus its timestamp, so a replay
 * of the same event never doubles a row.
 */
export function serverListRows(events: readonly NormalizedEvent[]): ServerListRow[] {
  const seen = new Set<string>();
  const rows: ServerListRow[] = [];
  for (const event of events) {
    if (event.type !== 'pro:data') continue;
    const key = `${event.payloadId}:${event.ts}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({
      key,
      event,
      title: payloadTitle(event.data),
      queryCount: event.data.request?.queries?.count ?? null,
      durationMs: event.data.request?.duration_ms ?? null,
      warn: hasNPlusOne(event.data),
    });
  }
  return rows.reverse();
}

function payloadTitle(data: CompanionPayload): string {
  const components = data.components ?? [];
  if (data.phase === 'boot') return plural(components.length, 'component');
  const top = components.filter((c) => c.parent === undefined);
  const named = (top.length > 0 ? top : components).map((c) => c.name ?? 'component');
  if (named.length === 0) return 'no components';
  return named.length === 1 ? named[0]! : `${named[0]} +${named.length - 1}`;
}

/**
 * Follow-then-stay (ADR-0008's rule): with nothing picked the detail shows
 * the newest payload; a pick stays until it leaves the list.
 */
export function selectedServerRow(
  rows: readonly ServerListRow[],
  picked: string | null,
): ServerListRow | null {
  if (picked !== null) {
    const row = rows.find((candidate) => candidate.key === picked);
    if (row !== undefined) return row;
  }
  return rows[0] ?? null;
}

// ---------------------------------------------------------------------------
// Performance

export type PhaseKey = 'mount' | 'hydrate' | 'update' | 'call' | 'render' | 'dehydrate';

export const PHASE_LABEL: Record<PhaseKey, string> = {
  mount: 'Mount',
  hydrate: 'Hydrate',
  update: 'Updates',
  call: 'Actions',
  render: 'Render',
  dehydrate: 'Dehydrate',
};

/** The lifecycle phase a query first ran in, in the panel's own words. */
export const lifecyclePhaseLabel = (phase: CompanionLifecyclePhase): string =>
  PHASE_LABEL[phase].toLowerCase();

const PHASE_ORDER: PhaseKey[] = ['mount', 'hydrate', 'update', 'call', 'render', 'dehydrate'];

export interface PhaseSegment {
  phase: PhaseKey;
  ms: number;
  /** Share of the bar column, 0–1, against the payload's largest total. */
  share: number;
  /** View's share of THIS segment (Render only). */
  viewShare?: number;
}

/**
 * The bar, in phase order. A phase the payload omits is not drawn; View is a
 * span inside Render and never a segment of its own.
 */
export function phaseSegments(timings: CompanionTimings | undefined, scaleMs: number): PhaseSegment[] {
  if (timings === undefined || scaleMs <= 0) return [];
  const out: PhaseSegment[] = [];
  for (const phase of PHASE_ORDER) {
    const ms = timings[`${phase}_ms` as const];
    if (ms === undefined) continue;
    const segment: PhaseSegment = { phase, ms, share: ms / scaleMs };
    if (phase === 'render' && timings.view_ms !== undefined && ms > 0) {
      segment.viewShare = Math.min(1, timings.view_ms / ms);
    }
    out.push(segment);
  }
  return out;
}

export interface PerformanceRow {
  key: string;
  component: CompanionComponent;
  depth: number;
  /** Direct children in this payload. */
  children: number;
  /** The total contains children's time: it is labelled so, never summed. */
  includesChildren: boolean;
  totalMs: number | null;
  netBytes: number | null;
  segments: PhaseSegment[];
}

export type PerformanceSort = 'total' | 'order';

/**
 * Rows as a tree: each parent followed by its children, siblings ordered by
 * total (largest first) or by payload order. A component whose parent is not
 * in the payload is a root.
 */
export function performanceRows(
  data: CompanionPayload,
  sort: PerformanceSort,
  collapsed: ReadonlySet<string> = new Set(),
): PerformanceRow[] {
  const components = data.components ?? [];
  const ids = new Set(components.map((c) => c.id));
  const kids = new Map<string | null, CompanionComponent[]>();
  for (const component of components) {
    const parent = component.parent !== undefined && ids.has(component.parent) ? component.parent : null;
    const list = kids.get(parent) ?? [];
    list.push(component);
    kids.set(parent, list);
  }
  const scale = Math.max(0, ...components.map((c) => c.timings?.total_ms ?? 0));
  const order = new Map(components.map((c, index) => [c.id, index]));
  const sorted = (list: CompanionComponent[]): CompanionComponent[] =>
    sort === 'order'
      ? list
      : [...list].sort(
          (a, b) =>
            (b.timings?.total_ms ?? -1) - (a.timings?.total_ms ?? -1) ||
            order.get(a.id)! - order.get(b.id)!,
        );
  const out: PerformanceRow[] = [];
  const visit = (component: CompanionComponent, depth: number, trail: Set<string>): void => {
    const children = kids.get(component.id) ?? [];
    out.push({
      key: component.id,
      component,
      depth,
      children: children.length,
      includesChildren: children.length > 0,
      totalMs: component.timings?.total_ms ?? null,
      netBytes: component.memory?.net_bytes ?? null,
      segments: phaseSegments(component.timings, scale),
    });
    if (collapsed.has(component.id) || trail.has(component.id)) return;
    const next = new Set(trail).add(component.id);
    for (const child of sorted(children)) visit(child, depth + 1, next);
  };
  for (const root of sorted(kids.get(null) ?? [])) visit(root, 0, new Set());
  return out;
}

/** `+94.0 KB`, `−1.2 MB`, `0 B` — signed, because it is a change, not a size. */
export function signedBytes(value: number): string {
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  const abs = Math.abs(value);
  if (abs < 1024) return `${sign}${abs} B`;
  const kb = abs / 1024;
  if (kb < 1024) return `${sign}${kb.toFixed(1)} KB`;
  return `${sign}${(kb / 1024).toFixed(1)} MB`;
}

/** Milliseconds as the Server tab prints them: two decimals, no unit in a
 * column whose header names it. */
export const ms2 = (value: number): string => value.toFixed(2);
