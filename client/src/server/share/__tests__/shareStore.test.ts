/** @jest-environment node */

import type {
  SharedMapRecord,
  ShareLinkRecord,
  ShareRevisionRecord,
} from "@/server/share/shareRecords";
import { createCloudflareShareStore, type ShareStore } from "@/server/share/shareStore";
import type { D1Client } from "@/server/common/d1Client";
import type { R2Client } from "@/server/common/r2Client";
import { createMemoryShareStore, unusedClients } from "@/server/share/testing/memoryShareStore";
import { createSqliteShareD1 } from "@/server/share/testing/sqliteShareD1";

const createdAt = "2026-12-03T01:00:00.000Z";
const updatedAt = "2026-12-03T02:00:00.000Z";

const map: SharedMapRecord = {
  id: "shared", ownerUserId: "owner", localMapId: "local", title: "地図",
  currentRevisionId: "revision", createdAt, updatedAt,
};
const revision: ShareRevisionRecord = {
  id: "revision", sharedMapId: "shared", r2Key: "doc", byteSize: 42, contentSha256: "hash",
  publishedAt: updatedAt,
};
const link: ShareLinkRecord = {
  id: "link", sharedMapId: "shared", tokenHash: "token", permission: "view",
  createdAt, revokedAt: null, expiresAt: null,
};

function setup() {
  const exec = jest.fn<ReturnType<D1Client["exec"]>, Parameters<D1Client["exec"]>>()
    .mockResolvedValue({ results: [], meta: {} });
  const r2 = {
    putObject: jest.fn<ReturnType<R2Client["putObject"]>, Parameters<R2Client["putObject"]>>(),
    getObject: jest.fn<ReturnType<R2Client["getObject"]>, Parameters<R2Client["getObject"]>>(),
    deleteObject: jest.fn<ReturnType<R2Client["deleteObject"]>, Parameters<R2Client["deleteObject"]>>(),
  };
  const reply = (...results: unknown[]) => exec.mockResolvedValueOnce({ results, meta: {} });
  return { store: createCloudflareShareStore({ exec }, r2), exec, reply, r2 };
}

describe("Cloudflare ShareStore", () => {
  it("所有者の共有マップを更新順で読み、ID でも検索できる", async () => {
    const { store, exec, reply } = setup();
    const row = {
      id: "shared", owner_user_id: "owner", local_map_id: "local", title: "地図",
      current_revision_id: "revision", created_at: createdAt, updated_at: updatedAt,
    };
    reply(row, { ...row, id: "older", current_revision_id: null });
    reply(row);
    await expect(store.listMapsByOwner("owner")).resolves.toEqual([map, { ...map, id: "older", currentRevisionId: null }]);
    await expect(store.getMap("shared")).resolves.toEqual(map);
    await expect(store.getMap("absent")).resolves.toBeNull();
    expect(exec).toHaveBeenNthCalledWith(1, expect.stringContaining("ORDER BY updated_at DESC"), ["owner"]);
    expect(exec).toHaveBeenNthCalledWith(2, expect.stringContaining("WHERE id = ? LIMIT 1"), ["shared"]);
  });

  it("マップを追加し、更新日時付きで公開リビジョンを設定・解除し、ID で削除する", async () => {
    const { store, exec } = setup();
    await store.insertMap(map);
    await store.setCurrentRevision("shared", "new", updatedAt);
    await store.setCurrentRevision("shared", null, updatedAt);
    await store.deleteMap("shared");
    expect(exec.mock.calls).toEqual([
      [expect.stringContaining("INSERT INTO shared_maps"), ["shared", "owner", "local", "地図", "revision", createdAt, updatedAt]],
      [expect.stringContaining("SET current_revision_id = ?, updated_at = ? WHERE id = ?"), ["new", updatedAt, "shared"]],
      [expect.stringContaining("SET current_revision_id = ?, updated_at = ? WHERE id = ?"), [null, updatedAt, "shared"]],
      [expect.stringContaining("DELETE FROM shared_maps WHERE id = ?"), ["shared"]],
    ]);
  });

  it("リビジョンのメタデータを読み書きし、一覧・削除をマップ単位に限定する", async () => {
    const { store, exec, reply } = setup();
    const row = {
      id: "revision", shared_map_id: "shared", r2_key: "doc", byte_size: 42,
      content_sha256: "hash", published_at: updatedAt,
    };
    await store.insertRevision(revision);
    expect(exec).toHaveBeenLastCalledWith(expect.stringContaining("INSERT INTO share_revisions"), ["revision", "shared", "doc", 42, "hash", updatedAt]);
    reply(row);
    await expect(store.getRevision("revision")).resolves.toEqual(revision);
    await expect(store.getRevision("absent")).resolves.toBeNull();
    reply(row);
    await expect(store.listRevisionsByMap("shared")).resolves.toEqual([revision]);
    expect(exec).toHaveBeenLastCalledWith(expect.stringContaining("WHERE shared_map_id = ?"), ["shared"]);
    await store.deleteRevisionsByMap("shared");
    expect(exec).toHaveBeenLastCalledWith("DELETE FROM share_revisions WHERE shared_map_id = ?", ["shared"]);
  });

  it("リンクは作成順で一覧化し、ID とトークンハッシュで照会する", async () => {
    const { store, exec, reply } = setup();
    const row = {
      id: "link", shared_map_id: "shared", token_hash: "token", permission: "view",
      created_at: createdAt, revoked_at: null, expires_at: null,
    };
    await store.insertLink(link);
    expect(exec).toHaveBeenLastCalledWith(expect.stringContaining("INSERT INTO share_links"), ["link", "shared", "token", "view", createdAt, null, null]);
    reply(row);
    await expect(store.getLink("link")).resolves.toEqual(link);
    await expect(store.getLink("absent")).resolves.toBeNull();
    reply({ ...row, revoked_at: updatedAt });
    await expect(store.findLinkByTokenHash("token")).resolves.toEqual({ ...link, revokedAt: updatedAt });
    expect(exec).toHaveBeenLastCalledWith(expect.stringContaining("WHERE token_hash = ?"), ["token"]);
    await expect(store.findLinkByTokenHash("absent")).resolves.toBeNull();
    reply(row);
    await expect(store.listLinksByOwner("owner")).resolves.toEqual([link]);
    expect(exec).toHaveBeenLastCalledWith(expect.stringContaining("ORDER BY created_at ASC"), ["owner"]);
  });

  it("リンクの無効化は既に無効な行を除き、削除は対象 ID またはマップに限定する", async () => {
    const { store, exec } = setup();
    await store.revokeLink("link", updatedAt);
    await store.revokeAllLinksByMap("shared", updatedAt);
    await store.deleteLink("link");
    await store.deleteLinksByMap("shared");
    expect(exec.mock.calls).toEqual([
      ["UPDATE share_links SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL", [updatedAt, "link"]],
      ["UPDATE share_links SET revoked_at = ? WHERE shared_map_id = ? AND revoked_at IS NULL", [updatedAt, "shared"]],
      ["DELETE FROM share_links WHERE id = ?", ["link"]],
      ["DELETE FROM share_links WHERE shared_map_id = ?", ["shared"]],
    ]);
  });

  it("公開文書は JSON として R2 を読み書きし、削除対象のキーを渡す", async () => {
    const { store, r2 } = setup();
    const bytes = new TextEncoder().encode('{"version":3}');
    r2.getObject.mockResolvedValueOnce(bytes).mockResolvedValueOnce(null);
    await store.putDocument("doc", bytes);
    expect(r2.putObject).toHaveBeenCalledWith("doc", bytes, "application/json");
    await expect(store.getDocument("doc")).resolves.toEqual(bytes);
    await store.deleteDocument("doc");
    expect(r2.deleteObject).toHaveBeenCalledWith("doc");
    await expect(store.getDocument("doc")).resolves.toBeNull();
  });

  it.each<[string, (store: ShareStore) => Promise<unknown>, string, unknown[]]>([
    [
      "listMapsByOwner",
      (store) => store.listMapsByOwner("owner"),
      "SELECT id, owner_user_id, local_map_id, title, current_revision_id, created_at, updated_at FROM shared_maps WHERE owner_user_id = ? ORDER BY updated_at DESC",
      ["owner"],
    ],
    [
      "getMap",
      (store) => store.getMap("shared"),
      "SELECT id, owner_user_id, local_map_id, title, current_revision_id, created_at, updated_at FROM shared_maps WHERE id = ? LIMIT 1",
      ["shared"],
    ],
    [
      "listRevisionsByMap",
      (store) => store.listRevisionsByMap("shared"),
      "SELECT id, shared_map_id, r2_key, byte_size, content_sha256, published_at FROM share_revisions WHERE shared_map_id = ?",
      ["shared"],
    ],
    [
      "getRevision",
      (store) => store.getRevision("revision"),
      "SELECT id, shared_map_id, r2_key, byte_size, content_sha256, published_at FROM share_revisions WHERE id = ? LIMIT 1",
      ["revision"],
    ],
    [
      "getLink",
      (store) => store.getLink("link"),
      "SELECT id, shared_map_id, token_hash, permission, created_at, revoked_at, expires_at FROM share_links WHERE id = ? LIMIT 1",
      ["link"],
    ],
    [
      "listLinksByOwner",
      (store) => store.listLinksByOwner("owner"),
      "SELECT id, shared_map_id, token_hash, permission, created_at, revoked_at, expires_at FROM share_links WHERE shared_map_id IN (SELECT id FROM shared_maps WHERE owner_user_id = ?) ORDER BY created_at ASC, rowid ASC",
      ["owner"],
    ],
    [
      "findLinkByTokenHash",
      (store) => store.findLinkByTokenHash("token"),
      "SELECT id, shared_map_id, token_hash, permission, created_at, revoked_at, expires_at FROM share_links WHERE token_hash = ? LIMIT 1",
      ["token"],
    ],
    [
      "findLinkAndMapByTokenHash",
      (store) => store.findLinkAndMapByTokenHash("token"),
      `SELECT
  l.id AS link_id,
  l.shared_map_id AS link_shared_map_id,
  l.token_hash AS link_token_hash,
  l.permission AS map_permission,
  l.created_at AS link_created_at,
  l.revoked_at AS link_revoked_at,
  l.expires_at AS link_expires_at,
  m.id AS map_id,
  m.owner_user_id AS map_owner_user_id,
  m.local_map_id AS map_local_map_id,
  m.title AS map_title,
  m.current_revision_id AS map_current_revision_id,
  m.created_at AS map_created_at,
  m.updated_at AS map_updated_at
FROM share_links AS l
INNER JOIN shared_maps AS m ON m.id = l.shared_map_id
WHERE l.token_hash = ? AND l.revoked_at IS NULL
LIMIT 1`,
      ["token"],
    ],
    [
      "findShareViewByTokenHash",
      (store) => store.findShareViewByTokenHash("token"),
      `SELECT
  l.id AS link_id,
  l.shared_map_id AS link_shared_map_id,
  l.token_hash AS link_token_hash,
  l.permission AS map_permission,
  l.created_at AS link_created_at,
  l.revoked_at AS link_revoked_at,
  l.expires_at AS link_expires_at,
  m.id AS map_id,
  m.owner_user_id AS map_owner_user_id,
  m.local_map_id AS map_local_map_id,
  m.title AS map_title,
  m.current_revision_id AS map_current_revision_id,
  m.created_at AS map_created_at,
  m.updated_at AS map_updated_at,
  r.id AS revision_id,
  r.r2_key AS r2_key,
  r.content_sha256 AS content_sha256
FROM share_links AS l
INNER JOIN shared_maps AS m ON m.id = l.shared_map_id
INNER JOIN share_revisions AS r ON r.id = m.current_revision_id
WHERE l.token_hash = ? AND l.revoked_at IS NULL AND m.current_revision_id IS NOT NULL
LIMIT 1`,
      ["token"],
    ],
  ])("%s が発行する SQL の全文と引数", async (_name, run, sql, params) => {
    const { store, exec } = setup();
    await run(store);
    expect(exec.mock.calls).toEqual([[sql, params]]);
  });
});

describe.each([
  ["memory", createMemoryShareStore],
  [
    "sqlite",
    () =>
      createCloudflareShareStore(
        createSqliteShareD1(["shared_maps", "share_links"]).d1,
        unusedClients().r2,
      ),
  ],
] as const)("listLinksByOwner 契約 (%s)", (_label, createStore) => {
  async function setupMaps() {
    const store = createStore();
    for (const id of ["m1", "m2"]) await store.insertMap({ ...map, id, localMapId: id });
    await store.insertMap({ ...map, id: "m3", ownerUserId: "other" });
    const add = async (id: string, sharedMapId: string, overrides: Partial<ShareLinkRecord> = {}) => {
      const row = { ...link, id, sharedMapId, tokenHash: `hash-${id}`, ...overrides };
      await store.insertLink(row);
      return row;
    };
    return { store, add };
  }

  it("所有者の全マップのリンクを、失効済みも含めて作成の古い順に返す", async () => {
    const { store, add } = await setupMaps();
    const newest = await add("a", "m1", { createdAt: "2026-12-03T03:00:00.000Z" });
    const oldest = await add("b", "m2", {
      createdAt: "2026-12-03T01:00:00.000Z",
      revokedAt: updatedAt,
    });
    const middle = await add("c", "m1", {
      createdAt: "2026-12-03T02:00:00.000Z",
      permission: "edit",
    });
    await expect(store.listLinksByOwner("owner")).resolves.toEqual([oldest, middle, newest]);
  });

  it("同じ時刻のリンクは、マップをまたいでも挿入順で返す", async () => {
    const { store, add } = await setupMaps();
    await add("z", "m2");
    await add("b", "m1");
    await add("a", "m2");
    const links = await store.listLinksByOwner("owner");
    expect(links.map((l) => l.id)).toEqual(["z", "b", "a"]);
  });

  it("ほかの所有者のリンクを含めず、リンクが無ければ空の配列を返す", async () => {
    const { store, add } = await setupMaps();
    const others = await add("x", "m3");
    await expect(store.listLinksByOwner("owner")).resolves.toEqual([]);
    await expect(store.listLinksByOwner("other")).resolves.toEqual([others]);
  });
});
