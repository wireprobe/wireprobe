/**
 * What the two store uploads share (upload-chrome.mjs, upload-firefox.mjs).
 *
 * Both scripts run in a job that holds a store's credentials, so they use
 * Node's own modules and nothing installed: no dependency's code runs beside
 * the secrets. `fetch` is passed in, so the tests can stand in for a store.
 */

import { readZip } from './read-zip.mjs';

export const base64url = (data) => Buffer.from(data).toString('base64url');

/** The manifest inside an extension archive. */
export function archiveManifest(archive) {
  const entry = readZip(archive).find((file) => file.name === 'manifest.json');
  if (!entry) throw new Error('the archive has no manifest.json at its root');
  return JSON.parse(entry.data.toString('utf8'));
}

/** Refuses an archive whose manifest is not at the version being released. */
export function manifestAt(archive, version) {
  const manifest = archiveManifest(archive);
  if (manifest.version !== version) {
    throw new Error(`the archive's manifest is at version ${manifest.version}, the release is ${version}`);
  }
  return manifest;
}

/**
 * One request. Resolves to `{ status, body }`, the body parsed as JSON when it
 * is JSON. A status that is neither a success nor listed in `allow` throws,
 * with the store's own answer in the message. The address is left out of the
 * message: it can hold an account's id.
 */
export async function call(fetchImpl, what, url, init = {}, allow = []) {
  const response = await fetchImpl(url, init);
  const text = await response.text();
  let body = text;
  try {
    body = JSON.parse(text);
  } catch {
    // Not JSON: an empty body, or an error page. Kept as text.
  }
  if (!response.ok && !allow.includes(response.status)) {
    const retry = response.headers?.get?.('retry-after');
    const answer = (typeof body === 'string' ? body : JSON.stringify(body)).slice(0, 2000);
    throw new Error(`${what}: HTTP ${response.status}${retry ? ` (retry after ${retry} s)` : ''}: ${answer}`);
  }
  return { status: response.status, body };
}

/**
 * Asks `read` every `interval` ms until it returns something other than
 * undefined, and gives up after `timeout` ms.
 */
export async function poll(what, read, { interval, timeout, sleep }) {
  for (let waited = 0; ; waited += interval) {
    const result = await read();
    if (result !== undefined) return result;
    if (waited >= timeout) throw new Error(`${what}: no answer after ${Math.round(timeout / 1000)} s`);
    await sleep(interval);
  }
}

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** The value of an environment variable the script cannot run without. */
export function required(env, name) {
  const value = env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}
