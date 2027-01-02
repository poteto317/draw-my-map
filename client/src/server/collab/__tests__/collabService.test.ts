/** @jest-environment node */
import type { CollabSessionStatus } from "@/server/collab/collabTypes";
import { COLLAB_LIMITS, COLLAB_QUOTA_EXCEEDED } from "@/domain/collab/collabLimits";
import * as Y from "yjs";
import { tokenHash } from "@/domain/share/tokenHash";
import { verifyCollabTicket } from "@/server/collab/collabTicket";
import { createMapDocument, serializeMapDocument } from "@/domain/persistence/mapDocumentCodec";
import type { ShareSession } from "@/domain/share/shareSession";
import { decodeYjsUpdate, encodeDocumentJson } from "@/server/collab/collabDocumentCodec";
import { createCollabService } from "@/server/collab/collabService";
import { computeWindowStartIso } from "@/domain/collab/collabSessionWindow";
import { createFullRewriteYjsUpdate } from "@/server/collab/testing/fullRewriteYjsUpdate";
import { createMemoryCollabRoomClient } from "@/server/collab/testing/memoryCollabRoomClient";
import { createMemoryCollabStore } from "@/server/collab/testing/memoryCollabStore";
import { createMemoryShareStore } from "@/server/share/testing/memoryShareStore";
import { createTestNode } from "@/testing/createTestNode";

const OWNER: ShareSession = { userId: "owner", email: "owner@example.com", displayName: null };
const PARTICIPANT: ShareSession = { userId: "participant", email: "participant@example.com", displayName: null };
const NOW = "2026-12-03T00:00:00.000Z";
const SESSION_ID = "session-1";
const documentJson = serializeMapDocument(createMapDocument([createTestNode({ id: 1 })], "manual"));

afterEach(() => {
  jest.restoreAllMocks();
});

function setup() {
  const store = createMemoryCollabStore();
  const shareStore = createMemoryShareStore();
  const room = createMemoryCollabRoomClient({ ticketSecret: "ticket-secret" });
  const service = createCollabService({
    store,
    shareStore: {
      getMap: shareStore.getMap,
      findLinkByTokenHash: shareStore.findLinkByTokenHash,
    },
    room,
    tokenSecret: "token-secret",
    ticketSecret: "ticket-secret",
    wsOrigin: "wss://example.com/",
  });
  return { service, store, shareStore, room };
}

it("既定の ID 生成を使う開始は一意の ID で部屋と参加者を作る", async () => {
  const { service, store } = setup();
  const first = await service.startSession(OWNER, { localMapId: "first", documentJson });
  const second = await service.startSession(OWNER, { localMapId: "second", documentJson });
  if (!first.ok || !second.ok) throw new Error("セッションを開始できなかった");

  expect(first.value.sessionId).not.toBe(second.value.sessionId);
  expect(first.value.wsUrl).toBe(`wss://example.com/collab/${first.value.sessionId}`);
  await expect(store.getSession(first.value.sessionId)).resolves.toMatchObject({ localMapId: "first", status: "active" });
  await expect(store.hasParticipant(first.value.sessionId, "owner")).resolves.toBe(true);
});

it.each([
  ["", undefined, "invalid-request"],
  ["local-1", "", "invalid-request"],
  ["local-1", "unknown", "not-found"],
  ["local-1", "foreign", "not-found"],
  ["other-local", "own-share", "invalid-request"],
])("開始時にローカル ID %j・共有 ID %j の不整合を拒否する", async (localMapId, sharedMapId, reason) => {
  const { service, store, shareStore } = setup();
  for (const [id, ownerUserId] of [["foreign", "participant"], ["own-share", "owner"]] as const) {
    await shareStore.insertMap({
      id, ownerUserId, localMapId: "local-1", title: "共有マップ",
      createdAt: NOW, updatedAt: NOW, currentRevisionId: null,
    });
  }

  await expect(service.startSession(OWNER, { localMapId, sharedMapId, documentJson }))
    .resolves.toEqual({ ok: false, reason });
  await expect(store.findOpenByOwnerAndLocalMapId("owner", localMapId)).resolves.toBeNull();
});

it("前回の退避がない場合は空の部屋を開始しない", async () => {
  const { service, store } = setup();

  await expect(service.startSession(OWNER, { localMapId: "local-1", seedFromArtifact: true }))
    .resolves.toEqual({ ok: false, reason: "export-empty" });
  await expect(store.findOpenByOwnerAndLocalMapId("owner", "local-1")).resolves.toBeNull();
});

async function insertEndedSessionWithArtifact(store: ReturnType<typeof setup>["store"], artifact: Uint8Array) {
  await store.insertSession({
    id: SESSION_ID, ownerUserId: "owner", localMapId: "local-1", sharedMapId: null,
    status: "ended", createdAt: NOW, endedAt: NOW, artifactR2Key: "artifact",
  });
  await store.putArtifact("artifact", artifact);
}

it("前回の成果物を作り直して seed にする", async () => {
  const { service, store, room } = setup();
  const twentyNodes = createMapDocument(
    Array.from({ length: 20 }, (_, index) => createTestNode({ id: index + 1, parentId: index === 0 ? null : 1 })),
    "manual",
  );
  const inflated = createFullRewriteYjsUpdate(twentyNodes, 200);
  await insertEndedSessionWithArtifact(store, inflated);
  const seed = jest.spyOn(room, "seed");

  await expect(service.startSession(OWNER, { localMapId: "local-1", seedFromArtifact: true }))
    .resolves.toMatchObject({ ok: true });
  expect(seed).toHaveBeenCalledTimes(1);
  const seeded = seed.mock.calls[0][1];
  expect(seeded.byteLength).toBeLessThan(inflated.byteLength);
  expect(decodeYjsUpdate(seeded)).toEqual(decodeYjsUpdate(inflated));
});

it("成果物を JSON に戻せないときは開始しない", async () => {
  const { service, store, room } = setup();
  const broken = Uint8Array.of(1, 2, 3);
  const decoded = decodeYjsUpdate(broken);
  if (decoded.ok) throw new Error("壊れた update が戻せてしまった");
  await insertEndedSessionWithArtifact(store, broken);
  const seed = jest.spyOn(room, "seed");

  await expect(service.startSession(OWNER, { localMapId: "local-1", seedFromArtifact: true }))
    .resolves.toEqual({ ok: false, reason: decoded.reason });
  expect(seed).not.toHaveBeenCalled();
  await expect(store.findOpenByOwnerAndLocalMapId("owner", "local-1")).resolves.toBeNull();
});

it.each(["creating", "failed", "ended"] as const)("非アクティブな部屋（%s）は終了・退出・参加券再発行を受け付けない", async (status) => {
  const { service, store } = setup();
  await store.insertSession({
    id: SESSION_ID, ownerUserId: "owner", localMapId: "local-1", sharedMapId: null,
    status, createdAt: NOW, endedAt: status === "ended" ? NOW : null, artifactR2Key: null,
  });
  await store.addParticipant({ sessionId: SESSION_ID, userId: "participant", joinedAt: NOW });

  await expect(service.endSession(OWNER, SESSION_ID)).resolves.toEqual({ ok: false, reason: "not-found" });
  await expect(service.leaveSession(PARTICIPANT, SESSION_ID)).resolves.toEqual({ ok: false, reason: "not-found" });
  await expect(service.reissueTicket(OWNER, SESSION_ID)).resolves.toEqual({ ok: false, reason: "not-found" });
  await expect(store.hasParticipant(SESSION_ID, "participant")).resolves.toBe(true);
});

it("参加者でも作成中の部屋を取得できない", async () => {
  const { service, store } = setup();
  await store.insertSession({
    id: SESSION_ID, ownerUserId: "owner", localMapId: "local-1", sharedMapId: null,
    status: "creating", createdAt: NOW, endedAt: null, artifactR2Key: null,
  });
  await store.addParticipant({ sessionId: SESSION_ID, userId: "participant", joinedAt: NOW });

  await expect(service.getSession(PARTICIPANT, SESSION_ID)).resolves.toEqual({ ok: false, reason: "not-found" });
  await expect(service.getSession(OWNER, SESSION_ID)).resolves.toMatchObject({ ok: true, value: { status: "creating" } });
});

it("終了済み部屋の退避を再送しても既存のアーティファクトを保持する", async () => {
  const { service, store } = setup();
  const artifactKey = "artifact";
  const original = Uint8Array.of(1, 2);
  await store.insertSession({
    id: SESSION_ID, ownerUserId: "owner", localMapId: "local-1", sharedMapId: null,
    status: "ended", createdAt: NOW, endedAt: NOW, artifactR2Key: artifactKey,
  });
  await store.putArtifact(artifactKey, original);

  await expect(service.ingestEvacuate(SESSION_ID, Uint8Array.of(3, 4)))
    .resolves.toEqual({ ok: true, value: undefined });
  await expect(store.getArtifact(artifactKey)).resolves.toEqual(original);
  await expect(store.getSession(SESSION_ID)).resolves.toMatchObject({ endedAt: NOW, artifactR2Key: artifactKey });
});

it.each(["artifact", null])("ルーム文書を削除済みの行（成果物のキー %j）への退避は、保存も終了処理もせず成功する", async (artifactR2Key) => {
  const { service, store, room } = setup();
  await store.insertSession({
    id: SESSION_ID, ownerUserId: "owner", localMapId: "local-1", sharedMapId: null,
    status: "ended", createdAt: NOW, endedAt: NOW, artifactR2Key, roomPurged: true,
  });
  const before = await store.getSession(SESSION_ID);
  const put = jest.spyOn(store, "putArtifact");
  const complete = jest.spyOn(store, "completeSession");
  const destroy = jest.spyOn(room, "destroyIfUnchanged");

  await expect(service.ingestEvacuate(SESSION_ID, encodeArtifact("遅れた退避")))
    .resolves.toEqual({ ok: true, value: undefined });
  expect(put).not.toHaveBeenCalled();
  expect(complete).not.toHaveBeenCalled();
  expect(destroy).not.toHaveBeenCalled();
  await expect(store.getSession(SESSION_ID)).resolves.toEqual(before);
});

it.each([undefined, false])("roomPurged が %s で成果物の無い終了済みの行への退避は、今までどおり保存して終える", async (roomPurged) => {
  const { service, store, room } = setup();
  await store.insertSession({
    id: SESSION_ID, ownerUserId: "owner", localMapId: "local-1", sharedMapId: null,
    status: "ended", createdAt: NOW, endedAt: NOW, artifactR2Key: null, roomPurged,
  });
  const snapshot = encodeArtifact("退避");
  await room.seed(SESSION_ID, snapshot);

  await expect(service.ingestEvacuate(SESSION_ID, snapshot)).resolves.toEqual({ ok: true, value: undefined });
  const row = await store.getSession(SESSION_ID);
  expect(row).toMatchObject({ status: "ended", disconnectPending: false });
  await expect(store.getArtifact(row!.artifactR2Key!)).resolves.toEqual(snapshot);
});

it("未ログインの cleanUp は何も調べない", async () => {
  const { service, store } = setup();
  const list = jest.spyOn(store, "listUnpurgedRooms");
  await expect(service.cleanUp(null)).resolves.toBeUndefined();
  expect(list).not.toHaveBeenCalled();
});

it.each([
  ["endSession", (service: ReturnType<typeof createCollabService>) => service.endSession(OWNER, SESSION_ID)],
  ["leaveSession", (service: ReturnType<typeof createCollabService>) => service.leaveSession(OWNER, SESSION_ID)],
  ["dropParticipant", (service: ReturnType<typeof createCollabService>) => service.dropParticipant(SESSION_ID, "owner")],
  ["ingestEvacuate", (service: ReturnType<typeof createCollabService>) => service.ingestEvacuate(SESSION_ID, Uint8Array.of(1))],
  ["getSession", (service: ReturnType<typeof createCollabService>) => service.getSession(OWNER, SESSION_ID)],
  ["reissueTicket", (service: ReturnType<typeof createCollabService>) => service.reissueTicket(OWNER, SESSION_ID)],
] as const)("%s のストレージ例外を storage-error に変換する", async (_, perform) => {
  const { service, store } = setup();
  jest.spyOn(store, "getSession").mockRejectedValueOnce(new Error("storage detail"));

  await expect(perform(service)).resolves.toEqual({ ok: false, reason: "storage-error" });
});

it.each([
  ["既存のセッションの検索", "findOpenByOwnerAndLocalMapId"],
  ["前回の成果物の読み取り", "getArtifact"],
] as const)("startSession は%sの例外を storage-error に変換する", async (_, method) => {
  const { service, store } = setup();
  await insertEndedSessionWithArtifact(store, Uint8Array.of(1));
  jest.spyOn(store, method).mockRejectedValueOnce(new Error("storage detail"));

  await expect(service.startSession(OWNER, { localMapId: "local-1", seedFromArtifact: true }))
    .resolves.toEqual({ ok: false, reason: "storage-error" });
});

it("joinSession のストレージ例外を storage-error に変換する", async () => {
  const { store, shareStore, room } = setup();
  const service = createCollabService({
    store,
    shareStore: {
      getMap: shareStore.getMap,
      findLinkByTokenHash: async () => { throw new Error("storage detail"); },
    },
    room, tokenSecret: "token-secret", ticketSecret: "ticket-secret", wsOrigin: "wss://example.com/",
  });

  await expect(service.joinSession(PARTICIPANT, { token: "edit" }))
    .resolves.toEqual({ ok: false, reason: "storage-error" });
});

type StartInput = Parameters<ReturnType<typeof createCollabService>["startSession"]>[1];
const BROKEN_JSON = "{";

it.each<[string, { existing?: "active" | "ended"; artifact?: Uint8Array }, StartInput, string]>([
  ["既存のセッションと壊れた文書", { existing: "active" },
    { localMapId: "local-1", documentJson: BROKEN_JSON }, "already-exists"],
  ["既存のセッションと無い共有マップ", { existing: "active" },
    { localMapId: "local-1", sharedMapId: "unknown", documentJson }, "already-exists"],
  ["他人の共有マップと壊れた文書", {},
    { localMapId: "local-1", sharedMapId: "foreign", documentJson: BROKEN_JSON }, "not-found"],
  ["別のローカルマップの共有と壊れた文書", {},
    { localMapId: "other-local", sharedMapId: "own-share", documentJson: BROKEN_JSON }, "invalid-request"],
  ["前回の成果物なしと壊れた文書", {},
    { localMapId: "local-1", seedFromArtifact: true, documentJson: BROKEN_JSON }, "export-empty"],
  ["成果物の行はあるが R2 に無い", { existing: "ended" },
    { localMapId: "local-1", seedFromArtifact: true }, "export-empty"],
  ["成果物が 0 byte", { existing: "ended", artifact: new Uint8Array() },
    { localMapId: "local-1", seedFromArtifact: true }, "export-empty"],
  ["文書の指定なし", {}, { localMapId: "local-1" }, "invalid-request"],
])("開始の拒否（%s）は優先する理由を返し、ID も行も作らない", async (_, { existing, artifact }, input, reason) => {
  const { store, shareStore, room } = setup();
  for (const [id, ownerUserId] of [["foreign", "participant"], ["own-share", "owner"]] as const) {
    await shareStore.insertMap({
      id, ownerUserId, localMapId: "local-1", title: "共有マップ",
      createdAt: NOW, updatedAt: NOW, currentRevisionId: null,
    });
  }
  if (existing) {
    const ended = existing === "ended";
    await store.insertSession({
      id: SESSION_ID, ownerUserId: "owner", localMapId: "local-1", sharedMapId: null,
      status: existing, createdAt: NOW, endedAt: ended ? NOW : null, artifactR2Key: ended ? "artifact" : null,
    });
  }
  if (artifact) await store.putArtifact("artifact", artifact);
  const insert = jest.spyOn(store, "insertSession");
  const createId = jest.fn(() => "new-session");
  const service = createCollabService({
    store, shareStore, room, createId,
    tokenSecret: "token-secret", ticketSecret: "ticket-secret", wsOrigin: "wss://example.com/",
  });

  await expect(service.startSession(OWNER, input)).resolves.toEqual({ ok: false, reason });
  expect(createId).not.toHaveBeenCalled();
  expect(insert).not.toHaveBeenCalled();
});

function encodeArtifact(label: string): Uint8Array {
  const json = serializeMapDocument(createMapDocument([createTestNode({ id: 1, label })], "manual"));
  const result = encodeDocumentJson(json);
  if (!result.ok) throw new Error("文書の符号化に失敗");
  return result.value;
}

async function startSessionForEnd(service: ReturnType<typeof setup>["service"]): Promise<string> {
  const started = await service.startSession(OWNER, { localMapId: "local-1", documentJson });
  if (!started.ok) throw new Error("セッションを開始できなかった");
  return started.value.sessionId;
}

function pauseFirstArtifactWrite(store: ReturnType<typeof setup>["store"]) {
  const putArtifact = store.putArtifact;
  let resume!: () => void;
  let writing!: () => void;
  const paused = new Promise<void>((resolve) => { writing = resolve; });
  const ready = new Promise<void>((resolve) => { resume = resolve; });
  jest.spyOn(store, "putArtifact").mockImplementationOnce(async (key, body) => {
    writing();
    await ready;
    await putArtifact(key, body);
  });
  return { paused, resume };
}

it("終了の R2 保存が逆順でも成功した終了の成果物を保持する", async () => {
  const { service, store, room } = setup();
  const id = await startSessionForEnd(service);
  const older = encodeArtifact("先に書き出した");
  const newer = encodeArtifact("後から書き出した");
  await room.seed(id, newer);
  jest.spyOn(room, "exportYjsUpdate")
    .mockResolvedValueOnce({ ok: true, value: older })
    .mockResolvedValueOnce({ ok: true, value: newer });
  const destroy = jest.spyOn(room, "destroyIfUnchanged");
  const { paused, resume } = pauseFirstArtifactWrite(store);

  const delayed = service.endSession(OWNER, id, older);
  await paused;
  try {
    await expect(service.endSession(OWNER, id, newer))
      .resolves.toMatchObject({ ok: true });
  } finally {
    resume();
  }
  await expect(delayed).resolves.toEqual({ ok: false, reason: "not-found" });
  const row = await store.getSession(id);
  expect(row?.status).toBe("ended");
  await expect(store.getArtifact(row!.artifactR2Key!)).resolves.toEqual(newer);
  expect(destroy).toHaveBeenCalledTimes(1);
  const [losingKey] = jest.mocked(store.putArtifact).mock.calls[0];
  expect(losingKey).not.toBe(row?.artifactR2Key);
  await expect(store.getArtifact(losingKey)).resolves.toBeNull();
});

it("Worker が終了 update を拒否すると D1・R2 は更新されず再試行できる", async () => {
  const { service, store, room } = setup();
  const id = await startSessionForEnd(service);
  const artifact = encodeArtifact("最後の編集");
  await room.seed(id, artifact);
  const put = jest.spyOn(store, "putArtifact");
  const destroy = jest.spyOn(room, "destroyIfUnchanged");
  jest.spyOn(room, "exportYjsUpdate")
    .mockResolvedValueOnce({ ok: false, reason: "export-failed" })
    .mockResolvedValueOnce({ ok: true, value: artifact });
  const before = await store.getSession(id);

  await expect(service.endSession(OWNER, id, artifact))
    .resolves.toEqual({ ok: false, reason: "export-failed" });
  await expect(store.getSession(id)).resolves.toEqual(before);
  expect(put).not.toHaveBeenCalled();
  expect(destroy).not.toHaveBeenCalled();

  await expect(service.endSession(OWNER, id, artifact)).resolves.toMatchObject({ ok: true });
  const row = await store.getSession(id);
  expect(row?.status).toBe("ended");
  await expect(store.getArtifact(row!.artifactR2Key!)).resolves.toEqual(artifact);
});

it("遅れて届いた退避の保存は、所有者が終了した成果物を置き換えない", async () => {
  const { service, store, room } = setup();
  const id = await startSessionForEnd(service);
  const evacuated = encodeArtifact("退避時点");
  const ended = encodeArtifact("所有者の最後の編集");
  await room.seed(id, ended);
  jest.spyOn(room, "exportYjsUpdate").mockResolvedValueOnce({ ok: true, value: ended });
  const { paused, resume } = pauseFirstArtifactWrite(store);

  const delayed = service.ingestEvacuate(id, evacuated);
  await paused;
  try {
    await expect(service.endSession(OWNER, id, ended)).resolves.toMatchObject({ ok: true });
  } finally {
    resume();
  }
  await expect(delayed).resolves.toEqual({ ok: true, value: undefined });
  const row = await store.getSession(id);
  expect(row?.status).toBe("ended");
  await expect(store.getArtifact(row!.artifactR2Key!)).resolves.toEqual(ended);
});

it("D1 の終了応答を受け取れなくても参照されている可能性のある R2 成果物は消さない", async () => {
  const { service, store, room } = setup();
  const id = await startSessionForEnd(service);
  const artifact = encodeArtifact("最後の編集");
  jest.spyOn(room, "exportYjsUpdate").mockResolvedValue({ ok: true, value: artifact });
  const destroy = jest.spyOn(room, "destroyIfUnchanged");
  const complete = store.completeSession;
  jest.spyOn(store, "completeSession").mockImplementationOnce(async (...args) => {
    await complete(...args);
    throw new Error("D1 の応答が失われた");
  });

  await expect(service.endSession(OWNER, id, artifact))
    .resolves.toEqual({ ok: false, reason: "storage-error" });
  const row = await store.getSession(id);
  expect(row?.status).toBe("ended");
  await expect(store.getArtifact(row!.artifactR2Key!)).resolves.toEqual(artifact);
  expect(destroy).not.toHaveBeenCalled();
});

it("保存後に変更があった場合は今回の R2 成果物への参照を解除してから削除する", async () => {
  const { service, store, room } = setup();
  const id = await startSessionForEnd(service);
  jest.spyOn(room, "destroyIfUnchanged").mockResolvedValueOnce({ ok: false, reason: "room-changed" });
  const put = jest.spyOn(store, "putArtifact");

  await expect(service.endSession(OWNER, id))
    .resolves.toEqual({ ok: false, reason: "destroy-failed" });
  const [key] = put.mock.calls[0];
  await expect(store.getSession(id)).resolves.toMatchObject({
    status: "active", artifactR2Key: null, endedAt: null,
  });
  await expect(store.getArtifact(key)).resolves.toBeNull();
});

it("同一人物のリンク別に発行し、別地図・閲覧用・未参加の再発行を拒否する", async () => {
  const { service, shareStore } = setup();
  for (const id of ["map", "other"]) {
    await shareStore.insertMap({
      id, ownerUserId: "owner", localMapId: id, title: id,
      createdAt: NOW, updatedAt: NOW, currentRevisionId: null,
    });
  }
  for (const id of ["a", "b", "other", "view"]) {
    await shareStore.insertLink({
      id, sharedMapId: id === "other" ? "other" : "map",
      tokenHash: tokenHash(id, "token-secret"), permission: id === "view" ? "view" : "edit",
      createdAt: NOW, revokedAt: null, expiresAt: null,
    });
  }
  const started = await service.startSession(OWNER, { localMapId: "map", sharedMapId: "map", documentJson });
  if (!started.ok) throw new Error("開始失敗");
  const refresh = (token: string) => service.reissueTicket(PARTICIPANT, started.value.sessionId, token);
  const denied = { ok: false, reason: "not-found" };
  await expect(refresh("a")).resolves.toEqual(denied);
  for (const token of ["a", "b", "a"]) {
    const joined = await service.joinSession(PARTICIPANT, { token });
    if (!joined.ok) throw new Error("参加失敗");
    expect(verifyCollabTicket(joined.value.ticket, "ticket-secret")?.linkId).toBe(token);
  }
  for (const token of ["other", "view"]) {
    await expect(refresh(token)).resolves.toEqual(denied);
  }
});

it("TTL の切断応答消失でも共有解除の対象に残し、異なる終了 update を成功扱いしない", async () => {
  const { service, store, room } = setup();
  await store.insertSession({
    id: SESSION_ID, ownerUserId: "owner", localMapId: "local", sharedMapId: "shared",
    status: "active", createdAt: NOW, endedAt: null, artifactR2Key: null,
  });
  const snapshot = encodeArtifact("退避");
  await room.seed(SESSION_ID, snapshot);
  const destroy = jest.spyOn(room, "destroyIfUnchanged")
    .mockResolvedValueOnce({ ok: false, reason: "destroy-failed" });
  await expect(service.ingestEvacuate(SESSION_ID, snapshot)).resolves.toMatchObject({ ok: false });
  expect(await store.listUnclosed("shared")).toMatchObject([{ id: SESSION_ID, disconnectPending: true }]);
  await expect(service.endSession(OWNER, SESSION_ID, encodeArtifact("追加編集")))
    .resolves.toMatchObject({ ok: false });
  expect(destroy).toHaveBeenCalledTimes(1);
  await expect(service.endSession(OWNER, SESSION_ID, snapshot)).resolves.toMatchObject({ ok: true });
  expect(await store.listUnclosed("shared")).toEqual([]);
});

it("参加リンク確認後に失効して新規開始されたルームには参加できない", async () => {
  const { service, store, shareStore } = setup();
  await shareStore.insertMap({
    id: "map", ownerUserId: "owner", localMapId: "map", title: "map",
    createdAt: NOW, updatedAt: NOW, currentRevisionId: null,
  });
  await shareStore.insertLink({
    id: "a", sharedMapId: "map", tokenHash: tokenHash("a", "token-secret"),
    permission: "edit", createdAt: NOW, revokedAt: null, expiresAt: null,
  });
  const find = store.findActiveBySharedMapId;
  jest.spyOn(store, "findActiveBySharedMapId").mockImplementationOnce(async (mapId) => {
    await shareStore.revokeLink("a", NOW);
    await service.startSession(OWNER, { localMapId: mapId, sharedMapId: mapId, documentJson });
    return find(mapId);
  });
  await expect(service.joinSession(PARTICIPANT, { token: "a" }))
    .resolves.toEqual({ ok: false, reason: "not-found" });
});

async function pendingDisconnect() {
  const { service, store, room } = setup();
  const id = await startSessionForEnd(service);
  const saved = encodeArtifact("保存済み");
  await room.seed(id, saved.slice());
  const destroy = jest.spyOn(room, "destroyIfUnchanged")
    .mockResolvedValueOnce({ ok: false, reason: "destroy-failed" });
  await expect(service.endSession(OWNER, id)).resolves.toEqual({ ok: false, reason: "destroy-failed" });
  const row = await store.getSession(id);
  if (!row?.artifactR2Key || !row.disconnectPending) throw new Error("切断確認待ちにならなかった");
  expect(row.status).toBe("ended");
  expect(destroy.mock.calls).toEqual([[id, saved]]);
  const key = row.artifactR2Key;
  await expect(store.getArtifact(key)).resolves.toEqual(saved);

  const otherKey = `collab/${id}/other.ydoc`;
  const other = encodeArtifact("別の終了要求が保存した本文");
  await store.putArtifact(otherKey, other.slice());
  destroy.mockClear();
  const put = jest.spyOn(store, "putArtifact");
  const remove = jest.spyOn(store, "deleteArtifact");
  const confirm = jest.spyOn(store, "confirmDisconnect");
  async function expectPending(expectedKey: string) {
    expect(put).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(destroy).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
    await expect(store.getSession(id)).resolves.toEqual({ ...row, artifactR2Key: expectedKey });
    await expect(store.getArtifact(key)).resolves.toEqual(saved);
    await expect(store.getArtifact(otherKey)).resolves.toEqual(other);
  }
  return { service, store, room, id, key, otherKey, saved, expectPending };
}

it("切断確認待ちの成果物を読み出せないときは再保存も切断もせず storage-error を返す", async () => {
  const { service, store, room, id, key, expectPending } = await pendingDisconnect();
  const read = jest.spyOn(store, "getArtifact").mockResolvedValueOnce(null);
  const exportUpdate = jest.spyOn(room, "exportYjsUpdate");
  const reopen = jest.spyOn(store, "reopenEndedSession");

  await expect(service.endSession(OWNER, id)).resolves.toEqual({ ok: false, reason: "storage-error" });
  expect(read.mock.calls).toEqual([[key]]);
  expect(exportUpdate).not.toHaveBeenCalled();
  expect(reopen).not.toHaveBeenCalled();
  await expectPending(key);
});

function editArtifact(saved: Uint8Array) {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, saved);
    const before = Y.encodeStateVector(doc);
    doc.getMap<Y.Map<string>>("nodes").get("1")!.set("label", "最後の追記");
    return { update: Y.encodeStateAsUpdate(doc, before), snapshot: Y.encodeStateAsUpdate(doc) };
  } finally {
    doc.destroy();
  }
}

it("再保存の直前に参照が変わったら両方の成果物を残して disconnect-pending を返す", async () => {
  const { service, store, room, id, key, otherKey, saved, expectPending } = await pendingDisconnect();
  const { update, snapshot } = editArtifact(saved);
  await room.seed(id, snapshot.slice());
  const read = jest.spyOn(store, "getArtifact");
  const exportUpdate = jest.spyOn(room, "exportYjsUpdate");
  const reopen = store.reopenEndedSession;
  const attempt = jest.spyOn(store, "reopenEndedSession").mockImplementationOnce(async (...args) => {
    await store.updateStatus(id, "ended", { artifactR2Key: otherKey });
    return reopen(...args);
  });

  await expect(service.endSession(OWNER, id, update.slice()))
    .resolves.toEqual({ ok: false, reason: "disconnect-pending" });
  expect(read.mock.calls).toEqual([[key]]);
  expect(exportUpdate.mock.calls).toEqual([[id, update]]);
  expect(attempt.mock.calls).toEqual([[id, key]]);
  await expectPending(otherKey);
  await expect(room.exportYjsUpdate(id)).resolves.toEqual({ ok: true, value: snapshot });
});

it("Worker が破棄に成功しても切断確認を更新できなければ本文を残して storage-error を返す", async () => {
  const { service, store, room } = setup();
  const id = await startSessionForEnd(service);
  const { update, snapshot } = editArtifact(encodeArtifact("初版"));
  await room.seed(id, snapshot.slice());
  const put = jest.spyOn(store, "putArtifact");
  const remove = jest.spyOn(store, "deleteArtifact");
  const destroy = jest.spyOn(room, "destroyIfUnchanged");
  const confirm = jest.spyOn(store, "confirmDisconnect").mockResolvedValueOnce(false);

  await expect(service.endSession(OWNER, id, update)).resolves.toEqual({ ok: false, reason: "storage-error" });
  const row = await store.getSession(id);
  if (!row?.artifactR2Key) throw new Error("保存先がない");
  const key = row.artifactR2Key;
  expect(row).toMatchObject({ status: "ended", disconnectPending: true });
  expect(put.mock.calls).toEqual([[key, snapshot]]);
  expect(destroy.mock.calls).toEqual([[id, snapshot]]);
  await expect(room.exportYjsUpdate(id)).resolves.toEqual({ ok: false, reason: "export-failed" });
  expect(confirm.mock.calls).toEqual([[id, key, row.endedAt]]);
  expect(destroy.mock.invocationCallOrder[0]).toBeLessThan(confirm.mock.invocationCallOrder[0]);
  expect(remove).not.toHaveBeenCalled();
  await expect(store.getArtifact(key)).resolves.toEqual(snapshot);
});

it.each(["end", "ttl"])("切断要求が届かず更新が進んだ場合 %s の再試行で再保存する", async (mode) => {
  const { service, store, room } = setup();
  const id = await startSessionForEnd(service);
  jest.spyOn(room, "destroyIfUnchanged").mockResolvedValueOnce({ ok: false, reason: "destroy-failed" });
  await expect(service.endSession(OWNER, id)).resolves.toMatchObject({ ok: false });
  const prior = await store.getSession(id);
  const newer = encodeArtifact("追加編集");
  const exportUpdate = jest.spyOn(room, "exportYjsUpdate").mockImplementationOnce(async () => {
    await room.seed(id, newer);
    return { ok: true, value: newer };
  });
  const result = mode === "end" ? await service.endSession(OWNER, id, newer)
    : await service.ingestEvacuate(id, newer);
  expect(result.ok).toBe(true);
  if (mode === "end") expect(exportUpdate).toHaveBeenCalledWith(id, newer);
  const row = await store.getSession(id);
  expect(row?.disconnectPending).toBe(false);
  expect(row?.artifactR2Key).not.toBe(prior?.artifactR2Key);
  expect(await store.getArtifact(row!.artifactR2Key!)).toEqual(newer);
});

it("TTL は応答消失後に同じ成果物で切断を確認でき、終了済みルームへの追加編集は拒否する", async () => {
  const { service, store, room } = setup();
  const id = await startSessionForEnd(service);
  const destroy = room.destroyIfUnchanged;
  jest.spyOn(room, "destroyIfUnchanged").mockImplementationOnce(async (...args) => {
    await destroy(...args);
    return { ok: false, reason: "destroy-failed" };
  });
  await expect(service.endSession(OWNER, id)).resolves.toMatchObject({ ok: false });
  const key = (await store.getSession(id))!.artifactR2Key!;
  await expect(service.endSession(OWNER, id, encodeArtifact("未反映"))).resolves.toMatchObject({ ok: false });
  await expect(service.ingestEvacuate(id, (await store.getArtifact(key))!)).resolves.toMatchObject({ ok: true });
  expect(await store.getSession(id)).toMatchObject({ disconnectPending: false, artifactR2Key: key });
});

it("保存済み状態に含まれる差分だけの再送でも終了を再確認できる", async () => {
  const { service, room } = setup();
  const id = await startSessionForEnd(service);
  jest.spyOn(room, "destroyIfUnchanged").mockResolvedValueOnce({ ok: false, reason: "destroy-failed" });
  await expect(service.endSession(OWNER, id)).resolves.toMatchObject({ ok: false });
  await expect(service.endSession(OWNER, id, Uint8Array.of(0, 0))).resolves.toMatchObject({ ok: true });
});

function damagedSnapshot(all = false) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, encodeArtifact("正常"));
  if (all) doc.getMap("nodes").clear();
  doc.getMap("nodes").set("bad", false);
  return Y.encodeStateAsUpdate(doc);
}

it.each(["end", "update", "retry", "ttl"])("%s は原本で保存・切断し、再開時には正常なノードだけを渡す", async mode => {
  const { service, room, store } = setup();
  const id = await startSessionForEnd(service);
  const snapshot = damagedSnapshot();
  await room.seed(id, snapshot);
  const destroy = jest.spyOn(room, "destroyIfUnchanged");
  if (mode === "retry") {
    destroy.mockResolvedValueOnce({ ok: false, reason: "destroy-failed" });
    await expect(service.endSession(OWNER, id)).resolves.toMatchObject({ reason: "destroy-failed" });
  }
  if (mode === "ttl") {
    await expect(service.ingestEvacuate(id, snapshot)).resolves.toMatchObject({ ok: true });
  } else {
    await expect(service.endSession(OWNER, id, mode === "update" ? snapshot : undefined))
      .resolves.toMatchObject({ ok: true, value: { omittedNodeCount: 1, documentJson: expect.stringContaining("正常") } });
  }
  expect(destroy).toHaveBeenCalledWith(id, snapshot);
  const key = (await store.getSession(id))!.artifactR2Key!;
  const seed = jest.spyOn(room, "seed");
  await expect(service.startSession(OWNER, { localMapId: "local-1", seedFromArtifact: true }))
    .resolves.toMatchObject({ ok: true, value: { omittedNodeCount: 1 } });
  expect(decodeYjsUpdate(seed.mock.calls[0][1])).toMatchObject({ ok: true, value: expect.stringContaining("正常") });
  expect(await store.getArtifact(key)).toEqual(snapshot);
});

it("全件不正は固定キーに退避し前回成果物を保つ。退避失敗でも切断しない", async () => {
  const { service, room, store } = setup();
  const previous = encodeArtifact("前回");
  await insertEndedSessionWithArtifact(store, previous);
  const id = await startSessionForEnd(service);
  const snapshot = damagedSnapshot(true);
  await room.seed(id, snapshot);
  const put = jest.spyOn(store, "putArtifact").mockRejectedValueOnce(new Error());
  await expect(service.endSession(OWNER, id)).resolves.toEqual({ ok: false, reason: "storage-error" });
  for (let i = 0; i < 2; i++) {
    await expect(service.endSession(OWNER, id)).resolves.toEqual({ ok: false, reason: "invalid-document", omittedNodeCount: 1 });
  }
  expect(put.mock.calls.slice(1)).toEqual(Array(2).fill([`collab/${id}/invalid.ydoc`, snapshot]));
  expect(await store.getSession(id)).toMatchObject({ status: "active", artifactR2Key: null });
  expect(await store.getArtifact("artifact")).toEqual(previous);
});

it("全件不正の成果物から再開せず、件数を返して原本を保持する", async () => {
  const { service, store, room } = setup();
  const snapshot = damagedSnapshot(true);
  await insertEndedSessionWithArtifact(store, snapshot);
  const seed = jest.spyOn(room, "seed");
  await expect(service.startSession(OWNER, { localMapId: "local-1", seedFromArtifact: true }))
    .resolves.toEqual({ ok: false, reason: "invalid-document", omittedNodeCount: 1 });
  expect(seed).not.toHaveBeenCalled();
  expect(await store.getArtifact("artifact")).toEqual(snapshot);
});

async function rejectionFixture(status: CollabSessionStatus = "active") {
  const deps = setup();
  const { service, shareStore, store, room } = deps;
  await shareStore.insertMap({
    id: "map", ownerUserId: "owner", localMapId: "map", title: "共有",
    createdAt: NOW, updatedAt: NOW, currentRevisionId: null,
  });
  await shareStore.insertLink({
    id: "link", sharedMapId: "map", permission: "edit", tokenHash: tokenHash("edit", "token-secret"),
    createdAt: NOW, revokedAt: null, expiresAt: null,
  });
  const started = await service.startSession(OWNER, { localMapId: "map", sharedMapId: "map", documentJson });
  if (!started.ok) throw new Error("開始失敗");
  const id = started.value.sessionId;
  await store.addParticipant({ sessionId: id, userId: "participant", joinedAt: NOW });
  await store.putArtifact("existing", encodeArtifact("保存済み"));
  if (status !== "active") {
    await store.updateStatus(id, status, status === "ended" ? { endedAt: NOW, artifactR2Key: "existing" } : {});
  }
  const snapshot = async () => ({
    session: await store.getSession(id),
    participants: await store.listParticipants(id),
    room: await room.exportYjsUpdate(id),
    artifact: await store.getArtifact("existing"),
  });
  const before = await snapshot();
  expect(before.room.ok).toBe(true);
  const put = jest.spyOn(store, "putArtifact");
  const remove = jest.spyOn(store, "deleteArtifact");
  const destroy = jest.spyOn(room, "destroyIfUnchanged");
  async function expectUnchanged() {
    expect(await snapshot()).toEqual(before);
    expect(put).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(destroy).not.toHaveBeenCalled();
  }
  return { ...deps, id, snapshot, before, put, remove, destroy, expectUnchanged };
}

const outsider = { ...PARTICIPANT, userId: "outsider", email: "outsider@example.com" };

it.each(["leaveSession", "getSession"] as const)("未ログインの %s は保存先や参加者を参照せずに拒否する", async (method) => {
  const { service, store, id, expectUnchanged } = await rejectionFixture();
  const read = jest.spyOn(store, "getSession");
  const hasParticipant = jest.spyOn(store, "hasParticipant");
  const remove = jest.spyOn(store, "removeParticipant");

  await expect(service[method](null, id)).resolves.toEqual({ ok: false, reason: "unauthenticated" });
  expect(read).not.toHaveBeenCalled();
  expect(hasParticipant).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
  await expectUnchanged();
});

it("所有者の再発行はトークンの省略を許可し、空文字は照会前に拒否する", async () => {
  const { service, store } = setup();
  const id = await startSessionForEnd(service);
  const read = jest.spyOn(store, "getSession");

  await expect(service.reissueTicket(OWNER, id, "")).resolves.toEqual({ ok: false, reason: "not-found" });
  expect(read).not.toHaveBeenCalled();
  const issued = await service.reissueTicket(OWNER, id);
  if (!issued.ok) throw new Error("所有者のチケットを再発行できなかった");
  expect(verifyCollabTicket(issued.value.ticket, "ticket-secret"))
    .toMatchObject({ sessionId: id, userId: "owner", linkId: null });
});

it("未参加の第三者が退出しても参加者を変更しない", async () => {
  const { service, id, expectUnchanged } = await rejectionFixture();
  await expect(service.leaveSession(outsider, id)).resolves.toEqual({ ok: false, reason: "not-found" });
  await expectUnchanged();
});

it.each(["", "edit"])("空トークンまたはマップ削除済みの編集リンク %j で参加できない", async (token) => {
  const { service, shareStore, expectUnchanged } = await rejectionFixture();
  if (token) await shareStore.deleteMap("map");
  await expect(service.joinSession(outsider, { token })).resolves.toEqual({ ok: false, reason: "not-found" });
  await expectUnchanged();
});

it.each([
  ["", "participant", "invalid-request"],
  ["active", "", "invalid-request"],
  ["missing", "participant", "not-found"],
  ["creating", "participant", "not-found"],
  ["failed", "participant", "not-found"],
  ["ended", "participant", "not-found"],
] as const)("脱落通知を拒否する（対象 %j、利用者 %j）", async (target, userId, reason) => {
  const missing = target === "" || target === "missing";
  const { service, id, expectUnchanged } = await rejectionFixture(missing ? "active" : target);
  await expect(service.dropParticipant(missing ? target : id, userId)).resolves.toEqual({ ok: false, reason });
  await expectUnchanged();
});

it.each(["", "missing", "creating", "failed"] as const)("対象 %j への退避を拒否する", async (target) => {
  const missing = target === "" || target === "missing";
  const { service, id, expectUnchanged } = await rejectionFixture(missing ? "active" : target);
  await expect(service.ingestEvacuate(missing ? target : id, encodeArtifact("退避")))
    .resolves.toEqual({ ok: false, reason: target === "" ? "invalid-request" : "not-found" });
  await expectUnchanged();
});

it("TTL 退避の確定前に所有者の終了が切断待ちになったら、その成果物を残して disconnect-pending を返す", async () => {
  const { service, store, room, id, put, remove, destroy } = await rejectionFixture();
  const evacuated = encodeArtifact("退避時点");
  const latest = encodeArtifact("所有者の最後の編集");
  await room.seed(id, latest.slice());
  destroy.mockResolvedValueOnce({ ok: false, reason: "destroy-failed" });
  const confirm = jest.spyOn(store, "confirmDisconnect");
  const complete = store.completeSession;
  let ownerResult: Awaited<ReturnType<typeof service.endSession>> | undefined;
  jest.spyOn(store, "completeSession").mockImplementationOnce(async (...args) => {
    ownerResult = await service.endSession(OWNER, id);
    return complete(...args);
  });

  await expect(service.ingestEvacuate(id, evacuated.slice()))
    .resolves.toEqual({ ok: false, reason: "disconnect-pending" });
  expect(ownerResult).toEqual({ ok: false, reason: "destroy-failed" });
  expect(put).toHaveBeenCalledTimes(2);
  const [[ttlKey], [ownerKey]] = put.mock.calls;
  expect(ttlKey).not.toBe(ownerKey);
  expect(put.mock.calls).toEqual([[ttlKey, evacuated], [ownerKey, latest]]);
  expect(remove.mock.calls).toEqual([[ttlKey]]);
  expect(destroy.mock.calls).toEqual([[id, latest]]);
  expect(confirm).not.toHaveBeenCalled();
  await expect(store.getArtifact(ttlKey)).resolves.toBeNull();
  await expect(store.getArtifact(ownerKey)).resolves.toEqual(latest);
  await expect(store.getSession(id)).resolves.toMatchObject({
    status: "ended", artifactR2Key: ownerKey, disconnectPending: true,
  });
});

it("退避確定時に failed に変わったら再取得し、自分の一時成果物だけを削除する", async () => {
  const { service, store, id, put, remove, destroy, before, snapshot } = await rejectionFixture();
  const complete = store.completeSession;
  const read = jest.spyOn(store, "getSession");
  jest.spyOn(store, "completeSession").mockImplementationOnce(async (...args) => {
    await store.updateStatus(id, "failed", { artifactR2Key: "existing" });
    read.mockClear();
    return complete(...args);
  });

  const update = encodeArtifact("退避");
  await expect(service.ingestEvacuate(id, update)).resolves.toEqual({ ok: false, reason: "not-found" });
  expect(read).toHaveBeenCalledWith(id);
  expect(put).toHaveBeenCalledTimes(1);
  const [key, saved] = put.mock.calls[0];
  expect(saved).toEqual(update);
  expect(remove).toHaveBeenCalledTimes(1);
  expect(remove).toHaveBeenCalledWith(key);
  await expect(store.getArtifact(key)).resolves.toBeNull();
  expect(destroy).not.toHaveBeenCalled();
  expect(await snapshot()).toEqual({
    ...before, session: { ...before.session, status: "failed", artifactR2Key: "existing" },
  });
});

it.each([
  ["ASCII 128 文字", "a".repeat(COLLAB_LIMITS.localMapId)],
  ["絵文字 128 コードポイント", "😀".repeat(COLLAB_LIMITS.localMapId)],
])("localMapId が %s のときは開始できる", async (_, localMapId) => {
  const { service, store } = setup();
  const started = await service.startSession(OWNER, { localMapId, documentJson });
  if (!started.ok) throw new Error("セッションを開始できなかった");

  await expect(store.getSession(started.value.sessionId)).resolves.toMatchObject({
    localMapId,
    status: "active",
  });
});

it.each([
  ["ASCII 129 文字", "a".repeat(COLLAB_LIMITS.localMapId + 1)],
  ["絵文字 129 コードポイント", "😀".repeat(COLLAB_LIMITS.localMapId + 1)],
])("localMapId が %s のときは D1・R2 を参照せずに invalid-request を返す", async (_, localMapId) => {
  const { service, store, shareStore, room } = setup();
  const findOpen = jest.spyOn(store, "findOpenByOwnerAndLocalMapId");
  const checkQuota = jest.spyOn(store, "checkStartQuota");
  const findEnded = jest.spyOn(store, "findLatestEndedWithArtifact");
  const getArtifact = jest.spyOn(store, "getArtifact");
  const insert = jest.spyOn(store, "insertSession");
  const getMap = jest.spyOn(shareStore, "getMap");
  const seed = jest.spyOn(room, "seed");

  await expect(
    service.startSession(OWNER, { localMapId, sharedMapId: "map-1", seedFromArtifact: true }),
  ).resolves.toEqual({ ok: false, reason: "invalid-request" });

  expect(findOpen).not.toHaveBeenCalled();
  expect(checkQuota).not.toHaveBeenCalled();
  expect(findEnded).not.toHaveBeenCalled();
  expect(getArtifact).not.toHaveBeenCalled();
  expect(insert).not.toHaveBeenCalled();
  expect(getMap).not.toHaveBeenCalled();
  expect(seed).not.toHaveBeenCalled();
});

it("checkStartQuota が false のときは R2 読込や seed を行わずに quota-exceeded を返す", async () => {
  const { service, store, room } = setup();
  await insertEndedSessionWithArtifact(store, encodeArtifact("前回"));
  const checkQuota = jest.spyOn(store, "checkStartQuota").mockResolvedValueOnce(false);
  const findEnded = jest.spyOn(store, "findLatestEndedWithArtifact");
  const getArtifact = jest.spyOn(store, "getArtifact");
  const insert = jest.spyOn(store, "insertSession");
  const seed = jest.spyOn(room, "seed");

  await expect(
    service.startSession(OWNER, { localMapId: "local-1", seedFromArtifact: true }),
  ).resolves.toEqual({ ok: false, reason: COLLAB_QUOTA_EXCEEDED });

  expect(checkQuota).toHaveBeenCalledTimes(1);
  expect(findEnded).not.toHaveBeenCalled();
  expect(getArtifact).not.toHaveBeenCalled();
  expect(insert).not.toHaveBeenCalled();
  expect(seed).not.toHaveBeenCalled();
});

it.each<[string, { existing?: boolean }, StartInput, string]>([
  ["already-exists", { existing: true }, { localMapId: "local-1", documentJson }, "already-exists"],
  ["不正 sharedMapId（空文字）", {}, { localMapId: "local-1", sharedMapId: "", documentJson }, "invalid-request"],
  ["不在 sharedMapId", {}, { localMapId: "local-1", sharedMapId: "unknown", documentJson }, "not-found"],
  ["他者 sharedMapId", {}, { localMapId: "local-1", sharedMapId: "foreign", documentJson }, "not-found"],
  ["localMapId 不一致 sharedMapId", {}, { localMapId: "other-local", sharedMapId: "own-share", documentJson }, "invalid-request"],
])("満枠時も %s は checkStartQuota より先に返す", async (_, { existing }, input, reason) => {
  const { service, store, shareStore } = setup();
  for (const [id, ownerUserId] of [["foreign", "participant"], ["own-share", "owner"]] as const) {
    await shareStore.insertMap({
      id, ownerUserId, localMapId: "local-1", title: "共有マップ",
      createdAt: NOW, updatedAt: NOW, currentRevisionId: null,
    });
  }
  if (existing) {
    await store.insertSession({
      id: SESSION_ID, ownerUserId: "owner", localMapId: "local-1", sharedMapId: null,
      status: "active", createdAt: NOW, endedAt: null, artifactR2Key: null,
    });
  }
  const checkQuota = jest.spyOn(store, "checkStartQuota").mockResolvedValue(false);

  await expect(service.startSession(OWNER, input)).resolves.toEqual({ ok: false, reason });
  expect(checkQuota).not.toHaveBeenCalled();
});

it("nowIso は 1 回だけ呼ばれ、同じ createdAt・windowStartIso を各処理へ渡す", async () => {
  const { store, shareStore, room } = setup();
  const createdAt = "2026-12-28T12:00:00.000Z";
  const nowMsValue = Date.parse("2026-12-28T12:05:00.000Z");
  const expectedWindowStartIso = computeWindowStartIso(createdAt, nowMsValue);
  const nowIso = jest.fn(() => createdAt);
  const nowMs = jest.fn(() => nowMsValue);
  const checkQuota = jest.spyOn(store, "checkStartQuota");
  const insert = jest.spyOn(store, "insertSession");
  const addParticipant = jest.spyOn(store, "addParticipant");
  const service = createCollabService({
    store,
    shareStore: { getMap: shareStore.getMap, findLinkByTokenHash: shareStore.findLinkByTokenHash },
    room,
    tokenSecret: "token-secret",
    ticketSecret: "ticket-secret",
    wsOrigin: "wss://example.com/",
    nowIso,
    nowMs,
  });

  const started = await service.startSession(OWNER, { localMapId: "local-1", documentJson });
  expect(started.ok).toBe(true);
  expect(nowIso).toHaveBeenCalledTimes(1);
  expect(checkQuota).toHaveBeenCalledWith("owner", expectedWindowStartIso);
  expect(insert).toHaveBeenCalledWith(
    expect.objectContaining({ createdAt }),
    expectedWindowStartIso,
  );
  expect(addParticipant).toHaveBeenCalledWith(
    expect.objectContaining({ joinedAt: createdAt }),
  );
});

it("nowIso が非有限文字列を返す場合は nowMs 基準で windowStartIso を算出する", async () => {
  const { store, shareStore, room } = setup();
  const fallbackMs = Date.parse("2026-12-28T15:00:00.000Z");
  const expectedWindowStartIso = new Date(fallbackMs - COLLAB_LIMITS.sessionWindowMs).toISOString();
  const checkQuota = jest.spyOn(store, "checkStartQuota");
  const insert = jest.spyOn(store, "insertSession");
  const service = createCollabService({
    store,
    shareStore: { getMap: shareStore.getMap, findLinkByTokenHash: shareStore.findLinkByTokenHash },
    room,
    tokenSecret: "token-secret",
    ticketSecret: "ticket-secret",
    wsOrigin: "wss://example.com/",
    nowIso: () => "invalid",
    nowMs: () => fallbackMs,
  });

  const started = await service.startSession(OWNER, { localMapId: "local-1", documentJson });
  expect(started.ok).toBe(true);
  expect(checkQuota).toHaveBeenCalledWith("owner", expectedWindowStartIso);
  expect(insert).toHaveBeenCalledWith(
    expect.objectContaining({ createdAt: "invalid" }),
    expectedWindowStartIso,
  );
});

it.each([
  ["already-exists", "already-exists"],
  ["quota-exceeded", COLLAB_QUOTA_EXCEEDED],
  ["blocked", "storage-error"],
] as const)("insertSession が %j を返したときは %j を返し、room.seed を呼ばない", async (insertResult, expectedReason) => {
  const { service, store, room } = setup();
  jest.spyOn(store, "insertSession").mockResolvedValueOnce(insertResult);
  const seed = jest.spyOn(room, "seed");

  await expect(service.startSession(OWNER, { localMapId: "local-1", documentJson }))
    .resolves.toEqual({ ok: false, reason: expectedReason });
  expect(seed).not.toHaveBeenCalled();
});

it("未認証要求は unauthenticated を返し、checkStartQuota を呼ばない", async () => {
  const { service, store } = setup();
  const checkQuota = jest.spyOn(store, "checkStartQuota");

  await expect(service.startSession(null, { localMapId: "local-1", documentJson }))
    .resolves.toEqual({ ok: false, reason: "unauthenticated" });
  expect(checkQuota).not.toHaveBeenCalled();
});
