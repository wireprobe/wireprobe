<script setup lang="ts">
/**
 * Validation errors under the property they refer to (M6.3 §2), in the
 * existing error tone, with the failed rule where the payload carries one and
 * no placeholder where it does not. Masked, a message becomes the glyph —
 * messages interpolate submitted input — and the rule names stay.
 */
import type { CompanionValidationEntry } from '../../../protocol';
import MaskGlyph from './ui/MaskGlyph.vue';
import WpIcon from './ui/WpIcon.vue';

defineProps<{
  entries: readonly CompanionValidationEntry[];
  masked: boolean;
  /** Show each entry's key: it attached to a shallower path, or to none. */
  showKey?: boolean;
}>();
</script>

<template>
  <div class="flex flex-col font-ui" data-wp-validation>
    <template v-for="(entry, e) in entries" :key="`${entry.key}-${e}`">
      <p
        v-for="(message, m) in entry.messages.length > 0 ? entry.messages : ['']"
        :key="m"
        class="flex min-h-[18px] items-center gap-1 text-micro text-status-error-text"
      >
        <WpIcon name="x" :size="10" />
        <span v-if="showKey" class="shrink-0 font-mono text-text-secondary">{{ entry.key }}:</span>
        <template v-if="message === ''">
          <span class="text-text-muted">failed validation</span>
        </template>
        <template v-else-if="masked">
          <MaskGlyph error />
          <span class="text-text-muted">validation message masked</span>
        </template>
        <span v-else class="wp-truncate" :title="message">{{ message }}</span>
        <span v-if="entry.rules && entry.rules.length > 0 && m === 0" class="shrink-0 text-text-muted"
          >· rule <span class="font-mono">{{ entry.rules.join(', ') }}</span></span
        >
      </p>
    </template>
  </div>
</template>
