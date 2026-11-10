/**
 * Panel UI preferences (M5 §1).
 *
 * Deliberately the panel page's own `localStorage` and NOT the
 * `chrome.storage` API: web storage on an extension page needs no manifest
 * permission, so hard constraint #1's empty `permissions` array is
 * untouched. Nothing here ever holds captured page data — only which
 * filters/toggles/split positions the developer chose.
 *
 * Storage can be unavailable (Firefox private windows, storage disabled by
 * policy). Every access is guarded and degrades to an in-memory store for
 * the panel's lifetime; `isPersistent()` reports which mode is live so
 * Diagnostics can say so plainly instead of silently forgetting settings.
 */

const STORAGE_KEY = 'wireprobe:panel-prefs:v1';

export type ThemeOverride = 'light' | 'dark' | null;
export type TimestampMode = 'relative' | 'absolute';

/** Timeline row-kind filter keys (M5 §4). */
export const TIMELINE_KINDS = [
  'commits',
  'actions',
  'morphs',
  'events',
  'dom',
  'lifecycle',
] as const;
export type TimelineKind = (typeof TIMELINE_KINDS)[number];

/** Events-view provenance filter (M5 §3). Never a merged category. */
export const EVENT_SOURCES = ['server', 'dom', 'lifecycle'] as const;
export type EventSource = (typeof EVENT_SOURCES)[number];

export interface PanelPrefs {
  /** Manual theme choice — consulted ONLY when the browser exposes no signal. */
  themeOverride: ThemeOverride;
  /** Master-detail split positions, in px, per view. */
  splitComponents: number;
  splitEvents: number;
  splitRequests: number;
  /** Height of the State pane above the Alpine scopes pane, in px (M5.2 §4).
   * Only consulted when the detail pane is tall enough to be two panes. */
  splitComponentState: number;
  /** Alpine scopes collapsed to their section header. */
  alpineCollapsed: boolean;
  /** Shared by Events and Timeline (M5 §3). */
  timestampMode: TimestampMode;
  /** Lifecycle rows are opt-in and off by default (M5 §3). */
  showLifecycleEvents: boolean;
  timelineKinds: TimelineKind[];
  /** Slow-request indicator threshold — presentation only, no protocol change. */
  slowRequestMs: number;
  /**
   * Mask values (ADR-0002): every captured leaf value renders as the mask
   * glyph. Applied at render only — nothing about it reaches the agent, the
   * protocol or the buffer, so turning it off reveals what is already here.
   */
  maskValues: boolean;
}

export const DEFAULT_PREFS: PanelPrefs = {
  themeOverride: null,
  // One default list width in the tabs built on the one frame; a saved width still wins.
  splitComponents: 320,
  splitEvents: 320,
  // A request is told apart by its component and its call: 400 gives both
  // names room beside status, the query count and the time.
  splitRequests: 400,
  // A little over half of a 900px undocked pane: State is what the view is
  // for, and Alpine still gets room to be read rather than peeked at.
  splitComponentState: 300,
  alpineCollapsed: false,
  timestampMode: 'relative',
  showLifecycleEvents: false,
  // Lifecycle rows are opt-in here for the same reason they are in Events:
  // a page load fires seven of them before anything interesting happens.
  timelineKinds: TIMELINE_KINDS.filter((kind) => kind !== 'lifecycle'),
  slowRequestMs: 1000,
  maskValues: false,
};

/** Bounds keep a hand-edited or corrupted store from producing a broken UI. */
const SPLIT_MIN = 180;
const VSPLIT_MIN = 96;
const SPLIT_MAX = 900;
export const SLOW_REQUEST_MIN_MS = 100;
export const SLOW_REQUEST_MAX_MS = 60_000;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Math.round(value)));

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Every field is validated independently: one bad key never discards the rest. */
export function coercePrefs(raw: unknown): PanelPrefs {
  const source = isRecord(raw) ? raw : {};
  const next: PanelPrefs = { ...DEFAULT_PREFS, timelineKinds: [...DEFAULT_PREFS.timelineKinds] };

  const theme = source['themeOverride'];
  if (theme === 'light' || theme === 'dark') next.themeOverride = theme;

  for (const key of ['splitComponents', 'splitEvents', 'splitRequests'] as const) {
    const value = source[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      next[key] = clamp(value, SPLIT_MIN, SPLIT_MAX);
    }
  }

  // A vertical split has its own floor: a pane shorter than a few rows is not
  // a pane, and the horizontal SPLIT_MIN is far too generous for a height.
  const stateHeight = source['splitComponentState'];
  if (typeof stateHeight === 'number' && Number.isFinite(stateHeight)) {
    next.splitComponentState = clamp(stateHeight, VSPLIT_MIN, SPLIT_MAX);
  }
  if (typeof source['alpineCollapsed'] === 'boolean') {
    next.alpineCollapsed = source['alpineCollapsed'];
  }

  if (source['timestampMode'] === 'absolute' || source['timestampMode'] === 'relative') {
    next.timestampMode = source['timestampMode'];
  }
  if (typeof source['showLifecycleEvents'] === 'boolean') {
    next.showLifecycleEvents = source['showLifecycleEvents'];
  }
  if (typeof source['maskValues'] === 'boolean') {
    next.maskValues = source['maskValues'];
  }

  const kinds = source['timelineKinds'];
  if (Array.isArray(kinds)) {
    const allowed = kinds.filter((kind): kind is TimelineKind =>
      (TIMELINE_KINDS as readonly string[]).includes(kind as string),
    );
    next.timelineKinds = [...new Set(allowed)];
  }

  const slow = source['slowRequestMs'];
  if (typeof slow === 'number' && Number.isFinite(slow)) {
    next.slowRequestMs = clamp(slow, SLOW_REQUEST_MIN_MS, SLOW_REQUEST_MAX_MS);
  }

  return next;
}

export interface PrefsBackend {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

/** Probes with a real write: a readable-but-unwritable store must degrade too. */
function detectBackend(): { backend: PrefsBackend | null } {
  try {
    const storage = globalThis.localStorage;
    if (!storage) return { backend: null };
    const probe = `${STORAGE_KEY}:probe`;
    storage.setItem(probe, '1');
    storage.removeItem(probe);
    return {
      backend: {
        getItem: (key) => storage.getItem(key),
        setItem: (key, value) => storage.setItem(key, value),
      },
    };
  } catch {
    return { backend: null };
  }
}

export class PrefsStore {
  private readonly backend: PrefsBackend | null;
  private values: PanelPrefs;

  constructor(backend?: PrefsBackend | null) {
    this.backend = backend === undefined ? detectBackend().backend : backend;
    this.values = this.read();
  }

  /** False = in-memory only; settings will not survive a panel reopen. */
  isPersistent(): boolean {
    return this.backend !== null;
  }

  all(): PanelPrefs {
    return this.values;
  }

  get<K extends keyof PanelPrefs>(key: K): PanelPrefs[K] {
    return this.values[key];
  }

  set<K extends keyof PanelPrefs>(key: K, value: PanelPrefs[K]): void {
    this.values = coercePrefs({ ...this.values, [key]: value });
    this.write();
  }

  private read(): PanelPrefs {
    if (!this.backend) return coercePrefs(null);
    let raw: string | null = null;
    try {
      raw = this.backend.getItem(STORAGE_KEY);
    } catch {
      return coercePrefs(null);
    }
    if (raw === null) return coercePrefs(null);
    try {
      return coercePrefs(JSON.parse(raw));
    } catch {
      return coercePrefs(null);
    }
  }

  private write(): void {
    if (!this.backend) return;
    try {
      this.backend.setItem(STORAGE_KEY, JSON.stringify(this.values));
    } catch {
      // Quota or a store that turned read-only mid-session: the in-memory
      // values stay authoritative for this panel's lifetime.
    }
  }
}
