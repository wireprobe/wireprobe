<script setup lang="ts">
/**
 * Master-detail split (M5 §1; fresh look) — the list on the soft surface at
 * left, the detail at right, a 1px divider with a 9px hit area laid over it
 * (so a hover never moves the layout) and a grip that shows on hover and
 * focus. The position is a panel-local pref (localStorage, no permission).
 *
 * Below NARROW_WIDTH the split STACKS rather than shrinking into
 * unusability: the list becomes the view and a selection pushes a full-width
 * detail behind a back bar. No drawers, no overlays — the panel is already
 * inside someone else's chrome.
 */
import { computed, ref } from 'vue';
import { NARROW_WIDTH, useContainerWidth } from './use-container-width';
import WpIcon from './WpIcon.vue';

const props = withDefaults(
  defineProps<{
    modelValue: number;
    label: string;
    /** Narrow mode only renders the detail once something is selected. */
    hasSelection?: boolean;
    min?: number;
    max?: number;
  }>(),
  { hasSelection: false, min: 180, max: 900 },
);

const emit = defineEmits<{ 'update:modelValue': [number]; back: [] }>();

const host = ref<HTMLElement | null>(null);
const { width: hostWidth, bind } = useContainerWidth();
const dragging = ref(false);

const narrow = computed(() => hostWidth.value < NARROW_WIDTH);
/** Width of the separator line, which the list's ceiling must allow for. */
const DIVIDER = 1;

// The divider may not eat the whole pane on a small viewport: cap the left
// pane so the detail always keeps room, whatever the stored preference says.
const listWidth = computed(() => {
  const ceiling = Math.min(props.max, Math.max(props.min, hostWidth.value - 220 - DIVIDER));
  return Math.min(Math.max(props.modelValue, props.min), ceiling);
});

function mount(element: HTMLElement | null): void {
  host.value = element;
  bind(element);
}

function startDrag(event: PointerEvent): void {
  if (narrow.value) return;
  const origin = host.value?.getBoundingClientRect().left ?? 0;
  dragging.value = true;
  const target = event.currentTarget as HTMLElement;
  target.setPointerCapture(event.pointerId);

  const move = (moveEvent: PointerEvent): void => {
    emit('update:modelValue', Math.round(moveEvent.clientX - origin - DIVIDER / 2));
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

/** Keyboard resize: the divider is focusable, so it must be operable. */
function nudge(delta: number): void {
  emit('update:modelValue', listWidth.value + delta);
}
</script>

<template>
  <div :ref="(el) => mount(el as HTMLElement | null)" class="flex min-h-0 min-w-0 flex-1">
    <template v-if="narrow">
      <div v-if="!hasSelection" class="flex min-h-0 min-w-0 flex-1 flex-col bg-surface-raised">
        <slot name="list" />
      </div>
      <div v-else class="flex min-h-0 min-w-0 flex-1 flex-col bg-surface-panel">
        <div class="flex h-8 shrink-0 items-center gap-1.5 border-b border-border-subtle px-2">
          <button
            type="button"
            class="wp-focus inline-flex h-6.5 w-6.5 cursor-default items-center justify-center rounded-control text-text-muted hover:bg-surface-raised hover:text-text-primary"
            :aria-label="`Back to ${label}`"
            :title="`Back to ${label}`"
            @click="emit('back')"
          >
            <WpIcon name="arrowleft" :size="14" />
          </button>
          <span class="text-body text-text-muted">{{ label }}</span>
          <span class="text-body text-text-muted">/</span>
          <slot name="crumb" />
        </div>
        <slot name="detail" />
      </div>
    </template>

    <template v-else>
      <div
        class="flex min-h-0 shrink-0 flex-col bg-surface-raised"
        :style="{ width: `${listWidth}px` }"
      >
        <slot name="list" />
      </div>
      <div
        role="separator"
        tabindex="0"
        :aria-label="`Resize ${label} list`"
        aria-orientation="vertical"
        class="wp-focus group relative z-10 w-px shrink-0 cursor-col-resize touch-none bg-border-subtle"
        @pointerdown="startDrag"
        @keydown.left.prevent="nudge(-16)"
        @keydown.right.prevent="nudge(16)"
      >
        <span class="absolute inset-y-0 -left-1 -right-1" />
        <span
          class="wp-transition pointer-events-none absolute top-1/2 left-1/2 h-6 w-[5px] -translate-x-1/2 -translate-y-1/2 justify-between"
          :class="dragging ? 'flex text-accent' : 'hidden text-border-strong group-hover:flex group-focus-visible:flex'"
        >
          <span class="h-full w-px bg-current" />
          <span class="h-full w-px bg-current" />
          <span class="h-full w-px bg-current" />
        </span>
      </div>
      <div class="flex min-h-0 min-w-0 flex-1 flex-col bg-surface-panel">
        <slot name="detail" />
      </div>
    </template>
  </div>
</template>
