/**
 * The one injector — two pure functions that put a golden companion fixture
 * into a response, the way the companion itself would. Test and development
 * tooling only: it holds no Laravel or Livewire hook, runs in no
 * application, and is called from three places —
 *
 * 1. the e2e suite, through Playwright's `context.route()`;
 * 2. the headed Chrome launcher (`launch-chrome.mjs`);
 * 3. the local dev proxy (`proxy.mjs`), which is how Firefox gets a payload.
 *
 * Both functions work on TEXT and change nothing but the insertion: every
 * other byte of the body comes back as it went in. Anything they do not
 * recognise — a body that is not a Livewire update, a document with no
 * `</body>` — is returned untouched.
 */

export const COMPANION_PAYLOAD_KEY = '__wireprobe';

/**
 * A Livewire update endpoint, on either major: v3's `/livewire/update` and
 * v4's `/livewire-<hash>/update` (the hash is per-application; the runtime
 * posts wherever the page's `data-update-uri` says).
 */
export const UPDATE_PATH = /\/livewire(?:-[A-Za-z0-9]+)?\/update$/;

/** Whether a request is a Livewire update, by method and path. */
export function isUpdateRequest(method, url) {
  if (String(method).toUpperCase() !== 'POST') return false;
  try {
    return UPDATE_PATH.test(new URL(url, 'http://localhost').pathname);
  } catch {
    return false;
  }
}

/**
 * The update payload for one request: `fixtures.byCall[method]` when the
 * request calls a method named there (the first such call wins), else
 * `fixtures.update`. Lets the fixture lane answer the Harbor master's
 * `provision` with the job fixture and `notify` with the mail one, instead of
 * one canned payload for every update. Reads Livewire's request body
 * (`components[].calls[].method`); anything else gets the default.
 */
export function updateFixtureFor(fixtures, requestBody) {
  const byCall = fixtures.byCall;
  if (byCall && typeof requestBody === 'string') {
    try {
      const parsed = JSON.parse(requestBody);
      for (const component of Array.isArray(parsed?.components) ? parsed.components : []) {
        for (const call of Array.isArray(component?.calls) ? component.calls : []) {
          if (typeof call?.method === 'string' && Object.hasOwn(byCall, call.method)) return byCall[call.method];
        }
      }
    } catch {
      // not a Livewire body: the default below
    }
  }
  return fixtures.update;
}

/**
 * Appends `__wireprobe` as the LAST member of an update response's
 * top-level object — where the companion puts it.
 */
export function injectUpdate(body, fixture) {
  if (typeof body !== 'string') return body;
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    return body;
  }
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    Array.isArray(parsed) ||
    !Array.isArray(parsed.components) ||
    Object.hasOwn(parsed, COMPANION_PAYLOAD_KEY)
  ) {
    return body;
  }
  const close = body.lastIndexOf('}');
  const separator = Object.keys(parsed).length > 0 ? ',' : '';
  return `${body.slice(0, close)}${separator}"${COMPANION_PAYLOAD_KEY}":${JSON.stringify(fixture)}${body.slice(close)}`;
}

/**
 * JSON inside an HTML `<script>` element: `<` is escaped so no string in the
 * payload can close the element, and U+2028/U+2029 so the text stays valid
 * everywhere it may be read. The result still parses to the same value.
 */
export function scriptSafeJson(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/** Inserts the `data-wireprobe` block immediately before the last `</body>`. */
export function injectDocument(html, fixture) {
  if (typeof html !== 'string') return html;
  const at = html.toLowerCase().lastIndexOf('</body>');
  if (at < 0) return html;
  const block = `<script type="application/json" data-wireprobe>${scriptSafeJson(fixture)}</script>\n`;
  return `${html.slice(0, at)}${block}${html.slice(at)}`;
}
