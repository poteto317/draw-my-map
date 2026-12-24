import { resolveCallbackUrl } from "./callbackUrl.js";
import { handshakeTicket, PROTOCOL } from "./handshake.js";
import { createAwarenessOwnership } from "./awarenessOwnership.js";
import {
  COLLAB_AWARENESS_UPDATE_LIMIT,
  COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE,
  COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE,
  COLLAB_CLOSE_TOO_LARGE,
  COLLAB_DOC_UPDATE_LIMIT,
  COLLAB_MAX_AWARENESS_MESSAGE_BYTES,
  COLLAB_MAX_AWARENESS_STATE_NESTED,
  COLLAB_MAX_DOC_BYTES,
  COLLAB_MAX_DOC_NESTED_VALUES,
  COLLAB_MAX_DOC_STRUCTS,
  COLLAB_MAX_MESSAGE_BYTES,
  COLLAB_MAX_SYNC_STEP1_BYTES,
  COLLAB_MAX_TICKET_MESSAGE_BYTES,
} from "./constants.js";
import { createDocumentBudget } from "./documentBudget.js";
import { createDocumentPersistence, type DocumentPersistence } from "./documentPersistence.js";
import { readEndUpdate } from "./endUpdateBody.js";
import { readInboundMessage } from "./inboundMessage.js";
import {
  postParticipantDrop,
  resolveParticipantDropTarget,
} from "./participantDrop.js";
import { createSlidingWindowLimiter } from "./rateLimit.js";
import { RoomConnectionCore } from "./roomCore.js";
import { isUsableSecret, secretUnusableReason } from "./secret.js";
import { verifyCollabTicket } from "./ticket.js";
import { judgeUpdateAdmission, type UpdateAdmissionVerdict } from "./updateAdmission.js";
import { armWsAuthTimeout } from "./wsAuthTimeout.js";
import {
  applySeedUpdate,
  type AwarenessEntry,
  awarenessProtocol,
  classifyMessage,
  createAwareness,
  createRoomDoc,
  encodeAwarenessEntries,
  encodeAwarenessUpdate,
  encodeStateAsUpdate,
  encodeSyncStep1,
  encodeSyncUpdate,
  handleAwarenessMessage,
  handleSyncMessage,
  hasPendingUpdate,
  readAwarenessEntries,
  readSyncUpdatePayload,
  Y,
} from "./yjsProtocol.js";
import { countDocStructs, measureDocumentSize } from "./yjsDocumentGrowth.js";

export type CollabEnv = {
  COLLAB_ROOM: DurableObjectNamespace;
  COLLAB_ALLOWED_ORIGINS?: string;
  TICKET_SECRET?: string;
  SERVICE_SECRET?: string;
  /** 任意。TTL 退避時に POST（body: yjs update, header Authorization） */
  ARTIFACT_EVACUATE_URL?: string;
  /** 任意。grace 脱落時に参加者削除 POST（x-collab-session-id / x-collab-user-id） */
  PARTICIPANT_DROP_URL?: string;
};

/** sync メッセージの入場判定の結果 */
type SyncMessageVerdict = UpdateAdmissionVerdict | "invalid-message";

/** awareness メッセージの判定の結果 */
type AwarenessMessageVerdict =
  | { kind: "apply"; message: Uint8Array; claim: number | null; rejectedState: boolean }
  | { kind: "drop"; logReason: "awareness-too-large" | "invalid-message" | "awareness-client-limit" | null };

type SessionSocket = {
  linkId: string | null;
  userId: string;
  socket: WebSocket;
  authed: boolean;
  /** 拒否して閉じた接続。以後のメッセージは処理しない */
  rejected: boolean;
  /** close・error を受けた接続。onSocketClose は 1 回だけ処理し、以後のメッセージは処理しない。検証中のチケットが後から成功しても登録しない */
  closed: boolean;
  expectedTicket?: string;
  clearAuthTimeout?: () => void;
};

const TICKET_PREFIX = "ticket:";

function logSafe(message: string): void {
  console.log(message);
}

/**
 * 使えない秘密の理由をログに出す（`service-secret-missing` / `service-secret-too-short` など）。値と長さは出さない。
 * 呼び出し側は `!isUsableSecret(...)` の分岐の中でだけ呼ぶので、`?? "missing"` は型を満たすためだけのフォールバック（実際には通らない）。
 */
function secretFailureKey(name: "service" | "ticket", secret: unknown): string {
  return `${name}-secret-${secretUnusableReason(secret) ?? "missing"}`;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i)! ^ b.charCodeAt(i)!;
  return diff === 0;
}

export function requireServiceAuth(request: Request, secret: string | undefined): boolean {
  if (!isUsableSecret(secret)) {
    logSafe(secretFailureKey("service", secret));
    return false;
  }
  const header = request.headers.get("Authorization") ?? "";
  return timingSafeEqualStr(header, `Bearer ${secret}`);
}

/**
 * セッション単位の Durable Object。
 * 所有者不在でも他参加者の接続が残ればルームは存続する。
 */
export class CollabRoom implements DurableObject {
  private readonly doc: Y.Doc;
  private readonly awareness: awarenessProtocol.Awareness;
  private readonly connections: RoomConnectionCore;
  private readonly sockets = new Map<WebSocket, SessionSocket>();
  private readonly docLimiter = createSlidingWindowLimiter(COLLAB_DOC_UPDATE_LIMIT);
  private readonly awarenessLimiter = createSlidingWindowLimiter(
    COLLAB_AWARENESS_UPDATE_LIMIT,
  );
  /** awareness の clientID の持ち主（接続ごとに状態付きで名乗れる clientID は 1 つ） */
  private readonly awarenessOwnership = createAwarenessOwnership<SessionSocket>();
  /** 文書の大きさの上限の判定（クロージャで this.doc を遅れて読む） */
  private readonly documentBudget = createDocumentBudget({
    countStructs: () => countDocStructs(this.doc),
    measureDocument: () => measureDocumentSize(this.doc),
    limits: {
      maxStructs: COLLAB_MAX_DOC_STRUCTS,
      maxBytes: COLLAB_MAX_DOC_BYTES,
      maxNested: COLLAB_MAX_DOC_NESTED_VALUES,
    },
  });
  private readonly revoked = new Set<string>();
  // 復元完了後、旧形式のダイジェストしかない場合だけその値を返す。
  private readonly previousSnapshot: Promise<Uint8Array | undefined>;
  private revision = 0;
  private readonly persistence: DocumentPersistence;
  private evacuated = false;
  private sessionId: string | null = null;

  constructor(
    private readonly state: DurableObjectState,
    private readonly env: CollabEnv,
  ) {
    this.doc = createRoomDoc();
    this.awareness = createAwareness(this.doc);
    this.connections = new RoomConnectionCore(() => Date.now());

    this.persistence = createDocumentPersistence({
      storage: state.storage,
      encodeDocument: () => encodeStateAsUpdate(this.doc),
      onWriteFailed: () => logSafe("room-write-failed"),
    });
    this.previousSnapshot = this.restoreDocument();

    this.doc.on("update", (update: Uint8Array, origin: unknown) => {
      this.revision++;
      if (origin === "seed") return;
      this.persistence.saveUpdate(this.requireSessionId(), update);
      this.broadcastRaw(encodeSyncUpdate(update), origin instanceof WebSocket ? origin : null);
    });

    this.awareness.on(
      "update",
      (
        {
          added,
          updated,
          removed,
        }: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown,
      ) => {
        const changed = added.concat(updated, removed);
        const msg = encodeAwarenessUpdate(this.awareness, changed);
        this.broadcastRaw(msg, origin instanceof WebSocket ? origin : null);
      },
    );
  }

  private async restoreDocument() {
    const storage = this.state.storage;
    if (await storage.get("ended")) {
      this.connections.markDestroyed();
      return;
    }
    const saved = await this.persistence.restore();
    if (!saved) return storage.get<Uint8Array>("snapshot");
    this.sessionId = saved.sessionId;
    for (const update of saved.updates) applySeedUpdate(this.doc, update);
    const since = await storage.get<number | null>("emptySince") ?? Date.now();
    this.connections.restoreEmptySince(since);
    await this.scheduleNextAlarm();
    return undefined;
  }

  private requireSessionId(): string {
    if (!this.sessionId) throw new Error("missing-room-id");
    return this.sessionId;
  }

  /** 文書全体を保存し、確定するまで待つ */
  private async persistDocument(): Promise<void> {
    this.persistence.saveSnapshot(this.requireSessionId());
    await this.persistence.flush();
  }

  async fetch(request: Request): Promise<Response> {
    const previous = await this.previousSnapshot;
    const url = new URL(request.url);
    const parts = url.pathname.split("/").filter(Boolean);

    if (parts[0] === "rooms" && parts[1]) {
      this.sessionId = parts[1];
      if (!requireServiceAuth(request, this.env.SERVICE_SECRET)) {
        return new Response("Unauthorized", { status: 401 });
      }
      const action = parts[2];
      if (parts.length === 3 && request.method === "POST") {
        if (action === "revoke-link") return this.revokeLink(request);
        if (action === "destroy-if-unchanged") return this.destroyIfUnchanged(request);
      }
      if (previous && !this.connections.isDestroyed() &&
          (action === "seed" || action === "export" || action === "connections")) {
        return new Response(null, { status: 503 });
      }
      if (action === "seed" && request.method === "POST") {
        return this.handleSeed(request);
      }
      if (action === "export") {
        if (request.method === "GET") return this.handleExport();
        if (request.method === "POST") return this.handleUpdatedExport(request);
      }
      if (action === "connections" && request.method === "GET") {
        // API 上限判定用: 接続中 + reconnect grace 枠
        const count = this.connections.occupiedSlots();
        void this.flushGraceDrops();
        return Response.json({ count });
      }
      if (action === "destroy" && request.method === "POST") {
        // end 成功後: 成果物は既に R2。退避せず kick + markDestroyed
        await this.destroyRoom("room-ended");
        return new Response(null, { status: 204 });
      }
      return new Response("Not Found", { status: 404 });
    }

    if (
      parts[0] === "collab" &&
      parts[1] &&
      request.headers.get("Upgrade") === "websocket"
    ) {
      this.sessionId = parts[1];
      if (previous && !this.connections.isDestroyed()) return new Response(null, { status: 503 });
      return this.handleWebsocket(parts[1], request);
    }

    return new Response("Not Found", { status: 404 });
  }

  async alarm(): Promise<void> {
    if (this.connections.isDestroyed() || await this.previousSnapshot || await this.state.storage.get("ended")) return;
    await this.flushGraceDrops();
    if (this.connections.shouldEvacuate()) {
      await this.evacuateAndDestroy();
      return;
    }
    await this.scheduleNextAlarm();
  }

  private async revokeLink(request: Request): Promise<Response> {
    const body = await readEndUpdate(request, 512);
    if (body.status !== 200) return new Response(null, { status: body.status });
    const id = new TextDecoder().decode(body.update);
    if (!/^[A-Za-z0-9_-]+$/.test(id)) return new Response(null, { status: 400 });
    this.revoked.add(id);
    for (const session of this.sockets.values()) {
      if (session.linkId !== id) continue;
      this.closeRejected(session, 4403, "link-revoked", null);
      this.onSocketClose(session);
    }
    await this.state.storage.put(`revoked:${id}`, true);
    return new Response(null, { status: 204 });
  }

  private async destroyIfUnchanged(request: Request): Promise<Response> {
    const body = await readEndUpdate(request, COLLAB_MAX_MESSAGE_BYTES);
    if (body.status !== 200) return new Response(null, { status: body.status });
    const saved = body.update;
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", saved));
    const ended = await this.state.storage.get<Uint8Array>("ended");
    if (ended) {
      return new Response(null, { status: digest.every((b, i) => b === ended[i]) ? 204 : 412 });
    }
    const previous = await this.previousSnapshot;
    if (previous) {
      if (!digest.every((b, i) => b === previous[i])) return new Response(null, { status: 412 });
      await this.destroyRoom("room-ended", 4410, digest);
      return new Response(null, { status: 204 });
    }
    // 比較と送受信の停止は同じターンで実行する。
    const current = encodeStateAsUpdate(this.doc);
    if (current.length !== saved.length || current.some((b, i) => b !== saved[i])) {
      return new Response(null, { status: this.connections.isDestroyed() ? 412 : 409 });
    }
    await this.destroyRoom("room-ended", 4410, digest);
    return new Response(null, { status: 204 });
  }

  private async handleSeed(request: Request): Promise<Response> {
    if (this.connections.isDestroyed()) {
      return new Response("Gone", { status: 410 });
    }
    const result = await readEndUpdate(request, COLLAB_MAX_DOC_BYTES);
    if (this.connections.isDestroyed()) return new Response(null, { status: 410 });
    if (result.status !== 200) return new Response(null, { status: result.status });
    const body = result.update;
    // 壊れた seed・使わない内容の種類の例外は捕まえない（今までどおり applySeedUpdate と同じ扱い）
    if (judgeUpdateAdmission(this.doc, this.documentBudget, body) !== "admit") {
      logSafe("seed-too-large");
      return new Response("Payload Too Large", { status: 413 });
    }
    applySeedUpdate(this.doc, body);
    await this.persistDocument();
    if (!this.connections.activeCount()) {
      const since = Date.now();
      this.connections.restoreEmptySince(since);
      await this.state.storage.put("emptySince", since);
      await this.scheduleNextAlarm();
    }
    this.evacuated = false;
    logSafe("seed-ok");
    return new Response(null, { status: 204 });
  }

  /** 終了用 update を適用してから同じターンで書き出す。 */
  private async handleUpdatedExport(request: Request): Promise<Response> {
    if (this.connections.isDestroyed()) return new Response(null, { status: 404 });
    const body = await readEndUpdate(request, COLLAB_MAX_MESSAGE_BYTES);
    if (body.status !== 200) return new Response(null, { status: body.status });
    // 本文の読み取り中に破棄されたルームには適用しない。
    if (this.connections.isDestroyed()) return new Response(null, { status: 404 });
    try {
      if (judgeUpdateAdmission(this.doc, this.documentBudget, body.update) !== "admit") {
        return new Response(null, { status: 413 });
      }
      Y.applyUpdate(this.doc, body.update);
    } catch {
      return new Response(null, { status: 400 });
    }
    return this.handleExport();
  }

  private async isPersisted(): Promise<boolean> {
    const revision = this.revision;
    await this.persistence.flush();
    return this.revision === revision && !this.connections.isDestroyed();
  }

  private async handleExport(): Promise<Response> {
    if (this.connections.isDestroyed()) {
      return new Response(null, { status: 404 });
    }
    const update = encodeStateAsUpdate(this.doc);
    if (update.byteLength === 0) {
      return new Response(null, { status: 404 });
    }
    if (!await this.isPersisted()) return new Response(null, { status: 503 });
    return new Response(update, {
      status: 200,
      headers: { "content-type": "application/octet-stream" },
    });
  }

  private consumeTicket(jti: string, exp: number): Promise<boolean> {
    return this.state.storage.transaction(async txn => {
      const now = Math.floor(Date.now() / 1000);
      const used = await txn.list<number>({ prefix: "used:" });
      const expired = [...used].filter(([, exp]) => exp <= now).map(([key]) => key);
      for (let i = 0; i < expired.length; i += 128) {
        await txn.delete(expired.slice(i, i + 128));
      }
      const key = `used:${jti}`;
      if (exp <= now || used.has(key)) return false;
      await txn.put(key, exp);
      return true;
    });
  }

  private async handleWebsocket(sessionId: string, request: Request): Promise<Response> {
    if (this.connections.isDestroyed()) {
      return new Response("Gone", { status: 410 });
    }

    const expectedTicket = handshakeTicket(request);
    if (!expectedTicket) return new Response(null, { status: 401 });
    const claims = await verifyCollabTicket(expectedTicket, this.env.TICKET_SECRET);
    if (!claims || claims.sessionId !== sessionId) return new Response(null, { status: 401 });
    try {
      const consumed = await this.consumeTicket(claims.jti, claims.exp);
      if (!consumed || claims.exp <= Math.floor(Date.now() / 1000)) {
        return new Response(null, { status: 401 });
      }
    } catch {
      return new Response(null, { status: 503 });
    }
    if (this.connections.isDestroyed()) return new Response("Gone", { status: 410 });
    let pending = 0;
    for (const socket of this.sockets.values()) {
      if (!socket.authed && ++pending >= 8) return new Response(null, { status: 429 });
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();

    const session: SessionSocket = {
      linkId: null,
      userId: "",
      expectedTicket,
      socket: server,
      authed: false,
      rejected: false,
      closed: false,
    };
    this.sockets.set(server, session);
    // 期限切れも認証前の拒否として扱い、検証中のチケットが後から成功しても登録しない
    session.clearAuthTimeout = armWsAuthTimeout(
      { close: () => this.rejectUnauthenticated(session, null) },
      () => session.authed,
    );

    server.addEventListener("message", (event) => {
      void this.onSocketMessage(sessionId, session, event.data);
    });
    server.addEventListener("close", () => {
      this.onSocketClose(session);
    });
    server.addEventListener("error", () => {
      this.onSocketClose(session);
    });

    return new Response(null, { status: 101, webSocket: client, headers: { "Sec-WebSocket-Protocol": PROTOCOL } });
  }

  private async onSocketMessage(
    sessionId: string,
    session: SessionSocket,
    raw: unknown,
  ): Promise<void> {
    // 閉じた接続のメッセージは処理しない（閉じた接続を awareness の持ち主にしない）
    if (session.rejected || session.closed) return;
    const inbound = readInboundMessage(
      raw,
      session.authed ? COLLAB_MAX_MESSAGE_BYTES : COLLAB_MAX_TICKET_MESSAGE_BYTES,
    );
    if (inbound.kind === "ignored") return;
    if (inbound.kind === "too-large") {
      this.rejectOversizedMessage(session);
      return;
    }
    const { data } = inbound;

    if (!session.authed) {
      const text = new TextDecoder().decode(data);
      if (!text.startsWith(TICKET_PREFIX)) {
        this.rejectUnauthenticated(session, null);
        return;
      }
      const ticket = text.slice(TICKET_PREFIX.length);
      if (!isUsableSecret(this.env.TICKET_SECRET)) {
        this.rejectUnauthenticated(session, secretFailureKey("ticket", this.env.TICKET_SECRET));
        return;
      }
      if (ticket !== session.expectedTicket) {
        this.rejectUnauthenticated(session, "invalid-ticket");
        return;
      }
      const claims = await verifyCollabTicket(ticket, this.env.TICKET_SECRET);
      // 検証の await の間に、拒否・切断された、または同じ接続の別のチケットで認証済みになったら、登録しない
      if (session.rejected || session.authed || session.closed) return;
      if (!claims || claims.sessionId !== sessionId) {
        this.rejectUnauthenticated(session, "invalid-ticket");
        return;
      }
      if (claims.linkId !== null) {
        const revoked = await this.state.storage.get(`revoked:${claims.linkId}`);
        if (session.rejected || session.authed || session.closed) return;
        if (revoked || this.revoked.has(claims.linkId)) {
          this.closeRejected(session, 4403, "link-revoked", null);
          return;
        }
      }
      const wasEmpty = this.connections.activeCount() === 0;
      const connected = this.connections.connect(claims.userId);
      if (!connected.ok) {
        if (connected.reason === "too-many-connections") {
          this.closeRejected(session, 4429, "too-many-connections", "too-many-connections");
          return;
        }
        this.closeRejected(session, 4410, "room-gone", null);
        return;
      }
      if (wasEmpty) {
        void this.state.storage.put("emptySince", null);
      }
      session.linkId = claims.linkId;
      session.userId = claims.userId;
      session.expectedTicket = undefined;
      session.authed = true;
      session.clearAuthTimeout?.();
      session.clearAuthTimeout = undefined;
      await this.flushGraceDrops();
      if (session.rejected || session.closed) return;
      void this.scheduleNextAlarm();
      try {
        session.socket.send(encodeSyncStep1(this.doc));
      } catch {
        logSafe("ws-sync-send-failed");
      }
      return;
    }

    const kind = classifyMessage(data);
    const now = Date.now();
    if (kind === "sync") {
      if (!this.docLimiter.allow(`${session.userId}:doc`, now)) return;
      const verdict = this.judgeSyncMessage(data);
      if (verdict === "invalid-message") {
        logSafe("ws-message-rejected reason=invalid-message");
        return;
      }
      if (verdict === "message-too-large") {
        this.rejectOversizedMessage(session);
        return;
      }
      if (verdict === "document-too-large") {
        this.rejectSocket(
          session,
          COLLAB_CLOSE_TOO_LARGE,
          COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE,
          "document-too-large",
        );
        return;
      }
      // 依存待ちが解けると他の人の内容も同じ update で配信されるので、そのときは送信元にも送る
      const origin = hasPendingUpdate(this.doc) ? null : session.socket;
      const reply = handleSyncMessage(this.doc, data, origin);
      if (reply) {
        try {
          session.socket.send(reply);
        } catch {
          /* ignore */
        }
      }
      return;
    }
    if (kind === "awareness") {
      if (!this.awarenessLimiter.allow(`${session.userId}:aw`, now)) return;
      const verdict = this.judgeAwarenessMessage(session, data);
      if (verdict.kind === "drop") {
        if (verdict.logReason) logSafe(`ws-message-rejected reason=${verdict.logReason}`);
        return;
      }
      if (verdict.rejectedState) logSafe("ws-message-rejected reason=awareness-client-limit");
      handleAwarenessMessage(this.awareness, verdict.message, session.socket);
      if (verdict.claim !== null) this.awarenessOwnership.commit(session, verdict.claim);
    }
  }

  /**
   * awareness メッセージを適用してよいかを判定する（ログ・適用・commit は呼び出し側）。
   * 256 KiB を超える・状態の入れ子が上限を超えるなら awareness-too-large、読めなければ invalid-message で捨てる。
   * clientID の規則（awarenessOwnership）で通す項目を選び、一部を落としたら通す項目だけで作り直す。
   */
  private judgeAwarenessMessage(session: SessionSocket, data: Uint8Array): AwarenessMessageVerdict {
    if (data.byteLength > COLLAB_MAX_AWARENESS_MESSAGE_BYTES) {
      return { kind: "drop", logReason: "awareness-too-large" };
    }
    let entries: AwarenessEntry[];
    try {
      entries = readAwarenessEntries(data);
    } catch {
      return { kind: "drop", logReason: "invalid-message" };
    }
    if (entries.some((entry) => entry.hasState && entry.nested > COLLAB_MAX_AWARENESS_STATE_NESTED)) {
      return { kind: "drop", logReason: "awareness-too-large" };
    }
    const { admitted, claim, rejectedState } = this.awarenessOwnership.judge(session, entries, {
      roomClientId: this.awareness.clientID,
    });
    if (admitted.length === 0) {
      return { kind: "drop", logReason: rejectedState ? "awareness-client-limit" : null };
    }
    const message = admitted.length === entries.length ? data : encodeAwarenessEntries(admitted);
    return { kind: "apply", message, claim, rejectedState };
  }

  /**
   * sync メッセージを適用してよいかを判定する（ログ・close はしない。呼び出し側が判定に応じて行う）。
   * step1 は 64 KiB（COLLAB_MAX_SYNC_STEP1_BYTES）までなら通す（state vector は読まない）。超えれば message-too-large。
   * step2・update は judgeUpdateAdmission で判定する（message-too-large・document-too-large は 4413 で閉じる）。
   * 使わない内容の種類・途中で切れた update は invalid-message（接続は閉じない）。
   */
  private judgeSyncMessage(data: Uint8Array): SyncMessageVerdict {
    try {
      const update = readSyncUpdatePayload(data);
      if (update === null) return data.byteLength > COLLAB_MAX_SYNC_STEP1_BYTES ? "message-too-large" : "admit";
      return judgeUpdateAdmission(this.doc, this.documentBudget, update);
    } catch {
      return "invalid-message";
    }
  }

  /** 1 通が大きすぎる接続を閉じる。認証前は既存の認証失敗と同じ 4401、認証後は 4413 */
  private rejectOversizedMessage(session: SessionSocket): void {
    if (session.authed) {
      this.rejectSocket(
        session,
        COLLAB_CLOSE_TOO_LARGE,
        COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE,
        "message-too-large",
      );
      return;
    }
    this.rejectUnauthenticated(session, "message-too-large");
  }

  /**
   * 認証前の接続を 4401 で拒否して閉じる。以後その接続のメッセージは処理せず、
   * 検証中のチケットが後から成功しても登録しない。logReason が null ならログを出さない。
   */
  private rejectUnauthenticated(session: SessionSocket, logReason: string | null): void {
    this.closeRejected(session, 4401, "unauthorized", logReason);
  }

  /** 拒否した接続を閉じる。以後その接続のメッセージは処理しない。logReason が null ならログを出さない */
  private closeRejected(
    session: SessionSocket,
    code: number,
    reason: string,
    logReason: string | null,
  ): void {
    session.rejected = true;
    this.onSocketClose(session);
    if (logReason !== null) logSafe(`ws-auth-failed reason=${logReason}`);
    try {
      session.socket.close(code, reason);
    } catch {
      /* ignore */
    }
  }

  /** 接続を拒否して閉じる。以後その接続のメッセージは処理しない */
  private rejectSocket(
    session: SessionSocket,
    code: number,
    reason: string,
    logReason: string,
  ): void {
    session.rejected = true;
    logSafe(`ws-message-rejected reason=${logReason}`);
    try {
      session.socket.close(code, reason);
    } catch {
      /* ignore */
    }
  }

  private onSocketClose(session: SessionSocket): void {
    // close と error の両方が届いても 1 回だけ処理する（disconnect の参照カウントを余分に減らさない）
    if (session.closed) return;
    session.closed = true;
    session.clearAuthTimeout?.();
    session.clearAuthTimeout = undefined;
    this.sockets.delete(session.socket);
    const released = this.awarenessOwnership.release(session);
    if (released !== null) {
      // Worker から見て他人の clientID なので clock は進まない（再接続の clock＋1 の名乗りは適用される）
      awarenessProtocol.removeAwarenessStates(this.awareness, [released], null);
    }
    if (session.authed && session.userId) {
      // 参照カウント: 同一 userId の別 WS が残っていれば空室 TTL に入らない
      if (this.connections.disconnect(session.userId) && !this.connections.activeCount()) {
        void this.state.storage.put("emptySince", Date.now());
      }
    }
    void this.scheduleNextAlarm();
  }

  /** grace 脱落と空室 TTL の早い方へ 1 本の alarm を張る（DO は同時に 1 alarm） */
  private async scheduleNextAlarm(): Promise<void> {
    const deadline = this.connections.nextDeadlineMs();
    if (deadline === null) {
      try {
        await this.state.storage.deleteAlarm();
      } catch {
        /* ignore */
      }
      return;
    }
    try {
      await this.state.storage.setAlarm(deadline);
    } catch {
      logSafe("alarm-schedule-failed");
    }
  }

  private async flushGraceDrops(): Promise<void> {
    const drops = this.connections.takeGraceDrops();
    for (const userId of drops) {
      await this.notifyParticipantDrop(userId);
    }
  }

  private async notifyParticipantDrop(userId: string): Promise<void> {
    const target = resolveParticipantDropTarget({
      url: this.env.PARTICIPANT_DROP_URL,
      sessionId: this.sessionId,
    });
    if (!target.ok) {
      // 設定欠落でも無言スキップしない（枠解放だけして D1 が残る経路を検知できるようにする）
      logSafe(target.reason);
      return;
    }
    const serviceSecret = this.env.SERVICE_SECRET;
    if (!isUsableSecret(serviceSecret)) {
      logSafe(secretFailureKey("service", serviceSecret));
      return;
    }
    const ok = await postParticipantDrop({
      url: target.url,
      serviceSecret,
      sessionId: target.sessionId,
      userId,
    });
    logSafe(ok ? "participant-drop-ok" : "participant-drop-failed");
  }

  private async evacuateAndDestroy(): Promise<void> {
    if (!this.evacuated) {
      const update = encodeStateAsUpdate(this.doc);
      // 空文書は正本にしない（失敗≠空 MapDocument 成功）
      const target = update.byteLength > 0 ? this.resolveEvacuateTarget() : null;
      if (target) {
        try {
          if (!await this.isPersisted()) {
            await this.scheduleNextAlarm();
            return;
          }
          const response = await fetch(target.url, {
            redirect: "error",
            method: "POST",
            headers: {
              Authorization: `Bearer ${target.serviceSecret}`,
              "content-type": "application/octet-stream",
              "x-collab-session-id": this.sessionId ?? "",
            },
            body: update,
          });
          if (response.ok) {
            this.evacuated = true;
            logSafe("evacuate-ok");
          } else {
            logSafe("evacuate-failed");
          }
        } catch {
          logSafe("evacuate-failed");
        }
      } else if (update.byteLength > 0) {
        try {
          if (update.length <= 64 * 1024) {
            await this.state.storage.put("evacuatedUpdate", update);
          } else {
            await this.persistDocument();
            await this.state.storage.put("evacuatedUpdate", { source: "document" });
          }
          this.evacuated = true;
          logSafe("evacuate-stored");
        } catch {
          logSafe("evacuate-store-failed");
        }
      }
      // 共有解除の照合待ちとその応答消失を区別できないため、未確認なら保持する。
      if (this.connections.isDestroyed()) return;
      if (!this.evacuated && update.byteLength > 0) {
        await this.state.storage.setAlarm(Date.now() + 60_000);
        return;
      }
    }

    await this.destroyRoom("room-ttl");
  }

  /**
   * TTL 退避の送信先を決める。URL が無い、または秘密が使えないときは null（storage 保存へ回す）。
   * 秘密が使えないときは `service-secret-missing`（未設定・空）または `service-secret-too-short`（最小長未満）をログに出す（URL が無いときは出さない）。
   * 秘密なしでは送らない（fail-closed）。
   */
  private resolveEvacuateTarget(): { url: string; serviceSecret: string } | null {
    const url = resolveCallbackUrl(this.env.ARTIFACT_EVACUATE_URL);
    if (!url) return null;
    const serviceSecret = this.env.SERVICE_SECRET;
    if (!isUsableSecret(serviceSecret)) {
      logSafe(secretFailureKey("service", serviceSecret));
      return null;
    }
    return { url, serviceSecret };
  }

  /** 全 WS 切断 + ルーム破棄。再接続は 410。 */
  private async destroyRoom(closeReason: string, code = 1000, digest?: Uint8Array): Promise<void> {
    for (const [ws, session] of this.sockets) {
      if (session.authed) session.rejected = true;
      session.clearAuthTimeout?.();
      try {
        ws.close(code, closeReason);
      } catch {
        /* ignore */
      }
    }
    this.sockets.clear();
    this.connections.markDestroyed();
    await this.state.storage.put("ended", digest ?? new Uint8Array());
  }

  private broadcastRaw(data: Uint8Array, except: WebSocket | null): void {
    for (const [ws, session] of this.sockets) {
      if (!session.authed || session.rejected || (session.linkId && this.revoked.has(session.linkId))) continue;
      if (except && ws === except) continue;
      try {
        ws.send(data);
      } catch {
        /* ignore */
      }
    }
  }
}
