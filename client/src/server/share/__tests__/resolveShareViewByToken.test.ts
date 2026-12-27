/** @jest-environment node */

import { createHash } from "node:crypto";
import { tokenHash } from "@/domain/share/tokenHash";
import { loadCurrentShareDocument } from "@/server/share/loadCurrentShareDocument";
import { resolveShareViewByToken } from "@/server/share/resolveShareViewByToken";
import { createShareService } from "@/server/share/shareService";
import type {
  ShareLinkRecord,
  ShareRevisionRecord,
  SharedMapRecord,
} from "@/server/share/shareRecords";
import { createCloudflareShareStore, type ShareStore } from "@/server/share/shareStore";
import { createMemoryShareCommentStore } from "@/server/share/testing/memoryShareCommentStore";
import { createMemoryShareNotificationStore } from "@/server/share/testing/memoryShareNotificationStore";
import { createMemoryShareStore } from "@/server/share/testing/memoryShareStore";
import type { D1Client } from "@/server/common/d1Client";
import type { R2Client } from "@/server/common/r2Client";

const SECRET = "token-secret";
const TOKEN = "plain-token";
const currentJson = '{"which":"current"}';
const pastJson = '{"which":"past"}';
const currentBytes = new TextEncoder().encode(currentJson);
const pastBytes = new TextEncoder().encode(pastJson);

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

const currentSha = sha256(currentBytes);
const pastSha = sha256(pastBytes);
const linkCreatedAt = "2026-12-03T01:00:00.000Z";
const mapCreatedAt = "2026-11-01T00:00:00.000Z";
const updatedAt = "2026-12-03T02:00:00.000Z";

const link: ShareLinkRecord = {
  id: "link-id",
  sharedMapId: "map-id",
  tokenHash: tokenHash(TOKEN, SECRET),
  permission: "comment",
  createdAt: linkCreatedAt,
  revokedAt: null,
  expiresAt: null,
};

const map: SharedMapRecord = {
  id: "map-id",
  ownerUserId: "owner",
  localMapId: "local",
  title: "地図",
  currentRevisionId: "rev-current",
  createdAt: mapCreatedAt,
  updatedAt,
};

const currentRevision: ShareRevisionRecord = {
  id: "rev-current",
  sharedMapId: map.id,
  r2Key: "current-key",
  byteSize: currentBytes.byteLength,
  contentSha256: currentSha,
  publishedAt: "2026-12-01T00:00:00.000Z",
};

const pastRevision: ShareRevisionRecord = {
  id: "rev-past",
  sharedMapId: map.id,
  r2Key: "past-key",
  byteSize: pastBytes.byteLength,
  contentSha256: pastSha,
  publishedAt: "2026-12-11T00:00:00.000Z",
};

function viewRow(overrides: Record<string, unknown> = {}) {
  return {
    link_id: link.id,
    link_shared_map_id: link.sharedMapId,
    link_token_hash: link.tokenHash,
    map_permission: link.permission,
    link_created_at: link.createdAt,
    link_revoked_at: link.revokedAt,
    link_expires_at: null,
    map_id: map.id,
    map_owner_user_id: map.ownerUserId,
    map_local_map_id: map.localMapId,
    map_title: map.title,
    map_current_revision_id: map.currentRevisionId,
    map_created_at: map.createdAt,
    map_updated_at: map.updatedAt,
    revision_id: currentRevision.id,
    r2_key: currentRevision.r2Key,
    content_sha256: currentRevision.contentSha256,
    ...overrides,
  };
}

function setupD1() {
  const exec = jest
    .fn<ReturnType<D1Client["exec"]>, Parameters<D1Client["exec"]>>()
    .mockResolvedValue({ results: [], meta: {} });
  const r2 = {
    putObject: jest.fn<ReturnType<R2Client["putObject"]>, Parameters<R2Client["putObject"]>>(),
    getObject: jest
      .fn<ReturnType<R2Client["getObject"]>, Parameters<R2Client["getObject"]>>()
      .mockResolvedValue(null),
    deleteObject: jest.fn<
      ReturnType<R2Client["deleteObject"]>,
      Parameters<R2Client["deleteObject"]>
    >(),
  };
  return { store: createCloudflareShareStore({ exec }, r2), exec, r2 };
}

function sqlOf(exec: jest.Mock, index = 0): string {
  return String(exec.mock.calls[index]?.[0] ?? "").replace(/\s+/g, " ");
}

/** share_revisions.id = shared_maps.current_revision_id と、別名つきの同等条件 */
function assertCurrentRevisionJoin(sql: string) {
  const revisions = /share_revisions(?:\s+AS\s+(\w+))?/i.exec(sql);
  const maps = /shared_maps(?:\s+AS\s+(\w+))?/i.exec(sql);
  expect(revisions).not.toBeNull();
  expect(maps).not.toBeNull();
  const revisionRef = revisions?.[1] ?? "share_revisions";
  const mapRef = maps?.[1] ?? "shared_maps";
  expect(sql).toMatch(
    new RegExp(`${revisionRef}\\.id\\s*=\\s*${mapRef}\\.current_revision_id`),
  );
  expect(sql).toContain("l.permission AS map_permission");
  for (const alias of [
    "link_id",
    "map_id",
    "revision_id",
    "r2_key",
    "content_sha256",
    "map_permission",
  ]) {
    expect(sql).toContain(`AS ${alias}`);
  }
}

function viewService(store: ShareStore) {
  return createShareService({
    store,
    commentStore: createMemoryShareCommentStore(),
    notificationStore: createMemoryShareNotificationStore(),
    tokenSecret: SECRET,
    publicOrigin: "http://localhost:3000",
  });
}

async function publishCurrent(store: ShareStore) {
  await store.insertMap(map);
  await store.insertRevision(currentRevision);
  await store.putDocument(currentRevision.r2Key, currentBytes);
  await store.insertLink(link);
}

describe("viewByToken の閲覧 JOIN（D1）", () => {
  it("成功は d1.exec が 1 回で current の文書と permission を返し、getRevision を呼ばない", async () => {
    const { store, exec, r2 } = setupD1();
    exec.mockResolvedValueOnce({ results: [viewRow()], meta: {} });
    r2.getObject.mockImplementation(async (key: string) => {
      if (key === currentRevision.r2Key) return currentBytes;
      if (key === pastRevision.r2Key) return pastBytes;
      return null;
    });
    const getRevision = jest.spyOn(store, "getRevision");

    await expect(viewService(store).viewByToken(TOKEN)).resolves.toEqual({
      ok: true,
      value: { documentJson: currentJson, permission: "comment" },
    });

    expect(exec).toHaveBeenCalledTimes(1);
    expect(exec.mock.calls[0]?.[1]).toEqual([link.tokenHash]);
    assertCurrentRevisionJoin(sqlOf(exec));
    expect(getRevision).not.toHaveBeenCalled();
    expect(r2.getObject).toHaveBeenCalledTimes(1);
    expect(r2.getObject).toHaveBeenCalledWith(currentRevision.r2Key);
  });

  it("resolveShareViewByToken は permission / r2Key / contentSha256 を 1 クエリで返す", async () => {
    const { store, exec, r2 } = setupD1();
    exec.mockResolvedValueOnce({ results: [viewRow()], meta: {} });

    await expect(resolveShareViewByToken(store, TOKEN, SECRET)).resolves.toEqual({
      ok: true,
      value: {
        link,
        map,
        permission: "comment",
        revisionId: currentRevision.id,
        r2Key: currentRevision.r2Key,
        contentSha256: currentSha,
      },
    });

    expect(exec).toHaveBeenCalledTimes(1);
    assertCurrentRevisionJoin(sqlOf(exec));
    expect(r2.getObject).not.toHaveBeenCalled();
  });

  it("R2 欠落は not-found で d1.exec は 1 回、getRevision は呼ばない", async () => {
    const { store, exec, r2 } = setupD1();
    exec.mockResolvedValueOnce({ results: [viewRow()], meta: {} });
    r2.getObject.mockResolvedValueOnce(null);
    const getRevision = jest.spyOn(store, "getRevision");

    await expect(viewService(store).viewByToken(TOKEN)).resolves.toEqual({
      ok: false,
      reason: "not-found",
    });

    expect(exec).toHaveBeenCalledTimes(1);
    expect(getRevision).not.toHaveBeenCalled();
    expect(r2.getObject).toHaveBeenCalledWith(currentRevision.r2Key);
  });

  it("hash 不一致は storage-error で文書を返さず、d1.exec は 1 回", async () => {
    const { store, exec, r2 } = setupD1();
    exec.mockResolvedValueOnce({ results: [viewRow()], meta: {} });
    r2.getObject.mockResolvedValueOnce(new TextEncoder().encode('{"tampered":true}'));
    const getRevision = jest.spyOn(store, "getRevision");

    await expect(viewService(store).viewByToken(TOKEN)).resolves.toEqual({
      ok: false,
      reason: "storage-error",
    });

    expect(exec).toHaveBeenCalledTimes(1);
    expect(getRevision).not.toHaveBeenCalled();
  });

  it("行が無い（失効・未公開・current revision 行なし）は not-found で、SQL は current を結合する", async () => {
    const { store, exec } = setupD1();

    await expect(viewService(store).viewByToken(TOKEN)).resolves.toEqual({
      ok: false,
      reason: "not-found",
    });

    expect(exec).toHaveBeenCalledTimes(1);
    assertCurrentRevisionJoin(sqlOf(exec));
    expect(sqlOf(exec)).toContain("revoked_at IS NULL");
  });

  it("空トークンはストアを呼ばず not-found", async () => {
    const { store, exec } = setupD1();
    await expect(resolveShareViewByToken(store, "", SECRET)).resolves.toEqual({
      ok: false,
      reason: "not-found",
    });
    expect(exec).not.toHaveBeenCalled();
  });

  it("D1 の例外は storage-error", async () => {
    const { store, exec } = setupD1();
    exec.mockRejectedValueOnce(new Error("boom"));
    await expect(viewService(store).viewByToken(TOKEN)).resolves.toEqual({
      ok: false,
      reason: "storage-error",
    });
  });

  it("R2 の例外は storage-error", async () => {
    const { store, exec, r2 } = setupD1();
    exec.mockResolvedValueOnce({ results: [viewRow()], meta: {} });
    r2.getObject.mockRejectedValueOnce(new Error("r2 down"));

    await expect(viewService(store).viewByToken(TOKEN)).resolves.toEqual({
      ok: false,
      reason: "storage-error",
    });
    expect(exec).toHaveBeenCalledTimes(1);
  });

  it("未知の permission は not-found で R2 を読まない", async () => {
    const { store, exec, r2 } = setupD1();
    exec.mockResolvedValueOnce({
      results: [viewRow({ map_permission: "admin" })],
      meta: {},
    });

    await expect(viewService(store).viewByToken(TOKEN)).resolves.toEqual({
      ok: false,
      reason: "not-found",
    });
    expect(r2.getObject).not.toHaveBeenCalled();
  });

  it("resolveShareViewByToken のトークンのハッシュを計算できなければ、ストアを呼ばず storage-error", async () => {
    const { store, exec } = setupD1();
    const invalidSecret = undefined as unknown as string;
    await expect(resolveShareViewByToken(store, TOKEN, invalidSecret)).resolves.toEqual({
      ok: false,
      reason: "storage-error",
    });
    expect(exec).not.toHaveBeenCalled();
  });
});

describe("viewByToken は過去リビジョンを拾わない（memory）", () => {
  it("publishedAt が新しい過去行があっても current の文書と r2Key / contentSha256 を返す", async () => {
    const store = createMemoryShareStore();
    await publishCurrent(store);
    await store.insertRevision(pastRevision);
    await store.putDocument(pastRevision.r2Key, pastBytes);
    const getRevision = jest.spyOn(store, "getRevision");
    const getDocument = jest.spyOn(store, "getDocument");

    await expect(viewService(store).viewByToken(TOKEN)).resolves.toEqual({
      ok: true,
      value: { documentJson: currentJson, permission: "comment" },
    });
    await expect(resolveShareViewByToken(store, TOKEN, SECRET)).resolves.toEqual({
      ok: true,
      value: {
        link,
        map,
        permission: "comment",
        revisionId: currentRevision.id,
        r2Key: currentRevision.r2Key,
        contentSha256: currentSha,
      },
    });

    expect(getRevision).not.toHaveBeenCalled();
    expect(getDocument).toHaveBeenCalledTimes(1);
    expect(getDocument).toHaveBeenCalledWith(currentRevision.r2Key);
  });

  it("失効リンクは not-found", async () => {
    const store = createMemoryShareStore();
    await publishCurrent(store);
    await store.revokeLink(link.id, updatedAt);
    const getRevision = jest.spyOn(store, "getRevision");

    await expect(viewService(store).viewByToken(TOKEN)).resolves.toEqual({
      ok: false,
      reason: "not-found",
    });
    expect(getRevision).not.toHaveBeenCalled();
  });

  it("current_revision_id が null のとき過去行があっても not-found", async () => {
    const store = createMemoryShareStore();
    await store.insertMap({ ...map, currentRevisionId: null });
    await store.insertRevision(pastRevision);
    await store.putDocument(pastRevision.r2Key, pastBytes);
    await store.insertLink(link);
    const getDocument = jest.spyOn(store, "getDocument");

    await expect(viewService(store).viewByToken(TOKEN)).resolves.toEqual({
      ok: false,
      reason: "not-found",
    });
    expect(getDocument).not.toHaveBeenCalled();
  });

  it("current の revision 行が無く過去行だけなら not-found", async () => {
    const store = createMemoryShareStore();
    await store.insertMap(map);
    await store.insertRevision(pastRevision);
    await store.putDocument(pastRevision.r2Key, pastBytes);
    await store.insertLink(link);
    const getRevision = jest.spyOn(store, "getRevision");
    const getDocument = jest.spyOn(store, "getDocument");

    await expect(viewService(store).viewByToken(TOKEN)).resolves.toEqual({
      ok: false,
      reason: "not-found",
    });
    expect(getRevision).not.toHaveBeenCalled();
    expect(getDocument).not.toHaveBeenCalled();
  });

  it("edit は not-found で文書を読まない", async () => {
    const store = createMemoryShareStore();
    await store.insertMap(map);
    await store.insertRevision(currentRevision);
    await store.putDocument(currentRevision.r2Key, currentBytes);
    await store.insertLink({ ...link, permission: "edit" });
    const getDocument = jest.spyOn(store, "getDocument");

    await expect(viewService(store).viewByToken(TOKEN)).resolves.toEqual({
      ok: false,
      reason: "not-found",
    });
    expect(getDocument).not.toHaveBeenCalled();
  });
});

describe("loadCurrentShareDocument（投稿用）", () => {
  it("シグネチャは (store, map) のまま getRevision する", async () => {
    const store = createMemoryShareStore();
    await publishCurrent(store);
    const getRevision = jest.spyOn(store, "getRevision");

    await expect(loadCurrentShareDocument(store, map)).resolves.toEqual({
      ok: true,
      value: { documentJson: currentJson },
    });
    expect(getRevision).toHaveBeenCalledTimes(1);
    expect(getRevision).toHaveBeenCalledWith(map.currentRevisionId);
  });

  it("未公開は getRevision を呼ばず not-found", async () => {
    const store = createMemoryShareStore();
    const getRevision = jest.spyOn(store, "getRevision");

    await expect(
      loadCurrentShareDocument(store, { ...map, currentRevisionId: null }),
    ).resolves.toEqual({ ok: false, reason: "not-found" });
    expect(getRevision).not.toHaveBeenCalled();
  });

  it("revision 行が無いときは getDocument を呼ばず not-found", async () => {
    const store = createMemoryShareStore();
    await store.insertMap(map);
    const getDocument = jest.spyOn(store, "getDocument");

    await expect(loadCurrentShareDocument(store, map)).resolves.toEqual({
      ok: false,
      reason: "not-found",
    });
    expect(getDocument).not.toHaveBeenCalled();
  });

  it("hash 不一致は storage-error で、照合は閲覧と同じ読込に委譲する", async () => {
    const store = createMemoryShareStore();
    await publishCurrent(store);
    await store.putDocument(
      currentRevision.r2Key,
      new TextEncoder().encode('{"tampered":true}'),
    );
    const getRevision = jest.spyOn(store, "getRevision");

    await expect(loadCurrentShareDocument(store, map)).resolves.toEqual({
      ok: false,
      reason: "storage-error",
    });
    expect(getRevision).toHaveBeenCalledTimes(1);
  });

  it("contentSha256 が空なら照合を省いて文書を返す", async () => {
    const store = createMemoryShareStore();
    await store.insertMap(map);
    await store.insertRevision({ ...currentRevision, contentSha256: "" });
    await store.putDocument(currentRevision.r2Key, currentBytes);

    await expect(loadCurrentShareDocument(store, map)).resolves.toEqual({
      ok: true,
      value: { documentJson: currentJson },
    });
  });

  it("R2 欠落は not-found", async () => {
    const store = createMemoryShareStore();
    await store.insertMap(map);
    await store.insertRevision(currentRevision);

    await expect(loadCurrentShareDocument(store, map)).resolves.toEqual({
      ok: false,
      reason: "not-found",
    });
  });

  it("getRevision の例外は storage-error で文書を読まない", async () => {
    const store = createMemoryShareStore();
    jest.spyOn(store, "getRevision").mockRejectedValueOnce(new Error("d1 down"));
    const getDocument = jest.spyOn(store, "getDocument");

    await expect(loadCurrentShareDocument(store, map)).resolves.toEqual({
      ok: false,
      reason: "storage-error",
    });
    expect(getDocument).not.toHaveBeenCalled();
  });
});

describe("resolveShareViewByToken の有効なリンクの判定", () => {
  it.each([
    ["失効だけ", { link: { ...link, revokedAt: updatedAt }, map }],
    ["未公開だけ", { link, map: { ...map, currentRevisionId: null } }],
    ["未知の権限だけ", { link: { ...link, permission: "admin" }, map }],
  ])("ストアが返した行が%sなら not-found", async (_case, found) => {
    const store = createMemoryShareStore();
    const find = jest.spyOn(store, "findShareViewByTokenHash").mockResolvedValue({
      ...found,
      revisionId: currentRevision.id,
      r2Key: currentRevision.r2Key,
      contentSha256: currentSha,
    });

    await expect(resolveShareViewByToken(store, TOKEN, SECRET)).resolves.toEqual({
      ok: false,
      reason: "not-found",
    });
    expect(find).toHaveBeenCalledTimes(1);
  });
});
