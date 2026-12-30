import { COLLAB_QUOTA_EXCEEDED } from "@/domain/collab/collabLimits";
import { createEmptyShareNotice, type ShareNoticeState } from "@/domain/share/shareNotice";
import { encodeDocumentJson } from "@/server/collab/collabDocumentCodec";
import { createTestNode } from "@/testing/createTestNode";
import { createCollabSessionRuntime } from "../collabSessionRuntime";

function setup(participantAdded = true, documentJson = "{}") {
  const value = { sessionId: "s", ticket: "t", wsUrl: "url", participantAdded };
  const api = {
    startSession: jest.fn().mockResolvedValue({ ok: true, value }),
    joinSession: jest.fn().mockResolvedValue({ ok: true, value }),
    endSession: jest.fn().mockResolvedValue({ ok: true }),
    leaveSession: jest.fn().mockResolvedValue({ ok: true }),
    getSession: jest.fn(),
    reissueTicket: jest.fn(),
  };
  const load = jest.fn().mockRejectedValue(new Error("import failed"));
  const createTransport = jest.fn();
  const setCollabSession = jest.fn();
  let noticeState: ShareNoticeState = createEmptyShareNotice();
  const setNoticeState = jest.fn((next: ShareNoticeState | ((prev: ShareNoticeState) => ShareNoticeState)) => {
    noticeState = typeof next === "function" ? next(noticeState) : next;
  });
  const runtime = createCollabSessionRuntime({
    resolveApi: () => api,
    load,
    createTransport,
    createCollabWsSession: jest.fn(),
    nowMs: Date.now,
    getDocumentJson: () => documentJson,
    getSharedMapId: () => null,
    onYjsDocument: jest.fn(),
    setSeedFromArtifact: jest.fn(),
    setCollabSession,
    setNoticeState,
    setReconnectFailures: jest.fn(),
    setParticipants: jest.fn(),
    setParticipantsState: jest.fn(),
    clearPresenceMaps: jest.fn(),
    refreshAwarenessUi: jest.fn(),
    syncYjsHistoryFlags: jest.fn(),
  });
  return { runtime, api, load, createTransport, setCollabSession, getNoticeState: () => noticeState };
}

const owner = { mapId: "m", recover: false, retry: false };

test.each([
  ["startSession", "unauthenticated", "共同編集を開始するには Google でログインしてください。"],
  ["startSession", "rate-limited", "操作が多すぎます。しばらくしてから再試行してください。"],
  ["startSession", "invalid-document", "マップ文書が不正なため共同編集を開始できません。"],
  ["joinSession", "not-found", "共同編集セッションが見つかりません。"],
  ["joinSession", "no-active-session", "アクティブな共同編集セッションがありません。"],
  // 接続数の取得失敗や参加資格の再確認で拒否された場合も同じ理由になるため、上限到達と断定できない。
  ["joinSession", "connection-limit", "共同編集の操作に失敗しました。"],
] as const)("%s が %s で拒否したら理由を通知して接続を始めない", async (method, reason, message) => {
  const nodes = [createTestNode({ id: 31, label: "開始時" })];
  const document = { version: 3, layoutMode: "manual", nodes };
  if (reason === "invalid-document") {
    nodes.push(createTestNode({ id: 32, label: "別のノード" }));
    expect(encodeDocumentJson(JSON.stringify(document)).ok).toBe(true);
    nodes[1].id = nodes[0].id;
  }
  const json = JSON.stringify(document);
  const { runtime, api, load, createTransport, setCollabSession, getNoticeState } = setup(true, json);
  const failure = { ok: false, reason };
  if (reason === "invalid-document") {
    // 重複 ID は Yjs に渡る前に開始用 JSON の検証で拒否される。
    api.startSession.mockImplementationOnce(async ({ documentJson }) => encodeDocumentJson(documentJson));
  } else {
    api[method].mockResolvedValueOnce(failure);
  }

  const invite = { mapId: "invited-map", token: "test-invitation", automatic: true };
  await expect(runtime.start(method === "startSession" ? owner : invite)).resolves.toEqual(failure);

  const start = { localMapId: owner.mapId, documentJson: json };
  expect(api.startSession.mock.calls).toEqual(method === "startSession" ? [[start]] : []);
  expect(api.joinSession.mock.calls).toEqual(method === "joinSession" ? [[{ token: invite.token }]] : []);
  expect(setCollabSession).toHaveBeenLastCalledWith({ status: "error", error: reason });
  expect(getNoticeState().notice).toEqual({ kind: "error", message });
  expect(load).not.toHaveBeenCalled();
  expect(createTransport).not.toHaveBeenCalled();
});

test("二重開始を拒み、解放できなかった所有者のセッションを再開始前に閉じる", async () => {
  const { runtime, api } = setup();
  api.endSession.mockRejectedValueOnce(new Error()).mockRejectedValueOnce(new Error());
  const pending = runtime.start(owner);
  expect(await runtime.start(owner)).toEqual({ ok: false, reason: "busy" });
  await pending;
  expect(api.endSession).toHaveBeenCalledWith("s");
  await runtime.start(owner);
  expect(api.startSession).toHaveBeenCalledTimes(1);
  await runtime.start(owner);
  expect(api.startSession).toHaveBeenCalledTimes(2);
  expect(api.leaveSession).not.toHaveBeenCalled();
});

test.each([true, false])("参加者の解放は新規登録時のみ participantAdded=%s", async (added) => {
  const { runtime, api } = setup(added);
  await runtime.start({ mapId: "m", token: "token" });
  expect(api.leaveSession).toHaveBeenCalledTimes(added ? 1 : 0);
  expect(api.endSession).not.toHaveBeenCalled();
});

test("マップ変更後の遅い import は文書を作らず、旧セッションだけを閉じる", async () => {
  const { runtime, api, load, setCollabSession } = setup();
  const createCollabDocumentSession = jest.fn();
  load.mockImplementation(async () => {
    runtime.resetMap();
    setCollabSession.mockClear();
    return { createCollabDocumentSession };
  });
  expect(await runtime.start(owner)).toEqual({ ok: false, reason: "connection-error" });
  expect(createCollabDocumentSession).not.toHaveBeenCalled();
  expect(api.endSession).toHaveBeenCalledWith("s");
  expect(setCollabSession).not.toHaveBeenCalled();
});

test("新しい join の応答前は旧参加者を解放せず、同じ ID の接続失敗時に一度だけ解放する", async () => {
  const { runtime, load, api } = setup(false);
  const value = { sessionId: "s", ticket: "t", wsUrl: "url", participantAdded: true };
  let resolveJoin!: () => void;
  api.joinSession.mockResolvedValueOnce({ ok: true, value }).mockImplementationOnce(
    () => new Promise((resolve) => {
      resolveJoin = () => resolve({ ok: true, value: { ...value, participantAdded: false } });
    }),
  );
  let next!: ReturnType<typeof runtime.start>;
  load.mockImplementationOnce(async () => {
    runtime.resetMap();
    next = runtime.start({ mapId: "new", token: "new", automatic: true });
    throw new Error();
  });
  await runtime.start({ mapId: "old", token: "old", automatic: true });
  expect(api.leaveSession).not.toHaveBeenCalled();
  resolveJoin();
  await next;
  expect(api.leaveSession).toHaveBeenCalledTimes(1);
});

test("B の解放成功後も A の解放を再試行し、失敗中は A を開始しない", async () => {
  const { runtime, api } = setup();
  api.startSession.mockImplementation(async ({ localMapId }) => ({
    ok: true, value: { sessionId: localMapId, ticket: "t", wsUrl: "url" },
  }));
  api.endSession.mockImplementation(async (id) => ({ ok: id === "B" }));
  await runtime.start({ ...owner, mapId: "A" });
  runtime.resetMap();
  await runtime.start({ ...owner, mapId: "B" });
  expect(api.endSession).toHaveBeenCalledWith("B");
  runtime.resetMap();
  api.endSession.mockClear();
  await runtime.start({ ...owner, mapId: "A" });
  expect(api.endSession.mock.calls).toEqual([["A"]]);
  expect(api.startSession).toHaveBeenCalledTimes(2);
});

test.each(["resume", "reset", "dispose"])("自動参加は旧 leave の完了を待ち、有効な世代だけ再参加する (%s)", async (action) => {
  const { runtime, api } = setup();
  let finishLeave!: () => void;
  let signalLeave!: () => void;
  const leaving = new Promise<void>((resolve) => { signalLeave = resolve; });
  api.leaveSession.mockImplementationOnce(() => new Promise((resolve) => {
    finishLeave = () => resolve({ ok: true });
    signalLeave();
  }));
  const previous = runtime.start({ mapId: "old", token: "old", automatic: true });
  await leaving;
  runtime.resetMap();
  const next = runtime.start({ mapId: "new", token: "new", automatic: true });
  expect(api.joinSession).toHaveBeenCalledTimes(1);
  if (action === "reset") runtime.resetMap();
  if (action === "dispose") runtime.dispose();
  finishLeave();
  await Promise.all([previous, next]);
  expect(api.joinSession).toHaveBeenCalledTimes(action === "resume" ? 2 : 1);
});

test.each([
  { grace: false, automatic: false },
  { grace: false, automatic: true },
  { grace: true, automatic: false },
  { grace: true, automatic: true },
])("退出完了まで再参加を待つ grace=$grace automatic=$automatic", async ({ grace, automatic }) => {
  const { runtime, api } = setup(false);
  let finishLeave!: () => void;
  api.leaveSession.mockImplementationOnce(() => new Promise((resolve) => {
    finishLeave = () => resolve({ ok: true });
  }));
  const leaving = grace
    ? runtime.leaveSession("s")
    : runtime.finishSession("leave", { status: "active", role: "editor", sessionId: "s" });
  runtime.resetMap();
  const next = runtime.start({ mapId: "new", token: "new", automatic });
  await Promise.resolve();
  expect(api.joinSession).not.toHaveBeenCalled();
  finishLeave();
  await Promise.all([leaving, next]);
  expect(api.joinSession).toHaveBeenCalledTimes(1);
});

test("startSession が quota-exceeded を返したとき画面通知に専用文言を表示する", async () => {
  const { runtime, api, getNoticeState } = setup();
  api.startSession.mockResolvedValueOnce({ ok: false, reason: COLLAB_QUOTA_EXCEEDED });

  expect(await runtime.start(owner)).toEqual({ ok: false, reason: COLLAB_QUOTA_EXCEEDED });
  expect(getNoticeState().notice).toEqual({
    kind: "error",
    message:
      "共同編集セッションの上限（同時進行数・24時間の開始数・保持成果物数のいずれか）に達したため開始できません。進行中のセッションの終了や時間をおいた再試行で解消しない場合は、管理者に連絡してください。",
  });
});
