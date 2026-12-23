<script setup lang="ts">
/**
 * A component's name in a row that may be too narrow for it. A class name
 * (`App\Filament\Resources\Shop\Orders\Pages\ListOrders`) or a dotted one
 * (`shop.orders.list-orders`) is told apart by its last segment, so the row
 * cuts the part before it and keeps the segment:
 * `App\Filament\Re…\ListOrders`. Only when the segment alone is too wide is
 * it cut too.
 *
 * The text in the page is the whole name, unbroken: the cut is the style's
 * (`.wp-name` in style.css), so a search and a copy get the name as it is.
 * The full name is the tooltip as well. A browser reads two boxes as two
 * words, so a name in two parts carries itself as its label: the row it is
 * in is then announced with the name whole.
 *
 * The style reserves the tail's width in `ch`, which is exact in the
 * monospace face every name is set in.
 */
import { computed } from 'vue';
import { splitName } from '../../viewmodel/format';

const props = defineProps<{ name: string }>();
const parts = computed(() => splitName(props.name));
</script>

<template>
  <span
    class="wp-name"
    :title="name"
    :aria-label="parts.head ? name : undefined"
    :style="{ '--wp-name-tail': parts.tail.length }"
    data-wp-name
    ><span v-if="parts.head" class="wp-name-head">{{ parts.head }}</span
    ><span class="wp-name-tail">{{ parts.tail }}</span></span
  >
</template>
