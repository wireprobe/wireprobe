<script setup lang="ts">
/**
 * Button (M5 §1) — primary / secondary / ghost / danger, 24px, with every
 * state the design specifies. `syncing` is NOT `disabled`: during a re-sync
 * command controls are demoted to text-muted + border-subtle (readable,
 * unavailable), while `text-disabled` stays reserved for genuinely inactive
 * controls. `compact` is the 22px size for a row that carries several
 * actions beside other content (a heading band, an actions row).
 */
withDefaults(
  defineProps<{
    variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
    disabled?: boolean;
    demoted?: boolean;
    compact?: boolean;
    type?: 'button' | 'submit';
  }>(),
  { variant: 'secondary', disabled: false, demoted: false, compact: false, type: 'button' },
);

const BASE = 'wp-focus wp-transition inline-flex shrink-0 items-center rounded-control text-small whitespace-nowrap';
const SIZE = { regular: 'h-6 gap-1.5 px-3', compact: 'h-5.5 gap-[5px] px-2' };

const VARIANT: Record<string, string> = {
  primary: 'bg-accent text-on-accent font-semibold hover:bg-accent-hover active:bg-accent-active',
  secondary:
    'border border-border-strong text-text-secondary hover:bg-surface-hover hover:text-text-primary active:bg-surface-raised',
  ghost: 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
  danger:
    'border border-status-error-border bg-status-error-bg text-status-error-text hover:border-status-error-text',
};

const DISABLED: Record<string, string> = {
  primary: 'bg-surface-raised border border-border-subtle text-text-disabled font-semibold',
  secondary: 'border border-border-subtle text-text-disabled',
  ghost: 'text-text-disabled',
  danger: 'border border-border-subtle text-text-disabled',
};

const DEMOTED = 'border border-border-subtle text-text-muted';
</script>

<template>
  <button
    :type="type"
    :disabled="disabled"
    class="cursor-default disabled:cursor-not-allowed"
    :class="[BASE, compact ? SIZE.compact : SIZE.regular, disabled ? DISABLED[variant] : demoted ? DEMOTED : VARIANT[variant]]"
  >
    <slot />
  </button>
</template>
