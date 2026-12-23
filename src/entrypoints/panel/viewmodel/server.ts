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
  CompanionNote,
  CompanionOrigin,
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

/**
 * Every execution number of a row that ran more than once (M6.5 R3) — the
 * `#` column shows only the first, so a list sorted by it seems to skip the
 * later runs of rows above. Null for a single run: First seen already says it.
 * A companion that predates `runs` sends none; the later runs are then said to
 * be unnumbered, never guessed (with two repeated rows a gap cannot be
 * assigned to either). A list the size fit dropped whole keeps its
 * `runs_truncated` mark, and says so.
 */
export function runPositions(row: CompanionQueryRow): string | null {
  if (row.count <= 1) return null;
  if (row.runs === undefined || row.runs.length === 0) {
    const later = row.count - 1;
    if (row.runs_truncated === true) {
      return `#${row.first_seq} first · the later ${later === 1 ? 'one was' : `${later} were`} not listed, to fit the payload under its size cap`;
    }
    return `#${row.first_seq} first · the companion did not number the later ${later === 1 ? 'one' : later}`;
  }
  const listed = row.runs.map((seq) => `#${seq}`).join(', ');
  return row.runs_truncated === true || row.runs.length < row.count
    ? `${listed} · first ${row.runs.length} of ${row.count} listed`
    : listed;
}

// ---------------------------------------------------------------------------
// The master list

/**
 * What a payload's row was, in the words the Server and Requests tabs share:
 * the document's first payload is the `page load`; a boot payload after a
 * `wire:navigate` visit in the same agent session is a `navigation` (the visit
 * fetched a full page, so the companion attached a document payload); a
 * Livewire request's payload is an `update`.
 */
export type PayloadKind = 'page load' | 'navigation' | 'update';

export interface ServerListRow {
  key: string;
  event: CompanionDataEvent;
  kind: PayloadKind;
  /** A navigation's path and query string, when the agent said where the
   * visit landed. */
  path?: string;
  /** The page load, or the components the update touched. */
  title: string;
  /** An update's title in its parts, for a row that cuts the name and keeps
   * the count: the first component it touched and how many more. */
  component?: { name: string; more: number };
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
  // The agent emits `page:navigated` before the visit's boot payload, so the
  // path of the visit a boot payload belongs to is the last one said.
  let navigated = false;
  let path: string | undefined;
  for (const event of events) {
    if (event.type === 'page:navigated') {
      navigated = true;
      path = event.path;
    }
    if (event.type !== 'pro:data') continue;
    const key = `${event.payloadId}:${event.ts}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const kind: PayloadKind = event.phase !== 'boot' ? 'update' : navigated ? 'navigation' : 'page load';
    rows.push({
      key,
      event,
      kind,
      ...(kind === 'navigation' && path !== undefined ? { path } : {}),
      title: payloadTitle(event.data),
      ...(kind === 'update' && touched(event.data).length > 0
        ? { component: { name: touched(event.data)[0]!, more: touched(event.data).length - 1 } }
        : {}),
      queryCount: event.data.request?.queries?.count ?? null,
      durationMs: event.data.request?.duration_ms ?? null,
      warn: hasNPlusOne(event.data),
    });
  }
  return rows.reverse();
}

/** The names an update's title is made of: its top-level components, or all
 * of them when none is top-level. */
function touched(data: CompanionPayload): string[] {
  const components = data.components ?? [];
  const top = components.filter((c) => c.parent === undefined);
  return (top.length > 0 ? top : components).map((c) => c.name ?? 'component');
}

function payloadTitle(data: CompanionPayload): string {
  if (data.phase === 'boot') return plural((data.components ?? []).length, 'component');
  const named = touched(data);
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

/** A phase's own queries: the rows first run in it, with the time of all their runs. */
export interface PhaseQueries {
  rows: number;
  runs: number;
  ms: number;
}

/**
 * Query time by the phase each row first ran in. The payload carries one phase
 * per row (its first execution) and the time of all its runs, so a row whose
 * later runs fall in another phase counts in full under its first — the table
 * says so. Rows without a phase are not placed.
 */
export function queriesByPhase(
  rows: readonly CompanionQueryRow[] | undefined,
): Partial<Record<PhaseKey, PhaseQueries>> {
  const out: Partial<Record<PhaseKey, PhaseQueries>> = {};
  for (const row of rows ?? []) {
    if (row.phase === undefined) continue;
    const entry = (out[row.phase] ??= { rows: 0, runs: 0, ms: 0 });
    entry.rows += 1;
    entry.runs += row.count;
    entry.ms += row.time_ms;
  }
  return out;
}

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

// ---------------------------------------------------------------------------
// Queries: groups, sorting, the cross-component block

export type QuerySortKey = 'time' | 'count' | 'order';

export interface QueryRowItem {
  key: string;
  row: CompanionQueryRow;
  label: RowLabel | null;
}

export interface QueryGroupItem {
  key: string;
  /** Component name, or null for the request-level rows. */
  name: string | null;
  componentId: string | null;
  rows: QueryRowItem[];
  /** The component's lists were cut to a cap (queries, validation or effects). */
  truncated: boolean;
}

const sorters: Record<QuerySortKey, (a: CompanionQueryRow, b: CompanionQueryRow) => number> = {
  time: (a, b) => b.time_ms - a.time_ms || a.first_seq - b.first_seq,
  count: (a, b) => b.count - a.count || a.first_seq - b.first_seq,
  order: (a, b) => a.first_seq - b.first_seq,
};

/** The row's stable key: its place in the payload, never its sort position. */
export const queryRowKey = (group: string, index: number): string => `${group}:${index}`;

const buildRows = (rows: CompanionQueryRow[], group: string, sort: QuerySortKey): QueryRowItem[] =>
  rows
    .map((row, index) => ({ key: queryRowKey(group, index), row, label: rowLabel(row) }))
    .sort((a, b) => sorters[sort](a.row, b.row));

/**
 * Component groups in payload order. Sorting reorders rows INSIDE each group;
 * it never moves a row between groups.
 */
export function queryGroupItems(data: CompanionPayload, sort: QuerySortKey): QueryGroupItem[] {
  return (data.components ?? []).map((component, index) => ({
    key: `c${index}`,
    name: component.name ?? 'component',
    componentId: component.id,
    rows: buildRows(component.queries ?? [], `c${index}`, sort),
    truncated: component.truncated === true,
  }));
}

/**
 * The request-level rows: queries that ran while no component was running
 * or being restored — the companion's attribution rule. Their own section,
 * beside the cross-component one; null when there are none.
 */
export function outsideQueryItems(data: CompanionPayload, sort: QuerySortKey): QueryGroupItem | null {
  const rows = data.queries ?? [];
  if (rows.length === 0) return null;
  return {
    key: 'request',
    name: null,
    componentId: null,
    rows: buildRows(rows, 'request', sort),
    truncated: data.request?.truncated === true,
  };
}

/**
 * One component's query rows, slowest first, keyed as the Queries tab keys
 * them — so a line here can select its row there.
 */
export function componentQueryItems(data: CompanionPayload, componentId: string): QueryRowItem[] {
  const components = data.components ?? [];
  const index = components.findIndex((c) => c.id === componentId);
  const component = components[index];
  return component === undefined ? [] : buildRows(component.queries ?? [], `c${index}`, 'time');
}

// ---------------------------------------------------------------------------
// The selected query (the Queries tab's Details and focused Performance)

/** A row's key is `c{i}:{r}` or `request:{r}`; a cross-component entry's is `x{i}`. */
export const acrossKey = (index: number): string => `x${index}`;

export type QuerySelection =
  | { kind: 'row'; key: string; row: CompanionQueryRow; label: RowLabel | null; group: QueryGroupItem }
  | { kind: 'across'; key: string; entry: CompanionAcrossEntry; index: number };

/** Resolves a selection key against this payload; null when it is not here
 * (another payload's key, or nothing selected). */
export function resolveQuerySelection(data: CompanionPayload, key: string | null): QuerySelection | null {
  if (key === null) return null;
  const across = /^x(\d+)$/.exec(key);
  if (across) {
    const index = Number(across[1]);
    const entry = data.request?.queries?.across?.[index];
    return entry ? { kind: 'across', key, entry, index } : null;
  }
  const groups = queryGroupItems(data, 'order');
  const outside = outsideQueryItems(data, 'order');
  for (const group of outside ? [...groups, outside] : groups) {
    const item = group.rows.find((candidate) => candidate.key === key);
    if (item) return { kind: 'row', key, row: item.row, label: item.label, group };
  }
  return null;
}

/** The components whose lifecycle the selected query ran inside: the row's
 * own component, or every component a cross-component entry matched. An
 * outside row has none. */
export function selectionComponentIds(data: CompanionPayload, selection: QuerySelection): string[] {
  if (selection.kind === 'row') return selection.group.componentId ? [selection.group.componentId] : [];
  return [...new Set(acrossMatches(data, selection.entry).map((match) => match.componentId))];
}

export interface AcrossMatch {
  groupKey: string;
  rowKey: string;
  componentId: string;
  name: string;
  parentName: string | null;
  row: CompanionQueryRow;
}

/** Same shape, by the collector's own key: `sql`, or for a statement it
 * withheld, the table and the reason. */
const sameShape = (entry: CompanionAcrossEntry, row: CompanionQueryRow): boolean =>
  entry.sql !== undefined
    ? row.sql === entry.sql
    : row.sql === undefined && row.withheld !== undefined && row.table === entry.table && row.withheld === entry.withheld;

/** The component rows an across entry ran in, found among the rows the panel
 * already has — matched, never recounted. */
export function acrossMatches(data: CompanionPayload, entry: CompanionAcrossEntry): AcrossMatch[] {
  const components = data.components ?? [];
  const names = new Map(components.map((c) => [c.id, c.name ?? 'component']));
  const out: AcrossMatch[] = [];
  components.forEach((component, index) => {
    (component.queries ?? []).forEach((row, r) => {
      if (!sameShape(entry, row)) return;
      out.push({
        groupKey: `c${index}`,
        rowKey: queryRowKey(`c${index}`, r),
        componentId: component.id,
        name: component.name ?? 'component',
        parentName: component.parent !== undefined ? (names.get(component.parent) ?? null) : null,
        row,
      });
    });
  });
  return out;
}

/** Why the companion withheld a cross-component statement, in its words. */
export function acrossWithheldText(entry: CompanionAcrossEntry): string | null {
  if (entry.withheld === undefined || entry.table === undefined) return null;
  if (entry.withheld === 'credentials') {
    return `withheld by the companion — framework credential table ${entry.table}`;
  }
  if (entry.withheld === 'app_rule') return `withheld by application rule — table ${entry.table}`;
  return `withheld — table ${entry.table}`;
}

/** `…/ShipLog.php:29` is drawn by CSS; this is the full text it cuts. */
export function originText(origin: CompanionOrigin | undefined): string | null {
  if (origin === undefined) return null;
  return origin.line === undefined ? origin.file : `${origin.file}:${origin.line}`;
}

/** Local and development emit as designed; anything else gets the banner. */
const LOCAL_ENVS = new Set(['local', 'development']);
export const isNonLocalEnv = (env: string | undefined): env is string =>
  env !== undefined && !LOCAL_ENVS.has(env.trim().toLowerCase());

// ---------------------------------------------------------------------------
// Notes: each section quotes the notes that apply to it, in the companion's
// own words. Diagnostics lists every one.

const QUERY_NOTE_CODES = new Set([
  'queries_capped',
  'across_capped',
  'variants_capped',
  'shapes_capped',
  'origins_capped',
  'values_clipped',
  'withheld_table_invalid',
  // The panel's own: a payload over its size ceiling was not read at all.
  'payload_oversized',
]);
const PERFORMANCE_NOTE_CODES = new Set(['components_capped', 'peak_unavailable']);

const disabledAbout = (note: CompanionNote, words: RegExp): boolean =>
  note.code === 'collector_disabled' && words.test(note.reason);

export function queryNotes(data: CompanionPayload): CompanionNote[] {
  return (data.notes ?? []).filter((note) => QUERY_NOTE_CODES.has(note.code));
}

/** The queries collector disabled itself: the section says so, quoting it. */
export function queriesUnavailable(data: CompanionPayload): CompanionNote | null {
  return (data.notes ?? []).find((note) => disabledAbout(note, /quer/i)) ?? null;
}

export function performanceNotes(data: CompanionPayload): CompanionNote[] {
  return (data.notes ?? []).filter(
    (note) => PERFORMANCE_NOTE_CODES.has(note.code) || disabledAbout(note, /lifecycle|timing|mount/i),
  );
}

export function effectNotes(data: CompanionPayload): CompanionNote[] {
  return (data.notes ?? []).filter(
    (note) => note.code === 'effects_capped' || disabledAbout(note, /effect/i),
  );
}
