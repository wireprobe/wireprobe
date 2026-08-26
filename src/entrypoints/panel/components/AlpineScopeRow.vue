<script setup lang="ts">
/**
 * One Alpine scope (M5.2 §4).
 *
 * The header answers the three questions the old rail could not: what is this
 * scope CALLED (its `x-data` expression, which on a partial-composed page is
 * the partial's own name), WHERE is it (the full element selector, copyable,
 * plus a locate button that outlines it on the page), and what does it cost.
 *
 * Nesting rides the indent guide `StateNode` already uses rather than a card
 * margin: on the reported page the forest is three deep, and 12px of guide
 * reads as a tree where 3 × 12px of margin just read as lost width.
 *
 * A scope that owns no keys — a bare `x-data` hosting an `x-init` — is a
 * structural row, not a card with an empty body. It still carries the tree.
 */
import { computed, ref } from 'vue';
import type { AlpineScopeSnapshot, JsonValue } from '../../../protocol';
import { joinPath } from '../../../shared/serialization';
import { highlights } from '../port';
import { useConnectionStore } from '../stores/connection';
import { useUiStore } from '../stores/ui';
import { canDispatchCommands } from '../viewmodel/editing';
import { bytes } from '../viewmodel/format';
import { inheritedEntries, inheritedWasShed, scopeDisplayName } from '../viewmodel/alpine';
import type { StateFilter } from '../viewmodel/state-filter';
import StateNode from './StateNode.vue';
import CopyButton from './ui/CopyButton.vue';
import IconButton from './ui/IconButton.vue';
import WpIcon from './ui/WpIcon.vue';

const props = defineProps<{
  componentId: string;
  scope: AlpineScopeSnapshot;
  scopes: readonly AlpineScopeSnapshot[];
  depth: number;
  structural: boolean;
  keyCount: number;
  entries: [string, JsonValue][];
  keyFilter?: StateFilter;
  hasChildren: boolean;
  parentName: string | null;
  filteredOut: boolean;
  budget: string;
}>();

const ui = useUiStore();
const connection = useConnectionStore();
const showInherited = ref(false);

const collapsed = computed(() => ui.isScopeCollapsed(props.scope.key));
const name = computed(() => scopeDisplayName(props.scope));
/** The tooltip carries the whole expression; the header carries a name. */
const nameTitle = computed(() => props.scope.name ?? props.scope.label);
const canDispatch = computed(() => canDispatchCommands(connection.status, connection.syncing));

/**
 * Resolved eagerly, not on expand, because whether there is anything to reveal
 * decides whether an affordance is offered at all. `inheritedKeys` counts what
 * the AGENT deduped; this is what the PANEL can actually show, and the two can
 * differ when an ancestor's own values were shed to fit the budget.
 */
const inherited = computed(() => inheritedEntries(props.scopes, props.scope.index));
const inheritedCount = computed(() =>
  inherited.value.reduce((total, group) => total + group.entries.length, 0),
);
/**
 * Nothing to open AND a reason worth giving: an ancestor's values were shed to
 * the budget. When there is simply nothing to inherit, the row says nothing —
 * offering a control that does nothing is bad, and explaining an absence
 * nobody asked about is only slightly better.
 */
/**
 * Names where the values actually come from, which is not always the direct
 * parent: when the parent's own values were shed, they resolve from further up
 * the chain. Saying "from <parent>" there labelled a group the reader was
 * about to see attributed to someone else.
 */
const inheritedLabel = computed(() => {
  const groups = inherited.value;
  const count = inheritedCount.value;
  if (groups.length === 1) return `${count} inherited from ${groups[0]!.from}`;
  return `${count} inherited from ${groups.length} scopes`;
});

const inheritedUnavailable = computed(
  () =>
    inheritedCount.value === 0 &&
    (props.scope.inheritedKeys ?? 0) > 0 &&
    inheritedWasShed(props.scopes, props.scope.index),
);

const meta = computed(() => {
  const count =
    props.scope.data === undefined
      ? 'values omitted'
      : `${props.keyCount} ${props.keyCount === 1 ? 'key' : 'keys'}`;
  return [
    count,
    ...(props.scope.inheritedKeys ? [`+${props.scope.inheritedKeys} inherited`] : []),
    bytes(props.scope.size),
  ].join(' · ');
});

function locate(): void {
  highlights.locate(props.componentId, props.scope.key);
}
</script>

<template>
  <div
    :style="{ marginLeft: `${depth * 12}px` }"
    :class="depth > 0 ? 'border-l border-border-subtle pl-[7px]' : ''"
  >
    <!-- Structural: a bare x-data that owns nothing. It gets a row. -->
    <div
      v-if="structural"
      class="flex h-5.5 items-center gap-1.5 pr-2 font-mono text-small text-text-secondary"
      :class="filteredOut ? 'opacity-60' : ''"
    >
      <button
        v-if="hasChildren"
        type="button"
        class="wp-focus flex w-3 shrink-0 cursor-default items-center justify-center rounded-badge text-text-muted hover:text-text-primary"
        :aria-expanded="!collapsed"
        :aria-label="collapsed ? `Expand ${scope.label}` : `Collapse ${scope.label}`"
        @click="ui.toggleScopeCollapsed(scope.key)"
      >
        <WpIcon :name="collapsed ? 'cr' : 'cd'" :size="12" />
      </button>
      <span v-else class="w-3 shrink-0" />
      <span class="wp-truncate" :title="scope.label">{{ scope.label }}</span>
      <span class="shrink-0 font-ui text-micro text-text-muted">
        bare <span class="font-mono">x-data</span> · no values of its own
      </span>
      <span class="ml-auto flex shrink-0 items-center">
        <CopyButton :value="scope.label" :label="`Copy selector for ${scope.label}`" />
        <IconButton
          icon="locate"
          label="Outline this scope on the page"
          :disabled="!canDispatch"
          @click="locate"
        />
      </span>
    </div>

    <!-- A scope with values of its own. -->
    <article
      v-else
      class="mt-1 rounded-card border border-border-subtle bg-surface-raised"
      :class="filteredOut ? 'opacity-60' : ''"
    >
      <div class="flex h-6.5 items-center gap-1.5 px-1.5">
        <button
          type="button"
          class="wp-focus flex w-3 shrink-0 cursor-default items-center justify-center rounded-badge text-text-muted hover:text-text-primary"
          :aria-expanded="!collapsed"
          :aria-label="collapsed ? `Expand ${name ?? scope.label}` : `Collapse ${name ?? scope.label}`"
          @click="ui.toggleScopeCollapsed(scope.key)"
        >
          <WpIcon :name="collapsed ? 'cr' : 'cd'" :size="12" />
        </button>
        <span
          v-if="name"
          class="shrink-0 font-mono text-small font-semibold text-text-primary"
          :title="nameTitle"
          >{{ name }}</span
        >
        <span
          class="wp-truncate font-mono text-micro text-text-secondary"
          :title="scope.label"
          >{{ scope.label }}</span
        >
        <CopyButton :value="scope.label" :label="`Copy selector for ${name ?? scope.label}`" />
        <IconButton
          icon="locate"
          label="Outline this scope on the page"
          :disabled="!canDispatch"
          @click="locate"
        />
        <span class="ml-auto shrink-0 whitespace-nowrap font-mono text-micro tabular-nums text-text-muted">
          {{ meta }}
        </span>
      </div>

      <template v-if="!collapsed">
        <p
          v-if="scope.data === undefined"
          class="mx-1.5 mb-1.5 rounded-control bg-surface-inset px-1.5 py-1 text-micro text-text-secondary"
        >
          Values omitted — {{ bytes(scope.size) }} of the {{ budget }} budget.
        </p>
        <div v-else class="pb-1 pl-1.5">
          <StateNode
            v-for="[key, value] in entries"
            :key="key"
            :component-id="componentId"
            :name="key"
            :path="joinPath('', key)"
            :value="value"
            :badges="{}"
            :depth="0"
            :editable="false"
            :scope="scope.key"
            :filter="keyFilter"
          />
        </div>

        <!-- What this scope ADDS is its content; what it inherits belongs to
             its parent and is shown there — but on request, here, because
             "where does this value come from" is the question a merged scope
             makes hard. Resolved panel-side from the parent already in the
             forest: no protocol cost, no second read of the page. -->
        <div v-if="inheritedCount > 0 || inheritedUnavailable" class="px-1.5 pb-1.5">
          <button
            v-if="inheritedCount > 0"
            type="button"
            class="wp-focus rounded-badge text-micro text-text-link hover:underline"
            :aria-expanded="showInherited"
            @click="showInherited = !showInherited"
          >
            {{ showInherited ? 'Hide' : 'Show' }} {{ inheritedLabel }}
          </button>
          <p v-else class="text-micro text-text-muted">
            {{ scope.inheritedKeys }} inherited from
            {{ parentName ?? `scope ${scope.parentScope}` }} — its values were omitted to
            fit the capture budget, so they cannot be shown here.
          </p>
          <div
            v-for="group in showInherited ? inherited : []"
            :key="group.from"
            class="mt-1 border-l border-border-subtle pl-[7px]"
          >
            <p class="font-mono text-micro text-text-muted">from {{ group.from }}</p>
            <!-- Inspect works here too: `Alpine.$data` returns the MERGED
                 scope, so an ancestor's key resolves against this scope's
                 element exactly as its own keys do. -->
            <StateNode
              v-for="[key, value] in group.entries"
              :key="key"
              :component-id="componentId"
              :name="key"
              :path="joinPath('', key)"
              :value="value"
              :badges="{}"
              :depth="0"
              :editable="false"
              :scope="scope.key"
            />
          </div>
        </div>

        <p
          v-if="scope.unreadKeys"
          class="mx-1.5 mb-1.5 rounded-control bg-surface-inset px-1.5 py-1 text-micro text-text-secondary"
        >
          {{ scope.unreadKeys }} properties not captured (time budget).
        </p>
      </template>
    </article>
  </div>
</template>
