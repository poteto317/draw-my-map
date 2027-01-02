import { cleanUpOwner } from "@/server/collab/collabCleanup";
import { closeSession } from "@/server/collab/collabClosure";
import { isCollabJoinAtCapacity } from "@/domain/collab/collabJoinAdmission";
import { COLLAB_LIMITS, COLLAB_QUOTA_EXCEEDED } from "@/domain/collab/collabLimits";
import { computeWindowStartIso } from "@/domain/collab/collabSessionWindow";
import type { ShareResult } from "@/domain/share/shareResult";
import { requireOwner, type ShareSession } from "@/domain/share/shareSession";
import { tokenHash } from "@/domain/share/tokenHash";
import {
  COLLAB_MAX_CONNECTIONS,
  type CollabRoomClient,
} from "@/server/collab/collabRoomClient";
import { resolveSeedUpdate } from "@/server/collab/collabSeed";
import type { CollabShareReader, CollabStore } from "@/server/collab/collabStore";
import { issueCollabTicket } from "@/server/collab/collabTicket";
import type {
  CollabSessionEndValue,
  CollabSessionGetValue,
  CollabSessionJoinValue,
  CollabSessionStartValue,
} from "@/server/collab/collabTypes";
import { guardStorage } from "@/server/common/guardStorage";

export type CollabServiceDeps = {
  store: CollabStore;
  shareStore: CollabShareReader;
  room: CollabRoomClient;
  tokenSecret: string;
  ticketSecret: string;
  wsOrigin: string;
  nowIso?: () => string;
  nowMs?: () => number;
  createId?: () => string;
};

function defaultId(): string {
  return crypto.randomUUID();
}

function buildWsUrl(origin: string, sessionId: string): string {
  return `${origin.replace(/\/$/, "")}/collab/${sessionId}`;
}

function toStartValue(
  sessionId: string,
  ticket: string,
  wsOrigin: string,
): CollabSessionStartValue {
  return {
    sessionId,
    ticket,
    wsUrl: buildWsUrl(wsOrigin, sessionId),
  };
}

function toGetValue(row: {
  id: string;
  localMapId: string;
  sharedMapId: string | null;
  status: CollabSessionGetValue["status"];
  artifactR2Key: string | null;
  createdAt: string;
  endedAt: string | null;
}): CollabSessionGetValue {
  return {
    id: row.id,
    localMapId: row.localMapId,
    sharedMapId: row.sharedMapId,
    status: row.status,
    hasArtifact: row.artifactR2Key !== null,
    createdAt: row.createdAt,
    endedAt: row.endedAt,
  };
}

export function createCollabService(deps: CollabServiceDeps) {
  const nowIso = deps.nowIso ?? (() => new Date().toISOString());
  const nowMs = deps.nowMs ?? Date.now;
  const createId = deps.createId ?? defaultId;
  const { store, shareStore, room, tokenSecret, ticketSecret, wsOrigin } = deps;

  const admission = store.admission(shareStore);

  return {
    async startSession(
      session: ShareSession,
      input: {
        localMapId: string;
        sharedMapId?: string;
        documentJson?: string;
        /** 前回 ended の artifact を seed に使う。空なら失敗（上書きしない） */
        seedFromArtifact?: boolean;
      },
    ): Promise<ShareResult<CollabSessionStartValue>> {
      const owner = requireOwner(session);
      if (!owner.ok) return owner;

      if (
        typeof input.localMapId !== "string" ||
        input.localMapId.length === 0 ||
        [...input.localMapId].length > COLLAB_LIMITS.localMapId
      ) {
        return { ok: false, reason: "invalid-request" };
      }

      return guardStorage(async () => {
        // creating 中も二重 start を拒否（L-003 途中行の競合防止）
        const existing = await store.findOpenByOwnerAndLocalMapId(
          owner.value.userId,
          input.localMapId,
        );
        if (existing) {
          return { ok: false, reason: "already-exists" };
        }

        let sharedMapId: string | null = null;
        if (input.sharedMapId !== undefined) {
          if (typeof input.sharedMapId !== "string" || input.sharedMapId.length === 0) {
            return { ok: false, reason: "invalid-request" };
          }
          const map = await shareStore.getMap(input.sharedMapId);
          if (!map || map.ownerUserId !== owner.value.userId) {
            return { ok: false, reason: "not-found" };
          }
          if (map.localMapId !== input.localMapId) {
            return { ok: false, reason: "invalid-request" };
          }
          sharedMapId = map.id;
        }

        // 不要な R2 読込・Yjs 変換を避ける予備チェック（同時実行のすり抜けは insertSession で防ぐ）
        const createdAt = nowIso();
        const windowStartIso = computeWindowStartIso(createdAt, nowMs());
        if (!(await store.checkStartQuota(owner.value.userId, windowStartIso))) {
          return { ok: false, reason: COLLAB_QUOTA_EXCEEDED };
        }

        const document = await resolveSeedUpdate(store, {
          ownerUserId: owner.value.userId,
          localMapId: input.localMapId,
          documentJson: input.documentJson,
          seedFromArtifact: input.seedFromArtifact,
        });
        if (!document.ok) return document;
        const { update, omittedNodeCount } = document.value;

        // L-003: creating → DO seed → active。失敗時は failed（active にしない）
        const sessionId = createId();
        const inserted = await store.insertSession(
          {
            id: sessionId,
            ownerUserId: owner.value.userId,
            localMapId: input.localMapId,
            sharedMapId,
            status: "creating",
            artifactR2Key: null,
            createdAt,
            endedAt: null,
          },
          windowStartIso,
        );
        switch (inserted) {
          case "inserted":
            break;
          case "already-exists":
            return { ok: false, reason: "already-exists" };
          case "quota-exceeded":
            return { ok: false, reason: COLLAB_QUOTA_EXCEEDED };
          case "blocked":
            return { ok: false, reason: "storage-error" };
          default: {
            const unreachable: never = inserted;
            return unreachable;
          }
        }

        const seeded = await room.seed(sessionId, update);
        if (!seeded.ok) {
          await store.updateStatus(sessionId, "failed");
          return { ok: false, reason: "seed-failed" };
        }

        await store.updateStatus(sessionId, "active");
        await store.addParticipant({
          sessionId,
          userId: owner.value.userId,
          joinedAt: createdAt,
        });

        const ticket = issueCollabTicket(
          { sessionId, userId: owner.value.userId, linkId: null },
          ticketSecret,
          nowMs(),
        );
        const value = toStartValue(sessionId, ticket, wsOrigin);
        return { ok: true, value: omittedNodeCount ? { ...value, omittedNodeCount } : value };
      });
    },

    async joinSession(
      session: ShareSession,
      input: { token: string },
    ): Promise<ShareResult<CollabSessionJoinValue>> {
      const owner = requireOwner(session);
      if (!owner.ok) return owner;

      if (typeof input.token !== "string" || !input.token) return { ok: false, reason: "not-found" };

      return guardStorage(async () => {
        const hash = tokenHash(input.token, tokenSecret);
        const { userId } = owner.value;
        const target = await admission.lookup(hash, userId);
        if (!target) return { ok: false, reason: "not-found" };
        const { sessionId, linkId, participantCount } = target;
        if (!sessionId) return { ok: false, reason: "no-active-session" };

        let participantAdded = false;
        if (!target.participating) {
          const countResult = await room.getConnectionCount(sessionId);
          if (!countResult.ok) {
            // Worker 障害時は上限を迂回しない（fail-closed）
            return { ok: false, reason: "connection-limit" };
          }
          if (
            isCollabJoinAtCapacity({
              connectionCount: countResult.value,
              participantCount,
              maxConnections: COLLAB_MAX_CONNECTIONS,
            })
          ) {
            return { ok: false, reason: "connection-limit" };
          }
          participantAdded = await admission.register(
            hash, linkId, { sessionId, userId, joinedAt: nowIso() }, COLLAB_MAX_CONNECTIONS,
          );
        }

        // 既存参加者と同時参加の競合では、発行前に現在の資格を確認する。
        if (!participantAdded) {
          const current = await admission.lookup(hash, userId);
          if (current?.linkId !== linkId) return { ok: false, reason: "not-found" };
          if (current.sessionId !== sessionId) return { ok: false, reason: "no-active-session" };
          if (!current.participating) return { ok: false, reason: "connection-limit" };
        }

        const ticket = issueCollabTicket(
          { sessionId, userId, linkId },
          ticketSecret,
          nowMs(),
        );
        return {
          ok: true,
          value: {
            ...toStartValue(sessionId, ticket, wsOrigin),
            // この join が参加者行を挿入したときだけ true
            participantAdded,
          },
        };
      });
    },

    async endSession(
      session: ShareSession,
      sessionId: string,
      update?: Uint8Array,
    ): Promise<ShareResult<CollabSessionEndValue>> {
      const owner = requireOwner(session);
      if (!owner.ok) return owner;

      return guardStorage(async () => {
        const row = await store.getSession(sessionId);
        if (!row || row.ownerUserId !== owner.value.userId) {
          return { ok: false, reason: "not-found" };
        }
        return closeSession(deps, row, nowIso, { update });
      });
    },

    /**
     * 退出: D1 参加者行を削除して枠を解放。ルームは存続（他者継続）。
     * 所有者も参加者行があれば削除（reissue は owner 判定で可）。
     */
    async leaveSession(
      session: ShareSession,
      sessionId: string,
    ): Promise<ShareResult<void>> {
      const owner = requireOwner(session);
      if (!owner.ok) return owner;

      return guardStorage(async () => {
        const row = await store.getSession(sessionId);
        if (!row || row.status !== "active") {
          return { ok: false, reason: "not-found" };
        }
        const isOwner = row.ownerUserId === owner.value.userId;
        const isParticipant = await store.hasParticipant(sessionId, owner.value.userId);
        if (!isOwner && !isParticipant) {
          return { ok: false, reason: "not-found" };
        }

        await store.removeParticipant(sessionId, owner.value.userId);
        return { ok: true, value: undefined };
      });
    },

    /**
     * Worker grace 脱落通知（service secret）。クライアント leave に依存しない。
     * 冪等: 既に参加者でなくても成功。
     */
    async dropParticipant(
      sessionId: string,
      userId: string,
    ): Promise<ShareResult<void>> {
      if (typeof sessionId !== "string" || sessionId.length === 0) {
        return { ok: false, reason: "invalid-request" };
      }
      if (typeof userId !== "string" || userId.length === 0) {
        return { ok: false, reason: "invalid-request" };
      }

      return guardStorage(async () => {
        const row = await store.getSession(sessionId);
        if (!row || row.status !== "active") {
          return { ok: false, reason: "not-found" };
        }
        await store.removeParticipant(sessionId, userId);
        return { ok: true, value: undefined };
      });
    },

    /**
     * TTL 退避 ingest（Worker → Next、service secret）。
     * 空 body は拒否（空文書で上書きしない）。既に ended+artifact なら冪等成功。
     */
    async ingestEvacuate(
      sessionId: string,
      yjsUpdate: Uint8Array,
    ): Promise<ShareResult<void>> {
      if (typeof sessionId !== "string" || sessionId.length === 0) {
        return { ok: false, reason: "invalid-request" };
      }
      if (yjsUpdate.byteLength === 0) {
        return { ok: false, reason: "export-empty" };
      }

      return guardStorage(async () => {
        const row = await store.getSession(sessionId);
        if (!row) {
          return { ok: false, reason: "not-found" };
        }
        // 文書を削除済みなら、成果物の参照を消した後でも終了確認前へ戻さない
        if (row.roomPurged) return { ok: true, value: undefined };
        if (!row.disconnectPending && row.status === "ended" && row.artifactR2Key !== null) {
          return { ok: true, value: undefined };
        }
        if (row.status !== "active" && row.status !== "ended") {
          return { ok: false, reason: "not-found" };
        }

        // 退避応答だけでは Worker の停止を保証できない。通常終了と同じ比較付き切断を行う。
        const result = await closeSession(deps, row, nowIso, { evacuation: yjsUpdate });
        if (!result.ok) {
          if (row.disconnectPending) return { ok: false, reason: "disconnect-pending" };
          if (result.reason !== "not-found") return result;
          const current = await store.getSession(sessionId);
          if (current?.disconnectPending) return { ok: false, reason: "disconnect-pending" };
          if (current?.status !== "ended" || !current.artifactR2Key) return result;
        }
        return { ok: true, value: undefined };
      });
    },

    /** 開始・終了の応答後に呼ぶ後始末。例外を投げない */
    async cleanUp(session: ShareSession): Promise<void> {
      const owner = requireOwner(session);
      if (owner.ok) await cleanUpOwner(deps, owner.value.userId, nowMs());
    },

    async getSession(
      session: ShareSession,
      sessionId: string,
    ): Promise<ShareResult<CollabSessionGetValue>> {
      const owner = requireOwner(session);
      if (!owner.ok) return owner;

      return guardStorage(async () => {
        const row = await store.getSession(sessionId);
        if (!row) {
          return { ok: false, reason: "not-found" };
        }
        const isOwner = row.ownerUserId === owner.value.userId;
        const isParticipant = await store.hasParticipant(sessionId, owner.value.userId);
        if (!isOwner && !isParticipant) {
          return { ok: false, reason: "not-found" };
        }
        // creating / failed は所有者以外に見せない
        if (!isOwner && row.status !== "active" && row.status !== "ended") {
          return { ok: false, reason: "not-found" };
        }
        return { ok: true, value: toGetValue(row) };
      });
    },

    /**
     * reconnecting 用の短命 ticket 再発行（60 秒）。
     * 所有者または当該セッション参加者。active のみ。
     */
    async reissueTicket(
      session: ShareSession,
      sessionId: string,
      token?: string,
    ): Promise<ShareResult<CollabSessionStartValue>> {
      const owner = requireOwner(session);
      if (!owner.ok) return owner;

      return guardStorage(async () => {
        if (token !== undefined && (typeof token !== "string" || !token)) {
          return { ok: false, reason: "not-found" };
        }
        const hash = token === undefined ? null : tokenHash(token, tokenSecret);
        const access = await admission.reissue(sessionId, owner.value.userId, hash);
        if (!access) return { ok: false, reason: "not-found" };

        const ticket = issueCollabTicket(
          { sessionId, userId: owner.value.userId, linkId: access.linkId },
          ticketSecret,
          nowMs(),
        );
        return { ok: true, value: toStartValue(sessionId, ticket, wsOrigin) };
      });
    },
  };
}

export type CollabService = ReturnType<typeof createCollabService>;
