// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  injectDocument,
  injectUpdate,
  isUpdateRequest,
  updateFixtureFor,
  scriptSafeJson,
} from '../scripts/companion-fixtures/inject.mjs';
import { CompanionReader, utf8Bytes } from '../src/companion/payload';
import type { CompanionDataEvent, NormalizedEvent } from '../src/protocol';

const FIXTURES = resolve(__dirname, 'fixtures/companion');
const read = (path: string) => readFileSync(join(FIXTURES, path), 'utf8');
const fixture = (path: string): unknown => JSON.parse(read(path));

describe.each(['v3', 'v4'])('the injector against a real %s demo response', (major) => {
  const updateBody = read(`captured/${major}-update.json`);
  const documentHtml = read(`captured/${major}-harbor.html`);
  const updateFixture = fixture(`valid/${major}-update.json`);
  const bootFixture = fixture(`valid/${major}-boot.json`);

  it('injectUpdate lands the payload as the last member and changes nothing else', () => {
    const injected = injectUpdate(updateBody, updateFixture);
    const parsed = JSON.parse(injected) as Record<string, unknown>;
    expect(parsed['__wireprobe']).toStrictEqual(updateFixture);
    expect(Object.keys(parsed).at(-1)).toBe('__wireprobe');
    const { __wireprobe: _payload, ...rest } = parsed;
    expect(rest).toStrictEqual(JSON.parse(updateBody));
    const member = `,"__wireprobe":${JSON.stringify(updateFixture)}`;
    expect(injected.replace(member, '')).toBe(updateBody);
  });

  it('the reader measures exactly what the injector added', () => {
    const injected = injectUpdate(updateBody, updateFixture);
    const events: NormalizedEvent[] = [];
    const reader = new CompanionReader({ emit: (e) => events.push(e) });
    const strip = reader.readUpdate(JSON.parse(injected), injected, 'r1');
    expect(strip).toStrictEqual({ bytes: utf8Bytes(injected) - utf8Bytes(updateBody), approximate: false });
    expect(events.find((e) => e.type === 'pro:data')).toBeDefined();
  });

  it('injectDocument puts the block right before </body>, and the reader reads it', () => {
    const injected = injectDocument(documentHtml, bootFixture);
    const block = `<script type="application/json" data-wireprobe>${scriptSafeJson(bootFixture)}</script>\n`;
    expect(injected.replace(block, '')).toBe(documentHtml);
    expect(injected.indexOf(block)).toBe(documentHtml.toLowerCase().lastIndexOf('</body>'));

    document.documentElement.innerHTML = new DOMParser()
      .parseFromString(injected, 'text/html')
      .documentElement.innerHTML;
    const events: NormalizedEvent[] = [];
    new CompanionReader({ emit: (e) => events.push(e) }).readDocument(document);
    const data = events.filter((e): e is CompanionDataEvent => e.type === 'pro:data');
    expect(data).toHaveLength(1);
    expect(data[0]!.data.id).toBe((bootFixture as { id: string }).id);
  });

  it('matches this major\'s update endpoint', () => {
    const uri = /data-update-uri="([^"]+)"/.exec(documentHtml)![1]!;
    expect(isUpdateRequest('POST', new URL(uri, 'http://localhost').href)).toBe(true);
    expect(isUpdateRequest('GET', new URL(uri, 'http://localhost').href)).toBe(false);
  });
});

describe('the injector leaves what it does not recognise untouched', () => {
  it('a document without </body>', () => {
    const html = '<html><head></head><p>fragment';
    expect(injectDocument(html, {})).toBe(html);
  });

  it('a non-JSON update body, a JSON body that is not an update, one already carrying the key', () => {
    for (const body of ['<html>error page</html>', '', '[1,2]', '{"message":"Server Error"}', '{"components":[],"__wireprobe":{}}']) {
      expect(injectUpdate(body, { v: 1 })).toBe(body);
    }
  });

  it('non-update requests', () => {
    for (const [method, url] of [['POST', '/login'], ['GET', '/livewire/update'], ['POST', '/livewire/livewire.js'], ['POST', 'http://x/livewire/updates']]) {
      expect(isUpdateRequest(method!, url!), `${method} ${url}`).toBe(false);
    }
  });

  it('a payload string cannot close the script element', () => {
    const html = injectDocument('<body></body>', { v: 1, id: '</script><img src=x onerror=alert(1)>', phase: 'boot' });
    expect(html.match(/<\/script>/g)).toHaveLength(1);
    const text = /data-wireprobe>(.*)<\/script>/s.exec(html)![1]!;
    expect((JSON.parse(text) as { id: string }).id).toBe('</script><img src=x onerror=alert(1)>');
  });
});

describe('the fixture lane picks an update payload by the method the request calls', () => {
  const body = (...methods: string[]) =>
    JSON.stringify({
      _token: 't',
      components: [{ snapshot: '{}', updates: {}, calls: methods.map((method) => ({ path: '', method, params: [] })) }],
    });
  const fixtures = { update: { id: 'default' }, byCall: { provision: { id: 'job' }, notify: { id: 'mail' } } };

  it('a call named in byCall gets its own payload', () => {
    expect(updateFixtureFor(fixtures, body('provision'))).toEqual({ id: 'job' });
    expect(updateFixtureFor(fixtures, body('notify'))).toEqual({ id: 'mail' });
  });

  it('any other request — another call, no call, a body that is not JSON — gets the default', () => {
    expect(updateFixtureFor(fixtures, body('countCargo'))).toEqual({ id: 'default' });
    expect(updateFixtureFor(fixtures, body())).toEqual({ id: 'default' });
    expect(updateFixtureFor(fixtures, 'not json')).toEqual({ id: 'default' });
    expect(updateFixtureFor(fixtures, null)).toEqual({ id: 'default' });
    expect(updateFixtureFor({ update: { id: 'default' } }, body('provision'))).toEqual({ id: 'default' });
  });
});
