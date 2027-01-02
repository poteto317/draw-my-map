import { COLLAB_LIMITS } from "@/domain/collab/collabLimits";
import type { CollabRoomClient } from "@/server/collab/collabRoomClient";
import type { CollabStore } from "@/server/collab/collabStore";

export type CollabCleanupDeps = { store: CollabStore; room: CollabRoomClient };

/** 1 回の後始末で処理する件数 */
const ROOMS_PER_RUN = 5;
const ARTIFACTS_PER_RUN = 10;

/** ID・キーを出さないよう、例外の内容は受け取らない */
export function logCleanupFailure(): void {
  console.warn("collab-cleanup-failed");
}

/** 終了確認済みのルームの文書を消す。失敗は例外にする。呼び出し側が、終了の結果に影響させない */
export async function purgeEndedRoom({ store, room }: CollabCleanupDeps, id: string): Promise<void> {
  const result = await room.purge(id);
  if (!result.ok) throw new Error(result.reason);
  await store.markRoomPurged(id);
}

/** 一覧の失敗も 1 件ごとの失敗も、ほかの処理を止めない */
async function processEach<T>(list: () => Promise<T[]>, run: (item: T) => Promise<void>): Promise<void> {
  try {
    const results = await Promise.allSettled((await list()).map(run));
    if (results.some((result) => result.status === "rejected")) logCleanupFailure();
  } catch {
    logCleanupFailure();
  }
}

/** 所有者の、消し残したルーム文書と置き換えられた成果物を消す。例外を投げない */
export async function cleanUpOwner(
  deps: CollabCleanupDeps,
  ownerUserId: string,
  nowMs: number,
): Promise<void> {
  const { store } = deps;
  await processEach(
    () => store.listUnpurgedRooms(ownerUserId, ROOMS_PER_RUN),
    (id) => purgeEndedRoom(deps, id),
  );
  // 成果物は文書を削除済みの行だけが対象なので、ルームの再試行を終えてから選ぶ
  const supersededBefore = new Date(nowMs - COLLAB_LIMITS.supersededArtifactRetentionMs).toISOString();
  await processEach(
    () => store.listSupersededArtifacts(ownerUserId, supersededBefore, ARTIFACTS_PER_RUN),
    async ({ id, key }) => {
      // D1 の参照を先に消すと、R2 の削除に失敗した成果物を見つけられなくなる
      await store.deleteArtifact(key);
      await store.clearArtifact(id, key);
    },
  );
}
