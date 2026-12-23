import { describe, expect, it } from 'vitest';
import { callLines } from '../src/entrypoints/panel/viewmodel/requests';
import { lazyLoadArgument } from '../src/shared/requests/lazy-load';

/** What Livewire puts in the call: `base64_encode(json_encode($snapshot))`. */
const encodeSnapshot = (snapshot: unknown): string => Buffer.from(JSON.stringify(snapshot), 'utf8').toString('base64');

const snapshot = (forMount: unknown, forComponent: unknown = 'App\\Livewire\\Orders\\Stats') => ({
  data: { forMount, forComponent },
  memo: { id: 'abc', name: '__mountParamsContainer' },
  checksum: 'f'.repeat(64),
});

describe('lazyLoadArgument', () => {
  it('reads the mount parameters and the component out of the snapshot', () => {
    const forMount = [{ ownerRecord: [null, { class: 'App\\Models\\Customer', key: 712, s: 'mdl' }], perPage: 10 }, { s: 'arr' }];
    const argument = lazyLoadArgument({ method: '__lazyLoad', params: [encodeSnapshot(snapshot(forMount))] });
    expect(argument).not.toBeNull();
    expect(argument!.component).toBe('App\\Livewire\\Orders\\Stats');
    expect(argument!.forMount).toEqual(forMount);
    // The type a tuple carries becomes a badge, keyed under `forMount`.
    expect({ ...argument!.badges }).toEqual({ 'forMount.ownerRecord': 'Customer' });
  });

  it('reads text outside ASCII as UTF-8', () => {
    const argument = lazyLoadArgument({ method: '__lazyLoad', params: [encodeSnapshot(snapshot([{ title: 'Παραγγελίες' }, { s: 'arr' }]))] });
    expect(argument!.forMount).toEqual([{ title: 'Παραγγελίες' }, { s: 'arr' }]);
  });

  it('leaves the component null when the snapshot does not name it', () => {
    expect(lazyLoadArgument({ method: '__lazyLoad', params: [encodeSnapshot(snapshot([[], { s: 'arr' }], null))] })!.component).toBeNull();
  });

  it('is null for anything that is not that snapshot', () => {
    const stub = { __lw_stub: true as const, type: 'string', size: 20480, path: '0', reason: 'size' as const };
    for (const params of [
      [],
      ['not base64 at all!'],
      [Buffer.from('plain text', 'utf8').toString('base64')],
      [encodeSnapshot({ data: { other: 1 } })],
      [encodeSnapshot(['a list'])],
      [encodeSnapshot({ memo: {} })],
      [stub],
      [42],
    ]) {
      expect(lazyLoadArgument({ method: '__lazyLoad', params })).toBeNull();
    }
  });

  it('reads only the call Livewire names __lazyLoad', () => {
    const params = [encodeSnapshot(snapshot([[], { s: 'arr' }]))];
    expect(lazyLoadArgument({ method: 'load', params })).toBeNull();
  });
});

describe('callLines for a lazy component', () => {
  it('does not repeat the encoded argument when it was read', () => {
    const params = [encodeSnapshot(snapshot([[], { s: 'arr' }]))];
    expect(callLines([{ method: '__lazyLoad', params }])).toEqual(['__lazyLoad(…)']);
    expect(callLines([{ method: '__lazyLoad', params }], true)).toEqual(['__lazyLoad(…)']);
  });

  it('shows the argument as any other call when it could not be read', () => {
    expect(callLines([{ method: '__lazyLoad', params: ['abc'] }])).toEqual(['__lazyLoad("abc")']);
  });
});
