/**
 * The release archive checks (scripts/release/, scripts/verify-manifests.mjs).
 * They run in `pnpm zip` and `pnpm zip:firefox`; these tests prove that each
 * one fails on what it is there to stop: a permission, a wrong version, a
 * file that was not built, a local file in the sources.
 */

import { deflateRawSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error — a plain .mjs build script, no type declarations
import { manifestFailures as manifestFailuresJs } from '../scripts/verify-manifests.mjs';
// @ts-expect-error — a plain .mjs build script, no type declarations
import { crc32 as crc32Js, readZip as readZipJs } from '../scripts/release/read-zip.mjs';
// @ts-expect-error — a plain .mjs build script, no type declarations
import * as zipJs from '../scripts/release/zip.mjs';

type Entry = { name: string; data: Buffer };
const manifestFailures = manifestFailuresJs as (browser: string, manifest: unknown, version: string) => string[];
const readZip = readZipJs as (buffer: Buffer) => Entry[];
const crc32 = crc32Js as (data: Buffer) => number;
const { PREFLIGHT, SOURCES_REQUIRED, archiveNames, extensionArchiveFailures, sourcesArchiveFailures } = zipJs as {
  PREFLIGHT: string[];
  SOURCES_REQUIRED: string[];
  archiveNames: (name: string, version: string, browser: string) => { extension: string; sources: string | null };
  extensionArchiveFailures: (browser: string, entries: Entry[], built: Map<string, Buffer>, version: string) => string[];
  sourcesArchiveFailures: (entries: Entry[], tracked: Set<string>, version: string) => string[];
};

const chrome = () => ({
  manifest_version: 3,
  version: '1.2.3',
  permissions: [] as string[],
  action: { default_popup: 'popup.html' },
  background: { service_worker: 'background.js' },
  minimum_chrome_version: '111',
});

const firefox = () => ({
  manifest_version: 3,
  version: '1.2.3',
  permissions: [] as string[],
  action: { default_popup: 'popup.html' },
  background: { scripts: ['background.js'] },
  browser_specific_settings: {
    gecko: {
      id: 'wireprobe@wireprobe.dev',
      strict_min_version: '128.0',
      data_collection_permissions: { required: ['none'] },
    },
  },
});

/** A zip with one entry per file; `deflate` picks the compression method. */
function zip(files: Record<string, string>, deflate = true): Buffer {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const stored = deflate ? deflateRawSync(data) : data;
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(deflate ? 8 : 0, 8);
    header.writeUInt32LE(crc32(data), 14);
    header.writeUInt32LE(stored.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(Buffer.byteLength(name), 26);
    local.push(header, Buffer.from(name), stored);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(deflate ? 8 : 0, 10);
    entry.writeUInt32LE(crc32(data), 16);
    entry.writeUInt32LE(stored.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(Buffer.byteLength(name), 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, Buffer.from(name));
    offset += 30 + Buffer.byteLength(name) + stored.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

const entries = (files: Record<string, string>): Entry[] =>
  Object.entries(files).map(([name, text]) => ({ name, data: Buffer.from(text) }));
const built = (files: Record<string, string>) =>
  new Map(Object.entries(files).map(([name, text]) => [name, Buffer.from(text)]));

describe('the manifest rules', () => {
  it('pass the manifests the build writes', () => {
    expect(manifestFailures('chrome', chrome(), '1.2.3')).toEqual([]);
    expect(manifestFailures('firefox', firefox(), '1.2.3')).toEqual([]);
  });

  it.each(['chrome', 'firefox'])('fail a %s manifest that asks for a permission', (browser) => {
    const manifest = { ...(browser === 'chrome' ? chrome() : firefox()), permissions: ['storage'] };
    expect(manifestFailures(browser, manifest, '1.2.3')).toEqual([`${browser}: permissions is an empty array`]);
  });

  it.each(['chrome', 'firefox'])('fail a %s manifest whose version is not package.json’s', (browser) => {
    const manifest = browser === 'chrome' ? chrome() : firefox();
    expect(manifestFailures(browser, manifest, '1.2.4')).toEqual([`${browser}: version is package.json's (1.2.4)`]);
    expect(manifestFailures(browser, { ...manifest, version_name: '1.2.3-rc.1' }, '1.2.3')).toHaveLength(1);
  });

  it('fail a Firefox manifest that declares data collection, or none at all', () => {
    const declared = firefox();
    declared.browser_specific_settings.gecko.data_collection_permissions.required = ['technicalAndInteraction'];
    expect(manifestFailures('firefox', declared, '1.2.3')).toEqual([
      'firefox: gecko.data_collection_permissions.required is ["none"]',
    ]);
    const silent = firefox() as { browser_specific_settings: { gecko: Record<string, unknown> } };
    delete silent.browser_specific_settings.gecko['data_collection_permissions'];
    expect(manifestFailures('firefox', silent, '1.2.3')).toHaveLength(1);
  });

  it('fail a target the extension does not have', () => {
    expect(manifestFailures('safari', chrome(), '1.2.3')).toContain('safari: not a target of this extension');
  });
});

describe('the zip reader', () => {
  const files = { 'manifest.json': '{"a":1}', 'chunks/panel.js': 'x'.repeat(4000) };

  it.each([
    ['deflated', true],
    ['stored', false],
  ])('reads %s entries back', (_, deflate) => {
    expect(readZip(zip(files, deflate)).map((entry) => [entry.name, entry.data.toString()])).toEqual(
      Object.entries(files),
    );
  });

  it('rejects an entry whose bytes were changed after it was written', () => {
    const archive = zip(files, false);
    archive[archive.indexOf('{"a":1}') + 5] = 0x32;
    expect(() => readZip(archive)).toThrow('manifest.json: size or checksum mismatch');
  });

  it('rejects what is not a zip', () => {
    expect(() => readZip(Buffer.from('not an archive, only some text that is long enough'))).toThrow('not a zip');
  });
});

describe('the extension archive check', () => {
  const output = { 'manifest.json': JSON.stringify(chrome()), 'background.js': 'b', 'chunks/panel.js': 'p' };

  it('passes an archive that holds exactly the built files', () => {
    expect(extensionArchiveFailures('chrome', entries(output), built(output), '1.2.3')).toEqual([]);
  });

  it('fails on a missing, a changed and an extra file', () => {
    const { 'background.js': _dropped, ...rest } = output;
    const archive = entries({ ...rest, 'chunks/panel.js': 'changed', 'notes.txt': 'left behind' });
    expect(extensionArchiveFailures('chrome', archive, built(output), '1.2.3')).toEqual([
      'background.js: built, missing from the archive',
      'chunks/panel.js: differs from the built file',
      'notes.txt: in the archive, not among the built files',
    ]);
  });

  it('fails on the manifest inside the archive: a permission, and a version that is not the release’s', () => {
    const files = { ...output, 'manifest.json': JSON.stringify({ ...chrome(), permissions: ['tabs'] }) };
    expect(extensionArchiveFailures('chrome', entries(files), built(files), '1.2.3')).toEqual([
      'chrome: permissions is an empty array',
    ]);
    expect(extensionArchiveFailures('chrome', entries(output), built(output), '2.0.0')).toEqual([
      "chrome: version is package.json's (2.0.0)",
    ]);
  });

  it('fails an archive with no manifest at its root', () => {
    const files = { 'dist/manifest.json': JSON.stringify(chrome()) };
    expect(extensionArchiveFailures('chrome', entries(files), built(files), '1.2.3')).toEqual([
      'manifest.json: missing at the archive root',
    ]);
  });
});

describe('the sources archive check', () => {
  const sources = Object.fromEntries([
    ...SOURCES_REQUIRED.map((name) => [name, name === 'package.json' ? '{"version":"1.2.3"}' : 'x']),
    ['src/entrypoints/background/index.ts', 'x'],
  ]) as Record<string, string>;
  const tracked = new Set(Object.keys(sources));

  it('passes tracked files that a build starts from', () => {
    expect(sourcesArchiveFailures(entries(sources), tracked, '1.2.3')).toEqual([]);
  });

  it('fails on a file git does not track: a local file is never published', () => {
    const withLocal = { ...sources, 'AGENTS.local.md': 'private', 'demo/livewire-v3/vendor/autoload.php': 'x' };
    expect(sourcesArchiveFailures(entries(withLocal), tracked, '1.2.3')).toEqual([
      'AGENTS.local.md: not tracked by git',
      'demo/livewire-v3/vendor/autoload.php: not tracked by git',
    ]);
  });

  it('fails when a file the build needs is left out, or the version is another', () => {
    const { 'pnpm-lock.yaml': _dropped, ...rest } = sources;
    expect(sourcesArchiveFailures(entries(rest), tracked, '1.2.3')).toEqual(['pnpm-lock.yaml: missing']);
    expect(sourcesArchiveFailures(entries(sources), tracked, '1.2.4')).toEqual([
      'package.json: version is not 1.2.4',
    ]);
  });
});

describe('the release step and `pnpm build`', () => {
  const scripts = (JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  }).scripts;

  it('run the same source checks before the build', () => {
    const beforeBuild = (scripts['build'] ?? '').split('wxt build')[0] ?? '';
    expect([...beforeBuild.matchAll(/node (scripts\/[\w./-]+\.mjs)/g)].map((match) => match[1])).toEqual(PREFLIGHT);
  });

  it('name the archives as WXT does, with a sources archive for Firefox only', () => {
    expect(archiveNames('wireprobe', '1.0.0', 'chrome')).toEqual({ extension: 'wireprobe-1.0.0-chrome.zip', sources: null });
    expect(archiveNames('wireprobe', '1.0.0', 'firefox')).toEqual({
      extension: 'wireprobe-1.0.0-firefox.zip',
      sources: 'wireprobe-1.0.0-sources.zip',
    });
  });
});
