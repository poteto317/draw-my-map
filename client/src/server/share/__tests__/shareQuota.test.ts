/** @jest-environment node */
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createCloudflareShareStore } from "../shareStore";
import { createMemoryShareStore } from "../testing/memoryShareStore";
import { createMemoryShareCommentStore } from "../testing/memoryShareCommentStore";
import { createMemoryShareNotificationStore } from "../testing/memoryShareNotificationStore";
import { createShareService } from "../shareService";
import { createMapDocument, serializeMapDocument } from "@/domain/persistence/mapDocumentCodec";
import { createTestNode } from "@/testing/createTestNode";

function sqliteStore(missingTrigger?: string) {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE shared_maps(id TEXT PRIMARY KEY, owner_user_id TEXT, local_map_id TEXT, title TEXT,
      current_revision_id TEXT, created_at TEXT, updated_at TEXT, UNIQUE(owner_user_id,local_map_id));
    CREATE TABLE share_links(id TEXT PRIMARY KEY, shared_map_id TEXT, token_hash TEXT UNIQUE,
      permission TEXT, created_at TEXT, revoked_at TEXT, expires_at TEXT);
    CREATE TABLE share_revisions(id TEXT PRIMARY KEY, shared_map_id TEXT, r2_key TEXT,
      byte_size INTEGER, content_sha256 TEXT, published_at TEXT);
  `);
  db.exec(readFileSync("../docs/setup/share-quota.sql", "utf8"));
  if (missingTrigger) db.exec(`DROP TRIGGER ${missingTrigger}`);
  const memory = createMemoryShareStore();
  return createCloudflareShareStore(
    {
      async exec(sql, params = []) {
        return { results: db.prepare(sql).all(...(params as SQLInputValue[])), meta: {} };
      },
    },
    {
      putObject: memory.putDocument,
      getObject: memory.getDocument,
      deleteObject: memory.deleteDocument,
    },
  );
}

const owner = { userId: "a", email: "a@example.com", displayName: null };
const other = { ...owner, userId: "b" };
const doc = {
  documentJson: serializeMapDocument(
    createMapDocument([createTestNode({ id: 1, parentId: null, label: "根" })], "manual"),
  ),
};
const quota = { ok: false, reason: "quota-exceeded" };

describe.each([createMemoryShareStore, sqliteStore])("%p", (factory) => {
  function setup() {
    const store = factory();
    const service = createShareService({
      store,
      commentStore: createMemoryShareCommentStore(),
      notificationStore: createMemoryShareNotificationStore(),
      tokenSecret: "secret",
      publicOrigin: "http://localhost",
      nowIso: () => "same",
    });
    const create = (id: number, session = owner) =>
      service.createShare(session, { localMapId: String(id), title: "x", ...doc });
    async function add(id: number) {
      const result = await create(id);
      if (!result.ok) throw Error(result.reason);
      return result.value;
    }
    const publish = (id: string) => service.publish(owner, id, doc);
    return { store, service, create, add, publish };
  }

  it("重複共有は個別照会をせず R2 保存前に拒否する", async () => {
    const { store, create, add } = setup();
    const find = jest.spyOn(store, "findMapByOwnerAndLocalMapId");
    const put = jest.spyOn(store, "putDocument");
    await add(1);
    expect(await create(1)).toEqual({ ok: false, reason: "already-exists" });
    expect(find).not.toHaveBeenCalled();
    expect(put).toHaveBeenCalledTimes(1);
  });

  it("同じローカルマップの同時共有は確定した1件の文書だけ残す", async () => {
    const { store, create } = setup();
    const put = jest.spyOn(store, "putDocument");
    const results = await Promise.all([create(1), create(1)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results).toContainEqual({ ok: false, reason: "already-exists" });
    expect(await store.listMapsByOwner(owner.userId)).toHaveLength(1);
    expect(put).toHaveBeenCalledTimes(2);
    const documents = await Promise.all(put.mock.calls.map(([key]) => store.getDocument(key)));
    expect(documents.filter(Boolean)).toHaveLength(1);
  });

  it("100件目の競合と所有者分離", async () => {
    const { add, create } = setup();
    for (let i = 0; i < 99; i++) await add(i);
    expect(await Promise.all([create(99), create(100)])).toContainEqual(quota);
    expect((await create(99, other)).ok).toBe(true);
  });

  it("500本目の競合・初回・再発行・失効", async () => {
    const { add, create, service, store } = setup();
    const { sharedMapId: id, link } = await add(0);
    const issue = () => service.createLink(owner, id);
    for (let i = 1; i < 499; i++) expect((await issue()).ok).toBe(true);
    expect(await Promise.all([issue(), issue()])).toContainEqual(quota);
    expect(await create(1)).toEqual(quota);
    expect(await service.createLink(other, id)).toMatchObject({ reason: "not-found" });
    const replace = () => service.reissueLink(owner, link.linkId);
    const results = await Promise.all([replace(), replace()]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const active = (await store.listLinksByMap(id)).filter((l) => !l.revokedAt);
    expect(active).toHaveLength(500);
    const commit = store.commitShare;
    jest.spyOn(store, "commitShare").mockImplementationOnce(async (change) => {
      await commit(change);
      throw Error();
    });
    expect((await service.reissueLink(owner, active[1].id)).ok).toBe(false);
    expect((await store.listLinksByMap(id)).filter((l) => !l.revokedAt)).toHaveLength(500);
    await service.revokeLink(owner, active[0].id);
    await add(1);
  });

  it("合計500版で同時刻の最新10版を保持。整理失敗の再試行中は増やさない", async () => {
    const { add, create, store, publish } = setup();
    const { sharedMapId: id } = await add(0);
    const first = (await store.listRevisionsByMap(id))[0];
    for (let i = 1; i <= 50; i++) {
      const map = (await add(i)).sharedMapId;
      for (let j = 1; j < (i === 50 ? 1 : i === 49 ? 9 : 10); j++)
        expect((await publish(map)).ok).toBe(true);
    }
    for (let j = 1; j < 9; j++) expect((await publish(id)).ok).toBe(true);
    const small = (await store.findMapByOwnerAndLocalMapId(owner.userId, "50"))!.id;
    expect(await Promise.all([publish(id), publish(small)])).toContainEqual(quota);
    expect(await publish(small)).toEqual(quota);
    expect(await create(51)).toEqual(quota);
    const before = await store.listRevisionsByMap(id);
    for (const method of ["deleteDocument", "deleteRetiredRevision"] as const) {
      jest.spyOn(store, method).mockRejectedValueOnce(Error()).mockRejectedValueOnce(Error());
      for (let i = 0; i < 2; i++) {
        expect(await publish(id)).toMatchObject({ reason: "storage-error" });
        expect(await store.listRevisionsByMap(id)).toHaveLength(11);
      }
    }
    expect((await publish(id)).ok).toBe(true);
    const kept = await store.listRevisionsByMap(id);
    expect(kept).toHaveLength(10);
    expect(kept).toEqual(expect.arrayContaining(before.slice(3)));
    expect(await store.getDocument(first.r2Key)).toBeNull();
  });

  it("一括失効と公開停止の間に差し替えを試みても有効リンクが残らない", async () => {
    const { add, store, service, publish } = setup();
    const { sharedMapId: id, link } = await add(0);
    const commit = store.commitShare;
    jest.spyOn(store, "commitShare").mockImplementationOnce(async (change) => {
      await store.revokeAllLinksByMap(id, "now");
      return commit(change);
    });
    expect((await service.reissueLink(owner, link.linkId)).ok).toBe(false);
    expect((await service.createLink(owner, id)).ok).toBe(true);
    await store.setCurrentRevision(id, null, "now");
    expect((await store.listLinksByMap(id)).every((l) => l.revokedAt)).toBe(true);
    expect((await publish(id)).ok).toBe(false);
  });

  it("確定応答が消失しても現行版を残す", async () => {
    const { add, store, publish } = setup();
    const { sharedMapId: id } = await add(0);
    const commit = store.commitShare;
    jest.spyOn(store, "commitShare").mockImplementationOnce(async (change) => {
      await commit(change);
      throw Error();
    });
    expect((await publish(id)).ok).toBe(false);
    const rev = await store.getRevision((await store.getMap(id))!.currentRevisionId!);
    expect(await store.getDocument(rev!.r2Key)).toBeTruthy();
  });
});

it.each(["apply_share_write", "discard_share_write", "revoke_when_unpublished"])(
  "%s 未導入時は成功を返さない",
  async (name) => {
    const store = sqliteStore(name);
    const service = createShareService({
      store,
      commentStore: createMemoryShareCommentStore(),
      notificationStore: createMemoryShareNotificationStore(),
      tokenSecret: "secret",
      publicOrigin: "http://localhost",
    });
    const result = await service.createShare(owner, { localMapId: "x", title: "x", ...doc });
    expect(result).toEqual({ ok: false, reason: "storage-error" });
    expect(await store.listMapsByOwner(owner.userId)).toHaveLength(0);
  },
);
