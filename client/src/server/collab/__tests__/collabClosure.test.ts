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
