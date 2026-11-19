<script setup lang="ts">
/**
 * A query row's variants: each distinct statement with its own count and
 * time, its sample, the capped-list sentence, and where the shape was first
 * seen. Shared by the Server tab's Details and the Requests detail's inline
 * expansion. Bindings and samples are masked with the panel's toggle; the
 * SQL shape, counts and origin stay.
 */
import { computed, ref } from 'vue';
import type { CompanionBinding, CompanionQueryRow } from '../../../../protocol';
import { bindingsWithheldText } from '../../viewmodel/companion';
import { lifecyclePhaseLabel, ms2 } from '../../viewmodel/server';
import MaskGlyph from '../ui/MaskGlyph.vue';
import WpIcon from '../ui/WpIcon.vue';

const props = withDefaults(
  defineProps<{
    row: CompanionQueryRow;
    masked: boolean;
    /** Where the shape was first seen — off where the facts are shown already. */
    footer?: boolean;
  }>(),
  { footer: true },
);

/** Listed variants before the rest fold into one line. */
const VARIANTS_SHOWN = 6;
const showAll = ref(false);

const fold = computed((): { from: number; to: number; once: boolean } | null => {
  if (props.row.withheld !== undefined || showAll.value) return null;
  const variants = props.row.variants;
  if (variants.length <= VARIANTS_SHOWN + 1) return null;
  const rest = variants.slice(VARIANTS_SHOWN);
  return { from: VARIANTS_SHOWN + 1, to: variants.length, once: rest.every((v) => v.count === 1) };
});

const bindingClass = (value: CompanionBinding): string => {
  if (value === null) return 'italic text-value-null';
  switch (typeof value) {
    case 'number':
      return 'text-value-number';
    case 'boolean':
      return 'text-value-boolean';
    default:
      return 'text-value-string';
  }
};
const bindingText = (value: CompanionBinding): string =>
  typeof value === 'string' ? JSON.stringify(value) : String(value);
</script>

<template>
  <div data-wp-variants>
    <div
      class="grid h-5 grid-cols-[minmax(0,1fr)_44px_64px] items-center gap-x-2.5 text-micro text-text-muted"
    >
      <span class="wp-truncate">Variants · bindings</span><span class="text-right">Count</span
      ><span class="text-right">Time</span>
    </div>

    <div
      v-if="row.withheld !== undefined"
      class="grid h-5.5 grid-cols-[minmax(0,1fr)_44px_64px] items-center gap-x-2.5 font-mono text-small"
    >
      <span class="wp-truncate font-ui italic text-value-stub">{{
        bindingsWithheldText(row)
      }}</span>
      <span class="text-right">{{ row.count }}</span>
      <span class="text-right text-text-secondary">{{ ms2(row.time_ms) }} ms</span>
    </div>

    <template v-else>
      <template
        v-for="(variant, v) in fold
          ? row.variants.slice(0, 6)
          : row.variants"
        :key="v"
      >
        <!-- Bindings wrap rather than truncate: the row is the only place they
             are shown, so a cut value would be unreadable short of Copy. The
             chip moves under them when the cell is narrow, and shortens rather
             than run over Count and Time when the cell is narrower than it. -->
        <div
          class="grid min-h-5.5 grid-cols-[minmax(0,1fr)_44px_64px] items-start gap-x-2.5 py-2 font-mono text-small"
          data-wp-variant
        >
          <span class="flex min-w-0 flex-wrap items-start gap-x-1.5 gap-y-1">
            <MaskGlyph v-if="masked" />
            <span v-else class="min-w-0 [overflow-wrap:anywhere]" data-wp-bindings
              ><template v-for="(binding, b) in variant.bindings" :key="b"
                ><span v-if="b > 0" class="text-text-muted">, </span
                ><span :class="bindingClass(binding)">{{ bindingText(binding) }}</span></template
              ><span v-if="variant.bindings.length === 0" class="text-text-muted"
                >no bindings</span
              ><span v-if="variant.truncated" class="italic text-value-stub">
                [bindings cut by the companion]</span
              ></span
            >
            <span
              v-if="variant.count >= 2"
              class="inline-flex h-4 max-w-full min-w-0 items-center gap-[3px] rounded-control border border-status-neutral-border bg-status-neutral-bg px-[5px] font-ui text-micro text-status-neutral-text"
              :title="`identical query ran ${variant.count}×`"
              ><WpIcon name="repeat" :size="9" class="shrink-0" /><span class="wp-truncate"
                >identical query ran {{ variant.count }}×</span
              ></span
            >
          </span>
          <span class="text-right">{{ variant.count }}</span>
          <span class="text-right text-text-secondary">{{ ms2(variant.time_ms) }} ms</span>
        </div>
        <!-- The sample: this variant's statement as it ran, quoted strings
             intact. Indented under its row, it needs no label. -->
        <p
          v-if="variant.sample !== undefined"
          class="pt-0.5 pb-3 pl-3 font-mono text-small [overflow-wrap:anywhere] text-text-secondary"
          title="The statement as it ran, quoted strings intact"
          data-wp-sample
        >
          <MaskGlyph v-if="masked" /><template v-else>{{ variant.sample }}</template>
        </p>
      </template>
      <button
        v-if="fold"
        type="button"
        class="wp-focus flex h-5.5 cursor-default items-center text-small text-text-muted hover:text-text-primary"
        @click="showAll = !showAll"
      >
        … {{ row.variants.length - 6 }} more variants listed
        ({{ fold!.from }} –
        {{ fold!.to }}){{
          fold!.once ? ', each ran once' : ''
        }}
      </button>
      <p
        v-if="row.variants_truncated"
        class="my-1 flex gap-1.5 rounded-control bg-surface-inset px-2 py-[3px] text-micro leading-[14px] text-text-muted"
      >
        <WpIcon name="info" :size="11" class="mt-px" />
        <span
          >{{ row.variants.length }} of {{ row.distinct }} variants listed —
          list capped at {{ row.variants.length }}, the most executed kept. Counts
          and times above stay exact ({{ row.count }} runs,
          {{ row.distinct }} different values).</span
        >
      </p>
    </template>

    <p v-if="footer" class="flex min-h-5 items-center text-micro text-text-muted [overflow-wrap:anywhere]">
      <template v-if="row.origin"
        >first seen at {{ row.origin.file
        }}{{ row.origin.line !== undefined ? `:${row.origin.line}` : ' · no line recorded' }}</template
      ><template v-else>no origin recorded</template
      ><template v-if="row.phase"> · in {{ lifecyclePhaseLabel(row.phase) }}</template
      ><template v-if="row.connection"> · connection {{ row.connection }}</template>
    </p>
  </div>
</template>
