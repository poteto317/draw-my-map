/** @jest-environment node */

import { tokenHash } from "@/domain/share/tokenHash";
import { createShareCommentService } from "@/server/share/shareCommentService";
import {
  createCloudflareShareCommentStore,
  type ShareCommentStore,
} from "@/server/share/shareCommentStore";
import { createShareNotificationService } from "@/server/share/shareNotificationService";
import { createCloudflareShareStore, type ShareStore } from "@/server/share/shareStore";
import { createMemoryShareNotificationStore } from "@/server/share/testing/memoryShareNotificationStore";
import { createD1Client } from "@/services/share/d1Client";
import { D1_FETCH_TIMEOUT_MS } from "@/services/share/externalFetchTimeouts";
import type { R2Client } from "@/services/share/r2Client";

const SECRET = "token-secret";
const TOKEN = "plain-token";
const MAP_ID = "map-id";
const D1_CONFIG = {
  accountId: "acct-123",
  apiToken: "api-token-secret",
  databaseId: "db-uuid-456",
};

const threadRow = {
  id: "t1",
  shared_map_id: MAP_ID,
  node_id: 1,
  node_label_snapshot: "根",
  status: "open",
  created_by_user_id: "sub-alice",
  created_at: "2026-12-11T00:00:00.000Z",
  updated_at: "2026-12-11T00:00:00.000Z",
  resolved_by_user_id: null,
  resolved_by_name: null,
  resolved_at: null,
};

const commentRow = {
  id: "c1",
  thread_id: "t1",
  shared_map_id: MAP_ID,
  author_user_id: "sub-alice",
  author_name: "Alice",
  body: "本文",
  created_at: "2026-12-11T00:00:01.000Z",
};

function joinedRow() {
  return {
    link_id: "link-id",
    link_shared_map_id: MAP_ID,
    link_token_hash: tokenHash(TOKEN, SECRET),
    map_permission: "comment",
    link_created_at: "2026-12-03T01:00:00.000Z",
    link_revoked_at: null,
    link_expires_at: null,
    map_id: MAP_ID,
    map_owner_user_id: "owner",
    map_local_map_id: "local",
    map_title: "地図",
    map_current_revision_id: "revision-id",
    map_created_at: "2026-11-01T00:00:00.000Z",
    map_updated_at: "2026-12-03T02:00:00.000Z",
  };
}

type QueryKind = "resolve" | "threads" | "comments";

/** 想定外の SQL は null（fetchImpl の中で throw すると D1QueryError("failed") に飲まれて間違いが隠れるため） */
function queryKind(sql: string): QueryKind | null {
  const normalized = sql.replace(/\s+/g, " ");
  if (normalized.includes("FROM share_comment_threads")) return "threads";
  if (normalized.includes("FROM share_comments")) return "comments";
  if (normalized.includes("share_links") && normalized.includes("shared_maps")) return "resolve";
  return null;
}

function rowsFor(kind: QueryKind): unknown[] {
  if (kind === "resolve") return [joinedRow()];
  if (kind === "threads") return [threadRow];
  return [commentRow];
}

function d1Response(results: unknown[]): Response {
  return new Response(
    JSON.stringify({ success: true, result: [{ results, success: true }], errors: [], messages: [] }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

/** AbortSignal.timeout を、手元の AbortController の signal を返す spy に差し替える */
function mockTimeoutSignals() {
  const controllers: AbortController[] = [];
  const spy = jest.spyOn(AbortSignal, "timeout").mockImplementation(() => {
    const controller = new AbortController();
    controllers.push(controller);
    return controller.signal;
  });
  return {
    spy,
    /** その signal の時間切れを起こす（理由に秘密を混ぜ、外へ漏れないことも確かめる） */
    expireSignal(signal: AbortSignal | null | undefined) {
      controllers
        .find((controller) => controller.signal === signal)
        ?.abort(new DOMException(`timeout ${D1_CONFIG.apiToken}`, "TimeoutError"));
    },
  };
}

function rejectOnAbort(signal: AbortSignal | null | undefined): Promise<never> {
  return new Promise<never>((_resolve, reject) => {
    if (!signal) return;
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
}

/**
 * hanging の種類の SQL だけ応答が来ず（時間切れになる）、ほかは成功する D1 REST の偽 fetch。
 * hanging が null なら、どの SQL も成功する（対照）。
 * 呼び出しごとに { kind, signal } を calls へ記録する。想定外の SQL は unexpectedSql に記録する
 * （throw しない。throw は D1QueryError("failed") に飲まれて、テストが偶然通ってしまう）
 */
function setup(hanging: QueryKind | null, timeouts: ReturnType<typeof mockTimeoutSignals>) {
  const calls: Array<{ kind: QueryKind | null; signal: AbortSignal | null | undefined }> = [];
  const unexpectedSql: string[] = [];
  const fetchImpl = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>((_input, init) => {
    const { sql } = JSON.parse(String(init?.body)) as { sql: string };
    const kind = queryKind(sql);
    calls.push({ kind, signal: init?.signal });
    if (kind === null) {
      unexpectedSql.push(sql);
      return Promise.resolve(d1Response([]));
    }
    if (kind === hanging) {
      queueMicrotask(() => timeouts.expireSignal(init?.signal));
      return rejectOnAbort(init?.signal);
    }
    return Promise.resolve(d1Response(rowsFor(kind)));
  });
  const d1 = createD1Client(D1_CONFIG, fetchImpl);
  const r2: R2Client = { putObject: jest.fn(), getObject: jest.fn(), deleteObject: jest.fn() };
  const store = createCloudflareShareStore(d1, r2);
  const commentStore = createCloudflareShareCommentStore(d1);
  return { fetchImpl, calls, unexpectedSql, store, commentStore };
}

function createService(store: ShareStore, commentStore: ShareCommentStore) {
  return createShareCommentService({
    store,
    commentStore,
    notificationService: createShareNotificationService({
      commentStore,
      notificationStore: createMemoryShareNotificationStore(),
    }),
    tokenSecret: SECRET,
    getSession: async () => null,
    getCommenter: async () => null,
    emailLinkOrigin: null,
  });
}

describe("コメント一覧（D1 の時間切れ・#115 と #114 の合成）", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  async function resolveAndList(service: ReturnType<typeof createService>) {
    const access = await service.resolveAccess(
      { kind: "token", token: TOKEN },
      { requireActor: false },
    );
    expect(access.ok).toBe(true);
    if (!access.ok) throw new Error("resolveAccess failed");
    return service.list(access.value);
  }

  it("対照: どの D1 も時間切れにならなければ list は ok（storage-error の期待が空振りでないことの確認）", async () => {
    const timeouts = mockTimeoutSignals();
    const { fetchImpl, calls, unexpectedSql, store, commentStore } = setup(null, timeouts);
    const service = createService(store, commentStore);

    const listed = await resolveAndList(service);

    expect(listed.ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(calls[0]!.kind).toBe("resolve");
    expect(calls.slice(1).map((call) => call.kind).sort()).toEqual(["comments", "threads"]);
    expect(unexpectedSql).toEqual([]);
  });

  it.each(["threads", "comments"] as const)(
    "%s の D1 が時間切れになると、Promise.all の片方失敗で一覧全体が storage-error（秘密を含めない）",
    async (hanging) => {
      const timeouts = mockTimeoutSignals();
      const { fetchImpl, calls, unexpectedSql, store, commentStore } = setup(hanging, timeouts);
      const service = createService(store, commentStore);

      const listed = await resolveAndList(service);

      expect(listed).toEqual({ ok: false, reason: "storage-error" });
      expect(JSON.stringify(listed)).not.toContain(D1_CONFIG.apiToken);
      // 解決 1 + 一覧 2。D1 の 1 回ごとに、定数の値で新しい signal を作っている
      expect(fetchImpl).toHaveBeenCalledTimes(3);
      expect(timeouts.spy).toHaveBeenCalledTimes(3);
      for (const call of timeouts.spy.mock.calls) {
        expect(call).toEqual([D1_FETCH_TIMEOUT_MS]);
      }
      // 時間切れになったのは、止まらせた 1 本の signal だけ（ほかは中断されていない）
      expect(calls).toHaveLength(3);
      for (const call of calls) {
        expect(call.signal?.aborted).toBe(call.kind === hanging);
      }
      expect(calls.filter((call) => call.signal?.aborted)).toHaveLength(1);
      expect(unexpectedSql).toEqual([]);
    },
  );

  it("リンク解決の D1 が時間切れなら resolveAccess が storage-error で、一覧の D1 は呼ばれない", async () => {
    const timeouts = mockTimeoutSignals();
    const { fetchImpl, calls, unexpectedSql, store, commentStore } = setup("resolve", timeouts);
    const service = createService(store, commentStore);

    const access = await service.resolveAccess(
      { kind: "token", token: TOKEN },
      { requireActor: false },
    );

    expect(access).toEqual({ ok: false, reason: "storage-error" });
    expect(JSON.stringify(access)).not.toContain(D1_CONFIG.apiToken);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.kind).toBe("resolve");
    expect(calls[0]!.signal?.aborted).toBe(true);
    expect(unexpectedSql).toEqual([]);
  });
});
