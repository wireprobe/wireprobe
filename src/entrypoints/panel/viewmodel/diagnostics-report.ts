/**
 * Diagnostics as text for a bug report — what "Copy for a bug report" puts on
 * the clipboard, written as Markdown because it is pasted into an issue.
 *
 * It is built from the rows the tab draws, so the two cannot disagree. Three
 * things the tab shows are deliberately NOT in it, because an issue is public
 * and a reporter in a hurry does not read what they paste:
 *
 * - the session id, a random identifier that tells a reader nothing;
 * - the site a `site changed` line names;
 * - the path of a navigation or a reload.
 *
 * The connection log keeps its times and its events without them. A reporter
 * who wants a path in the report can type it.
 *
 * Three notes the tab shows beside a value are also left out, because under a
 * section heading they only repeat it: "this extension build", "payload
 * versions this build reads" and "no companion payload has arrived in this
 * document". Every other note is kept: it is the part a reader needs, such as
 * how a release was identified.
 */

export interface ReportRow {
  label: string;
  value: string;
  note?: string | null;
}

export interface ReportLogEntry {
  ts: number;
  text: string;
  sync?: { times: number; since: number };
  // `path` and `origin` exist on the real entry; this type has no place for them.
}

export interface DiagnosticsReportInput {
  /** As `browserFromUserAgent` read it. */
  browser: string;
  /** The status the panel shows beside its mark. */
  connection: string;
  session: readonly ReportRow[];
  extension: readonly ReportRow[];
  companion: readonly ReportRow[];
  companionNotes: readonly { code: string; reason: string }[];
  coverage: readonly { label: string; note: string }[];
  /** In the order the tab lists them: newest first. */
  log: readonly ReportLogEntry[];
  time: (ts: number) => string;
}

/** Session rows that stay out of a report. */
const WITHHELD_SESSION_ROWS: ReadonlySet<string> = new Set(['session id']);
/** Rows written without their note: under its heading the note says nothing new. */
const BARE_EXTENSION_ROWS: ReadonlySet<string> = new Set(['version', 'companion contract']);
const BARE_COMPANION_ROWS: ReadonlySet<string> = new Set(['status']);

/**
 * The browser and its version, from the user agent string the browser gives
 * every page. Edge and Firefox are named before Chrome, because Edge's string
 * names Chrome too. An unknown string is reported as unknown, never guessed.
 */
export function browserFromUserAgent(userAgent: string | undefined): string {
  if (typeof userAgent !== 'string') return 'unknown';
  for (const [token, name] of [
    ['Edg', 'Edge'],
    ['Firefox', 'Firefox'],
    ['Chrome', 'Chrome'],
  ] as const) {
    const match = new RegExp(`\\b${token}/([0-9][0-9.]*)`).exec(userAgent);
    if (match !== null) return `${name} ${match[1]}`;
  }
  return 'unknown';
}

const line = (row: ReportRow): string =>
  `- ${row.label}: ${row.value}${row.note ? ` (${row.note})` : ''}`;
const lines = (rows: readonly ReportRow[], bare: ReadonlySet<string>): string[] =>
  rows.map((row) => line(bare.has(row.label) ? { label: row.label, value: row.value } : row));

const section = (title: string, lines: readonly string[]): string => `**${title}**\n${lines.join('\n')}`;

export function diagnosticsReport(input: DiagnosticsReportInput): string {
  const extension = [...lines(input.extension, BARE_EXTENSION_ROWS), `- browser: ${input.browser}`];
  const session = [
    `- connection: ${input.connection}`,
    ...input.session.filter((row) => !WITHHELD_SESSION_ROWS.has(row.label)).map(line),
  ];
  const companion = [
    ...lines(input.companion, BARE_COMPANION_ROWS),
    ...input.companionNotes.map((note) => `- note: ${note.code} (${note.reason})`),
  ];
  const coverage =
    input.coverage.length === 0
      ? ['- nothing reported']
      : input.coverage.map((row) => `- ${row.label}: unavailable (${row.note})`);
  const log =
    input.log.length === 0
      ? ['- nothing logged']
      : input.log.map((entry) => {
          const repeats =
            entry.sync !== undefined && entry.sync.times > 1
              ? ` · ${entry.sync.times} times since ${input.time(entry.sync.since)}`
              : '';
          return `- ${input.time(entry.ts)} ${entry.text}${repeats}`;
        });

  return [
    '### Wireprobe diagnostics',
    section('Extension', extension),
    section('Session', session),
    section('Companion', companion),
    section('Runtime coverage', coverage),
    section('Connection log (newest first; the site and page paths are left out)', log),
  ].join('\n\n');
}
