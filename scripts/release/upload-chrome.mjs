#!/usr/bin/env node
/**
 * Sends a release's Chrome archive to the Chrome Web Store and submits it for
 * review, through the Chrome Web Store API (v2).
 *
 *   node scripts/release/upload-chrome.mjs <archive> <version>
 *
 * It reads from the environment:
 * - CHROME_SERVICE_ACCOUNT_KEY: the JSON key of the service account that the
 *   publisher added in the Developer Dashboard;
 * - CHROME_PUBLISHER_ID, CHROME_ITEM_ID: whose item, and which;
 * - CHROME_PUBLISH_TYPE (optional): DEFAULT_PUBLISH, the default, publishes
 *   when the review passes; STAGED_PUBLISH waits for the publisher;
 * - CHECK_ONLY=true: sign in and read the item's status, send nothing.
 *
 * The store reviews the version as it reviews one uploaded by hand. Running
 * it again for a version the store already holds changes nothing.
 */

import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { base64url, call, manifestAt, poll, required, sleep } from './upload-common.mjs';

export const SCOPE = 'https://www.googleapis.com/auth/chromewebstore';
export const TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const PUBLISH_TYPES = ['DEFAULT_PUBLISH', 'STAGED_PUBLISH'];
const API = 'https://chromewebstore.googleapis.com';

/** The service account's key, from the JSON text Google Cloud hands out. */
export function serviceAccountKey(text) {
  let key = null;
  try {
    key = JSON.parse(text);
  } catch {
    // Reported below, without the text: it is a secret.
  }
  if (!key?.client_email || !key?.private_key) {
    throw new Error('CHROME_SERVICE_ACCOUNT_KEY is not the JSON key of a service account');
  }
  return key;
}

/** The signed request for an access token, as Google's service accounts make it. */
export function serviceAccountAssertion(key, nowSeconds) {
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(
    JSON.stringify({ iss: key.client_email, scope: SCOPE, aud: TOKEN_URL, iat: nowSeconds, exp: nowSeconds + 600 }),
  );
  const signature = createSign('RSA-SHA256').update(`${header}.${claims}`).sign(key.private_key);
  return `${header}.${claims}.${base64url(signature)}`;
}

export function itemUrl(publisherId, itemId, method, { upload = false } = {}) {
  return `${API}${upload ? '/upload' : ''}/v2/publishers/${publisherId}/items/${itemId}:${method}`;
}

const versionsOf = (revision) => (revision?.distributionChannels ?? []).map((channel) => channel.crxVersion);

/**
 * Whether the store already holds `version`, from a `fetchStatus` answer:
 * 'published', 'submitted' (in review, or approved and staged), or null.
 */
export function heldAs(status, version) {
  const published = status.publishedItemRevisionStatus;
  if (published?.state === 'PUBLISHED' && versionsOf(published).includes(version)) return 'published';
  const submitted = status.submittedItemRevisionStatus;
  if (['PENDING_REVIEW', 'STAGED'].includes(submitted?.state) && versionsOf(submitted).includes(version)) {
    return 'submitted';
  }
  return null;
}

function describe(revision) {
  if (!revision) return 'none';
  return `${versionsOf(revision).join(', ') || 'no version named'} (${revision.state})`;
}

export async function uploadChrome({
  fetchImpl,
  archive,
  version,
  key,
  publisherId,
  itemId,
  publishType = 'DEFAULT_PUBLISH',
  checkOnly = false,
  nowSeconds = Math.floor(Date.now() / 1000),
  wait = sleep,
  log = console.log,
}) {
  manifestAt(archive, version);

  const token = await call(fetchImpl, 'access token', TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: serviceAccountAssertion(key, nowSeconds),
    }).toString(),
  });
  if (!token.body?.access_token) throw new Error('access token: the answer holds none');
  const headers = { Authorization: `Bearer ${token.body.access_token}` };
  const fetchStatus = async () =>
    (await call(fetchImpl, 'item status', itemUrl(publisherId, itemId, 'fetchStatus'), { headers })).body;

  const status = await fetchStatus();
  log(`published: ${describe(status.publishedItemRevisionStatus)}`);
  log(`submitted: ${describe(status.submittedItemRevisionStatus)}`);
  if (status.takenDown) log('NOTE: the store has taken this item down; see the Developer Dashboard');
  if (status.warned) log('NOTE: the store has warned this item; see the Developer Dashboard');

  const held = heldAs(status, version);
  if (held) {
    log(`version ${version} is already ${held}: nothing sent`);
    return { outcome: `already-${held}` };
  }
  if (checkOnly) {
    log(`check only: the sign-in works and the item answers; version ${version} was not sent`);
    return { outcome: 'checked' };
  }

  const uploaded = await call(fetchImpl, 'upload', itemUrl(publisherId, itemId, 'upload', { upload: true }), {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/zip' },
    body: archive,
  });
  let uploadState = uploaded.body?.uploadState;
  if (uploadState === 'IN_PROGRESS') {
    log('upload: the store is still processing the package');
    uploadState = await poll(
      'upload',
      async () => {
        const state = (await fetchStatus()).lastAsyncUploadState;
        return state === 'IN_PROGRESS' ? undefined : (state ?? 'UPLOAD_STATE_UNSPECIFIED');
      },
      { interval: 5000, timeout: 300_000, sleep: wait },
    );
  }
  if (uploadState !== 'SUCCEEDED') throw new Error(`upload: the store answered ${uploadState ?? 'no upload state'}`);
  const stored = uploaded.body?.crxVersion;
  if (stored !== undefined && stored !== version) {
    throw new Error(`upload: the store read version ${stored} from the package, the release is ${version}`);
  }
  log(`upload: the store holds the package, version ${version}`);

  const published = await call(fetchImpl, 'publish', itemUrl(publisherId, itemId, 'publish'), {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ publishType }),
  });
  for (const warning of published.body?.warningInfo?.warnings ?? []) {
    log(`warning from the store: ${warning.reason}: ${warning.description}`);
  }
  log(`submitted for review (${publishType}); the store's state: ${published.body?.state ?? 'not named'}`);
  return { outcome: 'submitted', state: published.body?.state };
}

async function main() {
  const [archivePath, version] = process.argv.slice(2);
  if (!archivePath || !version) {
    console.error('usage: node scripts/release/upload-chrome.mjs <archive> <version>');
    process.exit(2);
  }
  const env = process.env;
  const key = serviceAccountKey(required(env, 'CHROME_SERVICE_ACCOUNT_KEY'));
  const publishType = env.CHROME_PUBLISH_TYPE || 'DEFAULT_PUBLISH';
  if (!PUBLISH_TYPES.includes(publishType)) {
    throw new Error(`CHROME_PUBLISH_TYPE is ${publishType}; it is one of ${PUBLISH_TYPES.join(', ')}`);
  }
  await uploadChrome({
    fetchImpl: fetch,
    archive: readFileSync(archivePath),
    version,
    key,
    publisherId: required(env, 'CHROME_PUBLISHER_ID'),
    itemId: required(env, 'CHROME_ITEM_ID'),
    publishType,
    checkOnly: env.CHECK_ONLY === 'true',
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`Chrome Web Store upload FAILED: ${error.message}`);
    process.exit(1);
  });
}
