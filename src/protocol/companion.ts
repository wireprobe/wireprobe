/**
 * The companion payload contract, `v: 1` — FROZEN. A new optional field may
 * still be added, and older readers drop it; a change to the meaning or shape
 * of a field that exists is a new `v`, and the extension keeps accepting every
 * `v` it ever shipped (`COMPANION_CONTRACT_VERSIONS` only grows).
 *
 * The companion is a separate server-side package. When it is installed and
 * enabled it writes this object into two places the extension already reads:
 * a `__wireprobe` key on Livewire update responses (phase `update`) and a
 * `<script type="application/json" data-wireprobe>` block in HTML documents
 * (phase `boot`). The extension never asks for it and never answers it
 * (passive, one-way).
 *
 * THIS FILE IS THE CONTRACT. The JSON Schema beside it
 * (`companion.schema.json`) is GENERATED from the types below by
 * `scripts/companion-fixtures/generate-schema.mjs`, and `pnpm build` fails if
 * the committed schema disagrees with a fresh generation, or if the schema
 * and `isCompanionPayload` disagree on any golden fixture under
 * `tests/fixtures/companion/`. The JSDoc `@maxLength` / `@maxItems` / … tags
 * below are what the generator reads; their numbers must equal the exported
 * caps, which a unit test asserts.
 *
 * Compatibility keys on `v` alone. The extension accepts a SET of contract
 * versions and the companion emits exactly one; nothing ever compares the
 * companion's package version (`companion`) with anything — it is displayed
 * so a bug report can name it, and for no other purpose.
 *
 * The payload is UNTRUSTED page-origin input (hard constraint #8): any site
 * can put an object under that key. It is validated and capped in the page
 * agent before anything enters the protocol, and it is data to render, never
 * policy — nothing in it changes what the extension captures or redacts.
 *
 * Unknown extra keys validate (a newer companion may add fields) and are
 * dropped by the reader, which copies known fields only.
 *
 * Wire field names are snake_case because the producer is PHP and the names
 * are the contract; they are not renamed on the way in.
 */

import { isPlainRecord } from './json';
import { RUNTIME_VERSION_MAX_CHARS } from './frames';

// ---------------------------------------------------------------------------
// Versions and caps

/**
 * Contract versions this extension build accepts. Grows only by a reviewed
 * change: on a bump the extension ships first, accepting old and new, and the
 * companion follows.
 *
 * It NEVER SHRINKS. An installed companion may stay at the version it was
 * released with indefinitely, while this extension updates itself; a version
 * once accepted is read by every later build — an older one upconverted into
 * the current shape, with whatever it never carried left absent. The golden
 * fixtures of every accepted version stay in the build gate, so removing one
 * here fails `pnpm build`.
 */
export const COMPANION_CONTRACT_VERSIONS = [1] as const;

export type CompanionContractVersion = (typeof COMPANION_CONTRACT_VERSIONS)[number];

export const isAcceptedContractVersion = (value: unknown): value is CompanionContractVersion =>
  (COMPANION_CONTRACT_VERSIONS as readonly unknown[]).includes(value);

/**
 * One payload's on-wire ceiling, in UTF-8 bytes. Deliberately NOT charged to
 * the per-direction request capture budget: server data is a separate cost,
 * reported separately. Over it, the payload is dropped whole and a single
 * note says so.
 */
export const COMPANION_PAYLOAD_MAX_BYTES = 128 * 1024;
/** Components per payload. */
export const COMPANION_COMPONENTS_MAX = 100;
/** Query rows per component, and in the request-level list. */
export const COMPANION_QUERIES_MAX = 100;
/** Identical-query variants per row (largest `count` kept). */
export const COMPANION_VARIANTS_MAX = 25;
/** Cross-component rollup entries (largest `count` kept). */
export const COMPANION_ACROSS_MAX = 25;
/** Bindings per variant. */
export const COMPANION_BINDINGS_MAX = 50;
/** Execution numbers listed per query row (`runs`). */
export const COMPANION_RUNS_MAX = 50;
/** Validation entries per component. */
export const COMPANION_VALIDATION_MAX = 50;
/** Messages, and rule names, per validation key. */
export const COMPANION_MESSAGES_MAX = 10;
/** Effects per component. */
export const COMPANION_EFFECTS_MAX = 50;
/** Notes per payload. */
export const COMPANION_NOTES_MAX = 16;
/** A statement shape or a sample — the same cap for both. */
export const COMPANION_SQL_MAX_CHARS = 4096;
/** One string binding. */
export const COMPANION_BINDING_MAX_CHARS = 512;
/** A project-relative source path. */
export const COMPANION_ORIGIN_FILE_MAX_CHARS = 512;
/** A validation message or a note's human text. */
export const COMPANION_MESSAGE_MAX_CHARS = 1024;
/** Ids, component and class names, table/column/connection identifiers,
 * validation keys and rule names, environment names, note codes. */
export const COMPANION_NAME_MAX_CHARS = 256;
/** Version strings reuse the runtime-version bound. */
export const COMPANION_VERSION_MAX_CHARS = RUNTIME_VERSION_MAX_CHARS;

/**
 * Relative, and inside the project: no leading `/` or `\`, no drive letter
 * or URL scheme, no `..` segment. The contract says project-relative, and the
 * extension holds it to that — an origin that fails is dropped.
 */
export const COMPANION_ORIGIN_FILE_PATTERN =
  '^(?![\\\\/])(?![A-Za-z][A-Za-z0-9+.-]*:)(?!(?:.*[\\\\/])?\\.\\.(?:[\\\\/]|$)).+$';

const ORIGIN_FILE_RE = new RegExp(COMPANION_ORIGIN_FILE_PATTERN);

// ---------------------------------------------------------------------------
// Closed sets on the companion's side, open on ours

/** Why a query row carries no values. Closed on the companion's side; the
 * panel renders an unknown reason as plain "withheld" with the table named. */
export const COMPANION_WITHHELD_REASONS = ['credentials', 'app_rule'] as const;

/** Effect kinds the companion reports in `v: 1`. Open here, like `withheld`. */
export const COMPANION_EFFECT_TYPES = ['job', 'mail', 'notification'] as const;

// ---------------------------------------------------------------------------
// The shape

/** `boot` = the document block (channel B); `update` = a Livewire update
 * response (channel A). */
export type CompanionPhase = 'boot' | 'update';

/** The lifecycle phase open when a query shape FIRST ran. */
export type CompanionLifecyclePhase =
  | 'mount'
  | 'hydrate'
  | 'update'
  | 'call'
  | 'render'
  | 'dehydrate';

/** A query binding, as the server bound it. Scalars only. */
export type CompanionBinding = CompanionBindingString | number | boolean | null;

/** @maxLength 512 */
export type CompanionBindingString = string;

/**
 * A request-wide execution number, as `first_seq` counts them.
 *
 * @asType integer
 * @maximum 9007199254740991
 * @minimum 0
 */
export type CompanionSeq = number;

export interface CompanionApp {
  /** @maxLength 32 */
  livewire?: string;
  /** @maxLength 32 */
  laravel?: string;
  /** @maxLength 32 */
  php?: string;
  /** @maxLength 256 */
  env?: string;
  debug?: boolean;
}

export interface CompanionOrigin {
  /**
   * Project-relative, never absolute, never outside the project, never a
   * compiled-view path.
   *
   * @minLength 1
   * @maxLength 512
   * @pattern ^(?![\\/])(?![A-Za-z][A-Za-z0-9+.-]*:)(?!(?:.*[\\/])?\.\.(?:[\\/]|$)).+$
   */
  file: string;
  /**
   * Omitted wherever it cannot be trusted (a compiled Blade line).
   *
   * @asType integer
   * @maximum 9007199254740991
   * @minimum 1
   */
  line?: number;
}

/** One identical query: the same statement with the same bindings. */
export interface CompanionQueryVariant {
  /** @maxItems 50 */
  bindings: CompanionBinding[];
  /**
   * The real statement with its literals intact — present whenever it
   * differs from the row's normalized `sql`.
   *
   * @maxLength 4096
   */
  sample?: string;
  /**
   * @asType integer
   * @maximum 9007199254740991
   * @minimum 1
   */
  count: number;
  /** @minimum 0 */
  time_ms: number;
  /** Set when `bindings` was cut. */
  truncated?: boolean;
}

interface CompanionQueryRowBase {
  /** @maxLength 256 */
  connection?: string;
  /**
   * Executions of this shape. Exact regardless of any cap.
   *
   * @asType integer
   * @maximum 9007199254740991
   * @minimum 1
   */
  count: number;
  /**
   * How many different identical-query groups those executions fall into.
   *
   * @asType integer
   * @maximum 9007199254740991
   * @minimum 1
   */
  distinct: number;
  /** @minimum 0 */
  time_ms: number;
  /**
   * The slowest single execution.
   *
   * @minimum 0
   */
  max_ms: number;
  /**
   * Request-wide index of the shape's FIRST execution.
   *
   * @asType integer
   * @maximum 9007199254740991
   * @minimum 0
   */
  first_seq: number;
  /**
   * Request-wide index of EVERY execution of the shape, ascending; the first
   * is `first_seq`. Sent only when the row ran more than once, and capped:
   * `runs_truncated` marks a list cut short, and `count` stays exact. Added
   * after the `v: 1` freeze as an optional field (ADR-0012 §4): a companion
   * that predates it sends none, and the panel then numbers the first run only.
   *
   * @maxItems 50
   */
  runs?: CompanionSeq[];
  runs_truncated?: boolean;
  /** Absent on request-level rows (no lifecycle was open). */
  phase?: CompanionLifecyclePhase;
  /** Where the shape was first issued from; absent, never guessed. */
  origin?: CompanionOrigin;
}

/** An ordinary row: the normalized shape, and its variants. */
export interface CompanionOpenQueryRow extends CompanionQueryRowBase {
  /**
   * Normalized: quoted-string contents blanked. The grouping key.
   *
   * @maxLength 4096
   */
  sql: string;
  /** @maxItems 25 */
  variants: CompanionQueryVariant[];
  variants_truncated?: boolean;
  /** Absent on an open row — its presence makes the row a withheld one. */
  withheld?: never;
}

/**
 * A row whose values the companion withheld. No `variants` — that is how "no
 * sample, no bindings" is spelled — and `sql` only when provably literal-free.
 */
export interface CompanionWithheldQueryRow extends CompanionQueryRowBase {
  /**
   * `credentials` (a framework credential table or column) or `app_rule` (a
   * table the application named). Open on this side.
   *
   * @minLength 1
   * @maxLength 256
   */
  withheld: string;
  /**
   * @minLength 1
   * @maxLength 256
   */
  table: string;
  /**
   * The credential column, for an auth-table row.
   *
   * @maxLength 256
   */
  column?: string;
  /** @maxLength 4096 */
  sql?: string;
}

export type CompanionQueryRow = CompanionOpenQueryRow | CompanionWithheldQueryRow;

/** A shape that ran in MORE THAN ONE component. Never carries values. */
export interface CompanionAcrossEntry {
  /** @maxLength 4096 */
  sql?: string;
  /** @maxLength 256 */
  table?: string;
  /** @maxLength 256 */
  withheld?: string;
  /**
   * @asType integer
   * @maximum 9007199254740991
   * @minimum 1
   */
  count: number;
  /**
   * @asType integer
   * @maximum 9007199254740991
   * @minimum 1
   */
  distinct: number;
  /**
   * How many components ran it.
   *
   * @asType integer
   * @maximum 9007199254740991
   * @minimum 1
   */
  components: number;
  /** @minimum 0 */
  time_ms: number;
}

export interface CompanionRequestQueries {
  /**
   * Every query of the request, attributed or not.
   *
   * @asType integer
   * @maximum 9007199254740991
   * @minimum 0
   */
  count: number;
  /** @minimum 0 */
  time_ms: number;
  /**
   * Executions beyond the first of each identical query, request-wide.
   *
   * @asType integer
   * @maximum 9007199254740991
   * @minimum 0
   */
  duplicates: number;
  /** @maxItems 25 */
  across?: CompanionAcrossEntry[];
  across_truncated?: boolean;
}

export interface CompanionRequest {
  /** @minimum 0 */
  duration_ms?: number;
  memory?: {
    /**
     * `memory_get_peak_usage(true)`: process-wide.
     *
     * @asType integer
     * @maximum 9007199254740991
     * @minimum 0
     */
    peak_allocated_bytes?: number;
  };
  queries?: CompanionRequestQueries;
  /** Set when the request-level `queries` list (top level) was cut. */
  truncated?: boolean;
}

/**
 * The companion's own measurement. A phase that did not happen is OMITTED,
 * never zero; `mount_ms` and `hydrate_ms` are exclusive; `view_ms` is a span
 * INSIDE `render_ms`, not a phase.
 */
export interface CompanionTimings {
  /** @minimum 0 */
  total_ms?: number;
  /** @minimum 0 */
  mount_ms?: number;
  /** @minimum 0 */
  hydrate_ms?: number;
  /** @minimum 0 */
  update_ms?: number;
  /** @minimum 0 */
  call_ms?: number;
  /** @minimum 0 */
  render_ms?: number;
  /** @minimum 0 */
  view_ms?: number;
  /** @minimum 0 */
  dehydrate_ms?: number;
}

export interface CompanionValidationEntry {
  /**
   * @minLength 1
   * @maxLength 256
   */
  key: string;
  /** @maxItems 10 */
  messages: CompanionMessage[];
  /**
   * Rule names, only where this request's validator recorded them.
   *
   * @maxItems 10
   */
  rules?: CompanionName[];
}

/** @maxLength 1024 */
export type CompanionMessage = string;

/**
 * @minLength 1
 * @maxLength 256
 */
export type CompanionName = string;

export interface CompanionEffect {
  /**
   * `job`, `mail` or `notification` in `v: 1`; open on this side.
   *
   * @minLength 1
   * @maxLength 256
   */
  type: string;
  /**
   * @minLength 1
   * @maxLength 256
   */
  name: string;
  /** @maxLength 256 */
  queue?: string;
}

export interface CompanionComponent {
  /**
   * @minLength 1
   * @maxLength 256
   */
  id: string;
  /** @maxLength 256 */
  name?: string;
  /**
   * Only on a component this request mounted: the component whose template
   * mounted it.
   *
   * @maxLength 256
   */
  parent?: string;
  timings?: CompanionTimings;
  memory?: {
    /**
     * Signed net change across the component's lifecycle; includes children;
     * not a peak.
     *
     * @asType integer
     * @minimum -9007199254740991
     * @maximum 9007199254740991
     */
    net_bytes?: number;
  };
  /**
   * Exclusive attribution: a child's queries are the child's.
   *
   * @maxItems 100
   */
  queries?: CompanionQueryRow[];
  /** @maxItems 50 */
  validation?: CompanionValidationEntry[];
  /** @maxItems 50 */
  effects?: CompanionEffect[];
  /** Set when `queries`, `validation` or `effects` was cut. */
  truncated?: boolean;
}

/** A stated absence. `code` is what the panel keys on; `reason` is the text
 * it falls back to for a code it does not know. */
export interface CompanionNote {
  /**
   * @minLength 1
   * @maxLength 256
   */
  code: string;
  /** @maxLength 1024 */
  reason: string;
}

export interface CompanionPayload {
  /** The contract version. */
  v: 1;
  /**
   * Companion-generated, opaque; dedupe only.
   *
   * @minLength 1
   * @maxLength 256
   */
  id: string;
  phase: CompanionPhase;
  /**
   * The emitting package's own version — NOT the contract's.
   *
   * @maxLength 32
   */
  companion?: string;
  app?: CompanionApp;
  request?: CompanionRequest;
  /** @maxItems 100 */
  components?: CompanionComponent[];
  /**
   * Request-scoped queries attributable to no component.
   *
   * @maxItems 100
   */
  queries?: CompanionQueryRow[];
  /** @maxItems 16 */
  notes?: CompanionNote[];
  /** Set when `components` or `notes` was cut. */
  truncated?: boolean;
}

// ---------------------------------------------------------------------------
// Validation — structural, realm-agnostic (no prototype identity: the bridge
// reads these through Firefox's Xray wrappers), and bounded by the payload's
// fixed depth, so a cycle cannot recurse.

interface CheckMode {
  /** Enforce string lengths, list lengths and the origin pattern. */
  readonly caps: boolean;
}

const STRICT: CheckMode = { caps: true };
const SHAPE: CheckMode = { caps: false };

/** Length in code points, as JSON Schema counts it; cheap when the UTF-16
 * length already settles the question. */
export function codePointLength(value: string): number {
  let count = 0;
  for (const _ of value) count += 1;
  return count;
}

const withinChars = (value: string, max: number): boolean =>
  value.length <= max || codePointLength(value) <= max;

function isStr(value: unknown, max: number, mode: CheckMode, min = 0): value is string {
  if (typeof value !== 'string') return false;
  if (value.length < min) return false;
  return !mode.caps || withinChars(value, max);
}

const isOptStr = (value: unknown, max: number, mode: CheckMode): boolean =>
  value === undefined || isStr(value, max, mode);

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const isNonNegative = (value: unknown): value is number => isFiniteNumber(value) && value >= 0;

const isOptNonNegative = (value: unknown): boolean => value === undefined || isNonNegative(value);

/**
 * Integers are SAFE integers. JSON can spell a larger one, but it parses to
 * the nearest double — `9007199254740993` arrives as `…992` — and a count the
 * panel presents as exact must not have been silently changed on the way in.
 * The schema says the same with `@maximum`/`@minimum` on every integer field.
 */
const isInt = (value: unknown, min: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min;

const isOptBool = (value: unknown): boolean => value === undefined || typeof value === 'boolean';

const isSeq = (value: unknown): value is number => isInt(value, 0);

function isList<T>(
  value: unknown,
  max: number,
  mode: CheckMode,
  item: (entry: unknown) => entry is T,
): value is T[] {
  if (!Array.isArray(value)) return false;
  if (mode.caps && value.length > max) return false;
  return value.every(item);
}

const LIFECYCLE_PHASES: ReadonlySet<string> = new Set([
  'mount',
  'hydrate',
  'update',
  'call',
  'render',
  'dehydrate',
]);

export const isCompanionPhase = (value: unknown): value is CompanionPhase =>
  value === 'boot' || value === 'update';

export const isCompanionLifecyclePhase = (value: unknown): value is CompanionLifecyclePhase =>
  typeof value === 'string' && LIFECYCLE_PHASES.has(value);

function binding(mode: CheckMode) {
  return (value: unknown): value is CompanionBinding =>
    value === null ||
    typeof value === 'boolean' ||
    isFiniteNumber(value) ||
    isStr(value, COMPANION_BINDING_MAX_CHARS, mode);
}

function app(value: unknown, mode: CheckMode): value is CompanionApp {
  if (!isPlainRecord(value)) return false;
  return (
    isOptStr(value['livewire'], COMPANION_VERSION_MAX_CHARS, mode) &&
    isOptStr(value['laravel'], COMPANION_VERSION_MAX_CHARS, mode) &&
    isOptStr(value['php'], COMPANION_VERSION_MAX_CHARS, mode) &&
    isOptStr(value['env'], COMPANION_NAME_MAX_CHARS, mode) &&
    isOptBool(value['debug'])
  );
}

/** Whether an origin satisfies the contract — a relative path inside the
 * project. The reader drops an origin that fails, and keeps its row. */
export function isCompanionOrigin(value: unknown, mode: CheckMode = STRICT): value is CompanionOrigin {
  if (!isPlainRecord(value)) return false;
  const file = value['file'];
  if (!isStr(file, COMPANION_ORIGIN_FILE_MAX_CHARS, mode, 1)) return false;
  if (mode.caps && !ORIGIN_FILE_RE.test(file)) return false;
  return value['line'] === undefined || isInt(value['line'], 1);
}

function variant(mode: CheckMode) {
  return (value: unknown): value is CompanionQueryVariant => {
    if (!isPlainRecord(value)) return false;
    return (
      isList(value['bindings'], COMPANION_BINDINGS_MAX, mode, binding(mode)) &&
      isOptStr(value['sample'], COMPANION_SQL_MAX_CHARS, mode) &&
      isInt(value['count'], 1) &&
      isNonNegative(value['time_ms']) &&
      isOptBool(value['truncated'])
    );
  };
}

function queryRow(mode: CheckMode) {
  return (value: unknown): value is CompanionQueryRow => {
    if (!isPlainRecord(value)) return false;
    const base =
      isOptStr(value['connection'], COMPANION_NAME_MAX_CHARS, mode) &&
      isInt(value['count'], 1) &&
      isInt(value['distinct'], 1) &&
      isNonNegative(value['time_ms']) &&
      isNonNegative(value['max_ms']) &&
      isInt(value['first_seq'], 0) &&
      (value['runs'] === undefined || isList(value['runs'], COMPANION_RUNS_MAX, mode, isSeq)) &&
      isOptBool(value['runs_truncated']) &&
      (value['phase'] === undefined || isCompanionLifecyclePhase(value['phase'])) &&
      (value['origin'] === undefined || isCompanionOrigin(value['origin'], mode));
    if (!base) return false;
    if (value['withheld'] !== undefined) {
      return (
        isStr(value['withheld'], COMPANION_NAME_MAX_CHARS, mode, 1) &&
        isStr(value['table'], COMPANION_NAME_MAX_CHARS, mode, 1) &&
        isOptStr(value['column'], COMPANION_NAME_MAX_CHARS, mode) &&
        isOptStr(value['sql'], COMPANION_SQL_MAX_CHARS, mode)
      );
    }
    return (
      isStr(value['sql'], COMPANION_SQL_MAX_CHARS, mode) &&
      isList(value['variants'], COMPANION_VARIANTS_MAX, mode, variant(mode)) &&
      isOptBool(value['variants_truncated'])
    );
  };
}

function acrossEntry(mode: CheckMode) {
  return (value: unknown): value is CompanionAcrossEntry => {
    if (!isPlainRecord(value)) return false;
    return (
      isOptStr(value['sql'], COMPANION_SQL_MAX_CHARS, mode) &&
      isOptStr(value['table'], COMPANION_NAME_MAX_CHARS, mode) &&
      isOptStr(value['withheld'], COMPANION_NAME_MAX_CHARS, mode) &&
      isInt(value['count'], 1) &&
      isInt(value['distinct'], 1) &&
      isInt(value['components'], 1) &&
      isNonNegative(value['time_ms'])
    );
  };
}

function request(value: unknown, mode: CheckMode): value is CompanionRequest {
  if (!isPlainRecord(value)) return false;
  const memory = value['memory'];
  if (
    memory !== undefined &&
    !(
      isPlainRecord(memory) &&
      (memory['peak_allocated_bytes'] === undefined || isInt(memory['peak_allocated_bytes'], 0))
    )
  ) {
    return false;
  }
  const queries = value['queries'];
  if (
    queries !== undefined &&
    !(
      isPlainRecord(queries) &&
      isInt(queries['count'], 0) &&
      isNonNegative(queries['time_ms']) &&
      isInt(queries['duplicates'], 0) &&
      (queries['across'] === undefined ||
        isList(queries['across'], COMPANION_ACROSS_MAX, mode, acrossEntry(mode))) &&
      isOptBool(queries['across_truncated'])
    )
  ) {
    return false;
  }
  return isOptNonNegative(value['duration_ms']) && isOptBool(value['truncated']);
}

const TIMING_KEYS = [
  'total_ms',
  'mount_ms',
  'hydrate_ms',
  'update_ms',
  'call_ms',
  'render_ms',
  'view_ms',
  'dehydrate_ms',
] as const;

export type CompanionTimingKey = (typeof TIMING_KEYS)[number];
export const COMPANION_TIMING_KEYS: readonly CompanionTimingKey[] = TIMING_KEYS;

function timings(value: unknown): value is CompanionTimings {
  if (!isPlainRecord(value)) return false;
  return TIMING_KEYS.every((key) => isOptNonNegative(value[key]));
}

function validationEntry(mode: CheckMode) {
  return (value: unknown): value is CompanionValidationEntry => {
    if (!isPlainRecord(value)) return false;
    return (
      isStr(value['key'], COMPANION_NAME_MAX_CHARS, mode, 1) &&
      isList(value['messages'], COMPANION_MESSAGES_MAX, mode, (m): m is string =>
        isStr(m, COMPANION_MESSAGE_MAX_CHARS, mode),
      ) &&
      (value['rules'] === undefined ||
        isList(value['rules'], COMPANION_MESSAGES_MAX, mode, (r): r is string =>
          isStr(r, COMPANION_NAME_MAX_CHARS, mode, 1),
        ))
    );
  };
}

function effect(mode: CheckMode) {
  return (value: unknown): value is CompanionEffect => {
    if (!isPlainRecord(value)) return false;
    return (
      isStr(value['type'], COMPANION_NAME_MAX_CHARS, mode, 1) &&
      isStr(value['name'], COMPANION_NAME_MAX_CHARS, mode, 1) &&
      isOptStr(value['queue'], COMPANION_NAME_MAX_CHARS, mode)
    );
  };
}

function component(mode: CheckMode) {
  return (value: unknown): value is CompanionComponent => {
    if (!isPlainRecord(value)) return false;
    const memory = value['memory'];
    return (
      isStr(value['id'], COMPANION_NAME_MAX_CHARS, mode, 1) &&
      isOptStr(value['name'], COMPANION_NAME_MAX_CHARS, mode) &&
      isOptStr(value['parent'], COMPANION_NAME_MAX_CHARS, mode) &&
      (value['timings'] === undefined || timings(value['timings'])) &&
      (memory === undefined ||
        (isPlainRecord(memory) &&
          (memory['net_bytes'] === undefined ||
            (typeof memory['net_bytes'] === 'number' && Number.isSafeInteger(memory['net_bytes']))))) &&
      (value['queries'] === undefined ||
        isList(value['queries'], COMPANION_QUERIES_MAX, mode, queryRow(mode))) &&
      (value['validation'] === undefined ||
        isList(value['validation'], COMPANION_VALIDATION_MAX, mode, validationEntry(mode))) &&
      (value['effects'] === undefined ||
        isList(value['effects'], COMPANION_EFFECTS_MAX, mode, effect(mode))) &&
      isOptBool(value['truncated'])
    );
  };
}

function note(mode: CheckMode) {
  return (value: unknown): value is CompanionNote =>
    isPlainRecord(value) &&
    isStr(value['code'], COMPANION_NAME_MAX_CHARS, mode, 1) &&
    isStr(value['reason'], COMPANION_MESSAGE_MAX_CHARS, mode);
}

export const isCompanionNote = (value: unknown): value is CompanionNote => note(STRICT)(value);

function payload(value: unknown, mode: CheckMode): value is CompanionPayload {
  if (!isPlainRecord(value)) return false;
  return (
    isAcceptedContractVersion(value['v']) &&
    isStr(value['id'], COMPANION_NAME_MAX_CHARS, mode, 1) &&
    isCompanionPhase(value['phase']) &&
    isOptStr(value['companion'], COMPANION_VERSION_MAX_CHARS, mode) &&
    (value['app'] === undefined || app(value['app'], mode)) &&
    (value['request'] === undefined || request(value['request'], mode)) &&
    (value['components'] === undefined ||
      isList(value['components'], COMPANION_COMPONENTS_MAX, mode, component(mode))) &&
    (value['queries'] === undefined ||
      isList(value['queries'], COMPANION_QUERIES_MAX, mode, queryRow(mode))) &&
    (value['notes'] === undefined ||
      isList(value['notes'], COMPANION_NOTES_MAX, mode, note(mode))) &&
    isOptBool(value['truncated'])
  );
}

/**
 * The contract, exactly — the TypeScript half of the schema agreement. Every
 * cap enforced; an origin that is not project-relative fails.
 */
export const isCompanionPayload = (value: unknown): value is CompanionPayload =>
  payload(value, STRICT);

/**
 * The same structure with no caps and no origin pattern — the reader's
 * VALIDATE step. What passes here and fails the contract is over-cap, and the
 * reader's CAP step fixes that by truncating and marking, never by dropping.
 */
export const isCompanionPayloadShape = (value: unknown): value is CompanionPayload =>
  payload(value, SHAPE);

/** Shape-mode origin check, for the reader's cap step. */
export const isCompanionOriginShape = (value: unknown): value is CompanionOrigin =>
  isCompanionOrigin(value, SHAPE);

// ---------------------------------------------------------------------------
// Document-scoped state (sync:full `companion`, and the `companion:state` event)

/** Distinct unsupported contract versions remembered per document. */
export const COMPANION_UNSUPPORTED_MAX = 4;

/**
 * What the agent knows about the companion IN THIS DOCUMENT — current state,
 * not history, so it survives the replay buffer shedding old `pro:data`.
 *
 * `observed` is set by the first VALID payload and then held for the
 * document's lifetime: payloads can stop (a sign-out, a gate that stops
 * admitting) and data already captured stays readable. A full document load
 * resets it — a new agent session. A `wire:navigate` swap without a boot
 * block does not. An unsupported `v` never counts as observed; it is listed
 * in `unsupported` instead, which is what lets Diagnostics say "update the
 * extension" rather than nothing.
 */
export interface CompanionState {
  observed: boolean;
  /** Epoch ms of the last valid payload. */
  lastSeenTs?: number;
  /** Contract `v` of the last valid payload. */
  v?: CompanionContractVersion;
  /** Package version the last valid payload reported. */
  companion?: string;
  app?: CompanionApp;
  /** Phases seen in this document, `boot` before `update`. */
  phases?: CompanionPhase[];
  /** On-wire bytes of the last valid payload. */
  lastBytes?: number;
  /** Whether the last valid payload was cut anywhere, by either side. */
  truncated?: boolean;
  /** Notes the last valid payload carried. */
  notes?: CompanionNote[];
  /** Payloads dropped whole for exceeding COMPANION_PAYLOAD_MAX_BYTES. */
  dropped?: number;
  /** Contract versions seen and not accepted, oldest first. */
  unsupported?: number[];
}

export function isCompanionState(value: unknown): value is CompanionState {
  if (!isPlainRecord(value)) return false;
  const phases = value['phases'];
  const unsupported = value['unsupported'];
  return (
    typeof value['observed'] === 'boolean' &&
    isOptNonNegative(value['lastSeenTs']) &&
    (value['v'] === undefined || isAcceptedContractVersion(value['v'])) &&
    isOptStr(value['companion'], COMPANION_VERSION_MAX_CHARS, STRICT) &&
    (value['app'] === undefined || app(value['app'], STRICT)) &&
    (phases === undefined ||
      (Array.isArray(phases) && phases.length <= 2 && phases.every(isCompanionPhase))) &&
    (value['lastBytes'] === undefined || isInt(value['lastBytes'], 0)) &&
    isOptBool(value['truncated']) &&
    (value['notes'] === undefined ||
      isList(value['notes'], COMPANION_NOTES_MAX, STRICT, note(STRICT))) &&
    (value['dropped'] === undefined || isInt(value['dropped'], 0)) &&
    (unsupported === undefined ||
      (Array.isArray(unsupported) &&
        unsupported.length <= COMPANION_UNSUPPORTED_MAX &&
        unsupported.every((v) => isInt(v, 0))))
  );
}
