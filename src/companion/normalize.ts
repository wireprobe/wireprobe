/**
 * The reader's CAP and NORMALIZE steps, over a payload that has already
 * passed the shape check (`isCompanionPayloadShape`).
 *
 * The result is a FRESH object built from known fields only — never the
 * object the page held, which is never modified, and never a spread of it,
 * so an unknown key (`__proto__` included) cannot ride along. What it does:
 *
 * - cap: every list to its named cap, setting the `truncated` marker of the
 *   level that was cut. Variants and the cross-component rollup keep their
 *   largest `count` first, as the contract orders them.
 * - drop an `origin` that is not a project-relative path, keeping its row.
 * - bound every string to its cap, marking a cut string with a trailing
 *   ellipsis rather than dropping the payload.
 * - order query rows by `first_seq`, so a list reads in execution order
 *   whatever order the producer used.
 *
 * Numbers are not touched: the shape check already refused NaN, Infinity
 * and negative durations.
 */

import {
  codePointLength,
  COMPANION_ACROSS_MAX,
  COMPANION_BINDING_MAX_CHARS,
  COMPANION_BINDINGS_MAX,
  COMPANION_RUNS_MAX,
  COMPANION_COMPONENTS_MAX,
  COMPANION_EFFECTS_MAX,
  COMPANION_MESSAGE_MAX_CHARS,
  COMPANION_MESSAGES_MAX,
  COMPANION_NAME_MAX_CHARS,
  COMPANION_NOTES_MAX,
  COMPANION_QUERIES_MAX,
  COMPANION_SQL_MAX_CHARS,
  COMPANION_TIMING_KEYS,
  COMPANION_VALIDATION_MAX,
  COMPANION_VARIANTS_MAX,
  COMPANION_VERSION_MAX_CHARS,
  isCompanionOrigin,
  type CompanionAcrossEntry,
  type CompanionApp,
  type CompanionBinding,
  type CompanionComponent,
  type CompanionEffect,
  type CompanionNote,
  type CompanionOrigin,
  type CompanionPayload,
  type CompanionQueryRow,
  type CompanionQueryVariant,
  type CompanionRequest,
  type CompanionTimings,
  type CompanionValidationEntry,
} from '../protocol';

const ELLIPSIS = '…';

/** A string within `max` code points; a longer one is cut and marked. */
export function boundString(value: string, max: number): string {
  if (value.length <= max || codePointLength(value) <= max) return value;
  let out = '';
  let count = 0;
  for (const char of value) {
    if (count === max - 1) break;
    out += char;
    count += 1;
  }
  return out + ELLIPSIS;
}

const opt = <K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } =>
  (value === undefined ? {} : { [key]: value }) as { [P in K]?: V };

/** Tracks whether anything, at any level, was cut — by the producer or here. */
interface Cuts {
  any: boolean;
}

/** `boundString`, recording the cut: a shortened string is a truncation the
 * document state must report, exactly like a shortened list. */
function cutString(value: string, max: number, cuts: Cuts): string {
  const bounded = boundString(value, max);
  if (bounded !== value) cuts.any = true;
  return bounded;
}

const optStr = <K extends string>(key: K, value: string | undefined, max: number, cuts: Cuts) =>
  opt(key, value === undefined ? undefined : cutString(value, max, cuts));

function capList<T>(list: readonly T[], max: number, cuts: Cuts): { items: T[]; cut: boolean } {
  if (list.length <= max) return { items: [...list], cut: false };
  cuts.any = true;
  return { items: list.slice(0, max), cut: true };
}

const byCountDesc = <T extends { count: number }>(list: readonly T[]): T[] =>
  [...list].sort((a, b) => b.count - a.count);

function app(value: CompanionApp, cuts: Cuts): CompanionApp {
  return {
    ...optStr('livewire', value.livewire, COMPANION_VERSION_MAX_CHARS, cuts),
    ...optStr('laravel', value.laravel, COMPANION_VERSION_MAX_CHARS, cuts),
    ...optStr('php', value.php, COMPANION_VERSION_MAX_CHARS, cuts),
    ...optStr('env', value.env, COMPANION_NAME_MAX_CHARS, cuts),
    ...opt('debug', value.debug),
  };
}

function origin(value: CompanionOrigin | undefined): CompanionOrigin | undefined {
  if (value === undefined) return undefined;
  // Checked against the contract as a whole — an over-long path is not
  // "truncated" into a different, wrong path; it is dropped like any other
  // origin that breaks the rule.
  const candidate = { file: value.file, ...opt('line', value.line) };
  return isCompanionOrigin(candidate) ? candidate : undefined;
}

function binding(value: CompanionBinding, cuts: Cuts): CompanionBinding {
  return typeof value === 'string' ? cutString(value, COMPANION_BINDING_MAX_CHARS, cuts) : value;
}

function variant(value: CompanionQueryVariant, cuts: Cuts): CompanionQueryVariant {
  const bindings = capList(value.bindings, COMPANION_BINDINGS_MAX, cuts);
  const truncated = value.truncated === true || bindings.cut;
  if (value.truncated === true) cuts.any = true;
  return {
    bindings: bindings.items.map((entry) => binding(entry, cuts)),
    ...optStr('sample', value.sample, COMPANION_SQL_MAX_CHARS, cuts),
    count: value.count,
    time_ms: value.time_ms,
    ...(truncated ? { truncated: true } : opt('truncated', value.truncated)),
  };
}

/** Every run's number, capped like any list; a cut list says so. */
function runs(value: CompanionQueryRow, cuts: Cuts): Pick<CompanionQueryRow, 'runs' | 'runs_truncated'> {
  // The companion's size fit drops the list whole and keeps its mark.
  if (value.runs === undefined) return opt('runs_truncated', value.runs_truncated);
  const capped = capList(value.runs, COMPANION_RUNS_MAX, cuts);
  if (value.runs_truncated === true) cuts.any = true;
  const truncated = value.runs_truncated === true || capped.cut;
  return {
    runs: capped.items,
    ...(truncated ? { runs_truncated: true } : opt('runs_truncated', value.runs_truncated)),
  };
}

function row(value: CompanionQueryRow, cuts: Cuts): CompanionQueryRow {
  const base = {
    ...optStr('connection', value.connection, COMPANION_NAME_MAX_CHARS, cuts),
    count: value.count,
    distinct: value.distinct,
    time_ms: value.time_ms,
    max_ms: value.max_ms,
    first_seq: value.first_seq,
    ...runs(value, cuts),
    ...opt('phase', value.phase),
    ...opt('origin', origin(value.origin)),
  };
  if (value.withheld !== undefined) {
    // No `variants` on a withheld row, whatever the producer sent: the
    // contract spells "no values" as their absence.
    return {
      ...base,
      withheld: cutString(value.withheld, COMPANION_NAME_MAX_CHARS, cuts),
      table: cutString(value.table, COMPANION_NAME_MAX_CHARS, cuts),
      ...optStr('column', value.column, COMPANION_NAME_MAX_CHARS, cuts),
      ...optStr('sql', value.sql, COMPANION_SQL_MAX_CHARS, cuts),
    };
  }
  const variants = capList(byCountDesc(value.variants), COMPANION_VARIANTS_MAX, cuts);
  const truncated = value.variants_truncated === true || variants.cut;
  if (value.variants_truncated === true) cuts.any = true;
  return {
    ...base,
    sql: cutString(value.sql, COMPANION_SQL_MAX_CHARS, cuts),
    variants: variants.items.map((entry) => variant(entry, cuts)),
    ...(truncated ? { variants_truncated: true } : opt('variants_truncated', value.variants_truncated)),
  };
}

/** Rows in the order they first ran; `sort` is stable, so ties keep the
 * producer's order. */
function rows(list: readonly CompanionQueryRow[], cuts: Cuts): { items: CompanionQueryRow[]; cut: boolean } {
  const capped = capList(list, COMPANION_QUERIES_MAX, cuts);
  return {
    items: capped.items.map((entry) => row(entry, cuts)).sort((a, b) => a.first_seq - b.first_seq),
    cut: capped.cut,
  };
}

function across(value: CompanionAcrossEntry, cuts: Cuts): CompanionAcrossEntry {
  return {
    ...optStr('sql', value.sql, COMPANION_SQL_MAX_CHARS, cuts),
    ...optStr('table', value.table, COMPANION_NAME_MAX_CHARS, cuts),
    ...optStr('withheld', value.withheld, COMPANION_NAME_MAX_CHARS, cuts),
    count: value.count,
    distinct: value.distinct,
    components: value.components,
    time_ms: value.time_ms,
  };
}

function request(value: CompanionRequest, topLevelCut: boolean, cuts: Cuts): CompanionRequest {
  const queries = value.queries;
  let queriesOut: CompanionRequest['queries'];
  if (queries !== undefined) {
    const list = queries.across === undefined
      ? undefined
      : capList(byCountDesc(queries.across), COMPANION_ACROSS_MAX, cuts);
    const acrossCut = queries.across_truncated === true || list?.cut === true;
    if (queries.across_truncated === true) cuts.any = true;
    queriesOut = {
      count: queries.count,
      time_ms: queries.time_ms,
      duplicates: queries.duplicates,
      ...opt('across', list?.items.map((entry) => across(entry, cuts))),
      ...(acrossCut ? { across_truncated: true } : opt('across_truncated', queries.across_truncated)),
    };
  }
  const truncated = value.truncated === true || topLevelCut;
  if (value.truncated === true) cuts.any = true;
  return {
    ...opt('duration_ms', value.duration_ms),
    ...opt(
      'memory',
      value.memory === undefined
        ? undefined
        : { ...opt('peak_allocated_bytes', value.memory.peak_allocated_bytes) },
    ),
    ...opt('queries', queriesOut),
    ...(truncated ? { truncated: true } : opt('truncated', value.truncated)),
  };
}

function timings(value: CompanionTimings): CompanionTimings {
  const out: CompanionTimings = {};
  for (const key of COMPANION_TIMING_KEYS) {
    const ms = value[key];
    if (ms !== undefined) out[key] = ms;
  }
  return out;
}

function validationEntry(value: CompanionValidationEntry, cuts: Cuts): { entry: CompanionValidationEntry; cut: boolean } {
  const messages = capList(value.messages, COMPANION_MESSAGES_MAX, cuts);
  const rules = value.rules === undefined ? undefined : capList(value.rules, COMPANION_MESSAGES_MAX, cuts);
  return {
    entry: {
      key: cutString(value.key, COMPANION_NAME_MAX_CHARS, cuts),
      messages: messages.items.map((message) => cutString(message, COMPANION_MESSAGE_MAX_CHARS, cuts)),
      ...opt('rules', rules?.items.map((rule) => cutString(rule, COMPANION_NAME_MAX_CHARS, cuts))),
    },
    cut: messages.cut || rules?.cut === true,
  };
}

function effect(value: CompanionEffect, cuts: Cuts): CompanionEffect {
  return {
    type: cutString(value.type, COMPANION_NAME_MAX_CHARS, cuts),
    name: cutString(value.name, COMPANION_NAME_MAX_CHARS, cuts),
    ...optStr('queue', value.queue, COMPANION_NAME_MAX_CHARS, cuts),
  };
}

function component(value: CompanionComponent, cuts: Cuts): CompanionComponent {
  let cut = false;
  const queries = value.queries === undefined ? undefined : rows(value.queries, cuts);
  cut ||= queries?.cut === true;
  let validation: CompanionValidationEntry[] | undefined;
  if (value.validation !== undefined) {
    const capped = capList(value.validation, COMPANION_VALIDATION_MAX, cuts);
    cut ||= capped.cut;
    validation = capped.items.map((entry) => {
      const result = validationEntry(entry, cuts);
      cut ||= result.cut;
      return result.entry;
    });
  }
  const effects = value.effects === undefined ? undefined : capList(value.effects, COMPANION_EFFECTS_MAX, cuts);
  cut ||= effects?.cut === true;
  if (value.truncated === true) cuts.any = true;
  const truncated = value.truncated === true || cut;
  return {
    id: cutString(value.id, COMPANION_NAME_MAX_CHARS, cuts),
    ...optStr('name', value.name, COMPANION_NAME_MAX_CHARS, cuts),
    ...optStr('parent', value.parent, COMPANION_NAME_MAX_CHARS, cuts),
    ...opt('timings', value.timings === undefined ? undefined : timings(value.timings)),
    ...opt('memory', value.memory === undefined ? undefined : { ...opt('net_bytes', value.memory.net_bytes) }),
    ...opt('queries', queries?.items),
    ...opt('validation', validation),
    ...opt('effects', effects?.items.map((entry) => effect(entry, cuts))),
    ...(truncated ? { truncated: true } : opt('truncated', value.truncated)),
  };
}

function note(value: CompanionNote, cuts: Cuts): CompanionNote {
  return {
    code: cutString(value.code, COMPANION_NAME_MAX_CHARS, cuts),
    reason: cutString(value.reason, COMPANION_MESSAGE_MAX_CHARS, cuts),
  };
}

export interface ProjectedPayload {
  payload: CompanionPayload;
  /** Anything at any level was cut, by the producer or by this step. */
  truncated: boolean;
}

/** Cap + normalize. Input must have passed `isCompanionPayloadShape`. */
export function projectPayload(value: CompanionPayload): ProjectedPayload {
  const cuts: Cuts = { any: false };
  const components = value.components === undefined
    ? undefined
    : capList(value.components, COMPANION_COMPONENTS_MAX, cuts);
  const topRows = value.queries === undefined ? undefined : rows(value.queries, cuts);
  const notes = value.notes === undefined ? undefined : capList(value.notes, COMPANION_NOTES_MAX, cuts);
  const topCut = components?.cut === true || notes?.cut === true;
  if (value.truncated === true) cuts.any = true;

  let requestOut = value.request === undefined
    ? undefined
    : request(value.request, topRows?.cut === true, cuts);
  // The request-level list's marker lives on `request`; a cut list with no
  // `request` object to carry it gets one.
  if (requestOut === undefined && topRows?.cut === true) requestOut = { truncated: true };

  const payload: CompanionPayload = {
    v: value.v,
    id: cutString(value.id, COMPANION_NAME_MAX_CHARS, cuts),
    phase: value.phase,
    ...optStr('companion', value.companion, COMPANION_VERSION_MAX_CHARS, cuts),
    ...opt('app', value.app === undefined ? undefined : app(value.app, cuts)),
    ...opt('request', requestOut),
    ...opt('components', components?.items.map((entry) => component(entry, cuts))),
    ...opt('queries', topRows?.items),
    ...opt('notes', notes?.items.map((entry) => note(entry, cuts))),
    ...(topCut || value.truncated === true ? { truncated: true } : opt('truncated', value.truncated)),
  };
  return { payload, truncated: cuts.any };
}
