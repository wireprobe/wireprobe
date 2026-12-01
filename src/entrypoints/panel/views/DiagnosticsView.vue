<script setup lang="ts">
/**
 * Diagnostics (M2 §5; design pass in M5 §1).
 *
 * Deliberately plain — session facts and the connection lifecycle log, with
 * no new ideas. Raw protocol objects are intentionally NOT rendered: this is
 * a health view, not an inspector.
 *
 * It is also the one place the panel admits a degradation about itself: when
 * web storage is unavailable, UI preferences live in memory only and will not
 * survive a panel reopen. Saying so beats silently forgetting settings.
 *
 * M6.6: the same sections in the same order, in the panel's vocabulary — a
 * section head is an icon and a micro-caps label, its rows sit in one well on
 * the same three columns, and a fill appears only where a value is a problem:
 * the value itself becomes the chip. The log's dot is a glyph for what
 * happened. At wide widths the sections flow into columns, in DOM order, so a
 * select-all paste reads exactly as the single column does.
 */
import { computed } from 'vue';
import type { RuntimeCoverageKey } from '../../../protocol';
import { DICTIONARY_RELEASES, resolveRuntimeRelease } from '../viewmodel/runtime-release';
import CalloutBanner from '../components/ui/CalloutBanner.vue';
import CopyButton from '../components/ui/CopyButton.vue';
import DiagnosticsRow from '../components/DiagnosticsRow.vue';
import SegmentedControl from '../components/ui/SegmentedControl.vue';
import WpIcon from '../components/ui/WpIcon.vue';
import type { IconName } from '../components/ui/icons';
import type { StatusTone } from '../components/ui/types';
import EnvBanner from '../components/server/EnvBanner.vue';
import { isNonLocalEnv } from '../viewmodel/server';
import { useConnectionStore } from '../stores/connection';
import { useMirrorStore } from '../stores/mirror';
import { useUiStore } from '../stores/ui';
import { absoluteTime, bytes } from '../viewmodel/format';
import { navigationPathText } from '../viewmodel/mask';
import {
  ACCEPTED_CONTRACTS,
  companionDiagnostics,
  NOT_OBSERVED_CAUSES,
  STATUS_COMMAND,
  companionLivewireRelease,
} from '../viewmodel/companion';
import { EXTENSION_LINKS } from '../docs';
import { browserFromUserAgent, diagnosticsReport } from '../viewmodel/diagnostics-report';
import { BUILD_TARGET, extensionVersion } from '../extension-info';

const connection = useConnectionStore();
const mirror = useMirrorStore();
const ui = useUiStore();

/**
 * Newest first, like every other list in the panel — the entry you are
 * waiting for is the one that just arrived, and on a long-lived panel it
 * would otherwise be off the bottom of a scrolled log.
 *
 * The ordering is presentation. Each row keeps its INSERTION index as its
 * key: entries are only ever added at the end (a run of syncs is counted on
 * its own entry), so that index never changes for an entry, while a position
 * key in a sorted list would shift under every row on each new line.
 */
const logEntries = computed(() =>
  connection.lifecycle
    .map((entry, index) => ({ ...entry, index }))
    // Newest first BY TIME: a counted run of syncs moves to its latest, and a
    // navigation is logged at the time it happened, which a replayed buffer
    // can deliver late. Lines of the same instant keep their insertion order.
    .sort((a, b) => b.ts - a.ts || b.index - a.index),
);

/**
 * The major, detected by capability — `Livewire.interceptRequest` for v4,
 * `Livewire.hook` for v3 — and never by a version number, because Livewire
 * publishes none to the browser.
 */
const livewireVersion = computed(() => {
  switch (mirror.livewireVersion) {
    case null:
      return { value: 'not detected', note: null };
    case 'legacy':
      return { value: 'v2 or older', note: 'unsupported — detection only' };
    default:
      return { value: `v${mirror.livewireVersion}`, note: null };
  }
});

/**
 * The release, resolved from what the page loaded (ADR-0010 + amendment 1).
 *
 * Livewire still publishes no version to the browser; what it leaves behind is
 * the asset. Two keys into one dictionary: the bundle's byte length (218
 * distinct lengths across 220 bundles) and the `?id=` hash on its URL (finer
 * still, 93 groups against 90). Both are read passively — no fetch, no
 * permission — and the id is what answers when a browser reports a cached
 * response's compressed length instead of its real size.
 *
 * A RANGE is not a hedge: releases sharing a size ship byte-identical
 * JavaScript, so every property a devtool can observe is the same across the
 * group and naming one member would be a guess.
 *
 * The THREE ways of not knowing are kept apart, because they have different
 * causes and different fixes, and the panel must not assert one while
 * observing another:
 *
 * - **no size reported** — the page gave us none. An app that bundles Livewire
 *   through its own build, a cross-origin asset, or an agent that predates the
 *   feature and needs the page reloaded.
 * - **implausible** — a size arrived that is smaller than any bundle Livewire
 *   has ever shipped, so it is not one: Firefox reports a cached compressed
 *   response's encoded length. Since amendment 1 the asset id usually answers
 *   anyway, so this is now the rare case where BOTH keys failed — and the note
 *   still carries the remedy rather than leaving a reader nowhere to go.
 * - **no match** — a size arrived, it is a plausible bundle, and no release we
 *   know ships it. That is what a release newer than this build looks like,
 *   and the size is shown so it can be looked up rather than guessed at.
 */
const livewireRelease = computed(() => {
  if (mirror.livewireVersion !== 3 && mirror.livewireVersion !== 4) return null;
  // The companion knows the release the server runs, exactly; the bundle can
  // only say which release SHIPS this JavaScript. The exact answer wins
  // outright, and says where it came from.
  const reported = companionLivewireRelease(mirror.companion);
  if (reported !== null) return { value: reported, note: 'reported by the companion' };
  const resolved = resolveRuntimeRelease(
    mirror.bundleBytes,
    mirror.alpineVersion,
    mirror.bundleAssetId,
  );
  switch (resolved.kind) {
    case 'exact':
      return { value: resolved.release, note: 'identified from the bundle it loaded' };
    case 'range':
      return {
        value: resolved.label,
        note: 'these releases ship an identical bundle — nothing here can tell them apart',
      };
    case 'implausible':
      return {
        value: 'not identified',
        note: `${resolved.bundleBytes.toLocaleString()} bytes is below the smallest known bundle (${resolved.smallestKnown.toLocaleString()}) — a cached response can report its compressed size; reload with the cache disabled`,
      };
    case 'unmatched':
      return {
        value: 'not identified',
        note: `${resolved.bundleBytes.toLocaleString()} bytes matches none of the ${DICTIONARY_RELEASES} releases this build knows`,
      };
    default:
      return {
        value: 'not identified',
        note: 'this page reported no bundle size',
      };
  }
});

/**
 * Runtime coverage (M5.4 §7, ADR-0009 §5).
 *
 * Livewire publishes no version to the browser, so an untested minor can
 * reach us at any time and we can neither refuse it nor branch on it. What is
 * left is to make the loss visible: a feature quietly not working is the same
 * failure as an invented fact, wearing a different hat.
 *
 * Two copy rules, both load-bearing and both tested:
 *
 * 1. Every line states what is NOT BEING REPORTED. None makes a claim about a
 *    value on screen — a trigger the panel never saw is one it cannot know it
 *    missed, so "this may be stale" would be a guess dressed as a fact.
 * 2. No line names a version, because the panel does not know one. Each is
 *    the report of something OBSERVED: a hook that never fired, an Alpine
 *    that is not there.
 */
const COVERAGE_COPY: Record<RuntimeCoverageKey, { label: string; note: string }> = {
  morphDurations: {
    label: 'morph durations',
    note: 'this runtime does not report when a morph completes',
  },
  reactiveStateWatch: {
    label: 'live state watching',
    note: 'without Alpine, state that moves with no request and no event is not observed',
  },
  requestCapture: {
    label: 'request capture',
    note: 'no documented capture path is installed on this runtime',
  },
};

const coverageRows = computed(() =>
  mirror.coverage.filter((key) => key in COVERAGE_COPY).map((key) => COVERAGE_COPY[key]),
);

/**
 * Three version numbers live on this page, and only one of them ever decides
 * anything: the contract `v`. The extension's version and the companion's
 * package version are shown so a bug report can name them — labelled apart,
 * and never compared with each other.
 */
const extensionRows = computed(() => [
  { label: 'version', value: extensionVersion() ?? 'unknown', note: 'this extension build' },
  { label: 'build target', value: BUILD_TARGET, note: null },
  {
    label: 'companion contract',
    value: ACCEPTED_CONTRACTS,
    note: 'payload versions this build reads',
  },
]);

/**
 * The panel's theme, the one row here that is a choice and not a fact. Auto,
 * the default, follows DevTools; Light or Dark is the reader's own and is kept
 * with the other panel preferences.
 */
const THEME_OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];
const themeChoice = computed(() => ui.prefs.themeOverride ?? 'auto');
const themeNote = computed(() => {
  if (ui.prefs.themeOverride !== null) {
    // Short enough to stay beside the control; Session says where preferences are kept.
    return ui.prefsPersistent ? 'chosen here' : 'chosen here, this session only';
  }
  return ui.devtoolsThemeKnown ? 'follows DevTools' : 'this browser reports no DevTools theme, so light';
});
function chooseTheme(value: string): void {
  ui.setThemeOverride(value === 'light' || value === 'dark' ? value : null);
}

/** Layout classes shared by every section. */
const HEAD = 'flex h-7 items-center gap-1.5 text-body font-semibold whitespace-nowrap text-text-primary';
const META = 'ml-auto font-normal text-small text-text-muted tracking-normal normal-case tabular-nums';
/** Each section's facts on one soft card, aligned, no rule under every row. */
const BOX = 'mt-2 rounded-card bg-surface-raised px-3 py-2';

/** Severity only where the value itself is a problem. */
function companionTone(row: { label: string; value: string; note: string | null }): StatusTone | null {
  if (row.label === 'contract') return row.note === 'accepted' ? null : 'error';
  if (row.label === 'truncation') return row.value === 'none' ? null : 'warning';
  if (row.label === 'caps hit' || row.label === 'not read') return 'warning';
  if (row.label === 'environment') return isNonLocalEnv(row.value) ? 'warning' : null;
  return null;
}

/**
 * What happened, by glyph: synced, a new document, a retry, a calm notice —
 * and a status tone only for the three entries that are problems.
 */
function logGlyph(text: string): { icon: IconName; tone: string } {
  if (text.startsWith('synced')) return { icon: 'check', tone: 'text-text-muted' };
  if (text.startsWith('session replaced') || text.startsWith('page navigated') || text.startsWith('site changed')) {
    return { icon: 'pageload', tone: 'text-text-muted' };
  }
  if (text.startsWith('manual retry')) return { icon: 'refresh', tone: 'text-text-muted' };
  if (text.startsWith('background unresponsive')) return { icon: 'warn', tone: 'text-status-warning-text' };
  if (text.startsWith('page inaccessible')) return { icon: 'x', tone: 'text-status-error-text' };
  if (text.startsWith('Livewire v2')) return { icon: 'quest', tone: 'text-status-unsupported-text' };
  return { icon: 'info', tone: 'text-text-muted' };
}

const companionRows = computed(() =>
  companionDiagnostics(mirror.companion, { time: absoluteTime, bytes }),
);

const companionNotes = computed(() => mirror.companion?.notes ?? []);
const companionEnv = computed(() => mirror.companion?.app?.env);

const rows = computed(() => [
  { label: 'session id', value: mirror.sessionId ?? '—', note: null, copy: mirror.sessionId },
  {
    label: 'Livewire version',
    value: livewireVersion.value.value,
    note: livewireVersion.value.note,
    copy: null,
    tone: mirror.livewireVersion === 'legacy' ? ('unsupported' as StatusTone) : null,
  },
  ...(livewireRelease.value === null
    ? []
    : [
        {
          label: 'Livewire release',
          value: livewireRelease.value.value,
          note: livewireRelease.value.note,
          copy: null,
        },
      ]),
  {
    // Alpine, unlike Livewire, does publish its exact version — so this row
    // needs no apology beside it.
    label: 'Alpine version',
    value: mirror.alpineVersion ?? 'not detected',
    note: null,
    copy: null,
  },
  { label: 'components', value: String(mirror.components.length), note: null, copy: null },
  {
    // The page-side census, so a bug report can state what the DOM held
    // rather than only what the panel drew.
    label: 'page scan',
    value:
      mirror.scan === null ? '—' : `${mirror.scan.domRoots} / ${mirror.scan.registered}`,
    note: mirror.scan === null ? null : 'wire:id roots / registered',
    copy: null,
    tone: mirror.scan !== null && mirror.scan.domRoots > mirror.scan.registered ? ('warning' as StatusTone) : null,
  },
  { label: 'buffered events', value: String(mirror.events.length), note: null, copy: null },
  { label: 'buffered size', value: bytes(mirror.eventBytes), note: null, copy: null },
  {
    label: 'panel preferences',
    value: ui.prefsPersistent ? 'saved in this browser' : 'in memory only',
    note: null,
    copy: null,
  },
]);

/**
 * The tab as text for a bug report (see `diagnostics-report.ts`): the same
 * rows, without the session id, the site, or any page path. Only `ts`, `text`
 * and `sync` of a log entry are handed over, so a path cannot reach it.
 */
const report = computed(() =>
  diagnosticsReport({
    browser: browserFromUserAgent(globalThis.navigator?.userAgent),
    connection: connection.status,
    session: rows.value,
    extension: extensionRows.value,
    companion: companionRows.value,
    companionNotes: companionNotes.value,
    coverage: coverageRows.value,
    log: logEntries.value.map(({ ts, text, sync }) => ({ ts, text, ...(sync === undefined ? {} : { sync }) })),
    time: absoluteTime,
  }),
);
</script>

<template>
  <div class="wp-reading @container flex min-h-0 flex-1 flex-col overflow-auto bg-surface-panel">
    <!-- One document, not items to pick. As many 430 px columns as fit (two
         at 1440 beside the side rail, one below ~1080), filled in DOM order,
         so select-all and paste still give the sections in this order. -->
    <div class="columns-[430px] gap-x-8 px-5 pt-4 pb-4" data-wp-diagnostics-sections>
      <section class="break-inside-avoid pb-5" data-wp-diagnostics-session>
        <h3 :class="HEAD"><WpIcon name="pageload" :size="14" />Session<span :class="META">{{ rows.length }} entries</span></h3>
        <div :class="BOX">
          <DiagnosticsRow
            v-for="row in rows"
            :key="row.label"
            :label="row.label"
            :value="row.value"
            :note="row.note"
            :tone="row.tone"
            :copy="row.copy"
          />
        </div>
        <CalloutBanner v-if="!ui.prefsPersistent" tone="degraded" class="mt-2">
          Web storage is unavailable in this window, so panel preferences (split positions, filters,
          timestamp format) apply for this session only.
        </CalloutBanner>
      </section>

      <section class="break-inside-avoid pb-5">
        <h3 :class="HEAD"><WpIcon name="probe" :size="14" />Extension</h3>
        <div :class="BOX">
          <DiagnosticsRow v-for="row in extensionRows" :key="row.label" :label="row.label" :value="row.value" :note="row.note" />
          <DiagnosticsRow label="theme" :value="themeChoice" :note="themeNote" data-wp-theme-row>
            <template #value>
              <SegmentedControl
                label="Panel theme"
                :model-value="themeChoice"
                :options="THEME_OPTIONS"
                @update:model-value="chooseTheme"
              />
            </template>
          </DiagnosticsRow>
        </div>
        <!-- Plain links the reader follows; the panel requests nothing. -->
        <p class="mt-2 flex flex-wrap gap-x-4 gap-y-1 px-3 text-small" data-wp-extension-links>
          <a
            v-for="link in EXTENSION_LINKS"
            :key="link.label"
            :href="link.href"
            target="_blank"
            rel="noreferrer"
            class="wp-focus rounded-badge text-text-link hover:underline"
            >{{ link.label }}</a
          >
          <!-- Beside "Report an issue": what to paste there. -->
          <CopyButton
            :value="report"
            label="Copy these diagnostics as text, without the session id, the site or page paths"
            text="Copy for a bug report"
            class="-ml-1"
            data-wp-copy-report
          />
        </p>
      </section>

      <section class="break-inside-avoid pb-5">
        <h3 :class="HEAD"><WpIcon name="server" :size="14" />Companion</h3>
        <EnvBanner v-if="isNonLocalEnv(companionEnv)" :env="companionEnv" class="mb-1" />
        <div :class="BOX" data-wp-companion>
          <DiagnosticsRow
            v-for="row in companionRows"
            :key="row.label"
            :label="row.label"
            :value="row.value"
            :note="row.note"
            :tone="companionTone(row)"
          />
          <!-- Every note the last payload carried, in its own words: a code this
               build does not know still shows its text instead of vanishing. -->
          <DiagnosticsRow
            v-for="(note, index) in companionNotes"
            :key="`${note.code}-${index}`"
            label="note"
            :value="note.code"
            :note="note.reason"
          />
          <!-- Not observed: the same possibilities the waiting Server tab lists, and the
               one command that can tell them apart. Never a diagnosis. -->
          <div v-if="!mirror.companionObserved" class="py-1.5" data-wp-not-observed-causes>
            <p class="text-small text-text-secondary">Possible causes:</p>
            <ul class="mt-0.5 flex flex-col gap-0.5">
              <li
                v-for="(cause, index) in NOT_OBSERVED_CAUSES"
                :key="index"
                class="flex gap-2 text-small text-text-secondary"
              >
                <span class="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-text-muted" />
                <span
                  ><template v-for="(part, p) in cause" :key="p"
                    ><code v-if="typeof part !== 'string'" class="font-mono">{{ part.code }}</code
                    ><template v-else>{{ part }}</template></template
                  ></span
                >
              </li>
            </ul>
            <p class="mt-1 flex items-center gap-2 text-small text-text-secondary">
              The app can tell you which:
              <code class="font-mono text-text-primary">{{ STATUS_COMMAND }}</code>
              <CopyButton :value="STATUS_COMMAND" label="Copy command" />
            </p>
          </div>
        </div>
      </section>

      <section class="break-inside-avoid pb-5">
        <h3 :class="HEAD">
          <WpIcon name="skip" :size="14" />Runtime coverage<span :class="META">{{
            coverageRows.length === 0 ? 'nothing reported' : String(coverageRows.length)
          }}</span>
        </h3>
        <div :class="BOX">
          <!-- Deliberately not "everything works": an empty set means nothing has
               SHOWN a capability to be missing, which also covers "not learned
               yet". Promising the complement is the one thing this block must
               never do. -->
          <p v-if="coverageRows.length === 0" class="py-[3px] text-small text-text-secondary">
            Nothing on this runtime has been observed to be unavailable.
          </p>
          <DiagnosticsRow
            v-for="row in coverageRows"
            :key="row.label"
            :label="row.label"
            value="unavailable"
            :note="row.note"
            tone="warning"
          />
        </div>
      </section>

      <section class="break-inside-avoid pb-5">
        <h3 :class="HEAD">
          <WpIcon name="timeline" :size="14" />Connection log<span :class="META">{{ connection.lifecycle.length }}</span>
        </h3>
        <div :class="BOX">
          <p v-if="connection.lifecycle.length === 0" class="py-[3px] text-small text-text-secondary">
            Nothing logged yet — the connection has been quiet.
          </p>
          <div
            v-for="entry in logEntries"
            :key="entry.index"
            class="grid min-h-5.5 grid-cols-[58px_14px_minmax(0,1fr)] items-center gap-x-2"
            data-wp-log-entry
          >
            <span class="font-mono text-micro tabular-nums text-text-muted">{{ absoluteTime(entry.ts) }}</span>
            <WpIcon :name="logGlyph(entry.text).icon" :size="11" :class="logGlyph(entry.text).tone" />
            <span
              class="min-w-0 py-[3px] text-small text-text-secondary"
              :class="entry.hint ? 'cursor-help' : ''"
              :title="entry.hint"
              >{{ entry.text
              }}<span v-if="entry.sync !== undefined && entry.sync.times > 1" class="text-text-muted" data-wp-log-repeats>
                · {{ entry.sync.times }} times since {{ absoluteTime(entry.sync.since) }}</span
              ><template v-if="entry.path !== undefined">
                ·
                <span class="font-mono [overflow-wrap:anywhere] text-text-primary" data-wp-log-path>{{
                  (entry.origin ?? '') + navigationPathText(entry.path, ui.prefs.maskValues)
                }}</span></template
              ></span
            >
          </div>
        </div>
      </section>
    </div>
  </div>
</template>
