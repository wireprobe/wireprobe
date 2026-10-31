<script setup lang="ts">
/**
 * A line built as text (`manifest.0.qty = •••`), with each glyph drawn in its
 * box while masking is on. Off, it is the text and nothing else.
 */
import { computed } from 'vue';
import { maskSegments } from '../../viewmodel/mask';
import MaskGlyph from './MaskGlyph.vue';

const props = defineProps<{ text: string; masked: boolean }>();
const segments = computed(() => (props.masked ? maskSegments(props.text) : null));
</script>

<template>
  <template v-if="segments"
    ><template v-for="(segment, index) in segments" :key="index"
      ><MaskGlyph v-if="segment.glyph" /><template v-else>{{ segment.text }}</template></template
    ></template
  ><template v-else>{{ text }}</template>
</template>
