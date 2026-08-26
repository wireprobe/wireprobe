<script setup lang="ts">
/**
 * Vertical split — a top pane over a bottom one, with a draggable divider
 * (M5.2 §4, direction B).
 *
 * Written for the Components detail pane, where State and Alpine scopes both
 * want the pane's full width and have to negotiate its height. The horizontal
 * `SplitPane` could not be reused: it owns master-detail behaviour — a back
 * bar, a crumb, a selection — that has no meaning between two sections of the
 * same view.
 *
 * HEIGHT DECIDES, exactly the way `RAIL_BESIDE_WIDTH` lets width decide for
 * the rail. The panel's reference frame is 1100–1600 × 280–450 (DevTools
 * docked to the bottom), and two 150px panes there help nobody: below
 * `SPLIT_STACKED_HEIGHT` the divider disappears and both slots join ONE
 * scrolling column, which is the layout that frame actually wants.
 *
 * Collapsing the bottom pane leaves its header visible and gives every
 * remaining pixel to the top — the "I am not looking at Alpine right now"
 * state, which must cost one click and no scrolling.
 */
import { computed, ref } from 'vue';
import { SPLIT_STACKED_HEIGHT, useContainerHeight } from './use-container-width';

const MIN_PANE = 96;
/** Height of the separator band, which the top pane's ceiling must allow for. */
const DIVIDER = 7;

const props = withDefaults(
  defineProps<{
    /** Height of the TOP pane, in px — a panel-local pref. */
    modelValue: number;
    label: string;
    /** Bottom pane collapsed to its own header. */
    collapsed?: boolean;
    /** Never split, whatever the height — the caller is already a single
     * scrolling column (the narrow master-detail stack). */
    forceStacked?: boolean;
  }>(),
  { collapsed: false, forceStacked: false },
);

const emit = defineEmits<{ 'update:modelValue': [number] }>();

const host = ref<HTMLElement | null>(null);
const { height: hostHeight, bind } = useContainerHeight();
const dragging = ref(false);

/** One scroll instead of two panes when the pane is short (see the header). */
const stacked = computed(() => props.forceStacked || hostHeight.value < SPLIT_STACKED_HEIGHT);
const split = computed(() => !stacked.value && !props.collapsed);

// The divider may not eat the pane: whatever the stored preference says, the
// bottom pane keeps room to be a pane.
const topHeight = computed(() => {
  const ceiling = Math.max(MIN_PANE, hostHeight.value - MIN_PANE - 26 - DIVIDER);
  return Math.min(Math.max(props.modelValue, MIN_PANE), ceiling);
});

function mount(element: HTMLElement | null): void {
  host.value = element;
  bind(element);
}

function startDrag(event: PointerEvent): void {
  if (!split.value) return;
  const origin = host.value?.getBoundingClientRect().top ?? 0;
  dragging.value = true;
  const target = event.currentTarget as HTMLElement;
  target.setPointerCapture(event.pointerId);

  const move = (moveEvent: PointerEvent): void => {
    emit('update:modelValue', Math.round(moveEvent.clientY - origin - DIVIDER / 2));
  };
  const stop = (): void => {
    dragging.value = false;
    target.removeEventListener('pointermove', move);
    target.removeEventListener('pointerup', stop);
    target.removeEventListener('pointercancel', stop);
  };
  target.addEventListener('pointermove', move);
  target.addEventListener('pointerup', stop);
  target.addEventListener('pointercancel', stop);
}

/** The divider is focusable, so it must be operable from the keyboard. */
function nudge(delta: number): void {
  emit('update:modelValue', topHeight.value + delta);
}
</script>

<template>
  <div
    :ref="(el) => mount(el as HTMLElement | null)"
    class="flex min-h-0 min-w-0 flex-1 flex-col"
    :class="stacked ? 'overflow-auto' : ''"
    data-wp-stacked-split
  >
    <!-- Top: a sized pane when split; the whole pane when the bottom is shut;
         part of the single scrolling column when stacked. That third case is
         the only one where it may size to its content. -->
    <div
      class="flex min-w-0 flex-col"
      :class="split ? 'min-h-0 shrink-0' : stacked ? 'shrink-0' : 'min-h-0 flex-1'"
      :style="split ? { height: `${topHeight}px` } : undefined"
    >
      <slot name="top" />
    </div>

    <!-- A HAIRLINE THAT IS NOT A 1px TARGET. The divider occupies 7px and
         draws a 1px rule inside it, so the thing you see is a hairline and the
         thing you grab is a band. Field-reported: the 1px version was hard to
         hit and worse on the second attempt, because growing on hover moved
         the layout out from under the pointer. Nothing here changes size —
         only colour — so the target stays exactly where the cursor found it.
         `touch-action: none` keeps pointer capture from losing the drag to a
         scroll gesture. -->
    <!-- A GROOVE WITH A GRIP, not a hairline. 7px of target (the band is
         border-box, so the rules are its own edges), a recessed ground, and a
         grip mark that is ALWAYS visible — a resize affordance that appears
         only on hover is discoverable only by accident, and the 1px version
         was also hard to hit and moved on approach. Nothing changes size on
         hover; only the grip takes the accent. -->
    <div
      v-if="split"
      role="separator"
      tabindex="0"
      :aria-label="`Resize ${label}`"
      aria-orientation="horizontal"
      class="wp-focus group relative flex h-[7px] shrink-0 cursor-row-resize touch-none items-center justify-center border-y border-border-subtle bg-surface-app"
      @pointerdown="startDrag"
      @keydown.up.prevent="nudge(-24)"
      @keydown.down.prevent="nudge(24)"
    >
      <span
        class="wp-transition pointer-events-none flex h-[7px] w-[22px] flex-col justify-between"
        :class="dragging ? 'text-accent' : 'text-border-strong group-hover:text-accent'"
      >
        <span class="h-px w-full bg-current" />
        <span class="h-px w-full bg-current" />
        <span class="h-px w-full bg-current" />
      </span>
    </div>

    <div
      class="flex min-w-0 flex-col"
      :class="split ? 'min-h-0 flex-1 border-t border-border-subtle' : 'shrink-0 border-t border-border-subtle'"
    >
      <slot name="bottom" />
    </div>
  </div>
</template>
