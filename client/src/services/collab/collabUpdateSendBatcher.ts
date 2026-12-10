import {
  COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES,
  COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS,
} from "@/domain/collab/collabRoomPolicy";

export type CollabSendScheduler = {
  now: () => number;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
};

/** 既定の scheduler。呼び出し時にグローバルを参照する（fake timers を後から入れても効く） */
export const defaultCollabSendScheduler: CollabSendScheduler = {
  now: () => performance.now(),
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export type CollabUpdateSendBatcher = {
  enqueue: (update: Uint8Array) => void;
  flush: () => void;
  dispose: () => void;
};

export type CreateCollabUpdateSendBatcherOptions = {
  send: (update: Uint8Array) => void;
  mergeUpdates: (updates: Uint8Array[]) => Uint8Array;
  scheduler?: CollabSendScheduler;
  intervalMs?: number;
  maxBatchBytes?: number;
};

/**
 * ローカルの doc update の送信を束ねる。送信どうしの間隔を intervalMs 以上にし、
 * 間隔内の update は mergeUpdates で 1 通にまとめる。まとめると maxBatchBytes を
 * 超えるときは、まとめずに送る（Worker の 1 通の検査に掛けないため）。
 */
export function createCollabUpdateSendBatcher(
  options: CreateCollabUpdateSendBatcherOptions,
): CollabUpdateSendBatcher {
  const scheduler = options.scheduler ?? defaultCollabSendScheduler;
  const intervalMs = options.intervalMs ?? COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS;
  const maxBatchBytes = options.maxBatchBytes ?? COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES;
  let pending: Uint8Array[] = [];
  let pendingBytes = 0;
  let lastSentAt = Number.NEGATIVE_INFINITY;
  let timer: unknown = null;
  let disposed = false;

  const clearTimer = () => {
    if (timer === null) return;
    scheduler.clearTimeout(timer);
    timer = null;
  };

  /** 前回の送信から次に送れるまでの残り（巻き戻りは経過済み） */
  const remainingMs = (now: number) =>
    now < lastSentAt ? 0 : Math.max(0, lastSentAt + intervalMs - now);

  const sendNow = (update: Uint8Array) => {
    options.send(update);
    lastSentAt = scheduler.now();
  };

  const flush = () => {
    if (disposed || pending.length === 0) return;
    clearTimer();
    const updates = pending;
    pending = [];
    pendingBytes = 0;
    sendNow(updates.length === 1 ? updates[0]! : options.mergeUpdates(updates));
  };

  const onTimer = () => {
    timer = null;
    if (disposed) return;
    const rest = remainingMs(scheduler.now());
    if (rest > 0) {
      timer = scheduler.setTimeout(onTimer, rest);
      return;
    }
    flush();
  };

  return {
    enqueue(update) {
      if (disposed) return;
      if (pendingBytes + update.byteLength > maxBatchBytes) {
        flush();
        sendNow(update);
        return;
      }
      if (pending.length === 0 && remainingMs(scheduler.now()) === 0) {
        sendNow(update);
        return;
      }
      pending.push(update);
      pendingBytes += update.byteLength;
      if (timer === null) {
        timer = scheduler.setTimeout(onTimer, remainingMs(scheduler.now()));
      }
    },
    flush,
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimer();
      pending = [];
      pendingBytes = 0;
    },
  };
}
