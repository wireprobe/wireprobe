/**
 * Small builders for companion payloads in unit tests. The golden fixtures
 * under `tests/fixtures/companion/` are the contract's reference data; these
 * exist so a test can vary ONE field without restating a whole payload.
 */

import type {
  CompanionComponent,
  CompanionOpenQueryRow,
  CompanionPayload,
  CompanionWithheldQueryRow,
} from '../../src/protocol';

export const openRow = (over: Partial<CompanionOpenQueryRow> = {}): CompanionOpenQueryRow => ({
  sql: 'select * from "ships" where "id" = ?',
  connection: 'sqlite',
  count: 3,
  distinct: 2,
  time_ms: 1.5,
  max_ms: 0.9,
  first_seq: 4,
  phase: 'render',
  origin: { file: 'app/Livewire/ShipLog.php', line: 31 },
  variants: [
    { bindings: [1], count: 2, time_ms: 1.1 },
    { bindings: [2], count: 1, time_ms: 0.4 },
  ],
  variants_truncated: false,
  ...over,
});

export const withheldRow = (
  over: Partial<CompanionWithheldQueryRow> = {},
): CompanionWithheldQueryRow => ({
  sql: 'select * from "sessions" where "id" = ? limit 1',
  table: 'sessions',
  connection: 'sqlite',
  count: 1,
  distinct: 1,
  time_ms: 0.3,
  max_ms: 0.3,
  first_seq: 0,
  withheld: 'credentials',
  ...over,
});

export const component = (over: Partial<CompanionComponent> = {}): CompanionComponent => ({
  id: 'aBc123',
  name: 'ship-log',
  timings: { total_ms: 12, mount_ms: 3, render_ms: 8, view_ms: 2, dehydrate_ms: 1 },
  memory: { net_bytes: -2048 },
  queries: [openRow()],
  validation: [{ key: 'name', messages: ['The name field is required.'], rules: ['Required'] }],
  effects: [{ type: 'job', name: 'App\\Jobs\\ProvisionShip', queue: 'default' }],
  truncated: false,
  ...over,
});

export const payload = (over: Partial<CompanionPayload> = {}): CompanionPayload => ({
  v: 1,
  id: 'payload-1',
  phase: 'update',
  companion: '1.0.0',
  app: { livewire: '3.8.12', laravel: '13.8.1', php: '8.3.14', env: 'local', debug: true },
  request: {
    duration_ms: 41.2,
    memory: { peak_allocated_bytes: 6291456 },
    queries: {
      count: 4,
      time_ms: 1.8,
      duplicates: 1,
      across: [{ sql: 'select 1', count: 2, distinct: 1, components: 2, time_ms: 0.2 }],
      across_truncated: false,
    },
    truncated: false,
  },
  components: [component()],
  queries: [withheldRow()],
  notes: [{ code: 'collector_disabled', reason: 'query collector disabled after an error' }],
  truncated: false,
  ...over,
});

/** Deep clone through JSON — what a page hands over is JSON-shaped. */
export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
