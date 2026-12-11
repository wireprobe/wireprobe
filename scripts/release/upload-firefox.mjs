#!/usr/bin/env node
/**
 * Sends a release's Firefox archive to Firefox Add-ons as a new listed
 * version, with the sources archive and the note for reviewers, through the
 * add-ons API (v5).
 *
 *   node scripts/release/upload-firefox.mjs <archive> <sources archive> <version>
 *
 * It reads from the environment:
 * - AMO_JWT_ISSUER, AMO_JWT_SECRET: the API credentials of a developer of the
 *   add-on, from the Developer Hub;
 * - AMO_REVIEWER_NOTES: the note for reviewers. `{version}` in it becomes the
 *   release's version. The API does not carry the note over from the version
 *   before, and a reviewer builds from it, so no version is sent without one;
 * - CHECK_ONLY=true: sign in and look for the version, send nothing.
 *
 * The add-on is named by the id in the archive's own manifest. Firefox
 * Add-ons reviews the version as it reviews one uploaded by hand. Running it
 * again for a version that exists completes it (the sources, the note) and
 * uploads nothing twice.
 */

import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readZip } from './read-zip.mjs';
import { base64url, call, manifestAt, poll, required, sleep } from './upload-common.mjs';

export const AMO = 'https://addons.mozilla.org/api/v5';

/** The listing is for desktop Firefox alone. */
export const COMPATIBILITY = ['firefox'];

const USER_AGENT = 'wireprobe-release-upload';

/** A token for one request: the add-ons API accepts none older than five minutes. */
export function amoJwt(issuer, secret, nowSeconds, id = randomUUID()) {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const claims = base64url(JSON.stringify({ iss: issuer, jti: id, iat: nowSeconds, exp: nowSeconds + 60 }));
  const signature = createHmac('sha256', secret).update(`${header}.${claims}`).digest();
  return `${header}.${claims}.${base64url(signature)}`;
}

/** The note for reviewers, with the release's version in it. */
export const reviewerNotes = (template, version) => template.replaceAll('{version}', version).trim();

/** Refuses a sources archive that is not this release's. */
export function sourcesAt(sources, version) {
  const entry = readZip(sources).find((file) => file.name === 'package.json');
  if (!entry) throw new Error('the sources archive has no package.json at its root');
  const found = JSON.parse(entry.data.toString('utf8')).version;
  if (found !== version) throw new Error(`the sources archive is at version ${found}, the release is ${version}`);
}

function validationLines(validation, types) {
  return (validation?.messages ?? [])
    .filter((message) => types.includes(message.type))
    .map((message) => {
      const text = Array.isArray(message.description) ? message.description.join(' ') : (message.description ?? '');
      return `${message.type}: ${message.message}${message.file ? ` (${message.file})` : ''}${text ? `: ${text}` : ''}`;
    });
}

export async function uploadFirefox({
  fetchImpl,
  archive,
  archiveName,
  sources,
  sourcesName,
  version,
  issuer,
  secret,
  approvalNotes = '',
  checkOnly = false,
  now = () => Math.floor(Date.now() / 1000),
  wait = sleep,
  log = console.log,
}) {
  const manifest = manifestAt(archive, version);
  const guid = manifest.browser_specific_settings?.gecko?.id;
  if (!guid) throw new Error("the archive's manifest names no add-on id (browser_specific_settings.gecko.id)");
  sourcesAt(sources, version);

  const headers = () => ({ Authorization: `JWT ${amoJwt(issuer, secret, now())}`, 'User-Agent': USER_AGENT });
  const json = (method, body) => ({
    method,
    headers: { ...headers(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const versions = `${AMO}/addons/addon/${encodeURIComponent(guid)}/versions/`;

  // The profile is the one address that proves the credentials: the rest
  // answers a signed-out reader too.
  await call(fetchImpl, 'sign-in', `${AMO}/accounts/profile/`, { headers: headers() });

  // A version number is looked up with a `v` before it; without one the API
  // could take it for a version's numeric id.
  const existing = await call(fetchImpl, 'version lookup', `${versions}v${version}/`, { headers: headers() }, [404]);
  let created = existing.status === 404 ? null : existing.body;

  if (checkOnly) {
    log(`check only: the sign-in works; ${guid} ${created ? 'already has' : 'does not have'} version ${version}`);
    return { outcome: 'checked', exists: created !== null };
  }

  if (created) {
    log(`version ${version} exists already (${created.file?.status ?? 'status not named'}): nothing uploaded`);
  } else {
    const form = new FormData();
    form.set('upload', new Blob([archive], { type: 'application/zip' }), archiveName);
    form.set('channel', 'listed');
    const upload = await call(fetchImpl, 'upload', `${AMO}/addons/upload/`, {
      method: 'POST',
      headers: headers(),
      body: form,
    });
    const uuid = upload.body?.uuid;
    if (!uuid) throw new Error('upload: the answer names no upload');

    const checked = await poll(
      'validation',
      async () => {
        const detail = await call(fetchImpl, 'validation', `${AMO}/addons/upload/${uuid}/`, { headers: headers() });
        return detail.body?.processed ? detail.body : undefined;
      },
      { interval: 5000, timeout: 600_000, sleep: wait },
    );
    if (!checked.valid) {
      const lines = validationLines(checked.validation, ['error']);
      throw new Error(`validation: Firefox Add-ons refused the package\n  ${lines.join('\n  ') || 'no reason given'}`);
    }
    for (const line of validationLines(checked.validation, ['warning'])) log(`validation ${line}`);
    log(`upload: the package passed validation, version ${checked.version ?? version}`);

    created = (
      await call(
        fetchImpl,
        'new version',
        versions,
        json('POST', { upload: uuid, compatibility: COMPATIBILITY, ...(approvalNotes && { approval_notes: approvalNotes }) }),
      )
    ).body;
    log(`version ${version} created (${created.file?.status ?? 'status not named'})`);
  }

  const versionUrl = `${versions}${created.id}/`;
  if (!created.source) {
    const form = new FormData();
    form.set('source', new Blob([sources], { type: 'application/zip' }), sourcesName);
    const patched = await call(fetchImpl, 'sources', versionUrl, { method: 'PATCH', headers: headers(), body: form });
    if (!patched.body?.source) throw new Error('sources: the version still names no sources archive');
    log(`sources: ${sourcesName} attached`);
  }
  if (approvalNotes && (created.approval_notes ?? '') !== approvalNotes) {
    await call(fetchImpl, 'note for reviewers', versionUrl, json('PATCH', { approval_notes: approvalNotes }));
    log('note for reviewers: set');
  }

  if (created.edit_url) log(`the version in the Developer Hub: ${created.edit_url}`);
  return { outcome: existing.status === 404 ? 'submitted' : 'completed', id: created.id };
}

async function main() {
  const [archivePath, sourcesPath, version] = process.argv.slice(2);
  if (!archivePath || !sourcesPath || !version) {
    console.error('usage: node scripts/release/upload-firefox.mjs <archive> <sources archive> <version>');
    process.exit(2);
  }
  const env = process.env;
  const template = required(env, 'AMO_REVIEWER_NOTES');
  if (!template.includes('{version}')) {
    console.log('NOTE: AMO_REVIEWER_NOTES has no {version} in it: it is sent as it stands, for every version');
  }
  await uploadFirefox({
    fetchImpl: fetch,
    archive: readFileSync(archivePath),
    archiveName: basename(archivePath),
    sources: readFileSync(sourcesPath),
    sourcesName: basename(sourcesPath),
    version,
    issuer: required(env, 'AMO_JWT_ISSUER'),
    secret: required(env, 'AMO_JWT_SECRET'),
    approvalNotes: reviewerNotes(template, version),
    checkOnly: env.CHECK_ONLY === 'true',
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`Firefox Add-ons upload FAILED: ${error.message}`);
    process.exit(1);
  });
}
