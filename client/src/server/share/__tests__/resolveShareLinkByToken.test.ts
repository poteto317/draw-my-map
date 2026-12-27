/** @jest-environment node */

import { tokenHash } from "@/domain/share/tokenHash";
import { resolveShareLinkByToken } from "@/server/share/resolveShareLinkByToken";
import type { ShareLinkRecord, SharedMapRecord } from "@/server/share/shareRecords";
import { createCloudflareShareStore } from "@/server/share/shareStore";
import { createMemoryShareStore } from "@/server/share/testing/memoryShareStore";
import type { D1Client } from "@/server/common/d1Client";
import type { R2Client } from "@/server/common/r2Client";

const SECRET = "token-secret";
const TOKEN = "plain-token";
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
  currentRevisionId: "revision",
  createdAt: mapCreatedAt,
  updatedAt,
};

function joinedRow(overrides: Record<string, unknown> = {}) {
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
    ...overrides,
  };
}

function setupD1() {
  const exec = jest
    .fn<ReturnType<D1Client["exec"]>, Parameters<D1Client["exec"]>>()
    .mockResolvedValue({ results: [], meta: {} });
  const r2: R2Client = {
    putObject: jest.fn(),
    getObject: jest.fn(),
    deleteObject: jest.fn(),
  };
  return { store: createCloudflareShareStore({ exec }, r2), exec };
}

function sqlOf(exec: jest.Mock, index = 0): string {
  return String(exec.mock.calls[index]?.[0] ?? "").replace(/\s+/g, " ");
}

describe("resolveShareLinkByToken（D1）", () => {
  it("成功時は resolve 経由で d1.exec が 1 回、SQL は link⋈map だけで revision 表を含まない", async () => {
    const { store, exec } = setupD1();
    exec.mockResolvedValueOnce({ results: [joinedRow()], meta: {} });

    await expect(resolveShareLinkByToken(store, TOKEN, SECRET)).resolves.toEqual({
      ok: true,
      value: { link, map, permission: "comment" },
    });

    expect(exec).toHaveBeenCalledTimes(1);
    expect(exec.mock.calls[0][1]).toEqual([link.tokenHash]);
    const sql = sqlOf(exec);
    expect(sql).toContain("share_links");
    expect(sql).toContain("shared_maps");
    expect(sql).toContain("INNER JOIN");
    expect(sql).toContain("l.permission AS map_permission");
    expect(sql).toContain("AS map_current_revision_id");
    expect(sql).toContain("revoked_at IS NULL");
    expect(sql).not.toContain("share_revisions");
  });

  it("未公開（current_revision_id が null）は 1 クエリのあと not-found", async () => {
    const { store, exec } = setupD1();
    exec.mockResolvedValueOnce({
      results: [joinedRow({ map_current_revision_id: null })],
      meta: {},
    });

    await expect(resolveShareLinkByToken(store, TOKEN, SECRET)).resolves.toEqual({
      ok: false,
      reason: "not-found",
    });

    expect(exec).toHaveBeenCalledTimes(1);
    const sql = sqlOf(exec);
    expect(sql).toContain("AS map_current_revision_id");
    expect(sql).toContain("l.permission AS map_permission");
    expect(sql).not.toContain("share_revisions");
  });

  it("行が無い（失効・不明）は not-found で、SQL は未失効リンクだけを JOIN する", async () => {
    const { store, exec } = setupD1();

    await expect(resolveShareLinkByToken(store, TOKEN, SECRET)).resolves.toEqual({
      ok: false,
      reason: "not-found",
    });

    expect(exec).toHaveBeenCalledTimes(1);
    const sql = sqlOf(exec);
    expect(sql).toContain("revoked_at IS NULL");
    expect(sql).toContain("l.permission AS map_permission");
    expect(sql).not.toContain("share_revisions");
  });

  it("空トークンはストアを呼ばず not-found", async () => {
    const { store, exec } = setupD1();
    await expect(resolveShareLinkByToken(store, "", SECRET)).resolves.toEqual({
      ok: false,
      reason: "not-found",
    });
    expect(exec).not.toHaveBeenCalled();
  });

  it("D1 の例外は storage-error", async () => {
    const { store, exec } = setupD1();
    exec.mockRejectedValueOnce(new Error("boom"));
    await expect(resolveShareLinkByToken(store, TOKEN, SECRET)).resolves.toEqual({
      ok: false,
      reason: "storage-error",
    });
  });

  it("トークンのハッシュを計算できなければ、ストアを呼ばず storage-error", async () => {
    const { store, exec } = setupD1();
    const invalidSecret = undefined as unknown as string;
    await expect(resolveShareLinkByToken(store, TOKEN, invalidSecret)).resolves.toEqual({
      ok: false,
      reason: "storage-error",
    });
    expect(exec).not.toHaveBeenCalled();
  });
});

describe("findLinkAndMapByTokenHash（memory）と findLinkByTokenHash の維持", () => {
  it("revision 行が無くても未失効リンクとマップを返す", async () => {
    const store = createMemoryShareStore();
    await store.insertMap(map);
    await store.insertLink(link);

    await expect(store.findLinkAndMapByTokenHash(link.tokenHash)).resolves.toEqual({
      link,
      map,
    });
    await expect(resolveShareLinkByToken(store, TOKEN, SECRET)).resolves.toEqual({
      ok: true,
      value: { link, map, permission: "comment" },
    });
  });

  it("失効リンクは JOIN では null、findLinkByTokenHash は失効行を返す", async () => {
    const store = createMemoryShareStore();
    const revoked = { ...link, revokedAt: updatedAt };
    await store.insertMap(map);
    await store.insertLink(revoked);

    await expect(store.findLinkByTokenHash(link.tokenHash)).resolves.toEqual(revoked);
    await expect(store.findLinkAndMapByTokenHash(link.tokenHash)).resolves.toBeNull();
    await expect(resolveShareLinkByToken(store, TOKEN, SECRET)).resolves.toEqual({
      ok: false,
      reason: "not-found",
    });
  });

  it("マップ行が無いリンクは null で、resolve は not-found", async () => {
    const store = createMemoryShareStore();
    await store.insertLink(link);

    await expect(store.findLinkAndMapByTokenHash(link.tokenHash)).resolves.toBeNull();
    await expect(resolveShareLinkByToken(store, TOKEN, SECRET)).resolves.toEqual({
      ok: false,
      reason: "not-found",
    });
  });

  it("未公開マップは JOIN が map を返し、resolve は not-found", async () => {
    const store = createMemoryShareStore();
    const unpublished = { ...map, currentRevisionId: null };
    await store.insertMap(unpublished);
    await store.insertLink(link);

    await expect(store.findLinkAndMapByTokenHash(link.tokenHash)).resolves.toEqual({
      link,
      map: unpublished,
    });
    await expect(resolveShareLinkByToken(store, TOKEN, SECRET)).resolves.toEqual({
      ok: false,
      reason: "not-found",
    });
  });
});

describe("resolveShareLinkByToken の有効なリンクの判定", () => {
  it.each([
    ["失効だけ", { link: { ...link, revokedAt: updatedAt }, map }],
    ["未公開だけ", { link, map: { ...map, currentRevisionId: null } }],
    ["未知の権限だけ", { link: { ...link, permission: "admin" }, map }],
  ])("ストアが返した行が%sなら not-found", async (_case, found) => {
    const store = createMemoryShareStore();
    const find = jest.spyOn(store, "findLinkAndMapByTokenHash").mockResolvedValue(found);

    await expect(resolveShareLinkByToken(store, TOKEN, SECRET)).resolves.toEqual({
      ok: false,
      reason: "not-found",
    });
    expect(find).toHaveBeenCalledTimes(1);
  });
});
