export { createSyncEngine, type SyncEngine, type SyncEngineOptions, type EngineEvents, type Progress } from './core/engine';
export { defineCollection, hashScope, type Collection, type CollectionConfig, type AnyCollection } from './core/collection';
export { cursorStore, cursorMetaKey, type CursorKey, type CursorState } from './core/cursors';
export { META_TABLE, type Store, type WriteTx, type KV } from './core/store';
export type { NetworkStatus, AppStateSource, AppStateValue, Logger } from './core/environment';
export {
  SyncError,
  ConfigError,
  ContractError,
  AbortError,
  isAbortError,
  isNetworkError,
  getStatus,
  getRetryAfterMs,
  defaultClassifyError,
} from './core/errors';
export { createJobQueue, type JobQueue, type JobSpec, type JobContext, type JobEvent, type JobQueueOptions } from './core/queue';
export { writePage, type PageWrite, type PageResult } from './core/pipeline';
export { linkSignals, sleep, backoffDelay, Mutex, Semaphore } from './util';
export type {
  Key,
  Row,
  Cursor,
  Scope,
  Context,
  StrategyName,
  Lane,
  Status,
  FetchPage,
  FetchPageArgs,
  FetchPageResult,
  ErrorClass,
  ClassifyError,
} from './core/types';
