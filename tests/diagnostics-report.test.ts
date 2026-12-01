import { describe, expect, it } from 'vitest';
import {
  browserFromUserAgent,
  diagnosticsReport,
  type DiagnosticsReportInput,
} from '../src/entrypoints/panel/viewmodel/diagnostics-report';

const time = (ts: number): string => `t${ts}`;

const input = (over: Partial<DiagnosticsReportInput> = {}): DiagnosticsReportInput => ({
  browser: 'Chrome 158.0.0.0',
  connection: 'connected',
  session: [
    { label: 'session id', value: '0770b6b7bc3420f5a593d338ea466a4b', note: null },
    { label: 'Livewire version', value: 'v4', note: null },
    { label: 'Livewire release', value: '4.4.9', note: 'reported by the companion' },
  ],
  extension: [
    { label: 'version', value: '1.0.0', note: 'this extension build' },
    { label: 'build target', value: 'chrome', note: null },
  ],
  companion: [{ label: 'status', value: 'observed on this page', note: null }],
  companionNotes: [],
  coverage: [],
  log: [{ ts: 2, text: 'synced (throughSeq 7)' }],
  time,
  ...over,
});

describe('diagnosticsReport — the tab as text for a bug report', () => {
  it('writes each section the tab has, as Markdown, in a fixed order', () => {
    expect(diagnosticsReport(input())).toBe(
      [
        '### Wireprobe diagnostics',
        '',
        '**Extension**',
        '- version: 1.0.0',
        '- build target: chrome',
        '- browser: Chrome 158.0.0.0',
        '',
        '**Session**',
        '- connection: connected',
        '- Livewire version: v4',
        '- Livewire release: 4.4.9 (reported by the companion)',
        '',
        '**Companion**',
        '- status: observed on this page',
        '',
        '**Runtime coverage**',
        '- nothing reported',
        '',
        '**Connection log (newest first; the site and page paths are left out)**',
        '- t2 synced (throughSeq 7)',
      ].join('\n'),
    );
  });

  it('leaves the session id out, whatever its value', () => {
    const report = diagnosticsReport(input());
    expect(report).not.toContain('session id');
    expect(report).not.toContain('0770b6b7bc3420f5a593d338ea466a4b');
  });

  it('cannot carry a site or a path: a log entry is its time, its text and its count', () => {
    // The real entries hold `origin` and `path` beside the text. Handing them
    // over anyway must change nothing, because the report never reads them.
    const entries = [
      { ts: 3, text: 'site changed — the log starts over', origin: 'https://intranet.example', path: '/members?id=7' },
      { ts: 2, text: 'page navigated', path: '/invoices/42' },
      { ts: 1, text: 'synced (throughSeq 4)', sync: { times: 3, since: 0 } },
    ];
    const report = diagnosticsReport(input({ log: entries }));
    expect(report).toContain('- t3 site changed — the log starts over\n');
    expect(report).toContain('- t2 page navigated\n');
    expect(report).toContain('- t1 synced (throughSeq 4) · 3 times since t0');
    for (const secret of ['intranet.example', '/members', 'id=7', '/invoices', '42']) {
      expect(report).not.toContain(secret);
    }
  });

  it('names what the runtime does not provide, and the notes the companion sent', () => {
    const report = diagnosticsReport(
      input({
        coverage: [{ label: 'morph durations', note: 'this runtime does not report when a morph completes' }],
        companionNotes: [{ code: 'queries_cut', reason: 'the list was cut to its cap' }],
      }),
    );
    expect(report).toContain('- morph durations: unavailable (this runtime does not report when a morph completes)');
    expect(report).toContain('- note: queries_cut (the list was cut to its cap)');
    expect(report).not.toContain('nothing reported');
  });

  it('drops the three notes that only repeat their section heading, and keeps the rest', () => {
    const report = diagnosticsReport(
      input({
        extension: [
          { label: 'version', value: '1.0.0', note: 'this extension build' },
          { label: 'companion contract', value: '1', note: 'payload versions this build reads' },
        ],
        companion: [
          { label: 'status', value: 'not observed on this page', note: 'no companion payload has arrived in this document' },
          { label: 'package version', value: '1.0.0', note: 'as the companion reported it' },
        ],
      }),
    );
    expect(report).toContain('- version: 1.0.0\n');
    expect(report).toContain('- companion contract: 1\n');
    expect(report).toContain('- status: not observed on this page\n');
    for (const dropped of ['this extension build', 'payload versions this build reads', 'no companion payload has arrived']) {
      expect(report).not.toContain(dropped);
    }
    // A note that carries information stays.
    expect(report).toContain('- package version: 1.0.0 (as the companion reported it)');
    expect(report).toContain('- Livewire release: 4.4.9 (reported by the companion)');
  });

  it('says so when the log is empty', () => {
    expect(diagnosticsReport(input({ log: [] }))).toContain('- nothing logged');
  });
});

describe('browserFromUserAgent', () => {
  it('reads Chrome, Firefox and Edge from their own strings', () => {
    expect(
      browserFromUserAgent('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36'),
    ).toBe('Chrome 158.0.0.0');
    expect(browserFromUserAgent('Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0')).toBe('Firefox 128.0');
    expect(
      browserFromUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Edg/158.0.0.0',
      ),
    ).toBe('Edge 158.0.0.0');
  });

  it('reports unknown instead of guessing', () => {
    expect(browserFromUserAgent('SomethingElse/1.0')).toBe('unknown');
    expect(browserFromUserAgent(undefined)).toBe('unknown');
  });
});
