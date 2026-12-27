import type { D1Client } from "@/server/common/d1Client";
import { createCloudflareShareCommentStore } from "@/server/share/shareCommentStore";
import { createCloudflareShareStore, type ShareStore } from "@/server/share/shareStore";
import type { MemoryShareCommentStore } from "@/server/share/testing/memoryShareCommentStore";
import { unusedClients } from "@/server/share/testing/memoryShareStore";

/** 共有・コメント・通知を d1 で動かすテストの表（createSqliteShareD1 に渡す） */
export const SHARE_D1_TABLES: readonly string[] = [
  "shared_maps",
  "share_links",
  // 手順書の SQL は 1 つのブロックで share_comments も作る
  "share_comment_threads",
  "share_notifications",
];

/** インメモリのストアにあるスレッドとコメントを、すべて d1 へ写す */
export async function copyShareCommentsToD1(
  d1: D1Client,
  source: Pick<MemoryShareCommentStore, "threads" | "comments">,
): Promise<void> {
  const target = createCloudflareShareCommentStore(d1);
  for (const thread of source.threads) await target.insertThreadWithinLimits(thread);
  for (const comment of source.comments) await target.insertCommentWithinLimits(comment);
}

/** インメモリのストアにあるマップ 1 件とそのリンク 1 件、スレッドとコメントを d1 へ写す */
export async function copyShareToD1(
  d1: D1Client,
  source: { store: ShareStore; commentStore: MemoryShareCommentStore },
  ids: { sharedMapId: string; linkId: string },
): Promise<void> {
  const map = await source.store.getMap(ids.sharedMapId);
  const link = await source.store.getLink(ids.linkId);
  if (!map || !link) throw new Error("fixture missing");
  const target = createCloudflareShareStore(d1, unusedClients().r2);
  await target.insertMap(map);
  await target.insertLink(link);
  await copyShareCommentsToD1(d1, source.commentStore);
}
