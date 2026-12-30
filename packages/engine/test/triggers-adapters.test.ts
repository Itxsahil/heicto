import { describe, expect, it } from 'vitest';
import { createSyncEngine, type AppStateValue, type NetworkStatus } from '../src';
import { appStateEvents, netInfoStatus, type NetInfoStateLike } from '../src/react-native';
import { memoryStore } from '../src/store-memory';
import { mirrorCollection, serverWith } from './helpers';

function sources() {
  let online = true;
  const netSubs = new Set<(v: boolean) => void>();
  const appSubs = new Set<(v: AppStateValue) => void>();
  const network: NetworkStatus & { set(v: boolean): void } = {
    isOnline: async () => online,
    subscribe: (cb) => (netSubs.add(cb), () => netSubs.delete(cb)),
    set(v) {
      online = v;
      netSubs.forEach((cb) => cb(v));
    },
  };
  const appState = {
    subscribe: (cb: (v: AppStateValue) => void) => (appSubs.add(cb), () => appSubs.delete(cb)),
    emit: (v: AppStateValue) => appSubs.forEach((cb) => cb(v)),
    get count() {
      return appSubs.size;
    },
  };
  return { network, appState, netSubs };
}

describe('triggers', () => {
  async function setup() {
    const s1 = serverWith(5, 'a');
    const s2 = serverWith(5, 'b');
    const { network, appState, netSubs } = sources();
    const store = memoryStore();
    const engine = createSyncEngine({
      store,
      network,
      appState,
      collections: [mirrorCollection(s1, { name: 'a' }), mirrorCollection(s2, { name: 'b' })],
    });
    await engine.start();
    await engine.idle();
    return { s1, s2, network, appState, netSubs, engine, store };
  }
  const deltas = (s: ReturnType<typeof serverWith>, from: number) => s.log.slice(from).filter((r) => r.strategy === 'delta');

  it('app foreground queues exactly one delta per collection', async () => {
    const { s1, s2, appState, engine } = await setup();
    const n1 = s1.log.length;
    const n2 = s2.log.length;
    appState.emit('background');
    appState.emit('active');
    await engine.idle();
    expect(deltas(s1, n1)).toHaveLength(1);
    expect(deltas(s2, n2)).toHaveLength(1);
    expect(s1.log.length - n1).toBe(1);
  });

  it('network return queues exactly one delta per collection', async () => {
    const { s1, s2, network, engine } = await setup();
    const n1 = s1.log.length;
    const n2 = s2.log.length;
    network.set(false);
    network.set(false);
    network.set(true);
    await engine.idle();
    expect(deltas(s1, n1)).toHaveLength(1);
    expect(deltas(s2, n2)).toHaveLength(1);
  });

  it('stop() unsubscribes from triggers', async () => {
    const { appState, netSubs, engine, s1 } = await setup();
    expect(appState.count).toBe(1);
    await engine.stop();
    expect(appState.count).toBe(0);
    expect(netSubs.size).toBe(0);
    const n = s1.log.length;
    appState.emit('active');
    await engine.idle();
    expect(s1.log.length).toBe(n);
  });
});

describe('react-native adapters', () => {
  it('netInfoStatus maps NetInfo state and drops repeats', async () => {
    let listener!: (s: NetInfoStateLike) => void;
    let state: NetInfoStateLike = { isConnected: true, isInternetReachable: null };
    const net = netInfoStatus({
      fetch: async () => state,
      addEventListener: (l) => ((listener = l), () => {}),
    });
    expect(await net.isOnline()).toBe(true);
    state = { isConnected: true, isInternetReachable: false };
    expect(await net.isOnline()).toBe(false);
    const got: boolean[] = [];
    net.subscribe((v) => got.push(v));
    listener({ isConnected: false });
    listener({ isConnected: false });
    listener({ isConnected: true, isInternetReachable: true });
    listener({ isConnected: null });
    expect(got).toEqual([false, true]);
  });

  it('appStateEvents maps AppState and drops repeats', () => {
    let listener!: (s: string) => void;
    let removed = false;
    const src = appStateEvents({
      currentState: 'active',
      addEventListener: (_t, l) => ((listener = l), { remove: () => (removed = true) }),
    });
    const got: string[] = [];
    const off = src.subscribe((v) => got.push(v));
    listener('active');
    listener('inactive');
    listener('background');
    listener('active');
    off();
    expect(got).toEqual(['background', 'active']);
    expect(removed).toBe(true);
    const src2 = appStateEvents({ addEventListener: (_t, l) => ((listener = l), { remove() {} }) });
    const got2: string[] = [];
    src2.subscribe((v) => got2.push(v));
    listener('active');
    expect(got2).toEqual(['active']);
  });
});
