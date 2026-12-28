/** @jest-environment node */

import { COLLAB_LIMITS } from "@/domain/collab/collabLimits";
import { computeWindowStartIso } from "@/domain/collab/collabSessionWindow";
import {
  createCloudflareCollabStore,
  type CollabStore,
} from "@/server/collab/collabStore";
import type { CollabSessionRow, CollabSessionStatus } from "@/server/collab/collabTypes";
import type { D1Client } from "@/server/common/d1Client";
import type { R2Client } from "@/server/common/r2Client";

const createdAt = "2026-12-03T01:00:00.000Z";
const endedAt = "2026-12-03T02:00:00.000Z";
const windowStartIso = new Date(
  Date.parse(createdAt) - COLLAB_LIMITS.sessionWindowMs,
).toISOString();
const row = {
  id: "session", owner_user_id: "owner", local_map_id: "local", shared_map_id: "shared",
  status: "ended", artifact_r2_key: "artifact", created_at: createdAt, ended_at: endedAt,
};
const session: CollabSessionRow = {
  id: "session", ownerUserId: "owner", localMapId: "local", sharedMapId: "shared",
  disconnectPending: false, status: "ended", artifactR2Key: "artifact", createdAt, endedAt,
};

function setup() {
  const exec = jest.fn<ReturnType<D1Client["exec"]>, Parameters<D1Client["exec"]>>()
    .mockResolvedValue({ results: [], meta: {} });
  const r2 = {
    putObject: jest.fn<ReturnType<R2Client["putObject"]>, Parameters<R2Client["putObject"]>>(),
    getObject: jest.fn<ReturnType<R2Client["getObject"]>, Parameters<R2Client["getObject"]>>(),
    deleteObject: jest.fn<ReturnType<R2Client["deleteObject"]>, Parameters<R2Client["deleteObject"]>>(),
  };
  return { store: createCloudflareCollabStore({ exec }, r2), exec, r2 };
}

describe("Cloudflare CollabStore", () => {
  it("セッション作成時は 5 条件付き単一 SQL で保存し、成功時は原因判別クエリを呼ばない", async () => {
    const { store, exec } = setup();
    exec.mockResolvedValueOnce({ results: [{ id: "session" }], meta: {} });
    await expect(
      store.insertSession(
        { ...session, status: "creating", artifactR2Key: null, endedAt: null },
        windowStartIso,
      ),
    ).resolves.toBe("inserted");
    expect(exec).toHaveBeenCalledTimes(1);
    expect(exec).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO collab_sessions"),
      [
        "session",
        "owner",
        "local",
        "shared",
        "creating",
        null,
        createdAt,
        null,
        "shared",
        "shared",
        "owner",
        "local",
        "owner",
        "local",
        "owner",
        COLLAB_LIMITS.openSessionsPerOwner,
        "owner",
        windowStartIso,
        COLLAB_LIMITS.sessionsPerDayPerOwner,
        "owner",
        COLLAB_LIMITS.retainedArtifactsPerOwner,
      ],
    );
    const sql = exec.mock.calls[0][0];
    expect(sql).toContain("collab_closing = 0");
    expect(sql).toContain("NOT EXISTS (SELECT 1 FROM collab_sessions");
    expect(sql).toContain("artifact_r2_key IS NOT NULL");
    expect(sql).toContain("created_at >= ?");
  });

  it("windowStartIso 省略時は createdAt から 24 時間前を算出してバインドする", async () => {
    const { store, exec } = setup();
    exec.mockResolvedValueOnce({ results: [{ id: "session" }], meta: {} });
    await expect(
      store.insertSession({ ...session, status: "creating", artifactR2Key: null, endedAt: null }),
    ).resolves.toBe("inserted");
    expect(exec.mock.calls[0][1]).toContain(computeWindowStartIso(createdAt, 0));
  });

  it.each(["already-exists", "quota-exceeded", "blocked"] as const)(
    "INSERT が 0 行のときだけ原因判別 SELECT CASE を実行し %s を返す（throw しない）",
    async (reason) => {
      const { store, exec } = setup();
      exec
        .mockResolvedValueOnce({ results: [], meta: {} })
        .mockResolvedValueOnce({ results: [{ reason }], meta: {} });
      await expect(
        store.insertSession({ ...session, status: "creating" }, windowStartIso),
      ).resolves.toBe(reason);
      expect(exec).toHaveBeenCalledTimes(2);
      expect(exec.mock.calls[1][0]).toContain("SELECT CASE");
      expect(exec.mock.calls[1][1]).toEqual([
        "shared",
        "shared",
        "owner",
        "local",
        "owner",
        "local",
        "owner",
        COLLAB_LIMITS.openSessionsPerOwner,
        "owner",
        windowStartIso,
        COLLAB_LIMITS.sessionsPerDayPerOwner,
        "owner",
        COLLAB_LIMITS.retainedArtifactsPerOwner,
      ]);
    },
  );

  it("原因判別クエリの結果が想定外または空なら blocked を返す", async () => {
    const { store, exec } = setup();
    exec
      .mockResolvedValueOnce({ results: [], meta: {} })
      .mockResolvedValueOnce({ results: [], meta: {} });
    await expect(
      store.insertSession({ ...session, status: "creating" }, windowStartIso),
    ).resolves.toBe("blocked");
  });

  it("checkStartQuota は 3 上限すべて未満のときだけ true を返し、正しいバインドを使う", async () => {
    const { store, exec } = setup();
    exec
      .mockResolvedValueOnce({ results: [{ ok: 1 }], meta: {} })
      .mockResolvedValueOnce({ results: [], meta: {} });

    await expect(store.checkStartQuota("owner", windowStartIso)).resolves.toBe(true);
    await expect(store.checkStartQuota("owner", windowStartIso)).resolves.toBe(false);
    expect(exec).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("SELECT 1 AS ok"),
      [
        "owner",
        COLLAB_LIMITS.openSessionsPerOwner,
        "owner",
        windowStartIso,
        COLLAB_LIMITS.sessionsPerDayPerOwner,
        "owner",
        COLLAB_LIMITS.retainedArtifactsPerOwner,
      ],
    );
  });

  it.each<[string, (store: CollabStore) => Promise<CollabSessionRow | null>, unknown[], RegExp, CollabSessionStatus]>([
    ["ID", (store) => store.getSession("session"), ["session"], /WHERE id = \? LIMIT 1/, "failed"],
    ["所有者とローカルマップ", (store) => store.findOpenByOwnerAndLocalMapId("owner", "local"), ["owner", "local"], /WHERE owner_user_id = \? AND local_map_id = \?\s+AND \(status IN \('creating', 'active'\) OR disconnect_pending = 1\)\s+ORDER BY created_at DESC LIMIT 1/, "creating"],
    ["終了済み成果物", (store) => store.findLatestEndedWithArtifact("owner", "local"), ["owner", "local"], /WHERE owner_user_id = \? AND local_map_id = \? AND status = 'ended'\s+AND disconnect_pending = 0 AND artifact_r2_key IS NOT NULL\s+ORDER BY ended_at DESC LIMIT 1/, "ended"],
  ])("%s で検索し、行を変換して欠落時は null を返す", async (_name, read, params, query, status) => {
    const { store, exec } = setup();
    exec.mockResolvedValueOnce({ results: [{ ...row, status }], meta: {} });
    await expect(read(store)).resolves.toEqual({ ...session, status });
    await expect(read(store)).resolves.toBeNull();
    expect(exec).toHaveBeenCalledWith(expect.stringMatching(query), params);
  });

  it.each<[string, (store: CollabStore) => Promise<CollabSessionRow | null>, string]>([
    ["getSession", (store) => store.getSession("session"),
        `SELECT disconnect_pending, id, owner_user_id, local_map_id, shared_map_id, status, artifact_r2_key, created_at, ended_at
         FROM collab_sessions WHERE id = ? LIMIT 1`],
    ["findOpenByOwnerAndLocalMapId", (store) => store.findOpenByOwnerAndLocalMapId("owner", "local"),
        `SELECT disconnect_pending, id, owner_user_id, local_map_id, shared_map_id, status, artifact_r2_key, created_at, ended_at
         FROM collab_sessions
         WHERE owner_user_id = ? AND local_map_id = ?
           AND (status IN ('creating', 'active') OR disconnect_pending = 1)
         ORDER BY created_at DESC LIMIT 1`],
    ["findLatestEndedWithArtifact", (store) => store.findLatestEndedWithArtifact("owner", "local"),
        `SELECT disconnect_pending, id, owner_user_id, local_map_id, shared_map_id, status, artifact_r2_key, created_at, ended_at
         FROM collab_sessions
         WHERE owner_user_id = ? AND local_map_id = ? AND status = 'ended'
           AND disconnect_pending = 0 AND artifact_r2_key IS NOT NULL
         ORDER BY ended_at DESC LIMIT 1`],
  ])("%s の SQL は文字列全体が変わらない", async (_name, read, sql) => {
    const { store, exec } = setup();
    await read(store);
    expect(exec.mock.calls.map(([text]) => text)).toEqual([sql]);
  });

  it("保存済みステータスが不正なら読み込みを拒否する", async () => {
    const { store, exec } = setup();
    exec.mockResolvedValueOnce({ results: [{ ...row, status: "unknown" }], meta: {} });
    await expect(store.getSession("session")).rejects.toThrow("invalid-collab-session-status");
  });

  it("状態更新は状態の列だけを書き換える", async () => {
    const { store, exec } = setup();
    await store.updateStatus("session", "ended");
    expect(exec).toHaveBeenCalledWith("UPDATE collab_sessions SET status = ? WHERE id = ?", ["ended", "session"]);
  });

  it("終了は active だけを更新し、退避は成果物のない ended も許す", async () => {
    const { store, exec } = setup();
    exec.mockResolvedValueOnce({ results: [{ id: "session" }], meta: {} });
    await expect(store.completeSession("session", endedAt, "artifact")).resolves.toBe(true);
    expect(exec).toHaveBeenLastCalledWith(
      expect.stringContaining("WHERE id = ? AND status = 'active' RETURNING id"),
      [endedAt, "artifact", "session"],
    );
    await expect(store.completeSession("session", endedAt, "artifact", true))
      .resolves.toBe(false);
    expect(exec).toHaveBeenLastCalledWith(
      expect.stringContaining("WHERE id = ? AND (status = 'active' OR (status = 'ended' AND artifact_r2_key IS NULL)) RETURNING id"),
      [endedAt, "artifact", "session"],
    );
  });

  it("破棄失敗時は終了済みかつ同じ成果物を参照している場合だけ active に戻す", async () => {
    const { store, exec } = setup();
    await expect(store.reopenEndedSession("session", "artifact")).resolves.toBe(false);
    expect(exec).toHaveBeenLastCalledWith(
      expect.stringContaining("WHERE disconnect_pending = 1 AND id = ? AND status = 'ended' AND artifact_r2_key = ? RETURNING id"),
      ["session", "artifact"],
    );
  });

  it("参加者は重複許容で追加し、セッションとユーザーの組で削除する", async () => {
    const { store, exec } = setup();
    const participant = { sessionId: "session", userId: "editor", joinedAt: createdAt };
    await store.addParticipant(participant);
    expect(exec).toHaveBeenLastCalledWith(expect.stringContaining("INSERT OR IGNORE"), ["session", "editor", createdAt]);
    exec.mockResolvedValueOnce({ results: [{ ok: 1 }], meta: {} });
    await expect(store.hasParticipant("session", "editor")).resolves.toBe(true);
    await store.removeParticipant("session", "editor");
    expect(exec).toHaveBeenLastCalledWith(expect.stringContaining("WHERE session_id = ? AND user_id = ?"), ["session", "editor"]);
    await expect(store.hasParticipant("session", "editor")).resolves.toBe(false);
  });

  it("成果物はバイナリとして保存し、読み込み時は R2 の欠落もそのまま返す", async () => {
    const { store, r2 } = setup();
    const body = new Uint8Array([4, 8, 15, 16]);
    r2.getObject.mockResolvedValueOnce(body).mockResolvedValueOnce(null);
    await store.putArtifact("artifact", body);
    expect(r2.putObject).toHaveBeenCalledWith("artifact", body, "application/octet-stream");
    await expect(store.getArtifact("artifact")).resolves.toEqual(body);
    await expect(store.getArtifact("missing")).resolves.toBeNull();
    expect(r2.getObject.mock.calls).toEqual([["artifact"], ["missing"]]);
  });
});

it("D1 で作成中の解除と解除中の作成を排除し、未確認の終了を再取得する", async () => {
  const { store, exec } = setup();
  expect(await store.blockStarts("shared", "owner")).toBe(false);
  expect(exec).toHaveBeenLastCalledWith(
    expect.stringContaining("NOT EXISTS (SELECT 1 FROM collab_sessions WHERE shared_map_id = ? AND status = 'creating')"),
    ["shared", "owner", "shared"],
  );
  exec.mockResolvedValueOnce({ results: [], meta: {} });
  exec.mockResolvedValueOnce({ results: [{ reason: "blocked" }], meta: {} });
  await expect(store.insertSession({ ...session, status: "creating" })).resolves.toBe("blocked");
  expect(exec.mock.calls[1][0]).toContain("collab_closing = 0");
  expect(exec.mock.calls[2][0]).toContain("SELECT CASE");
  exec.mockResolvedValueOnce({ results: [{ ...row, disconnect_pending: 1 }], meta: {} });
  expect(await store.listUnclosed("shared")).toEqual([{ ...session, disconnectPending: true }]);
  expect(await store.confirmDisconnect("session", "other")).toBe(false);
  expect(exec).toHaveBeenLastCalledWith(expect.stringContaining("artifact_r2_key = ? RETURNING id"), ["session", "other"]);
});
