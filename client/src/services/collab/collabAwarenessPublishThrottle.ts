import { COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS } from "@/domain/collab/collabRoomPolicy";
import {
  defaultCollabSendScheduler,
  type CollabSendScheduler,
} from "@/services/collab/collabUpdateSendBatcher";

export type CollabAwarenessPublishThrottle = {
  request: () => void;
  flush: () => void;
  dispose: () => void;
};

export type CreateCollabAwarenessPublishThrottleOptions = {
  /** 送る値は呼び出し時に呼び出し側が読む（部品は値を持たない） */
  publish: () => void;
  scheduler?: CollabSendScheduler;
  intervalMs?: number;
};

/**
 * ローカルの awareness の送信を間引く。送信どうしの間隔を intervalMs 以上にし、
 * 間隔内の request は、最後の 1 回をトレーリングで送る（タイマーは 1 本だけ）。
 */
export function createCollabAwarenessPublishThrottle(
  options: CreateCollabAwarenessPublishThrottleOptions,
): CollabAwarenessPublishThrottle {
  const scheduler = options.scheduler ?? defaultCollabSendScheduler;
  const intervalMs = options.intervalMs ?? COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS;
  let lastPublishedAt = Number.NEGATIVE_INFINITY;
  let timer: unknown = null;
  let disposed = false;

  const clearTimer = () => {
    if (timer === null) return;
    scheduler.clearTimeout(timer);
    timer = null;
  };

  /** 前回の送信から次に送れるまでの残り（巻き戻りは経過済み） */
  const remainingMs = (now: number) =>
    now < lastPublishedAt ? 0 : Math.max(0, lastPublishedAt + intervalMs - now);

  const publishNow = () => {
    options.publish();
    lastPublishedAt = scheduler.now();
  };

  const onTimer = () => {
    timer = null;
    if (disposed) return;
    const rest = remainingMs(scheduler.now());
    if (rest > 0) {
      timer = scheduler.setTimeout(onTimer, rest);
      return;
    }
    publishNow();
  };

  return {
    request() {
      if (disposed || timer !== null) return;
      const rest = remainingMs(scheduler.now());
      if (rest === 0) {
        publishNow();
        return;
      }
      timer = scheduler.setTimeout(onTimer, rest);
    },
    flush() {
      if (disposed || timer === null) return;
      clearTimer();
      publishNow();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimer();
    },
  };
}
