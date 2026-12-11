/**
 * The store uploads (scripts/release/upload-chrome.mjs, upload-firefox.mjs).
 * A stand-in answers for each store, so these tests hold the order of the
 * requests, what each carries, and what stops an upload: a wrong version, a
 * refused package, a version the store already holds.
 */

import { createHmac, createVerify, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
// @ts-expect-error — a plain .mjs build script, no type declarations
import { crc32 as crc32Js } from '../scripts/release/read-zip.mjs';
// @ts-expect-error — a plain .mjs build script, no type declarations
import * as chromeJs from '../scripts/release/upload-chrome.mjs';
// @ts-expect-error — a plain .mjs build script, no type declarations
import * as firefoxJs from '../scripts/release/upload-firefox.mjs';

type Json = Record<string, any>;
type Answer = { status?: number; body?: unknown; headers?: Record<string, string> };
type Call = { method: string; url: string; headers: Record<string, string>; body: unknown };
type Key = { client_email: string; private_key: string };

const crc32 = crc32Js as (data: Buffer) => number;
const chrome = chromeJs as {
  SCOPE: string;
  TOKEN_URL: string;
  serviceAccountAssertion: (key: Key, now: number) => string;
  serviceAccountKey: (text: string) => Key;
  itemUrl: (publisher: string, item: string, method: string, options?: { upload?: boolean }) => string;
  heldAs: (status: Json, version: string) => string | null;
  uploadChrome: (options: Json) => Promise<Json>;
};
const firefox = firefoxJs as {
  AMO: string;
  amoJwt: (issuer: string, secret: string, now: number, id?: string) => string;
  reviewerNotes: (template: string, version: string) => string;
  uploadFirefox: (options: Json) => Promise<Json>;
};

/** A zip of stored (uncompressed) files. */
function zip(files: Record<string, string>): Buffer {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt32LE(crc32(data), 14);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(Buffer.byteLength(name), 26);
    local.push(header, Buffer.from(name), data);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt32LE(crc32(data), 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(Buffer.byteLength(name), 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, Buffer.from(name));
    offset += 30 + Buffer.byteLength(name) + data.length;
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

/**
 * A store. `answers` are given out in order, one per request; a request past
 * the last answer fails the test.
 */
function store(answers: Answer[]) {
  const calls: Call[] = [];
  const queue = [...answers];
  const fetchImpl = async (url: string, init: Json = {}) => {
    calls.push({ method: init.method ?? 'GET', url, headers: init.headers ?? {}, body: init.body });
    const answer = queue.shift();
    if (!answer) throw new Error(`unexpected request: ${init.method ?? 'GET'} ${url}`);
    const status = answer.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (name: string) => answer.headers?.[name] ?? null },
      text: async () => (typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body ?? {})),
    };
  };
  return { calls, fetchImpl, unanswered: () => queue.length };
}

/** The request at `index`; the test fails if there were fewer. */
function nth(calls: Call[], index: number): Call {
  const call = calls[index];
  if (!call) throw new Error(`there was no request number ${index + 1}`);
  return call;
}

/** The three parts of a signed token. */
function parts(token: string): [string, string, string] {
  const [header, claims, signature] = token.split('.');
  if (!header || !claims || !signature) throw new Error('not a signed token');
  return [header, claims, signature];
}

const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Json;
const quiet = { log: () => {}, wait: async () => {} };

describe('the Chrome Web Store upload', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const key = { client_email: 'release@example.iam.gserviceaccount.com', private_key: privateKey };
  const archive = zip({ 'manifest.json': JSON.stringify({ version: '1.2.3' }), 'background.js': '' });
  const base = { archive, version: '1.2.3', key, publisherId: 'publisher', itemId: 'item', nowSeconds: 1000, ...quiet };
  const token = { body: { access_token: 'token' } };
  const revision = (state: string, version: string) => ({ state, distributionChannels: [{ crxVersion: version }] });
  const live = (version: string) => ({ body: { publishedItemRevisionStatus: revision('PUBLISHED', version) } });

  it('signs the token request as the service account, for the store’s scope alone', () => {
    const [header, claims, signature] = parts(chrome.serviceAccountAssertion(key, 1000));
    expect(decode(header)).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(decode(claims)).toEqual({
      iss: key.client_email,
      scope: chrome.SCOPE,
      aud: chrome.TOKEN_URL,
      iat: 1000,
      exp: 1600,
    });
    const verified = createVerify('RSA-SHA256')
      .update(`${header}.${claims}`)
      .verify(publicKey, Buffer.from(signature, 'base64url'));
    expect(verified).toBe(true);
  });

  it('refuses a key that is not a service account’s, without repeating it', () => {
    for (const text of ['not json at all', '{}', '{"client_email":"a@b"}']) {
      expect(() => chrome.serviceAccountKey(text)).toThrow('is not the JSON key of a service account');
    }
    expect(() => chrome.serviceAccountKey('not json at all')).not.toThrow('not json at all');
  });

  it('uploads the archive, then submits it for review', async () => {
    const { calls, fetchImpl, unanswered } = store([
      token,
      live('1.2.2'),
      { body: { uploadState: 'SUCCEEDED', crxVersion: '1.2.3' } },
      { body: { state: 'PENDING_REVIEW' } },
    ]);
    const result = await chrome.uploadChrome({ ...base, fetchImpl });

    expect(result).toEqual({ outcome: 'submitted', state: 'PENDING_REVIEW' });
    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      `POST ${chrome.TOKEN_URL}`,
      'GET https://chromewebstore.googleapis.com/v2/publishers/publisher/items/item:fetchStatus',
      'POST https://chromewebstore.googleapis.com/upload/v2/publishers/publisher/items/item:upload',
      'POST https://chromewebstore.googleapis.com/v2/publishers/publisher/items/item:publish',
    ]);
    expect(String(nth(calls, 0).body)).toContain('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer');
    expect(nth(calls, 1).headers.Authorization).toBe('Bearer token');
    expect(nth(calls, 2).body).toBe(archive);
    expect(JSON.parse(String(nth(calls, 3).body))).toEqual({ publishType: 'DEFAULT_PUBLISH' });
    expect(unanswered()).toBe(0);
  });

  it('waits for a package the store is still processing', async () => {
    const { calls, fetchImpl } = store([
      token,
      live('1.2.2'),
      { body: { uploadState: 'IN_PROGRESS' } },
      { body: { lastAsyncUploadState: 'IN_PROGRESS' } },
      { body: { lastAsyncUploadState: 'SUCCEEDED' } },
      { body: { state: 'PENDING_REVIEW' } },
    ]);
    await chrome.uploadChrome({ ...base, fetchImpl });
    expect(calls.at(-1)?.url).toMatch(/:publish$/);
  });

  it('does not submit a package the store failed to take', async () => {
    const { calls, fetchImpl } = store([token, live('1.2.2'), { body: { uploadState: 'FAILED' } }]);
    await expect(chrome.uploadChrome({ ...base, fetchImpl })).rejects.toThrow('the store answered FAILED');
    expect(calls.some((call) => call.url.endsWith(':publish'))).toBe(false);
  });

  it('reports the store’s own answer when a request is refused', async () => {
    const { fetchImpl } = store([
      token,
      live('1.2.2'),
      { status: 400, body: { error: { message: 'Version not increased' } } },
    ]);
    await expect(chrome.uploadChrome({ ...base, fetchImpl })).rejects.toThrow(
      /^upload: HTTP 400: .*Version not increased/,
    );
  });

  it.each([
    ['published', { publishedItemRevisionStatus: revision('PUBLISHED', '1.2.3') }],
    ['submitted', { submittedItemRevisionStatus: revision('PENDING_REVIEW', '1.2.3') }],
    ['submitted', { submittedItemRevisionStatus: revision('STAGED', '1.2.3') }],
  ])('sends nothing when the version is already %s', async (held, status) => {
    expect(chrome.heldAs(status, '1.2.3')).toBe(held);
    const { calls, fetchImpl } = store([token, { body: status }]);
    const result = await chrome.uploadChrome({ ...base, fetchImpl });
    expect(result).toEqual({ outcome: `already-${held}` });
    expect(calls).toHaveLength(2);
  });

  it('sends a version again after the store rejected or cancelled it', () => {
    expect(chrome.heldAs({ submittedItemRevisionStatus: revision('REJECTED', '1.2.3') }, '1.2.3')).toBeNull();
    expect(chrome.heldAs({ submittedItemRevisionStatus: revision('CANCELLED', '1.2.3') }, '1.2.3')).toBeNull();
    expect(chrome.heldAs({}, '1.2.3')).toBeNull();
  });

  it('only signs in and reads the status when asked to check', async () => {
    const { calls, fetchImpl } = store([token, live('1.2.2')]);
    const result = await chrome.uploadChrome({ ...base, fetchImpl, checkOnly: true });
    expect(result).toEqual({ outcome: 'checked' });
    expect(calls).toHaveLength(2);
  });

  it('makes no request for an archive at another version', async () => {
    const { calls, fetchImpl } = store([]);
    await expect(chrome.uploadChrome({ ...base, fetchImpl, version: '1.2.4' })).rejects.toThrow(
      "the archive's manifest is at version 1.2.3, the release is 1.2.4",
    );
    expect(calls).toHaveLength(0);
  });
});

describe('the Firefox Add-ons upload', () => {
  const manifest = { version: '1.2.3', browser_specific_settings: { gecko: { id: 'addon@example.test' } } };
  const archive = zip({ 'manifest.json': JSON.stringify(manifest) });
  const sources = zip({ 'package.json': JSON.stringify({ version: '1.2.3' }), 'src/a.ts': '' });
  const base = {
    archive,
    archiveName: 'addon-1.2.3-firefox.zip',
    sources,
    sourcesName: 'addon-1.2.3-sources.zip',
    version: '1.2.3',
    issuer: 'user:1:2',
    secret: 'secret',
    approvalNotes: 'Built from addon-1.2.3-sources.zip.',
    now: () => 1000,
    ...quiet,
  };
  const versions = `${firefox.AMO}/addons/addon/addon%40example.test/versions/`;
  const profile = { body: {} };
  const missing = { status: 404, body: { detail: 'Not found.' } };

  it('signs each request for one minute, as the issuer', () => {
    const [header, claims, signature] = parts(firefox.amoJwt('user:1:2', 'secret', 1000, 'once'));
    expect(decode(header)).toEqual({ alg: 'HS256', typ: 'JWT' });
    expect(decode(claims)).toEqual({ iss: 'user:1:2', jti: 'once', iat: 1000, exp: 1060 });
    expect(signature).toBe(createHmac('sha256', 'secret').update(`${header}.${claims}`).digest('base64url'));
    expect(firefox.amoJwt('user:1:2', 'secret', 1000)).not.toBe(firefox.amoJwt('user:1:2', 'secret', 1000));
  });

  it('puts the release’s version into the note for reviewers', () => {
    expect(firefox.reviewerNotes('Sources: a-{version}-sources.zip, for {version}.\n', '1.2.3')).toBe(
      'Sources: a-1.2.3-sources.zip, for 1.2.3.',
    );
  });

  it('uploads the archive, creates the listed version, then attaches the sources', async () => {
    const { calls, fetchImpl, unanswered } = store([
      profile,
      missing,
      { status: 201, body: { uuid: 'abc', processed: false } },
      { body: { uuid: 'abc', processed: false } },
      { body: { uuid: 'abc', processed: true, valid: true, version: '1.2.3', validation: { messages: [] } } },
      { status: 201, body: { id: 7, source: null, approval_notes: base.approvalNotes, file: { status: 'unreviewed' } } },
      { body: { id: 7, source: 'https://example.test/source.zip' } },
    ]);
    const result = await firefox.uploadFirefox({ ...base, fetchImpl });

    expect(result).toEqual({ outcome: 'submitted', id: 7 });
    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      `GET ${firefox.AMO}/accounts/profile/`,
      `GET ${versions}v1.2.3/`,
      `POST ${firefox.AMO}/addons/upload/`,
      `GET ${firefox.AMO}/addons/upload/abc/`,
      `GET ${firefox.AMO}/addons/upload/abc/`,
      `POST ${versions}`,
      `PATCH ${versions}7/`,
    ]);
    for (const call of calls) expect(call.headers.Authorization).toMatch(/^JWT [\w-]+\.[\w-]+\.[\w-]+$/);

    const upload = nth(calls, 2).body as FormData;
    expect(upload.get('channel')).toBe('listed');
    expect((upload.get('upload') as File).name).toBe('addon-1.2.3-firefox.zip');
    expect(Buffer.from(await (upload.get('upload') as File).arrayBuffer()).equals(archive)).toBe(true);

    expect(JSON.parse(String(nth(calls, 5).body))).toEqual({
      upload: 'abc',
      compatibility: ['firefox'],
      approval_notes: base.approvalNotes,
    });

    const patch = nth(calls, 6).body as FormData;
    expect((patch.get('source') as File).name).toBe('addon-1.2.3-sources.zip');
    expect(Buffer.from(await (patch.get('source') as File).arrayBuffer()).equals(sources)).toBe(true);
    expect(unanswered()).toBe(0);
  });

  it('creates no version from a package that fails validation, and says why', async () => {
    const { calls, fetchImpl } = store([
      profile,
      missing,
      { status: 201, body: { uuid: 'abc' } },
      {
        body: {
          processed: true,
          valid: false,
          validation: {
            messages: [
              { type: 'warning', message: 'Unsafe assignment', description: 'innerHTML' },
              { type: 'error', message: 'Version 1.2.3 already exists.', description: ['Pick another.'] },
            ],
          },
        },
      },
    ]);
    const failure = firefox.uploadFirefox({ ...base, fetchImpl });
    await expect(failure).rejects.toThrow('error: Version 1.2.3 already exists.: Pick another.');
    await expect(failure).rejects.not.toThrow('Unsafe assignment');
    expect(calls.some((call) => call.url === versions)).toBe(false);
  });

  it('completes a version that exists without its sources, uploading nothing twice', async () => {
    const { calls, fetchImpl } = store([
      profile,
      { body: { id: 7, source: null, approval_notes: '', file: { status: 'unreviewed' } } },
      { body: { id: 7, source: 'https://example.test/source.zip' } },
      { body: { id: 7 } },
    ]);
    const result = await firefox.uploadFirefox({ ...base, fetchImpl });
    expect(result).toEqual({ outcome: 'completed', id: 7 });
    expect(calls.slice(2).map((call) => `${call.method} ${call.url}`)).toEqual([
      `PATCH ${versions}7/`,
      `PATCH ${versions}7/`,
    ]);
    expect(JSON.parse(String(nth(calls, 3).body))).toEqual({ approval_notes: base.approvalNotes });
  });

  it('leaves a complete version as it is', async () => {
    const { calls, fetchImpl } = store([
      profile,
      { body: { id: 7, source: 'https://example.test/source.zip', approval_notes: base.approvalNotes } },
    ]);
    await firefox.uploadFirefox({ ...base, fetchImpl });
    expect(calls).toHaveLength(2);
  });

  it('only signs in and looks for the version when asked to check', async () => {
    const { calls, fetchImpl } = store([profile, missing]);
    const result = await firefox.uploadFirefox({ ...base, fetchImpl, checkOnly: true });
    expect(result).toEqual({ outcome: 'checked', exists: false });
    expect(calls).toHaveLength(2);
  });

  it('stops at credentials the store does not accept', async () => {
    const { calls, fetchImpl } = store([{ status: 401, body: { detail: 'Signature has expired.' } }]);
    await expect(firefox.uploadFirefox({ ...base, fetchImpl })).rejects.toThrow(
      'sign-in: HTTP 401: {"detail":"Signature has expired."}',
    );
    expect(calls).toHaveLength(1);
  });

  it('says how long to wait when the store throttles', async () => {
    const { fetchImpl } = store([
      profile,
      missing,
      { status: 429, body: { detail: 'Request was throttled.' }, headers: { 'retry-after': '2106' } },
    ]);
    await expect(firefox.uploadFirefox({ ...base, fetchImpl })).rejects.toThrow(
      'upload: HTTP 429 (retry after 2106 s)',
    );
  });

  it.each([
    ['an archive at another version', { version: '1.2.4' }, 'the release is 1.2.4'],
    [
      'an archive that names no add-on',
      { archive: zip({ 'manifest.json': JSON.stringify({ version: '1.2.3' }) }) },
      'names no add-on id',
    ],
    [
      'sources at another version',
      { sources: zip({ 'package.json': JSON.stringify({ version: '1.2.2' }) }) },
      'the sources archive is at version 1.2.2',
    ],
  ])('makes no request for %s', async (_what, change, message) => {
    const { calls, fetchImpl } = store([]);
    await expect(firefox.uploadFirefox({ ...base, fetchImpl, ...change })).rejects.toThrow(message);
    expect(calls).toHaveLength(0);
  });
});
