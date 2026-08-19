<script setup lang="ts">
/**
 * Provenance badge (M5 §3) — outlined shape + word, NEVER filled, so it can
 * never be mistaken for a status chip. The three sources are different kinds
 * of fact: server-driven dispatches, DOM CustomEvents, and lifecycle events
 * are never merged and no visual language may imply one caused another.
 */
import WpIcon from './WpIcon.vue';
import type { IconName } from './icons';

export type Provenance = 'server' | 'dom' | 'lifecycle';

withDefaults(defineProps<{ provenance: Provenance; long?: boolean }>(), { long: false });

const GLYPH: Record<Provenance, IconName> = {
  server: 'server',
  dom: 'dom',
  lifecycle: 'flag',
};

const SHORT: Record<Provenance, string> = {
  server: 'server',
  dom: 'DOM',
  lifecycle: 'lifecycle',
};

const LONG: Record<Provenance, string> = {
  server: 'server-driven',
  dom: 'DOM CustomEvent',
  lifecycle: 'lifecycle',
};

const TONE_CLASS: Record<Provenance, string> = {
  server: 'border-prov-server-border text-prov-server',
  dom: 'border-prov-dom-border text-prov-dom',
  lifecycle: 'border-prov-lifecycle-border text-prov-lifecycle',
};
</script>

<template>
  <span
    class="inline-flex h-4.5 shrink-0 items-center gap-1 rounded-control border pl-[5px] pr-[7px] text-small"
    :class="TONE_CLASS[provenance]"
    :title="LONG[provenance]"
  >
    <WpIcon :name="GLYPH[provenance]" :size="10" />
    {{ long ? LONG[provenance] : SHORT[provenance] }}
  </span>
</template>
