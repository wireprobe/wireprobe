<script setup lang="ts">
/**
 * Response (M6.5 R1e/R1g, outcome B modernized): what came back, full width.
 * The request's own facts first — redirect and download, then the headers as
 * one band — and then one section per component under the shared heading,
 * each with its morph HTML, shown here once and nowhere else. Masked, an HTML
 * excerpt is replaced whole by a fixed-height block (its height would hint at
 * its content); the size line stays.
 */
import { computed } from 'vue';
import type { RequestSuccessEntry } from '../../../../protocol';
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

const htmlOf = (entry: RequestSuccessEntry): number =>
  typeof entry.effects?.['htmlBytes'] === 'number' ? (entry.effects['htmlBytes'] as number) : 0;
const nameOf = (entry: RequestSuccessEntry): string | null =>
  entry.name ?? props.row.start?.entries.find((e) => e.componentId === entry.componentId)?.name ?? null;

/** One section per component the response carried, with its HTML when any came back. */
const sections = computed(() =>
  (success.value?.entries ?? []).map((entry) => {
    const total = htmlOf(entry);
    const excerpt = entry.htmlExcerpt;
    const excerptBytes = excerpt === undefined ? 0 : new TextEncoder().encode(excerpt).length;
    return { entry, name: nameOf(entry), total, excerpt, excerptBytes, truncated: excerpt !== undefined && excerptBytes < total };
  }),
);
</script>

<template>
  <div class="min-h-0 flex-1 overflow-auto" data-wp-response>
    <!-- The request's own facts: one band, as the component headings below. -->
    <div class="flex min-h-6.5 shrink-0 flex-wrap items-center gap-x-3 gap-y-0.5 border-b border-border-subtle bg-surface-inset px-3 py-1 text-small" data-wp-headers>
      <span class="flex items-center gap-1.5 text-micro font-semibold uppercase tracking-[0.08em] text-text-muted"
        ><WpIcon name="headers" :size="12" class="text-kind-html" />Headers</span
      >
      <span v-if="headers.length === 0" class="text-micro text-text-muted">No headers retained.</span>
      <span v-for="(header, h) in headers" :key="h" class="font-mono text-micro">
        <span class="text-text-secondary">{{ header.name }}:</span>
        <MaskGlyph v-if="masked && header.value !== REDACTED_HEADER_VALUE" /><span v-else class="text-text-primary"> {{ header.value }}</span>
      </span>
    </div>
    <div v-if="redirects.length > 0 || downloads.length > 0" class="flex flex-col gap-1 border-b border-border-subtle px-3 py-2">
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

    <p v-if="!success" class="px-3 py-2 text-small text-text-muted">{{ row.terminal ? 'the request failed — no response body' : 'no response yet' }}</p>

    <section v-for="(section, s) in sections" :key="`${row.requestId}-r${s}`" data-wp-response-component>
      <ComponentHeading :name="section.name" :id="section.entry.componentId ?? null" what="what came back">
        <template v-if="section.total > 0" #end>
          <WpIcon name="html" :size="11" class="text-kind-html" />
          <span class="font-mono text-micro text-text-muted">{{ bytes(section.total) }} HTML</span>
        </template>
      </ComponentHeading>
      <div class="px-3 py-2">
        <template v-if="section.excerpt">
          <p class="flex items-center gap-2">
            <span class="flex items-center gap-1.5 rounded-control bg-surface-inset px-2 py-[3px] text-micro text-text-secondary">
              <WpIcon name="html" :size="11" class="text-kind-html" />
              <template v-if="section.truncated">showing the first {{ bytes(section.excerptBytes) }} of {{ bytes(section.total) }}</template>
              <template v-else>complete response HTML · {{ bytes(section.total) }}</template>
            </span>
            <CopyButton
              v-if="!masked"
              :value="section.excerpt"
              :label="section.truncated ? 'Copy the captured HTML excerpt' : 'Copy the response HTML'"
            />
          </p>
          <div
            v-if="masked"
            class="wp-mask-block mt-1 flex flex-col items-center gap-1 rounded-control border border-border-strong px-2 py-3.5 text-small text-text-muted"
            data-wp-html-masked
          >
            <MaskGlyph />
            <span v-if="section.truncated">Response HTML masked — {{ bytes(section.excerptBytes) }} excerpt of {{ bytes(section.total) }}</span>
            <span v-else>Response HTML masked — {{ bytes(section.total) }}</span>
          </div>
          <pre
            v-else
            class="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere] rounded-control bg-surface-inset px-2 py-1.5 font-mono text-micro leading-[1.55] text-text-secondary"
            >{{ section.excerpt }}</pre
          >
        </template>
        <p v-else class="flex items-center gap-1.5 text-small text-text-muted">
          <WpIcon name="html" :size="12" class="text-kind-html" />{{
            section.total > 0 ? `${bytes(section.total)} of HTML; the excerpt was not kept (capture limit).` : 'no HTML for this component in this response'
          }}
        </p>
      </div>
    </section>
  </div>
</template>
