import {
  COLLAB_AWARENESS_UPDATE_LIMIT,
  COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE,
  COLLAB_CLOSE_TOO_LARGE,
  COLLAB_DOC_UPDATE_LIMIT,
  COLLAB_MAX_DOC_BYTES,
  COLLAB_MAX_DOC_STRUCTS,
} from "./constants.js";
import { createDocumentBudget, type DocumentGrowth } from "./documentBudget.js";
import {
  postParticipantDrop,
  resolveParticipantDropTarget,
} from "./participantDrop.js";
import { createSlidingWindowLimiter } from "./rateLimit.js";
import { RoomConnectionCore } from "./roomCore.js";
import { isUsableSecret } from "./secret.js";
import { verifyCollabTicket } from "./ticket.js";
import { armWsAuthTimeout } from "./wsAuthTimeout.js";
import {
  applySeedUpdate,
  classifyMessage,
  createAwareness,
  createRoomDoc,
  encodeAwarenessUpdate,
  encodeStateAsUpdate,
  encodeSyncStep1,
  encodeSyncUpdate,
  handleAwarenessMessage,
  handleSyncMessage,
  readSyncUpdatePayload,
  Y,
} from "./yjsProtocol.js";
import { countDocStructs, measureNovelUpdate } from "./yjsDocumentGrowth.js";

export type CollabEnv = {
  COLLAB_ROOM: DurableObjectNamespace;
  TICKET_SECRET?: string;
  SERVICE_SECRET?: string;
  /** 任意。TTL 退避時に POST（body: yjs update, header Authorization） */
  ARTIFACT_EVACUATE_URL?: string;
  /** 任意。grace 脱落時に参加者削除 POST（x-collab-session-id / x-collab-user-id） */
  PARTICIPANT_DROP_URL?: string;
};

/** sync メッセージの入場判定の結果 */
type SyncMessageVerdict = "admit" | "invalid-message" | "document-too-large";

type SessionSocket = {
  userId: string;
  socket: WebSocket;
  authed: boolean;
  /** 拒否して閉じた接続。以後のメッセージは処理しない */
  rejected: boolean;
  clearAuthTimeout?: () => void;
};

const TICKET_PREFIX = "ticket:";

function logSafe(message: string): void {
  console.log(message);
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i)! ^ b.charCodeAt(i)!;
  return diff === 0;
}

function requireServiceAuth(request: Request, secret: string | undefined): boolean {
  if (!isUsableSecret(secret)) {
    logSafe("service-secret-missing");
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
  private readonly awareness;
  private readonly connections: RoomConnectionCore;
  private readonly sockets = new Map<WebSocket, SessionSocket>();
  private readonly docLimiter = createSlidingWindowLimiter(COLLAB_DOC_UPDATE_LIMIT);
  private readonly awarenessLimiter = createSlidingWindowLimiter(
    COLLAB_AWARENESS_UPDATE_LIMIT,
  );
  /** 文書の大きさの上限の判定（クロージャで this.doc を遅れて読む） */
  private readonly documentBudget = createDocumentBudget({
    countStructs: () => countDocStructs(this.doc),
    encodedBytes: () => encodeStateAsUpdate(this.doc).byteLength,
    limits: { maxStructs: COLLAB_MAX_DOC_STRUCTS, maxBytes: COLLAB_MAX_DOC_BYTES },
  });
  private evacuated = false;
  private sessionId: string | null = null;

  constructor(
    private readonly state: DurableObjectState,
    private readonly env: CollabEnv,
  ) {
    this.doc = createRoomDoc();
    this.awareness = createAwareness(this.doc);
    this.connections = new RoomConnectionCore(() => Date.now());

    this.doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin === "seed") return;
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

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const parts = url.pathname.split("/").filter(Boolean);

    if (parts[0] === "rooms" && parts[1]) {
      this.sessionId = parts[1];
      if (!requireServiceAuth(request, this.env.SERVICE_SECRET)) {
        return new Response("Unauthorized", { status: 401 });
      }
      const action = parts[2];
      if (action === "seed" && request.method === "POST") {
        return this.handleSeed(request);
      }
      if (action === "export" && request.method === "GET") {
        return this.handleExport();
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
      return this.handleWebsocket(parts[1]);
    }

    return new Response("Not Found", { status: 404 });
  }

  async alarm(): Promise<void> {
    await this.flushGraceDrops();
    if (this.connections.shouldEvacuate()) {
      await this.evacuateAndDestroy();
      return;
    }
    await this.scheduleNextAlarm();
  }

  private async handleSeed(request: Request): Promise<Response> {
    if (this.connections.isDestroyed()) {
      return new Response("Gone", { status: 410 });
    }
    const body = new Uint8Array(await request.arrayBuffer());
    if (body.byteLength === 0) {
      return new Response("Empty", { status: 400 });
    }
    // 壊れた seed の例外は捕まえない（今までどおり applySeedUpdate と同じ扱い）
    if (!this.documentBudget.admit(measureNovelUpdate(this.doc, body))) {
      logSafe("seed-too-large");
      return new Response("Payload Too Large", { status: 413 });
    }
    applySeedUpdate(this.doc, body);
    this.evacuated = false;
    logSafe("seed-ok");
    return new Response(null, { status: 204 });
  }

  private handleExport(): Response {
    if (this.connections.isDestroyed()) {
      return new Response(null, { status: 404 });
    }
    const update = encodeStateAsUpdate(this.doc);
    if (update.byteLength === 0) {
      return new Response(null, { status: 404 });
    }
    return new Response(update, {
      status: 200,
      headers: { "content-type": "application/octet-stream" },
    });
  }

  private handleWebsocket(sessionId: string): Response {
    if (this.connections.isDestroyed()) {
      return new Response("Gone", { status: 410 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();

    const session: SessionSocket = {
      userId: "",
      socket: server,
      authed: false,
      rejected: false,
    };
    this.sockets.set(server, session);
    session.clearAuthTimeout = armWsAuthTimeout(server, () => session.authed);

    server.addEventListener("message", (event) => {
      void this.onSocketMessage(sessionId, session, event.data);
    });
    server.addEventListener("close", () => {
      this.onSocketClose(session);
    });
    server.addEventListener("error", () => {
      this.onSocketClose(session);
    });

    return new Response(null, { status: 101, webSocket: client });
  }

  private async onSocketMessage(
    sessionId: string,
    session: SessionSocket,
    raw: unknown,
  ): Promise<void> {
    if (session.rejected) return;
    const data =
      typeof raw === "string"
        ? new TextEncoder().encode(raw)
        : raw instanceof ArrayBuffer
          ? new Uint8Array(raw)
          : raw instanceof Uint8Array
            ? raw
            : null;
    if (!data) return;

    if (!session.authed) {
      const text = new TextDecoder().decode(data);
      if (!text.startsWith(TICKET_PREFIX)) {
        session.socket.close(4401, "unauthorized");
        return;
      }
      const ticket = text.slice(TICKET_PREFIX.length);
      if (!isUsableSecret(this.env.TICKET_SECRET)) {
        logSafe("ws-auth-failed reason=ticket-secret-missing");
        session.socket.close(4401, "unauthorized");
        return;
      }
      const claims = await verifyCollabTicket(ticket, this.env.TICKET_SECRET);
      if (!claims || claims.sessionId !== sessionId) {
        logSafe("ws-auth-failed reason=invalid-ticket");
        session.socket.close(4401, "unauthorized");
        return;
      }
      const connected = this.connections.connect(claims.userId);
      if (!connected.ok) {
        if (connected.reason === "too-many-connections") {
          logSafe("ws-auth-failed reason=too-many-connections");
          session.socket.close(4429, "too-many-connections");
          return;
        }
        session.socket.close(4410, "room-gone");
        return;
      }
      session.userId = claims.userId;
      session.authed = true;
      session.clearAuthTimeout?.();
      session.clearAuthTimeout = undefined;
      await this.flushGraceDrops();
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
      if (verdict === "document-too-large") {
        this.rejectSocket(
          session,
          COLLAB_CLOSE_TOO_LARGE,
          COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE,
          "document-too-large",
        );
        return;
      }
      const reply = handleSyncMessage(this.doc, data);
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
      handleAwarenessMessage(this.awareness, data);
    }
  }

  /**
   * sync メッセージを適用してよいかを判定する（ログ・close はしない。呼び出し側が判定に応じて行う）。
   * step1 は文書を増やさないので通す。読めなければ invalid-message（接続は閉じない。#100 で決める）。
   * 適用後の文書が上限を超えるなら document-too-large（4413 で閉じる）。
   * 通したときは documentBudget が通した量を次の見積もりに足す。
   */
  private judgeSyncMessage(data: Uint8Array): SyncMessageVerdict {
    let growth: DocumentGrowth;
    try {
      const update = readSyncUpdatePayload(data);
      if (update === null) return "admit";
      growth = measureNovelUpdate(this.doc, update);
    } catch {
      return "invalid-message";
    }
    return this.documentBudget.admit(growth) ? "admit" : "document-too-large";
  }

  /** 接続を拒否して閉じる。以後その接続のメッセージは処理しない（#100 もこれを使う） */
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
    session.clearAuthTimeout?.();
    session.clearAuthTimeout = undefined;
    this.sockets.delete(session.socket);
    if (session.authed && session.userId) {
      // 参照カウント: 同一 userId の別 WS が残っていれば空室 TTL に入らない
      this.connections.disconnect(session.userId);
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
      logSafe("service-secret-missing");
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
          const response = await fetch(target.url, {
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
          await this.state.storage.put("evacuatedUpdate", update);
          this.evacuated = true;
          logSafe("evacuate-stored");
        } catch {
          logSafe("evacuate-store-failed");
        }
      }
    }

    await this.destroyRoom("room-ttl");
  }

  /**
   * TTL 退避の送信先を決める。URL が無い、または秘密が使えないときは null（storage 保存へ回す）。
   * 秘密が使えないときは `service-secret-missing` をログに出す（URL が無いときは出さない）。
   * 秘密なしでは送らない（fail-closed）。
   */
  private resolveEvacuateTarget(): { url: string; serviceSecret: string } | null {
    const url = this.env.ARTIFACT_EVACUATE_URL;
    if (!url) return null;
    const serviceSecret = this.env.SERVICE_SECRET;
    if (!isUsableSecret(serviceSecret)) {
      logSafe("service-secret-missing");
      return null;
    }
    return { url, serviceSecret };
  }

  /** 全 WS 切断 + ルーム破棄。再接続は 410。 */
  private async destroyRoom(closeReason: string): Promise<void> {
    for (const ws of this.sockets.keys()) {
      try {
        ws.close(1000, closeReason);
      } catch {
        /* ignore */
      }
    }
    this.sockets.clear();
    this.connections.markDestroyed();
  }

  private broadcastRaw(data: Uint8Array, except: WebSocket | null): void {
    for (const [ws, session] of this.sockets) {
      if (!session.authed) continue;
      if (except && ws === except) continue;
      try {
        ws.send(data);
      } catch {
        /* ignore */
      }
    }
  }
}
