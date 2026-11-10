/**
 * The current time, for the "… ago" a list shows. It ticks, so a relative time
 * keeps meaning "ago from now" while a tab stays open — not "ago from when the
 * tab was opened".
 *
 * It ticks only while something on screen needs it (`active`) and while the
 * panel is visible: every tick re-renders the times of a list that can be
 * thousands of rows long, and a hidden DevTools panel shows none of them. When
 * it becomes active or visible again it catches up at once.
 */

import { onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue';

/** Relative times change by the second below a minute. */
const TICK_MS = 1000;

export function useNow(active: () => boolean = () => true): Ref<number> {
  const now = ref(Date.now());
  let timer: ReturnType<typeof setInterval> | null = null;

  const tick = (): void => {
    now.value = Date.now();
  };

  function sync(): void {
    const wanted = active() && document.visibilityState !== 'hidden';
    if (wanted) {
      tick();
      if (timer === null) timer = setInterval(tick, TICK_MS);
    } else if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  }

  watch(active, sync);
  onMounted(() => {
    sync();
    document.addEventListener('visibilitychange', sync);
  });
  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', sync);
    if (timer !== null) clearInterval(timer);
    timer = null;
  });

  return now;
}
