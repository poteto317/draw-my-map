import { COLLAB_SYNC_TIMEOUT_MS } from "@/domain/collab/collabRoomPolicy";
import type { CollabSyncStatus } from "@/services/collab/collabDocumentSession";

export type CollabSyncGate = {
  /** 接続のたびに呼ぶ。最初の準備完了まではタイマーを 1 本だけ持つ */
  begin: () => void;
  /** 今の接続の準備が初めて整ったら true（接続ごとに 1 回） */
  tryOpen: (readStatus: () => CollabSyncStatus) => boolean;
  cancelTimeout: () => void;
};

/** 接続してから文書を受け取り終えるまでの準備完了の判定と、初回のタイムアウト。runtime ごとに作る */
export function createCollabSyncGate(options: {
  role: "owner" | "editor";
  onTimeout: () => void;
}): CollabSyncGate {
  let opened = false;
  let everOpened = false;
  let timer: number | undefined;

  const cancelTimeout = () => {
    if (timer !== undefined) window.clearTimeout(timer);
    timer = undefined;
  };

  return {
    begin() {
      opened = false;
      if (everOpened || timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        options.onTimeout();
      }, COLLAB_SYNC_TIMEOUT_MS);
    },

    tryOpen(readStatus) {
      if (opened) return false;
      const status = readStatus();
      // 空のルームは、所有者なら開始時 push が文書を作る。参加者は内容を待つ
      if (status === "pending" || (status === "empty" && options.role !== "owner")) return false;
      opened = true;
      everOpened = true;
      cancelTimeout();
      return true;
    },

    cancelTimeout,
  };
}
