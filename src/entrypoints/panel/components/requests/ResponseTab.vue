<script setup lang="ts">
/**
 * Response (M6.5 R1e/R1g, outcome B modernized): the response itself, full
 * width — redirect and download first, the request headers as facts, then the
 * morph HTML, shown here once and nowhere else. The exchange rail is gone.
 * Masked, the HTML is replaced whole by a fixed-height block (its height would
 * hint at its content); the size line stays.
 */
import { computed } from 'vue';
import { REDACTED_HEADER_VALUE } from '../../../../shared/requests/constants';
import { bytes } from '../../viewmodel/format';
import type { RequestRow } from '../../viewmodel/requests';
import CopyButton from '../ui/CopyButton.vue';
import MaskGlyph from '../ui/MaskGlyph.vue';
import WpIcon from '../ui/WpIcon.vue';
import ComponentHeading from './ComponentHeading.vue';

const props = defineProps<{ row: RequestRow; masked: boolean }>();

const success = computed(() => (props.row.terminal?.type === 'request:success' ? props.row.terminal : null));
const headers = computed(() => props.row.start?.headers ?? []);
const redirects = computed(() =>
  (success.value?.entries ?? []).filter((e) => e.redirect !== undefined).map((e) => ({ url: e.redirect!, viaNavigate: e.redirectUsingNavigate === true })),
);
const downloads = computed(() => (success.value?.entries ?? []).filter((e) => e.download !== undefined).map((e) => e.download!));
const htmlEntry = computed(() => (success.value?.entries ?? []).find((e) => e.htmlExcerpt !== undefined) ?? null);
/** Every entry's HTML size, so a degraded capture that kept no excerpt still says how much there was. */
const htmlTotal = computed(() =>
  (success.value?.entries ?? []).reduce((n, e) => n + (typeof e.effects?.['htmlBytes'] === 'number' ? (e.effects['htmlBytes'] as number) : 0), 0),
);
const excerptBytes = computed(() => (htmlEntry.value?.htmlExcerpt === undefined ? 0 : new TextEncoder().encode(htmlEntry.value.htmlExcerpt).length));
const truncated = computed(() => excerptBytes.value < htmlTotal.value);
/** The component the response is for: the one whose HTML came back, else the first. */
const component = computed(() => {
  const id = htmlEntry.value?.componentId ?? success.value?.entries[0]?.componentId ?? props.row.start?.entries[0]?.componentId ?? null;
  const name =
    props.row.start?.entries.find((e) => e.componentId === id)?.name ?? success.value?.entries.find((e) => e.componentId === id)?.name ?? null;
  return { id, name };
});
</script>

<template>
  <div class="min-h-0 flex-1 overflow-auto" data-wp-response>
    <ComponentHeading :name="component.name" :id="component.id" what="what came back">
      <template v-if="htmlTotal > 0" #end>
        <WpIcon name="html" :size="11" class="text-kind-html" />
        <span class="font-mono text-micro text-text-muted">{{ bytes(htmlTotal) }} HTML</span>
      </template>
    </ComponentHeading>
    <div class="px-3 py-2">
    <div v-if="redirects.length > 0 || downloads.length > 0" class="mb-2 flex flex-col gap-1">
      <p v-for="(redirect, i) in redirects" :key="`r${i}`" class="flex items-center gap-1.5 rounded-control bg-surface-inset px-2 py-1 text-small text-text-secondary" data-wp-redirect>
        <WpIcon name="redirect" :size="12" class="text-kind-html" />A redirect was returned:
        <MaskGlyph v-if="masked" /><span v-else class="wp-truncate font-mono">{{ redirect.url }}</span>
        <span v-if="redirect.viaNavigate" class="text-text-muted">· via navigate</span>
      </p>
      <p v-for="(download, i) in downloads" :key="`d${i}`" class="flex items-center gap-1.5 rounded-control bg-surface-inset px-2 py-1 text-small text-text-secondary" data-wp-download>
        <WpIcon name="download" :size="12" class="text-kind-html" />A file download was returned:
        <MaskGlyph v-if="masked && download.name !== undefined" /><span v-else class="font-mono">{{ download.name ?? '(unnamed)' }}</span>
        <span v-if="download.contentType" class="text-text-muted">· {{ download.contentType }}</span>
      </p>
    </div>

    <p class="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-small" data-wp-headers>
      <span class="flex items-center gap-1.5 text-micro font-semibold uppercase tracking-[0.08em] text-text-muted"
        ><WpIcon name="headers" :size="12" class="text-kind-html" />Headers</span
      >
      <span v-if="headers.length === 0" class="text-micro text-text-muted">No headers retained.</span>
      <span v-for="(header, h) in headers" :key="h" class="font-mono text-micro">
        <span class="text-text-secondary">{{ header.name }}:</span>
        <MaskGlyph v-if="masked && header.value !== REDACTED_HEADER_VALUE" /><span v-else class="text-text-primary"> {{ header.value }}</span>
      </span>
    </p>

    <template v-if="htmlEntry?.htmlExcerpt">
      <p class="mt-2 flex items-center gap-2">
        <span class="flex items-center gap-1.5 rounded-control bg-surface-inset px-2 py-[3px] text-micro text-text-secondary">
          <WpIcon name="html" :size="11" class="text-kind-html" />
          <template v-if="truncated">showing the first {{ bytes(excerptBytes) }} of {{ bytes(htmlTotal) }}</template>
          <template v-else>complete response HTML · {{ bytes(htmlTotal) }}</template>
        </span>
        <CopyButton v-if="!masked" :value="htmlEntry.htmlExcerpt" :label="truncated ? 'Copy the captured HTML excerpt' : 'Copy the response HTML'" />
      </p>
      <div v-if="masked" class="wp-mask-block mt-1 flex flex-col items-center gap-1 rounded-control border border-border-strong px-2 py-3.5 text-small text-text-muted" data-wp-html-masked>
        <MaskGlyph />
        <span v-if="truncated">Response HTML masked — {{ bytes(excerptBytes) }} excerpt of {{ bytes(htmlTotal) }}</span>
        <span v-else>Response HTML masked — {{ bytes(htmlTotal) }}</span>
      </div>
      <pre
        v-else
        class="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere] rounded-control bg-surface-inset px-2 py-1.5 font-mono text-micro leading-[1.55] text-text-secondary"
        >{{ htmlEntry.htmlExcerpt }}</pre
      >
    </template>
    <p v-else-if="success" class="mt-2 flex items-center gap-1.5 text-small text-text-muted">
      <WpIcon name="html" :size="12" class="text-kind-html" />{{ htmlTotal > 0 ? `${bytes(htmlTotal)} of HTML; the excerpt was not kept (capture limit).` : 'no HTML in this response' }}
    </p>
    <p v-else class="mt-2 text-small text-text-muted">{{ row.terminal ? 'the request failed — no response body' : 'no response yet' }}</p>
    </div>
  </div>
</template>
