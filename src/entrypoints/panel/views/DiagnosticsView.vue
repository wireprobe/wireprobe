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
 */
import { computed } from 'vue';
import type { RuntimeCoverageKey } from '../../../protocol';
import { DICTIONARY_RELEASES, resolveRuntimeRelease } from '../viewmodel/runtime-release';
import CalloutBanner from '../components/ui/CalloutBanner.vue';
import CopyButton from '../components/ui/CopyButton.vue';
import PulseDot from '../components/ui/PulseDot.vue';
import SectionHeader from '../components/ui/SectionHeader.vue';
import EnvBanner from '../components/server/EnvBanner.vue';
import { isNonLocalEnv } from '../viewmodel/server';
import { useConnectionStore } from '../stores/connection';
import { useMirrorStore } from '../stores/mirror';
import { useUiStore } from '../stores/ui';
import { absoluteTime, bytes } from '../viewmodel/format';
import {
  ACCEPTED_CONTRACTS,
  companionDiagnostics,
  NOT_OBSERVED_CAUSES,
  STATUS_COMMAND,
  companionLivewireRelease,
} from '../viewmodel/companion';
import { BUILD_TARGET, extensionVersion } from '../extension-info';

const connection = useConnectionStore();
const mirror = useMirrorStore();
const ui = useUiStore();

/**
 * Newest first, like every other list in the panel — the entry you are
 * waiting for is the one that just arrived, and on a long-lived panel it
 * would otherwise be off the bottom of a scrolled log.
 *
 * The store stays append-only; the reversal is presentation. Each row keeps
 * its INSERTION index as its key: the log is only ever appended to, so that
 * index never changes for an entry, while a position key in a reversed list
 * would shift under every row on each new line.
 */
const logEntries = computed(() =>
  connection.lifecycle.map((entry, index) => ({ ...entry, index })).reverse(),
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
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col overflow-auto bg-surface-panel">
    <SectionHeader title="Session" :meta="`${rows.length} entries`" />
    <div class="px-2.5 py-1">
      <div v-for="row in rows" :key="row.label" class="flex h-5.5 items-center gap-2">
        <span class="w-[130px] shrink-0 text-small text-text-secondary">{{ row.label }}</span>
        <span class="shrink-0 font-mono text-small tabular-nums">{{ row.value }}</span>
        <span v-if="row.note" class="wp-truncate text-small text-text-muted">{{ row.note }}</span>
        <CopyButton
          v-if="row.copy"
          :value="row.copy"
          :label="`Copy ${row.label}`"
          class="ml-auto"
        />
      </div>
    </div>

    <CalloutBanner v-if="!ui.prefsPersistent" tone="degraded" class="mx-2.5 mb-2">
      Web storage is unavailable in this window, so panel preferences (split positions, filters,
      timestamp format) apply for this session only.
    </CalloutBanner>

    <SectionHeader title="Extension" />
    <div class="px-2.5 py-1">
      <div v-for="row in extensionRows" :key="row.label" class="flex h-5.5 items-center gap-2">
        <span class="w-[130px] shrink-0 text-small text-text-secondary">{{ row.label }}</span>
        <span class="shrink-0 font-mono text-small tabular-nums">{{ row.value }}</span>
        <span v-if="row.note" class="wp-truncate text-small text-text-muted">{{ row.note }}</span>
      </div>
    </div>

    <SectionHeader title="Companion" />
    <EnvBanner v-if="isNonLocalEnv(companionEnv)" :env="companionEnv" />
    <div class="px-2.5 py-1" data-wp-companion>
      <div v-for="row in companionRows" :key="row.label" class="flex h-5.5 items-center gap-2">
        <span class="w-[130px] shrink-0 text-small text-text-secondary">{{ row.label }}</span>
        <span class="shrink-0 font-mono text-small tabular-nums">{{ row.value }}</span>
        <span v-if="row.note" class="wp-truncate text-small text-text-muted">{{ row.note }}</span>
      </div>
      <!-- Every note the last payload carried, in its own words: a code this
           build does not know still shows its text instead of vanishing. -->
      <div
        v-for="(note, index) in companionNotes"
        :key="`${note.code}-${index}`"
        class="flex h-5.5 items-center gap-2"
      >
        <span class="w-[130px] shrink-0 text-small text-text-secondary">note</span>
        <span class="shrink-0 font-mono text-small">{{ note.code }}</span>
        <span class="wp-truncate text-small text-text-muted" :title="note.reason">{{
          note.reason
        }}</span>
      </div>
      <!-- Not observed: the same possibilities the locked tab lists, and the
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

    <SectionHeader
      title="Runtime coverage"
      :meta="coverageRows.length === 0 ? 'nothing reported' : String(coverageRows.length)"
    />
    <div class="px-2.5 py-1">
      <!-- Deliberately not "everything works": an empty set means nothing has
           SHOWN a capability to be missing, which also covers "not learned
           yet". Promising the complement is the one thing this block must
           never do. -->
      <p v-if="coverageRows.length === 0" class="py-2 text-body text-text-secondary">
        Nothing on this runtime has been observed to be unavailable.
      </p>
      <div v-for="row in coverageRows" :key="row.label" class="flex h-5.5 items-center gap-2">
        <span class="w-[130px] shrink-0 text-small text-text-secondary">{{ row.label }}</span>
        <span class="shrink-0 font-mono text-small">unavailable</span>
        <span class="wp-truncate text-small text-text-muted">{{ row.note }}</span>
      </div>
    </div>

    <SectionHeader title="Connection log" :meta="String(connection.lifecycle.length)" />
    <div class="px-2.5 py-1">
      <p v-if="connection.lifecycle.length === 0" class="py-2 text-body text-text-secondary">
        Nothing logged yet — the connection has been quiet.
      </p>
      <div v-for="entry in logEntries" :key="entry.index" class="flex h-5.5 items-center gap-2">
        <span class="w-[82px] shrink-0 font-mono text-micro tabular-nums text-text-muted">{{
          absoluteTime(entry.ts)
        }}</span>
        <PulseDot tone="bg-status-neutral-text" :size="6" />
        <span
          class="wp-truncate text-small text-text-secondary"
          :class="entry.hint ? 'cursor-help' : ''"
          :title="entry.hint"
          >{{ entry.text }}</span
        >
      </div>
    </div>
  </div>
</template>
