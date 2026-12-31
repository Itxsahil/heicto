/** Network reachability, injected so the core has no platform imports. */
export interface NetworkStatus {
  isOnline(): boolean | Promise<boolean>;
  /** Returns an unsubscribe function. */
  subscribe(cb: (online: boolean) => void): () => void;
}

export type AppStateValue = 'active' | 'background';

/** App foreground/background changes. */
export interface AppStateSource {
  subscribe(cb: (state: AppStateValue) => void): () => void;
}

export interface Logger {
  debug?(msg: string, data?: Record<string, unknown>): void;
  info?(msg: string, data?: Record<string, unknown>): void;
  warn?(msg: string, data?: Record<string, unknown>): void;
  error?(msg: string, data?: Record<string, unknown>): void;
}
