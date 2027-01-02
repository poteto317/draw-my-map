/** @jest-environment node */

import { createMapDocument, serializeMapDocument } from "@/domain/persistence/mapDocumentCodec";
import { closeSharedRooms } from "@/server/collab/collabClosure";
import { encodeDocumentJson } from "@/server/collab/collabDocumentCodec";
import { createMemoryCollabRoomClient } from "@/server/collab/testing/memoryCollabRoomClient";
import { createMemoryCollabStore } from "@/server/collab/testing/memoryCollabStore";
import { D1QueryError } from "@/server/common/d1Client";
import { createTestNode } from "@/testing/createTestNode";

const NOW = "2026-12-03T00:00:00.000Z";

afterEach(() => {
  jest.restoreAllMocks();
});

function setup() {
  const store = createMemoryCollabStore();
  const room = createMemoryCollabRoomClient({ ticketSecret: "ticket-secret" });
  const block = jest.spyOn(store, "blockStarts");
  const exportUpdate = jest.spyOn(room, "exportYjsUpdate");
  const destroy = jest.spyOn(room, "destroyIfUnchanged");
  const close = () => closeSharedRooms({ store, room }, "shared-map", "owner", () => NOW);
  return { store, room, block, exportUpdate, destroy, close };
}

it.each(["no-such-table", "failed"] as const)(
  "共有解除の一覧取得エラー %s は共同編集テーブルがない場合だけ許容する",
  async (kind) => {
    const { store, block, exportUpdate, destroy, close } = setup();
    const error = new D1QueryError(kind);
    const list = jest.spyOn(store, "listUnclosed").mockRejectedValueOnce(error);

    const result = close();
    if (kind === "no-such-table") {
      await expect(result).resolves.toEqual({ ok: true, value: {} });
    } else {
      await expect(result).rejects.toBe(error);
    }
    expect(list.mock.calls).toEqual([["shared-map"]]);
    expect(block).not.toHaveBeenCalled();
    expect(exportUpdate).not.toHaveBeenCalled();
    expect(destroy).not.toHaveBeenCalled();
  },
);

it("共有解除時に Worker が書き出せなければ close-failed で中断し、編集中の文書を保つ", async () => {
  const { store, room, block, exportUpdate, destroy, close } = setup();
  const id = "active-session";
  const document = createMapDocument([createTestNode({ id: 1, label: "編集中" })], "manual");
  const encoded = encodeDocumentJson(serializeMapDocument(document));
  if (!encoded.ok) throw new Error("文書の符号化に失敗");
  await store.insertSession({
    id, ownerUserId: "owner", localMapId: "local", sharedMapId: "shared-map",
    status: "active", createdAt: NOW, endedAt: null, artifactR2Key: null,
  });
  await room.seed(id, encoded.value.slice());
  const before = await store.getSession(id);
  const put = jest.spyOn(store, "putArtifact");
  const remove = jest.spyOn(store, "deleteArtifact");
  exportUpdate.mockResolvedValueOnce({ ok: false, reason: "export-failed" });

  await expect(close()).rejects.toThrow(/^close-failed$/);
  expect(block.mock.calls).toEqual([["shared-map", "owner"]]);
  expect(exportUpdate.mock.calls).toEqual([[id, undefined]]);
  expect(put).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
  expect(destroy).not.toHaveBeenCalled();
  await expect(store.getSession(id)).resolves.toEqual(before);
  await expect(room.exportYjsUpdate(id)).resolves.toEqual({ ok: true, value: encoded.value });
});

describe("終了後のルーム文書の削除", () => {
  const id = "active-session";

  async function setupActive() {
    const deps = setup();
    const { store, room } = deps;
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const encoded = encodeDocumentJson(serializeMapDocument(
      createMapDocument([createTestNode({ id: 1, label: "編集中" })], "manual"),
    ));
    if (!encoded.ok) throw new Error("文書の符号化に失敗");
    await store.insertSession({
      id, ownerUserId: "owner", localMapId: "local", sharedMapId: "shared-map",
      status: "active", createdAt: NOW, endedAt: null, artifactR2Key: null,
    });
    await room.seed(id, encoded.value);
    const confirm = jest.spyOn(store, "confirmDisconnect");
    const purge = jest.spyOn(room, "purge");
    return { ...deps, warn, confirm, purge };
  }

  it("終了を確認してから文書を消し、削除済みと記録する", async () => {
    const { store, close, warn, confirm, purge } = await setupActive();

    await expect(close()).resolves.toEqual({ ok: true, value: {} });
    expect(purge.mock.calls).toEqual([[id]]);
    expect(confirm.mock.invocationCallOrder[0]).toBeLessThan(purge.mock.invocationCallOrder[0]);
    await expect(store.getSession(id)).resolves.toMatchObject({
      status: "ended", disconnectPending: false, roomPurged: true,
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(["purge の失敗", "purge の例外", "markRoomPurged の例外"])("%sでも終了は成功し、未削除のまま残す", async (failure) => {
    const { store, close, warn, purge } = await setupActive();
    if (failure === "purge の失敗") purge.mockResolvedValueOnce({ ok: false, reason: "purge-failed" });
    else if (failure === "purge の例外") purge.mockRejectedValueOnce(new Error(id));
    else jest.spyOn(store, "markRoomPurged").mockRejectedValueOnce(new Error(id));

    await expect(close()).resolves.toEqual({ ok: true, value: {} });
    expect(purge).toHaveBeenCalledTimes(1);
    await expect(store.getSession(id)).resolves.toMatchObject({
      status: "ended", disconnectPending: false, roomPurged: false,
    });
    expect(warn.mock.calls).toEqual([["collab-cleanup-failed"]]);
  });

  it.each(["destroyIfUnchanged", "confirmDisconnect"])("%s が失敗したら文書を消さない", async (step) => {
    const { store, close, destroy, confirm, purge } = await setupActive();
    if (step === "destroyIfUnchanged") destroy.mockResolvedValueOnce({ ok: false, reason: "destroy-failed" });
    else confirm.mockResolvedValueOnce(false);

    await expect(close()).rejects.toThrow(/^close-failed$/);
    expect(purge).not.toHaveBeenCalled();
    await expect(store.getSession(id)).resolves.toMatchObject({ disconnectPending: true, roomPurged: false });
  });
});
