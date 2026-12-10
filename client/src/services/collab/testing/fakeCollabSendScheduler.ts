import type { CollabSendScheduler } from "@/services/collab/collabUpdateSendBatcher";

type FakeTimer = { at: number; fn: () => void; id: number };

/**
 * テスト用の偽の scheduler。Jest の fake timers を使わず、時計とタイマーを手で進める。
 * `__tests__` の下に置くと testMatch に拾われるため `testing/` に置く。
 */
export function createFakeCollabSendScheduler() {
  let now = 0;
  let nextId = 1;
  const timers: FakeTimer[] = [];
  const scheduler: CollabSendScheduler = {
    now: () => now,
    setTimeout: (fn, ms) => {
      const timer = { at: now + ms, fn, id: nextId++ };
      timers.push(timer);
      return timer.id;
    },
    clearTimeout: (handle) => {
      const index = timers.findIndex((t) => t.id === handle);
      if (index >= 0) timers.splice(index, 1);
    },
  };
  return {
    scheduler,
    /** 時計を ms 進め、期限の来たタイマーを順に実行する */
    advance(ms: number) {
      const target = now + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const due = timers[0];
        if (!due || due.at > target) break;
        timers.shift();
        now = due.at;
        due.fn();
      }
      now = target;
    },
    setNow(value: number) {
      now = value;
    },
    pendingTimers: () => timers.length,
    /** いちばん早いタイマーを外し、時計を進めずに実行する（満了が早い場合の再現） */
    fireNextTimerEarly() {
      timers.sort((a, b) => a.at - b.at);
      const due = timers.shift();
      due?.fn();
    },
  };
}
