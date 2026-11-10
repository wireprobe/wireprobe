<script setup lang="ts">
/**
 * Server effects (M6.3 decision I): the jobs, mail and notifications the
 * request dispatched — class names and queues only; the payload carries no
 * body, recipient or argument to show. An unknown type renders as its text.
 */
import { computed } from 'vue';
import type { CompanionPayload } from '../../../../protocol';
import { effectNotes } from '../../viewmodel/server';
import WpIcon from '../ui/WpIcon.vue';
import { effectIcon } from './effect-icon';

const props = defineProps<{ data: CompanionPayload }>();

const effects = computed(() =>
  (props.data.components ?? []).flatMap((component, c) =>
    (component.effects ?? []).map((effect, e) => ({
      key: `${c}:${e}`,
      effect,
      component: component.name ?? 'component',
    })),
  ),
);
const notes = computed(() => effectNotes(props.data));
</script>

<template>
  <section class="min-w-0" data-wp-effects>
    <div
      class="flex h-6.5 shrink-0 items-center gap-2 border-b border-border-subtle px-3 whitespace-nowrap"
    >
      <WpIcon name="job" :size="13" class="shrink-0 text-kind-server" />
      <span class="text-micro font-semibold uppercase tracking-[0.08em] text-text-muted">Effects</span>
      <span class="wp-truncate text-micro tabular-nums text-text-muted">{{
        effects.length === 0 ? '0' : `${effects.length} · dispatched during this request`
      }}</span>
    </div>
    <p
      v-for="(note, index) in notes"
      :key="`${note.code}-${index}`"
      class="mx-3 my-1.5 flex gap-1.5 rounded-control bg-surface-inset px-2 py-[3px] text-micro leading-[14px] text-text-muted"
      data-wp-companion-note
    >
      <WpIcon name="info" :size="11" class="mt-px" />
      <span>{{ note.reason }}</span>
    </p>
    <p v-if="effects.length === 0" class="flex h-6 items-center px-3 text-small text-text-muted">
      No jobs, mail or notifications reported for this request.
    </p>
    <div
      v-for="item in effects"
      :key="item.key"
      class="flex h-6 items-center gap-2 px-3 text-small whitespace-nowrap"
      data-wp-effect
    >
      <WpIcon :name="effectIcon(item.effect.type)" :size="12" class="shrink-0 text-kind-server" />
      <span class="w-[64px] shrink-0 text-micro text-text-muted" data-wp-effect-type>{{ item.effect.type }}</span>
      <span class="wp-truncate font-mono" :title="item.effect.name">{{ item.effect.name }}</span>
      <template v-if="item.effect.queue !== undefined">
        <span class="shrink-0 text-micro text-text-muted">queue</span>
        <span class="shrink-0 font-mono text-text-secondary">{{ item.effect.queue }}</span>
      </template>
      <span class="ml-auto shrink-0 font-mono text-micro text-text-muted">{{ item.component }}</span>
    </div>
    <div class="h-1.5" />
  </section>
</template>
