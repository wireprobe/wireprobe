/**
 * Companion data, as the panel reads it (M6.1 — the vertical slice).
 *
 * Everything here RENDERS what the payload says; nothing regroups, recounts
 * or labels a query. The collector did the grouping and the counting, and
 * only it can keep those numbers exact under its caps — so the panel shows
 * `count` and `distinct` as given and draws no conclusion from them. The
 * "N+1 suspected" and "repeated query" labels, the cross-component block,
 * `origin`/`phase`, and sorting are the full Server view's, not this slice's.
 *
 * The payload is data, never policy: an unknown `withheld` reason, effect
 * type or note code renders as plain text rather than disappearing.
 */

import type {
  CompanionDataEvent,
  CompanionPayload,
  CompanionQueryRow,
  CompanionQueryVariant,
  CompanionState,
  NormalizedEvent,
} from '../../../protocol';
import { COMPANION_CONTRACT_VERSIONS, COMPANION_PAYLOAD_MAX_BYTES } from '../../../protocol';

/** The newest companion payload per request id. A payload is only ever
 * attached to the request it was read out of. */
export function companionByRequest(events: readonly NormalizedEvent[]): Map<string, CompanionDataEvent> {
  const byRequest = new Map<string, CompanionDataEvent>();
  for (const event of events) {
    if (event.type === 'pro:data' && event.requestId !== undefined) {
      byRequest.set(event.requestId, event);
    }
  }
  return byRequest;
}

/** Whether the payload carried was refused whole for its size. */
export const isRefusedPayload = (data: CompanionPayload): boolean =>
  data.notes?.some((note) => note.code === 'payload_oversized') === true &&
  data.components === undefined &&
  data.queries === undefined;

export interface WithheldView {
  kind: 'credentials' | 'app_rule' | 'other';
  text: string;
}

/**
 * Why a row carries no values, in the payload's own terms. The wording says
 * WHO withheld them: a framework credential is the companion's closed list;
 * an application rule is the application's own table list. An unknown reason
 * says only "withheld" — never a guess at what a newer companion meant.
 */
export function withheldView(row: CompanionQueryRow): WithheldView | null {
  if (row.withheld === undefined) return null;
  if (row.withheld === 'credentials') {
    return row.column !== undefined
      ? {
          kind: 'credentials',
          text: `withheld by the companion — framework credential column ${row.table}.${row.column}`,
        }
      : {
          kind: 'credentials',
          text: `withheld by the companion — framework credential table ${row.table}`,
        };
  }
  if (row.withheld === 'app_rule') {
    return { kind: 'app_rule', text: `withheld by application rule — table ${row.table}` };
  }
  return { kind: 'other', text: `withheld — table ${row.table}` };
}

/**
 * Why a withheld row also carries no SQL: the companion sends a withheld
 * row's statement only when its text is provably free of literals (M6.md,
 * contract rules), so an absent `sql` on a withheld row means the text held
 * one. Null when the statement is shown or the row is not withheld.
 */
export function statementWithheldWhy(withheld: string | undefined, sql: string | undefined): string | null {
  if (withheld === undefined || sql !== undefined) return null;
  const where = withheld === 'app_rule' ? 'a table the application withholds' : 'a credential table';
  return `The statement text is withheld too: it contains a literal value, and on ${where} a literal could be the very value the table holds. Counts and times stay exact.`;
}

export interface VariantView {
  key: string;
  bindings: string;
  sample: string | null;
  count: number;
  timeMs: number;
  truncated: boolean;
}

export interface QueryRowView {
  key: string;
  /** The normalized statement, or null when the companion withheld it too. */
  sql: string | null;
  count: number;
  distinct: number;
  timeMs: number;
  maxMs: number;
  withheld: WithheldView | null;
  variants: VariantView[];
  variantsTruncated: boolean;
}

export interface QueryGroupView {
  key: string;
  /** Component name, or the request-level heading. */
  title: string;
  /** Component id, when the group is a component. */
  componentId: string | null;
  rows: QueryRowView[];
  /** The list above was cut to fit a cap. */
  truncated: boolean;
}

/** Bindings exactly as bound: strings quoted, everything else as JSON. */
export const bindingsText = (bindings: CompanionQueryVariant['bindings']): string =>
  `[${bindings.map((value) => JSON.stringify(value)).join(', ')}]`;

function rowView(row: CompanionQueryRow, key: string): QueryRowView {
  const open = row.withheld === undefined ? row : null;
  return {
    key,
    sql: row.sql ?? null,
    count: row.count,
    distinct: row.distinct,
    timeMs: row.time_ms,
    maxMs: row.max_ms,
    withheld: withheldView(row),
    variants: (open?.variants ?? []).map((variant, index) => ({
      key: `${key}:${index}`,
      bindings: bindingsText(variant.bindings),
      sample: variant.sample ?? null,
      count: variant.count,
      timeMs: variant.time_ms,
      truncated: variant.truncated === true,
    })),
    variantsTruncated: open?.variants_truncated === true,
  };
}

/** Per-component groups in the payload's order, then the request-level one. */
export function queryGroups(data: CompanionPayload): QueryGroupView[] {
  const groups: QueryGroupView[] = [];
  (data.components ?? []).forEach((component, index) => {
    const rows = component.queries ?? [];
    if (rows.length === 0) return;
    const key = `c${index}`;
    groups.push({
      key,
      title: component.name ?? 'component',
      componentId: component.id,
      rows: rows.map((row, r) => rowView(row, `${key}:${r}`)),
      truncated: component.truncated === true,
    });
  });
  if ((data.queries ?? []).length > 0) {
    groups.push({
      key: 'request',
      // "Not attributed" is a statement about placement, not a diagnosis:
      // middleware, the session, anything the collector could not place.
      title: 'not attributed to a component',
      componentId: null,
      rows: data.queries!.map((row, r) => rowView(row, `r:${r}`)),
      truncated: data.request?.truncated === true,
    });
  }
  return groups;
}

// ---------------------------------------------------------------------------
// Diagnostics

export interface DiagnosticsRow {
  label: string;
  value: string;
  note: string | null;
}

/** The extension build's accepted contract versions, for display. */
export const ACCEPTED_CONTRACTS = COMPANION_CONTRACT_VERSIONS.join(', ');

/**
 * The compatibility verdict, from `v` alone — never from a package version.
 * An unsupported version is named, with the one remedy that exists.
 */
export function contractVerdict(state: CompanionState | null): string | null {
  const unsupported = state?.unsupported ?? [];
  if (unsupported.length > 0) {
    const versions = unsupported.join(', ');
    return `payload version ${versions} is not supported by this extension — update the extension`;
  }
  return state?.observed === true ? 'accepted' : null;
}

/**
 * The Companion group's rows. The wording is "observed on this page", never
 * "installed" or "detected": the extension can only say what arrived here,
 * and a companion that is enabled but gated away from this request looks
 * exactly like none at all.
 */
export function companionDiagnostics(
  state: CompanionState | null,
  format: { time: (ts: number) => string; bytes: (value: number) => string },
): DiagnosticsRow[] {
  const observed = state?.observed === true;
  const rows: DiagnosticsRow[] = [
    {
      label: 'status',
      value: observed ? 'observed on this page' : 'not observed on this page',
      note: observed ? null : 'no companion payload has arrived in this document',
    },
  ];
  const verdict = contractVerdict(state);
  if (verdict !== null) rows.push({ label: 'contract', value: state?.v !== undefined ? `v${state.v}` : '—', note: verdict });
  if (state === null) return rows;
  if (state.lastSeenTs !== undefined) {
    rows.push({ label: 'last payload', value: format.time(state.lastSeenTs), note: null });
  }
  if (state.companion !== undefined) {
    rows.push({ label: 'package version', value: state.companion, note: 'as the companion reported it' });
  }
  if (state.app?.env !== undefined) {
    rows.push({
      label: 'environment',
      value: state.app.env,
      note: state.app.debug === undefined ? null : `app.debug ${state.app.debug ? 'on' : 'off'}`,
    });
  }
  if (state.app?.laravel !== undefined) rows.push({ label: 'Laravel version', value: state.app.laravel, note: null });
  if (state.app?.php !== undefined) rows.push({ label: 'PHP version', value: state.app.php, note: null });
  if (state.phases !== undefined && state.phases.length > 0) {
    rows.push({
      label: 'phases seen',
      value: state.phases.join(', '),
      note: 'boot = the page load; update = a Livewire request',
    });
  }
  if (state.lastBytes !== undefined) {
    rows.push({ label: 'last payload size', value: format.bytes(state.lastBytes), note: null });
  }
  if (state.truncated !== undefined) {
    rows.push({
      label: 'truncation',
      value: state.truncated ? 'cut to fit' : 'none',
      note: state.truncated ? 'a list in the last payload was cut to its cap' : null,
    });
  }
  const caps = (state.notes ?? [])
    .map((note) => note.code)
    .filter((code) => /_(capped|clipped|truncated)$/.test(code));
  if (caps.length > 0) {
    rows.push({
      label: 'caps hit',
      value: [...new Set(caps)].join(', '),
      note: 'the companion cut these to fit — its notes below say where',
    });
  }
  if ((state.dropped ?? 0) > 0) {
    rows.push({
      label: 'not read',
      value: String(state.dropped),
      note: `payloads over ${format.bytes(COMPANION_PAYLOAD_MAX_BYTES)} are not read`,
    });
  }
  return rows;
}

/** When the companion reports the exact Livewire release, it wins outright
 * over the bundle-size dictionary, and says where it came from. */
export function companionLivewireRelease(state: CompanionState | null): string | null {
  return state?.app?.livewire ?? null;
}

/** Where bindings would appear on a withheld row: who withheld them, and what. */
export function bindingsWithheldText(row: CompanionQueryRow): string | null {
  if (row.withheld === undefined) return null;
  if (row.withheld === 'credentials') {
    return row.column !== undefined
      ? `bindings withheld — framework credential column ${row.table}.${row.column}`
      : `bindings withheld — framework credential table ${row.table}`;
  }
  if (row.withheld === 'app_rule') return `bindings withheld — application rule, table ${row.table}`;
  return `bindings withheld — table ${row.table}`;
}

/**
 * Why no companion response may have been observed — possibilities, never a
 * diagnosis: the extension cannot tell them apart. The waiting Server tab and
 * Diagnostics show the same list. `code` parts render as code.
 */
export const NOT_OBSERVED_CAUSES: readonly (readonly (string | { code: string })[])[] = [
  ['The package may be missing from this app.'],
  ['It may be installed but disabled.'],
  [
    'A ',
    { code: 'viewWireprobe' },
    ' gate may deny this user — a defined gate applies in every environment, ',
    { code: 'local' },
    ' included — or, outside the local environment, none may be defined.',
  ],
  ['The response could be stored by a shared cache — the package skips those.'],
  ['The response may not have reached the extension.'],
];

/** The one place that can tell the causes apart. */
export const STATUS_COMMAND = 'php artisan wireprobe:status';
