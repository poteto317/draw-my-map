/** @jest-environment node */

import {
  resolveCommentStore,
  resolveNotificationStore,
  resolveShareStore,
} from "@/server/share/shareApiDeps";
import { createMemoryShareCommentStore } from "@/server/share/testing/memoryShareCommentStore";
import { createMemoryShareNotificationStore } from "@/server/share/testing/memoryShareNotificationStore";
import {
  createMemoryShareStore,
  unusedClients,
} from "@/server/share/testing/memoryShareStore";

describe("既定のストアの選択", () => {
  it("差し込まれたストアは、その実体をそのまま返す", () => {
    const { d1, r2 } = unusedClients();
    const store = createMemoryShareStore();
    const commentStore = createMemoryShareCommentStore();
    const notificationStore = createMemoryShareNotificationStore();

    expect(resolveShareStore({ store, d1, r2 })).toBe(store);
    expect(resolveCommentStore({ commentStore, d1 })).toBe(commentStore);
    expect(resolveNotificationStore({ notificationStore, d1 })).toBe(notificationStore);
  });

  it("共有のストアは、差し込みが無ければ渡した d1 と r2 を使う", async () => {
    const { d1, r2 } = unusedClients();
    d1.exec.mockResolvedValue({ results: [], meta: undefined });
    const store = resolveShareStore({ d1, r2 });

    await expect(store.getMap("map-1")).resolves.toBeNull();
    expect(d1.exec).toHaveBeenCalledWith(
      expect.stringContaining("FROM shared_maps"),
      expect.arrayContaining(["map-1"]),
    );
    await store.deleteDocument("key-1");
    expect(r2.deleteObject).toHaveBeenCalledWith("key-1");
  });

  it("コメントのストアは、差し込みが無ければ渡した d1 で読む", async () => {
    const { d1 } = unusedClients();
    d1.exec.mockResolvedValue({ results: [], meta: undefined });

    await expect(resolveCommentStore({ d1 }).listCommentsByMap("map-1")).resolves.toEqual([]);
    expect(d1.exec).toHaveBeenCalledWith(
      expect.stringContaining("FROM share_comments"),
      ["map-1"],
    );
  });

  it("通知のストアは、差し込みが無ければ渡した d1 で読む", async () => {
    const { d1 } = unusedClients();
    d1.exec.mockResolvedValue({ results: [{ c: 3 }], meta: undefined });

    await expect(
      resolveNotificationStore({ d1 }).countUnread("map-1", "user-1"),
    ).resolves.toBe(3);
    expect(d1.exec).toHaveBeenCalledWith(
      expect.stringContaining("FROM share_notifications"),
      ["map-1", "user-1"],
    );
  });
});
