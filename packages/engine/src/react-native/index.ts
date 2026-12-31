import type { AppStateSource, AppStateValue, NetworkStatus } from '../core/environment';

/** The parts of `@react-native-community/netinfo` this adapter uses. */
export interface NetInfoLike {
  fetch(): Promise<NetInfoStateLike>;
  addEventListener(listener: (state: NetInfoStateLike) => void): () => void;
}
export interface NetInfoStateLike {
  isConnected: boolean | null;
  isInternetReachable?: boolean | null;
}

function isOnline(s: NetInfoStateLike): boolean {
  // `null` means "not known yet": treat as online and let a failed request decide.
  return s.isConnected !== false && s.isInternetReachable !== false;
}

/**
 * Network status from NetInfo. Pass the module in, so the core never imports it:
 * `netInfoStatus(NetInfo)`.
 */
export function netInfoStatus(netInfo: NetInfoLike): NetworkStatus {
  return {
    async isOnline() {
      return isOnline(await netInfo.fetch());
    },
    subscribe(cb) {
      let last: boolean | undefined;
      return netInfo.addEventListener((state) => {
        const v = isOnline(state);
        if (v !== last) {
          last = v;
          cb(v);
        }
      });
    },
  };
}

/** The parts of React Native's `AppState` this adapter uses. */
export interface AppStateLike {
  currentState?: string | null;
  addEventListener(type: 'change', listener: (state: string) => void): { remove(): void };
}

/** Foreground/background events from React Native's `AppState`: `appStateEvents(AppState)`. */
export function appStateEvents(appState: AppStateLike): AppStateSource {
  return {
    subscribe(cb) {
      let last: AppStateValue = appState.currentState === 'active' ? 'active' : 'background';
      const sub = appState.addEventListener('change', (raw) => {
        const next: AppStateValue = raw === 'active' ? 'active' : 'background';
        if (next !== last) {
          last = next;
          cb(next);
        }
      });
      return () => sub.remove();
    },
  };
}
