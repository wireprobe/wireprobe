<script setup lang="ts">
/**
 * Where an event came from (M6.6, decision B): a glyph and a word in muted
 * text — no outline, no hue. The event itself carries the colour (`event`
 * icon, `kind-event` name); its source never does, so the panel's one
 * "where it came from" family is not shadowed by a second one. The three
 * sources stay distinct (own glyph, own word, own filter) and nothing here
 * says one caused another (M5 §3).
 */
import WpIcon from './WpIcon.vue';
import type { IconName } from './icons';
import type { Provenance } from './types';

withDefaults(defineProps<{ provenance: Provenance; long?: boolean }>(), { long: false });

const GLYPH: Record<Provenance, IconName> = { server: 'server', dom: 'dom', lifecycle: 'flag' };
const SHORT: Record<Provenance, string> = { server: 'server', dom: 'DOM', lifecycle: 'lifecycle' };
const LONG: Record<Provenance, string> = { server: 'server-driven', dom: 'DOM CustomEvent', lifecycle: 'lifecycle' };
</script>

<template>
  <span
    class="inline-flex shrink-0 items-center gap-1 text-small whitespace-nowrap text-text-muted"
    :title="LONG[provenance]"
    :data-wp-source="provenance"
  >
    <WpIcon :name="GLYPH[provenance]" :size="11" />{{ long ? LONG[provenance] : SHORT[provenance] }}
  </span>
</template>
