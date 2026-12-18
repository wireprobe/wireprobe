<script setup lang="ts">
/**
 * Recursive state row (M3; redesigned in M5 §1/§2).
 *
 * 22px nested rows on the token type scale. Value types are encoded by
 * COLOUR alone for scalars — they sit adjacent in a dense tree, and a badge
 * per scalar would double-encode what the colour already says. Class types
 * (`Collection`, a model class) do get an outlined neutral badge, because
 * their name is information the colour cannot carry.
 *
 * Nesting uses an indent guide rather than padding, so six levels stay
 * readable at 400px panel width.
 *
 * Mirrored scalar leaves are explicitly editable; depth/size stubs can be
 * fetched into a panel-local in-place cache. Every command outcome —
 * pending, error, and the real third state, indeterminate — is attached to
 * the row it belongs to.
 *
 * Uncommitted marking (M5.1 §2) rides a fixed 12px gutter LEFT of the
 * property name, carrying the same `~` + warning tone the Requests diff
 * already uses for "this path differs". It goes left because the right of
 * the row is already spoken for — Inspect, the hover affordances, the
 * inline command outcome — and a marker there would move the value column.
 * The gutter is reserved whenever a marks map is supplied, so a row never
 * shifts sideways the moment someone starts typing.
 */
import { computed, ref } from 'vue';
import { ALPINE_WIRE_MARKER, type CompanionValidationEntry, type JsonValue } from '../../../protocol';
import { isInspectableStub, isSerializedStub, joinPath } from '../../../shared/serialization';
import type { StateFilter } from '../viewmodel/state-filter';
import { panel } from '../port';
import { useCommandsStore } from '../stores/commands';
import { useConnectionStore } from '../stores/connection';
import { useUiStore } from '../stores/ui';
import { canDispatchCommands, isEditableLeaf, parseScalarEdit } from '../viewmodel/editing';
import { jsonText } from '../viewmodel/mask';
import CopyButton from './ui/CopyButton.vue';
import MaskGlyph from './ui/MaskGlyph.vue';
import ValidationLines from './ValidationLines.vue';
import TypeBadge from './ui/TypeBadge.vue';
import { panelFrame } from './ui/panel-frame';
import WpIcon from './ui/WpIcon.vue';

const props = withDefaults(defineProps<{
  componentId: string;
  name: string;
  path: string;
  /**
   * `string` is named first on purpose. Vue casts '' and a string equal to
   * the prop's name to `true` when a prop's runtime types list Boolean before
   * String, and `JsonValue` lists boolean first: an empty string then showed
   * as `true` with a Toggle.
   */
  value: string | JsonValue;
  badges: Record<string, string>;
  depth: number;
  editable?: boolean;
  allowInspect?: boolean;
  readInspectionCache?: boolean;
  /**
   * Alpine scope key when this row is inside a scope (M5.2 §2). It rides
   * every command and every cache lookup the row makes, so a value fetched
   * for `invoiceDetails` can never surface under `invoiceTaxes` — and its
   * absence is exactly what means "this is Livewire state".
   */
  scope?: string;
  /**
   * Active name filter, or undefined for the whole tree. Rows outside it are
   * not rendered, ancestors kept only as a route to a match are demoted, and
   * containers on that route open regardless of the reader's collapse state —
   * a hidden match is a filter that lied.
   */
  filter?: StateFilter;
  /**
   * Uncommitted counts by path (M5.1 §2). Absent for trees where the
   * distinction does not exist — Alpine scopes, and inspected values fetched
   * on demand — which is also what suppresses the gutter there.
   */
  uncommitted?: ReadonlyMap<string, number>;
  /** Validation errors by the state path they attach to (M6.3 decision H). */
  validation?: ReadonlyMap<string, CompanionValidationEntry[]>;
}>(), { editable: true, allowInspect: true, readInspectionCache: true });

const ui = useUiStore();
const commands = useCommandsStore();
const connection = useConnectionStore();
const editing = ref(false);
const draft = ref('');
const validationError = ref<string | null>(null);

const stub = computed(() => (isSerializedStub(props.value) ? props.value : null));
/** Mask values (ADR-0002): a leaf renders as the glyph; keys, types,
 * container sizes and stub sizes stay. Editing is off while masked, since an
 * edit draft would prefill from the value. */
const masked = computed(() => ui.prefs.maskValues);
/** A stub whose label IS the value's own text (an unsupported value's preview). */
const stubCarriesValue = computed(
  () => stub.value?.reason === 'unsupported' && stub.value.preview !== undefined,
);
const alpineWire = computed(() => {
  if (typeof props.value !== 'object' || props.value === null || Array.isArray(props.value)) {
    return null;
  }
  const record = props.value as Record<string, JsonValue>;
  return record[ALPINE_WIRE_MARKER] === 'wire' && typeof record['componentId'] === 'string'
    ? record['componentId']
    : null;
});

const stubLabel = computed(() => {
  const s = stub.value;
  if (!s) return '';
  switch (s.reason) {
    case 'size':
      return `[${s.type} capped — ${s.size} bytes]`;
    case 'depth':
      return `[${s.type} beyond depth limit]`;
    case 'cycle':
      return '[circular reference]';
    default:
      // An unsupported value with no preview is a live object of a class the
      // page defines — the serializer names it and refuses to descend. On a
      // production build that name is whatever the bundler left of it, so
      // `[W]` on its own told the reader nothing at all. Say what it IS; the
      // title says why it is not expanded.
      return s.preview ?? `[${s.type} — class instance]`;
  }
});

/** The row's title: for a class instance, the part that does not fit inline. */
const stubTitle = computed(() => {
  const s = stub.value;
  if (!s) return undefined;
  if (s.reason === 'unsupported' && s.preview === undefined) {
    return (
      `An object of the class “${s.type}” — a live page object rather than data, ` +
      'so Wireprobe names it instead of expanding it. Minified builds shorten ' +
      `class names, so “${s.type}” may be all that is left of the real one.`
    );
  }
  return s.path;
});

const isContainer = computed(
  () =>
    stub.value === null &&
    alpineWire.value === null &&
    typeof props.value === 'object' &&
    props.value !== null,
);

const allEntries = computed((): { key: string; segment: string | number; child: JsonValue }[] => {
  if (!isContainer.value) return [];
  if (Array.isArray(props.value)) {
    return props.value.map((child, index) => ({ key: String(index), segment: index, child }));
  }
  return Object.entries(props.value as Record<string, JsonValue>).map(([key, child]) => ({
    key,
    segment: key,
    child,
  }));
});

/** What the row renders. The COUNT in `Object{n}` stays the real one — a
 * filter changes what is on screen, never what the value is. */
const entries = computed(() => {
  const filter = props.filter;
  if (filter === undefined) return allEntries.value;
  return allEntries.value.filter((entry) =>
    filter.visible.has(joinPath(props.path, entry.segment)),
  );
});

const containerLabel = computed(() => {
  const total = allEntries.value.length;
  if (Array.isArray(props.value)) return `Array(${total})`;
  return total === 0 ? 'Object{}' : `Object{${total}}`;
});

/** Expansion is remembered per address, not per path: `rows` in one scope and
 * `rows` in another are different rows on screen and must open separately. */
const expansionPath = computed(() =>
  props.scope === undefined ? props.path : `__alpine.${props.scope}.${props.path}`,
);
const expanded = computed(
  () => ui.isExpanded(props.componentId, expansionPath.value) || forcedOpen.value,
);
/** Opened by the filter rather than by the reader. */
const forcedOpen = computed(() => props.filter?.expand.has(props.path) ?? false);
/** Kept only because a match sits underneath: shown, but not as a hit. */
const demoted = computed(
  () => props.filter !== undefined && !props.filter.matched.has(props.path),
);
const badge = computed(() => props.badges[props.path] ?? null);

const scalarClass = computed(() => {
  switch (typeof props.value) {
    case 'string':
      return 'text-value-string';
    case 'number':
      return 'text-value-number';
    case 'boolean':
      return 'text-value-boolean';
    default:
      return 'text-value-null italic'; // null
  }
});

const scalarDisplay = computed(() =>
  typeof props.value === 'string' ? JSON.stringify(props.value) : String(props.value),
);

/** What the copy affordance yields: the exact mirrored value, as JSON. */
const copyValue = computed(() => {
  if (masked.value) return jsonText(props.value, true);
  try {
    return JSON.stringify(props.value) ?? String(props.value);
  } catch {
    return String(props.value);
  }
});

const canDispatch = computed(() => canDispatchCommands(connection.status, connection.syncing));
const isEditableScalar = computed(() => props.editable && isEditableLeaf(props.value));
const setCommand = computed(() => commands.latestFor(props.componentId, 'set', props.path));

const uncommittedCount = computed(() => props.uncommitted?.get(props.path) ?? 0);
/** A panel edit is a server write: while its `cmd:set` is in flight the row
 * already says "applying…", and it must never also claim to be unsent. */
const uncommittedMark = computed(
  () => uncommittedCount.value > 0 && setCommand.value?.status !== 'pending',
);
const uncommittedTitle = computed(() =>
  isContainer.value
    ? `${uncommittedCount.value} uncommitted value${uncommittedCount.value === 1 ? '' : 's'} inside`
    : 'uncommitted — not sent to the server yet',
);
const inspectCommand = computed(() =>
  commands.latestFor(props.componentId, 'inspect', props.path, props.scope),
);
const cached = computed(() =>
  props.readInspectionCache
    ? commands.inspectedValue(props.componentId, props.path, props.scope)
    : undefined,
);
const inspectable = computed(() => props.allowInspect && isInspectableStub(props.value));
const cachedTooLarge = computed(
  () => cached.value !== undefined && isSerializedStub(cached.value) && cached.value.reason === 'size',
);
const cachedSize = computed(() =>
  cachedTooLarge.value && isSerializedStub(cached.value) ? cached.value.size : 0,
);

function beginEdit(): void {
  if (masked.value) return;
  if (!isEditableScalar.value || typeof props.value === 'boolean') return;
  draft.value = String(props.value);
  validationError.value = null;
  editing.value = true;
}

function confirmEdit(): void {
  if (typeof props.value !== 'string' && typeof props.value !== 'number') return;
  const parsed = parseScalarEdit(props.value, draft.value);
  if (!parsed.ok) {
    validationError.value = parsed.error;
    return;
  }
  if (panel.set(props.componentId, props.path, parsed.value)) {
    editing.value = false;
    validationError.value = null;
  }
}

function cancelEdit(): void {
  editing.value = false;
  validationError.value = null;
}

function toggleBoolean(): void {
  if (masked.value) return;
  if (typeof props.value === 'boolean') {
    panel.set(props.componentId, props.path, !props.value);
  }
}
</script>

<template>
  <div>
    <div
      class="group flex items-start gap-1.5 pr-2 font-mono text-small @max-[320px]:flex-wrap"
      data-wp-state-row
      :class="[demoted ? 'opacity-60' : '', panelFrame.short ? 'min-h-6.5 py-[3px]' : 'min-h-7.5 py-[5px]']"
    >
      <!-- The name keeps a column of its own, so the values line up; in a
           very narrow pane it takes the line and the value goes under it. -->
      <span class="flex min-w-0 shrink-0 grow-0 basis-[clamp(140px,27%,240px)] items-center gap-1.5 @max-[320px]:basis-full">
        <button
          v-if="isContainer && entries.length > 0"
          type="button"
          class="wp-focus flex w-3 shrink-0 cursor-default items-center justify-center rounded-badge text-text-muted hover:text-text-primary"
          :aria-expanded="expanded"
          :aria-label="expanded ? `Collapse ${name}` : `Expand ${name}`"
          @click="ui.toggleExpanded(componentId, expansionPath)"
        >
          <WpIcon :name="expanded ? 'cd' : 'cr'" :size="12" />
        </button>
        <span v-else class="w-3 shrink-0" />

        <!-- Uncommitted gutter: reserved whenever marks are supplied, so a row
             never shifts sideways the moment a value changes. -->
        <template v-if="uncommitted">
          <span
            v-if="uncommittedMark"
            class="w-3 shrink-0 text-center text-status-warning-text"
            :title="uncommittedTitle"
            :aria-label="uncommittedTitle"
            >~</span
          >
          <span v-else class="w-3 shrink-0" aria-hidden="true" />
        </template>

        <span class="min-w-0 [overflow-wrap:anywhere] text-value-prop">{{ name }}</span>
        <TypeBadge v-if="badge" :label="badge" />
      </span>

      <span class="min-w-0 flex-1 [overflow-wrap:anywhere] @max-[320px]:pl-[18px]" data-wp-state-value>
        <span v-if="alpineWire" class="text-accent-text"
          >bound to Livewire #{{ alpineWire }}</span
        >
        <MaskGlyph v-else-if="masked && stubCarriesValue" />
        <span
          v-else-if="stub"
          class="italic text-value-stub"
          :title="stubTitle"
          >{{ stubLabel }}</span
        >
        <span v-else-if="isContainer" class="shrink-0 text-text-secondary">{{ containerLabel }}</span>
        <template v-else>
          <MaskGlyph v-if="masked" />
          <span v-else-if="!editing" class="whitespace-pre-wrap" :class="scalarClass">{{ scalarDisplay }}</span>
          <span v-else class="flex min-w-0 items-center gap-1">
            <input
              v-model="draft"
              class="wp-focus-inset min-h-6 w-full min-w-0 rounded-control border border-border-focus bg-surface-inset px-1.5 font-mono text-small text-text-primary outline-none"
              :aria-label="`New value for ${name}`"
              :disabled="!canDispatch"
              @keyup.enter="confirmEdit"
              @keyup.esc="cancelEdit"
            />
            <button
              type="button"
              class="wp-focus flex h-4.5 w-4.5 cursor-default items-center justify-center rounded-control bg-accent text-on-accent"
              aria-label="Confirm edit"
              title="Confirm"
              :disabled="!canDispatch"
              @click="confirmEdit"
            >
              <WpIcon name="check" :size="11" />
            </button>
            <button
              type="button"
              class="wp-focus flex h-4.5 w-4.5 cursor-default items-center justify-center rounded-control border border-border-strong text-text-secondary"
              aria-label="Cancel edit"
              title="Cancel"
              @click="cancelEdit"
            >
              <WpIcon name="x" :size="11" />
            </button>
          </span>
        </template>
      </span>
      <button
        v-if="inspectable"
        type="button"
        class="wp-focus wp-transition ml-1 inline-flex h-4 shrink-0 cursor-default items-center rounded-control border border-border-strong px-1.5 text-micro text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:border-border-subtle disabled:text-text-disabled"
        :disabled="!canDispatch || inspectCommand?.status === 'pending'"
        @click="panel.inspect(componentId, path, scope)"
      >
        {{ inspectCommand?.status === 'pending' ? 'Inspecting…' : 'Inspect' }}
      </button>

      <!-- Row-hover affordances, right-aligned so the value column never moves. -->
      <span class="ml-auto flex shrink-0 items-center opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
        <button
          v-if="isEditableScalar && typeof value !== 'boolean' && !editing"
          type="button"
          class="wp-focus flex h-4.5 w-4.5 cursor-default items-center justify-center rounded-control text-text-muted hover:bg-surface-hover hover:text-text-primary disabled:text-text-disabled"
          :aria-label="masked ? 'Edit (off while values are masked)' : `Edit ${name}`"
          :title="masked ? 'Editing is off while values are masked' : 'Edit'"
          :disabled="masked || !canDispatch || setCommand?.status === 'pending'"
          @click="beginEdit"
        >
          <WpIcon name="edit" :size="11" />
        </button>
        <button
          v-if="isEditableScalar && typeof value === 'boolean'"
          type="button"
          class="wp-focus wp-transition inline-flex h-4.5 shrink-0 cursor-default items-center rounded-control border border-border-strong px-1.5 text-micro text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:border-border-subtle disabled:text-text-disabled"
          :title="masked ? 'Editing is off while values are masked' : undefined"
          :disabled="masked || !canDispatch || setCommand?.status === 'pending'"
          @click="toggleBoolean"
        >
          Toggle
        </button>
        <CopyButton
          :value="copyValue"
          :label="masked ? `Copy ${name} as shown, values masked` : `Copy ${name}`"
        />
      </span>

      <!-- Inline command outcome, attached to the row it belongs to. -->
      <span
        v-if="setCommand?.status === 'pending'"
        class="flex shrink-0 items-center gap-1 text-status-pending-text"
      >
        <WpIcon name="clock" :size="11" />
        <span class="font-ui text-micro italic text-text-muted">applying…</span>
      </span>
      <span
        v-else-if="setCommand?.status === 'indeterminate'"
        class="flex shrink-0 items-center gap-1 text-status-neutral-text"
        title="unconfirmed — the change may not have applied"
      >
        <WpIcon name="quest" :size="11" />
        <span class="font-ui text-micro text-text-muted">unconfirmed</span>
      </span>
    </div>

    <ValidationLines
      v-if="validation?.get(path)"
      class="pl-4"
      :entries="validation.get(path)!"
      :masked="masked"
      :show-key="validation.get(path)!.some((entry) => entry.key !== path)"
    />
    <p
      v-if="validationError"
      class="flex items-center gap-1 pl-4 font-ui text-micro text-status-error-text"
    >
      <WpIcon name="x" :size="10" />{{ validationError }}
    </p>
    <p
      v-if="setCommand?.status === 'error'"
      class="flex items-center gap-1 pl-4 font-ui text-micro text-status-error-text"
    >
      <WpIcon name="x" :size="10" />{{ setCommand.error }}
    </p>
    <p
      v-if="inspectCommand?.status === 'error'"
      class="flex items-center gap-1 pl-4 font-ui text-micro text-status-error-text"
    >
      <WpIcon name="x" :size="10" />{{ inspectCommand.error }}
    </p>
    <p v-if="cachedTooLarge" class="pl-4 font-ui text-micro text-text-muted">
      too large to inspect — {{ cachedSize }} bytes
    </p>

    <div
      v-if="!cachedTooLarge && cached !== undefined"
      class="ml-3 border-l border-border-subtle pl-[7px]"
    >
      <StateNode
        :component-id="componentId"
        name="inspected"
        :path="path"
        :value="cached"
        :badges="badges"
        :depth="depth + 1"
        :editable="false"
        :allow-inspect="true"
        :read-inspection-cache="false"
        :scope="scope"
      />
    </div>

    <div v-if="isContainer && expanded" class="ml-3 border-l border-border-subtle pl-[7px]">
      <StateNode
        v-for="entry in entries"
        :key="entry.key"
        :component-id="componentId"
        :name="entry.key"
        :path="joinPath(path, entry.segment)"
        :value="entry.child"
        :badges="badges"
        :depth="depth + 1"
        :editable="editable"
        :allow-inspect="allowInspect"
        :uncommitted="uncommitted"
        :validation="validation"
        :scope="scope"
        :filter="filter"
      />
    </div>
  </div>
</template>
