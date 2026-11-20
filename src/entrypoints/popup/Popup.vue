<script setup lang="ts">
/**
 * The toolbar button's popup: whether Livewire was detected on this tab, and
 * how to reach the panel. An extension cannot open DevTools itself, so the
 * popup names the way there.
 */
import PulseDot from '../panel/components/ui/PulseDot.vue';
import WpMark from '../panel/components/ui/WpMark.vue';
import { popupState } from './state';

const state = popupState(window.location.search, navigator.userAgent);
const KEY = 'rounded-badge border border-border-strong bg-surface-raised px-1 font-mono text-small text-text-primary';
</script>

<template>
  <main class="flex w-72 flex-col gap-2.5 bg-surface-panel p-4 text-body text-text-secondary">
    <h1 class="flex items-center gap-2 text-title font-semibold tracking-[-0.02em] text-text-primary">
      <WpMark :size="26" />Wireprobe
    </h1>
    <p class="flex items-center gap-1.5 font-medium text-text-primary" data-wp-popup-status>
      <PulseDot :tone="state.version ? 'bg-accent' : 'bg-text-disabled'" :size="6" />
      <template v-if="state.version">Livewire v{{ state.version }} detected on this page</template>
      <template v-else>No Livewire 3 or 4 detected on this page</template>
    </p>
    <p v-if="state.version">
      Open DevTools (<kbd :class="KEY">{{ state.shortcut }}</kbd
      >) and choose the <strong class="font-semibold text-text-primary">Wireprobe</strong> tab.
    </p>
    <p v-else>
      On a page that runs Livewire this icon turns green and shows the version. Then open DevTools (<kbd
        :class="KEY"
        >{{ state.shortcut }}</kbd
      >) and choose the <strong class="font-semibold text-text-primary">Wireprobe</strong> tab.
    </p>
  </main>
</template>
