import type { ShareResult } from "@/domain/share/shareResult";
import { logCleanupFailure, purgeEndedRoom } from "@/server/collab/collabCleanup";
import { recoverArtifactUpdate, includesYjsUpdate } from "@/server/collab/collabDocumentCodec";
import type { CollabRoomClient } from "@/server/collab/collabRoomClient";
import type { CollabStore } from "@/server/collab/collabStore";
import type { CollabSessionRow } from "@/server/collab/collabTypes";
import { isD1MissingTableError } from "@/server/common/d1Client";

export type CollabClosureDeps = { store: CollabStore; room: CollabRoomClient };

function sameSnapshot(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

export async function closeSession(
  { store, room }: CollabClosureDeps,
  row: CollabSessionRow,
  nowIso: () => string,
  { update, evacuation }: { update?: Uint8Array; evacuation?: Uint8Array } = {},
): Promise<ShareResult<{ documentJson: string; omittedNodeCount?: number }>> {
  const { id } = row;
  let key = row.artifactR2Key;
  let needsSave = !row.disconnectPending;
  let snapshot: Uint8Array;
  if (row.disconnectPending && key) {
    const saved = await store.getArtifact(key);
    if (!saved) return { ok: false, reason: "storage-error" };
    snapshot = saved;
    const incoming = update ?? evacuation;
    if (incoming && !sameSnapshot(saved, incoming) && !(update && includesYjsUpdate(saved, update))) {
      // 退避は Worker 自身のスナップショット。通常終了だけ未送信分を適用してから照合する。
      const current = await room.exportYjsUpdate(id, update);
      if (!current.ok || sameSnapshot(saved, current.value) ||
          (evacuation && !sameSnapshot(evacuation, current.value))) {
        return { ok: false, reason: "disconnect-pending" };
      }
      snapshot = current.value;
      needsSave = true;
    }
  } else if (evacuation) {
    snapshot = evacuation;
  } else if (row.status === "active") {
    const exported = await room.exportYjsUpdate(id, update);
    if (!exported.ok) return exported;
    snapshot = exported.value;
  } else {
    return { ok: false, reason: "not-found" };
  }

  const decoded = recoverArtifactUpdate(snapshot);
  if (!decoded.ok) {
    if (decoded.omittedNodeCount) {
      await store.putArtifact(`collab/${id}/invalid.ydoc`, snapshot);
    }
    return decoded;
  }
  if (needsSave) {
    if (row.disconnectPending && key) {
      // 競合する終了確認や再保存で参照が変わっていたら、その結果を上書きしない。
      if (!(await store.reopenEndedSession(id, key))) return { ok: false, reason: "disconnect-pending" };
      await store.deleteArtifact(key).catch(() => undefined);
    }
    key = `collab/${id}/${evacuation ? "ttl" : "end"}-${crypto.randomUUID()}.ydoc`;
    await store.putArtifact(key, snapshot);
    // D1 応答消失時は参照済みの可能性があるため、明示的な競合時だけ削除する。
    if (!(await store.completeSession(id, row.endedAt ?? nowIso(), key, !!evacuation))) {
      await store.deleteArtifact(key).catch(() => undefined);
      return { ok: false, reason: "not-found" };
    }
  }

  if (!key) return { ok: false, reason: "storage-error" };
  const result = await room.destroyIfUnchanged(id, snapshot);
  if (!result.ok) {
    if (result.reason === "room-changed" && await store.reopenEndedSession(id, key)) {
      await store.deleteArtifact(key).catch(() => undefined);
    }
    return { ok: false, reason: "destroy-failed" };
  }
  if (!(await store.confirmDisconnect(id, key, nowIso()))) return { ok: false, reason: "storage-error" };
  // 消せなくても終了は済んでいる。所有者の次の開始・終了の後に再試行する
  await purgeEndedRoom({ store, room }, id).catch(logCleanupFailure);
  const { documentJson, omittedNodeCount } = decoded.value;
  return { ok: true, value: omittedNodeCount ? decoded.value : { documentJson } };
}

async function listRooms(store: CollabStore, mapId: string) {
  try {
    return await store.listUnclosed(mapId);
  } catch (error) {
    // 共同編集のテーブルを導入していない環境だけを許容する。
    if (isD1MissingTableError(error)) return null;
    throw error;
  }
}

export async function disconnectLink(deps: CollabClosureDeps, mapId: string, linkId: string) {
  const rows = await listRooms(deps.store, mapId);
  const results = await Promise.all((rows ?? [])
    .filter((row) => row.status !== "creating")
    .map((row) => deps.room.revokeLink(row.id, linkId)));
  if (results.some((r) => !r.ok)) throw new Error("revoke-failed");
}

export async function closeSharedRooms(
  deps: CollabClosureDeps, mapId: string, ownerId: string, nowIso: () => string,
) {
  let omittedNodeCount = 0;
  if (!(await listRooms(deps.store, mapId))) return { ok: true, value: {} } as const;
  if (!(await deps.store.blockStarts(mapId, ownerId))) throw new Error("start-in-progress");
  // 開始禁止の直前に active に変わったセッションも含める。
  for (const row of await deps.store.listUnclosed(mapId)) {
    if (row.ownerUserId !== ownerId) throw new Error("owner-mismatch");
    const result = await closeSession(deps, row, nowIso);
    if (!result.ok) {
      if (result.omittedNodeCount) return result;
      throw new Error("close-failed");
    }
    omittedNodeCount += result.value.omittedNodeCount ?? 0;
  }
  return { ok: true, value: omittedNodeCount ? { omittedNodeCount } : {} } as const;
}
