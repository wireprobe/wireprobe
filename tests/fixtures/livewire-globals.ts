/**
 * Fixture objects mimicking the window globals of each Livewire major
 * version. Recorded hook/interceptor event fixtures land with the v3 and v4
 * adapters.
 */

export const v4Globals = {
  Livewire: {
    interceptAction: () => {},
    interceptMessage: () => {},
    interceptRequest: () => {},
    // v4 retains hook() — detection order must check interceptRequest first.
    hook: () => {},
  },
};

export const V4_GLOBAL_INTERCEPTORS = [
  'interceptAction',
  'interceptMessage',
  'interceptRequest',
] as const;

export const v3Globals = {
  Livewire: {
    hook: () => {},
  },
};

export const legacyGlobals = {
  livewire: { version: '2.12.0' },
};

export const noLivewireGlobals = {};
