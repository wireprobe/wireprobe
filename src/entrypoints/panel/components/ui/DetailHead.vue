<script setup lang="ts">
/**
 * A detail's head (fresh look, Studio): an eyebrow that says what kind of
 * thing this is, the title in the display size with its badges, a line under
 * it (`sub`), the view's actions at the right of the title (`actions`), and a
 * strip of facts between two rules. In a short panel
 * (DevTools docked to the bottom) the head folds onto one line and the facts
 * read as label-value pairs.
 */
import type { IconName } from './icons';
import { panelFrame } from './panel-frame';
import WpIcon from './WpIcon.vue';

export interface DetailFact {
  label: string;
  value: string;
  unit?: string;
  /** A text colour token class for the value (`text-status-warning-text`). */
  tone?: string;
  title?: string;
}

withDefaults(defineProps<{ eyebrow: string; icon?: IconName; facts?: DetailFact[] }>(), {
  icon: undefined,
  facts: () => [],
});
</script>

<template>
  <div class="shrink-0" data-wp-detail-head>
    <template v-if="!panelFrame.short">
      <div class="px-4 pt-4 pb-3">
        <div class="mb-1.5 flex items-center gap-1.5 text-micro uppercase tracking-[0.08em] text-text-muted" data-wp-detail-eyebrow>
          <WpIcon v-if="icon" :name="icon" :size="13" />
          <span class="wp-truncate">{{ eyebrow }}</span>
          <span class="flex-1" />
          <span class="flex shrink-0 items-center gap-2 normal-case tracking-normal"><slot name="eyebrow-end" /></span>
        </div>
        <div class="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
          <h3 class="m-0 min-w-0 max-w-full wp-truncate font-mono text-display font-semibold tracking-[-0.03em]" data-wp-detail-title>
            <slot name="title" />
          </h3>
          <slot name="badges" />
          <span v-if="$slots.actions" class="ml-auto flex shrink-0 items-center gap-1"><slot name="actions" /></span>
        </div>
        <div v-if="$slots.sub" class="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-small text-text-muted">
          <slot name="sub" />
        </div>
      </div>
      <div
        v-if="facts.length > 0"
        class="mx-4 mb-3 grid grid-cols-[repeat(auto-fit,minmax(62px,1fr))] gap-y-2 border-y border-border-subtle py-2.5"
        data-wp-detail-facts
      >
        <div
          v-for="(fact, index) in facts"
          :key="fact.label"
          class="min-w-0"
          :class="index === 0 ? '' : 'border-l border-border-subtle pl-3'"
          :title="fact.title"
        >
          <span class="mb-0.5 block wp-truncate text-micro text-text-muted">{{ fact.label }}</span>
          <span class="block wp-truncate font-mono text-title font-medium tabular-nums" :class="fact.tone"
            >{{ fact.value }}<span v-if="fact.unit" class="text-small font-normal text-text-muted">{{ ` ${fact.unit}` }}</span></span
          >
        </div>
      </div>
    </template>

    <template v-else>
      <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-1.5">
        <span class="flex shrink-0 items-center gap-1.5 text-micro uppercase tracking-[0.08em] text-text-muted" data-wp-detail-eyebrow>
          <WpIcon v-if="icon" :name="icon" :size="12" />{{ eyebrow }}
        </span>
        <span class="flex min-w-0 items-center gap-2">
          <h3 class="m-0 min-w-0 wp-truncate font-mono text-emphasis font-semibold" data-wp-detail-title><slot name="title" /></h3>
          <slot name="badges" />
        </span>
        <span v-if="$slots.sub" class="flex min-w-0 items-center gap-x-2 text-micro text-text-muted"><slot name="sub" /></span>
        <span class="ml-auto flex shrink-0 items-center gap-2"><slot name="eyebrow-end" /><slot name="actions" /></span>
      </div>
      <div
        v-if="facts.length > 0"
        class="mx-3 flex flex-wrap gap-x-4 gap-y-0.5 border-t border-border-subtle py-1"
        data-wp-detail-facts
      >
        <span v-for="fact in facts" :key="fact.label" class="flex items-baseline gap-1.5 whitespace-nowrap" :title="fact.title">
          <span class="text-micro text-text-muted">{{ fact.label }}</span>
          <span class="font-mono text-small tabular-nums" :class="fact.tone"
            >{{ fact.value }}<span v-if="fact.unit" class="text-micro text-text-muted">{{ ` ${fact.unit}` }}</span></span
          >
        </span>
      </div>
    </template>
  </div>
</template>
