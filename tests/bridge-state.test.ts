import { describe, expect, it } from 'vitest';
import { agentAnnounce, cmdCall, cmdDispatch, cmdHighlight, cmdInspect, cmdResult, cmdSet, cmdWatch, ctl, evt } from '../src/protocol';
import type { PortLike } from '../src/shared/messaging/bridge-connection';
import { BridgeConnection } from '../src/shared/messaging/bridge-connection';

class FakePort implements PortLike {
  posted: unknown[] = [];
  private messageCb: ((m: unknown) => void) | null = null;
  private disconnectCb: (() => void) | null = null;

  postMessage(m: unknown): void {
    this.posted.push(m);
  }
  disconnect(): void {}
  onMessage(cb: (m: unknown) => void): void {
    this.messageCb = cb;
  }
  onDisconnect(cb: () => void): void {
    this.disconnectCb = cb;
  }

  // test drivers
  receive(m: unknown): void {
    this.messageCb?.(m);
  }
  ack(): void {
    this.receive(ctl('ack'));
  }
  die(): void {
    this.disconnectCb?.();
  }
}

function manualScheduler() {
  const pending: Array<{ fn: () => void; cancelled: boolean }> = [];
  return {
    schedule(fn: () => void, _ms: number) {
      const entry = { fn, cancelled: false };
      pending.push(entry);
      return () => {
        entry.cancelled = true;
      };
    },
    fireNext(): boolean {
      while (pending.length > 0) {
        const entry = pending.shift()!;
        if (entry.cancelled) continue;
        entry.fn();
        return true;
      }
      return false;
    },
    fireAll() {
      while (this.fireNext()) {
        /* drain */
      }
    },
  };
}

interface Harness {
  conn: BridgeConnection;
  ports: FakePort[];
  connectAttempts: () => number;
  failNextConnects: (n: number) => void;
  timer: ReturnType<typeof manualScheduler>;
  readySignals: () => number;
  delivered: unknown[];
}

function makeHarness(): Harness {
  const ports: FakePort[] = [];
  let attempts = 0;
  let failing = 0;
  let ready = 0;
  const delivered: unknown[] = [];
  const timer = manualScheduler();
  const conn = new BridgeConnection({
    connectPort: () => {
      attempts += 1;
      if (failing > 0) {
        failing -= 1;
        throw new Error('background unreachable');
      }
      const port = new FakePort();
      ports.push(port);
      return port;
    },
    deliverToPage: (frame) => delivered.push(frame),
    onConnected: () => {
      ready += 1;
    },
    schedule: timer.schedule,
  });
  return {
    conn,
    ports,
    connectAttempts: () => attempts,
    failNextConnects: (n) => {
      failing = n;
    },
    timer,
    readySignals: () => ready,
    delivered,
  };
}

describe('bridge connection state machine (spec §6 — on-demand policy)', () => {
  it('no eager Port on load', () => {
    const h = makeHarness();
    expect(h.conn.state).toBe('dormant');
    expect(h.connectAttempts()).toBe(0);
  });

  it('the first outbound frame opens exactly one Port; frames deliver only after ctl:ack', () => {
    const h = makeHarness();
    h.conn.send(agentAnnounce('s', 3));
    h.conn.send(agentAnnounce('s', 3));
    expect(h.connectAttempts()).toBe(1);
    expect(h.conn.state).toBe('connecting'); // Port creation is not liveness
    expect(h.ports[0]!.posted).toHaveLength(0); // nothing flushed unacked
    h.ports[0]!.ack();
    expect(h.conn.state).toBe('connected');
    expect(h.ports[0]!.posted).toHaveLength(2);
    expect(h.readySignals()).toBe(1); // bridge-ready fires on ack, not on connect
  });

  it('evt frames are dropped while no panel is attached — pending evt data must not wake the background', () => {
    const h = makeHarness();
    h.conn.send(evt('s', 1, []));
    expect(h.connectAttempts()).toBe(0);
    expect(h.conn.state).toBe('dormant');
    expect(h.conn.queuedCount).toBe(0);
  });

  it('evt frames flow once ctl:panel-attached arrives on the current Port', () => {
    const h = makeHarness();
    h.conn.send(agentAnnounce('s', 3)); // opens the Port
    h.ports[0]!.ack();
    h.ports[0]!.receive(ctl('panel-attached'));
    h.conn.send(evt('s', 1, []));
    expect(h.ports[0]!.posted).toHaveLength(2);
  });

  it('ctl:wake connects a portless bridge — the Port is the acknowledgement the background waits for', () => {
    const h = makeHarness();
    h.conn.wake();
    expect(h.connectAttempts()).toBe(1);
    expect(h.conn.state).toBe('connecting');
    h.ports[0]!.ack();
    expect(h.conn.state).toBe('connected');
    expect(h.readySignals()).toBe(1);
  });

  it('unacked-Port frames are never lost: a FIRST dead Port with queued frames earns the finite burst, then dormancy with the queue retained', () => {
    const h = makeHarness();
    h.conn.send(agentAnnounce('s', 3)); // one-shot — must not die with the Port
    expect(h.ports[0]!.posted).toHaveLength(0);
    h.timer.fireAll(); // ack timeout → finite burst (3 more dead Ports) → dormant
    expect(h.connectAttempts()).toBe(1 + 3); // initial + full burst, bounded — no loop
    expect(h.conn.state).toBe('dormant');
    expect(h.conn.queuedCount).toBe(1); // the announce survived
    h.conn.wake(); // next trigger (a panel opened)
    h.ports[4]!.ack();
    expect(h.ports[4]!.posted).toHaveLength(1); // delivered on the healthy Port
  });

  it('a first dead Port earns the burst ONLY while frames are queued (a waked empty bridge stays dormant)', () => {
    const h = makeHarness();
    h.conn.wake(); // non-Livewire page: nothing queued
    h.timer.fireAll(); // ack timeout on the dead Port
    expect(h.connectAttempts()).toBe(1); // no burst — nothing to deliver
    expect(h.conn.state).toBe('dormant'); // background re-wakes via its own retries
  });

  it('disconnect with panel attached runs a finite burst (max 3 attempts) then goes dormant', () => {
    const h = makeHarness();
    h.conn.send(agentAnnounce('s', 3));
    h.ports[0]!.ack();
    h.ports[0]!.receive(ctl('panel-attached'));
    h.failNextConnects(99); // background stays dead
    h.ports[0]!.die();
    h.timer.fireAll(); // run out the whole burst
    expect(h.connectAttempts()).toBe(1 + 3); // initial + exactly 3 burst attempts
    expect(h.conn.state).toBe('dormant');
  });

  it('the burst survives a connectable-but-dead Port: unacked burst attempt recycles and the burst continues', () => {
    const h = makeHarness();
    h.conn.send(agentAnnounce('s', 3));
    h.ports[0]!.ack();
    h.ports[0]!.receive(ctl('panel-attached'));
    h.ports[0]!.die(); // attached → burst; attempt 1 connects immediately
    expect(h.connectAttempts()).toBe(2);
    h.timer.fireNext(); // ack timeout on the zombie Port → recycle, burst continues
    h.timer.fireNext(); // next burst attempt
    expect(h.connectAttempts()).toBe(3);
    h.ports[2]!.ack();
    expect(h.conn.state).toBe('connected');
  });

  it('disconnect with panel detached and empty queue goes dormant immediately — no reconnect', () => {
    const h = makeHarness();
    h.conn.send(agentAnnounce('s', 3));
    h.ports[0]!.ack(); // healthy: queue flushed and empty
    h.ports[0]!.die(); // never attached, nothing pending
    expect(h.connectAttempts()).toBe(1);
    expect(h.conn.state).toBe('dormant');
  });

  it('a successful (acked) reconnect does NOT replenish the burst budget — an unattached fresh Port that idles out goes dormant', () => {
    const h = makeHarness();
    h.conn.send(agentAnnounce('s', 3));
    h.ports[0]!.ack();
    h.ports[0]!.receive(ctl('panel-attached'));
    h.ports[0]!.die(); // attached → burst; attempt 1 succeeds
    expect(h.connectAttempts()).toBe(2);
    h.ports[1]!.ack(); // acked — burst over, budget zeroed
    expect(h.conn.state).toBe('connected');
    h.ports[1]!.die(); // nothing re-asserted attachment, queue empty
    h.timer.fireAll();
    expect(h.connectAttempts()).toBe(2); // no new burst — budget not replenished
    expect(h.conn.state).toBe('dormant');
  });

  it('stale-attachment cleanup: attachment never survives its Port', () => {
    const h = makeHarness();
    h.conn.send(agentAnnounce('s', 3));
    h.ports[0]!.ack();
    h.ports[0]!.receive(ctl('panel-attached'));
    expect(h.conn.panelAttached).toBe(true);
    h.ports[0]!.die();
    expect(h.conn.panelAttached).toBe(false); // reset on disconnect
    h.ports[1]!.ack(); // burst attempt 1 reconnected; background hasn't re-asserted
    expect(h.conn.state).toBe('connected');
    expect(h.conn.panelAttached).toBe(false);
  });

  it('re-asserted attachment on the fresh Port keeps burst eligibility alive (panel really still open)', () => {
    const h = makeHarness();
    h.conn.send(agentAnnounce('s', 3));
    h.ports[0]!.ack();
    h.ports[0]!.receive(ctl('panel-attached'));
    h.ports[0]!.die();
    h.ports[1]!.ack();
    h.ports[1]!.receive(ctl('panel-attached')); // background re-asserts on re-pair
    h.ports[1]!.die();
    expect(h.connectAttempts()).toBe(3); // burst ran again — attachment was live
    h.ports[2]!.ack();
    expect(h.conn.state).toBe('connected');
  });

  it('a new outbound frame supersedes dormancy after a failed on-demand connect', () => {
    const h = makeHarness();
    h.failNextConnects(1);
    h.conn.send(agentAnnounce('s', 3));
    expect(h.conn.state).toBe('dormant'); // connect failed, queue retained
    expect(h.conn.queuedCount).toBe(1);
    h.conn.send(agentAnnounce('s', 3)); // any valid agent frame retries
    h.ports[0]!.ack();
    expect(h.conn.state).toBe('connected');
    expect(h.ports[0]!.posted).toHaveLength(2); // both frames delivered in order
  });

  it('enforces command directions at the bridge boundary', () => {
    const h = makeHarness();
    // Page-originated downward commands never open a Port or relay upward.
    h.conn.send(cmdSet('s', 'c', 'count', 1));
    h.conn.send(cmdCall('c', 'c', 'increment', []));
    h.conn.send(cmdInspect('i', 'c', 'deep'));
    // M5's two new commands obey the same rule.
    h.conn.send(cmdHighlight('h', 'all', true));
    h.conn.send(cmdDispatch('d', 'beacon-pinged', { pings: 1 }));
    // M5.1's watch obeys it too — a page that forged one would point the
    // agent's state re-read at a component of its choosing.
    h.conn.send(cmdWatch('w', 'bE4cN0'));
    expect(h.connectAttempts()).toBe(0);

    // Establish a Port with a valid upward frame, then drive panel messages.
    h.conn.send(agentAnnounce('session', 3));
    h.ports[0]!.ack();
    h.ports[0]!.receive(cmdSet('s', 'c', 'count', 2));
    h.ports[0]!.receive(cmdCall('c', 'c', 'increment', [1]));
    h.ports[0]!.receive(cmdInspect('i', 'c', 'deep'));
    h.ports[0]!.receive(cmdHighlight('h', 'lNqXz7'));
    h.ports[0]!.receive(cmdDispatch('d', 'beacon-pinged', { pings: 1 }, { componentId: 'bE4cN0' }));
    h.ports[0]!.receive(cmdWatch('w', 'bE4cN0'));
    h.ports[0]!.receive(cmdWatch('w2', null));
    h.ports[0]!.receive(cmdResult('forged-result', true));
    expect(h.delivered.map((frame) => (frame as { kind: string }).kind)).toEqual([
      'cmd:set',
      'cmd:call',
      'cmd:inspect',
      'cmd:highlight',
      'cmd:dispatch',
      'cmd:watch',
      'cmd:watch',
    ]);

    // cmd:result is the only command-family frame allowed upward.
    h.conn.send(cmdResult('result', true));
    expect(h.ports[0]!.posted.at(-1)).toEqual(cmdResult('result', true));
  });
});
