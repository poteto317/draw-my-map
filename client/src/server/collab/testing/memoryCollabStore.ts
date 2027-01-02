import { COLLAB_LIMITS } from "@/domain/collab/collabLimits";
import { computeWindowStartIso } from "@/domain/collab/collabSessionWindow";
import type { CollabStore } from "@/server/collab/collabStore";
import type {
  CollabParticipantRow,
  CollabSessionRow,
  CollabSessionStatus,
} from "@/server/collab/collabTypes";

/** 本番の CollabStore に無い、参加の判定の再現とテストの準備・確認に使う読み書きを足した型 */
type MemoryCollabStore = Omit<CollabStore, "updateStatus"> & {
  findActiveBySharedMapId(sharedMapId: string): Promise<CollabSessionRow | null>;
  listParticipants(sessionId: string): Promise<CollabParticipantRow[]>;
  updateStatus(
    id: string,
    status: CollabSessionStatus,
    patch?: { endedAt?: string | null; artifactR2Key?: string | null },
  ): Promise<void>;
};

/** API 契約テスト用のインメモリ CollabStore */
export function createMemoryCollabStore(nowIso: () => string = () => new Date().toISOString()): MemoryCollabStore {
  const closing = new Set<string>();
  const sessions = new Map<string, CollabSessionRow>();
  const participants = new Map<string, CollabParticipantRow>();
  const artifacts = new Map<string, Uint8Array>();
  const artifactConfirmedObservedAt = new Map<string, string>();

  function participantKey(sessionId: string, userId: string): string {
    return `${sessionId}:${userId}`;
  }

  function isOpenSession(row: CollabSessionRow): boolean {
    return (
      row.status === "creating" ||
      row.status === "active" ||
      row.disconnectPending === true
    );
  }

  function isConfirmedEnded(
    row: CollabSessionRow,
  ): row is CollabSessionRow & { artifactR2Key: string } {
    return row.status === "ended" && !row.disconnectPending && row.artifactR2Key !== null;
  }

  /** 本番の ORDER BY RANDOM() LIMIT に合わせる */
  function pickRandom<T>(items: T[], limit: number): T[] {
    return items
      .map((item) => ({ item, order: Math.random() }))
      .sort((a, b) => a.order - b.order)
      .slice(0, limit)
      .map(({ item }) => item);
  }

  function isWithinStartQuota(ownerUserId: string, windowStartIso: string): boolean {
    let openCount = 0;
    let windowCount = 0;
    let artifactCount = 0;
    for (const s of sessions.values()) {
      if (s.ownerUserId !== ownerUserId) continue;
      if (isOpenSession(s)) openCount += 1;
      if (s.createdAt >= windowStartIso) windowCount += 1;
      if (s.artifactR2Key !== null) artifactCount += 1;
    }
    return (
      openCount < COLLAB_LIMITS.openSessionsPerOwner &&
      windowCount < COLLAB_LIMITS.sessionsPerDayPerOwner &&
      artifactCount < COLLAB_LIMITS.retainedArtifactsPerOwner
    );
  }

  const store: MemoryCollabStore = {
    admission(share) {
      async function editLink(hash: string) {
        const link = await share.findLinkByTokenHash(hash);
        if (!link || link.permission !== "edit" || link.revokedAt !== null) return null;
        return await share.getMap(link.sharedMapId) ? link : null;
      }
      return {
        async lookup(hash, userId) {
          const link = await editLink(hash);
          if (!link) return null;
          const active = await store.findActiveBySharedMapId(link.sharedMapId);
          return {
            linkId: link.id,
            sessionId: active?.id ?? null,
            participating: !!active && await store.hasParticipant(active.id, userId),
            participantCount: active ? (await store.listParticipants(active.id)).length : 0,
          };
        },
        async register(hash, linkId, row, limit) {
          const target = await this.lookup(hash, row.userId);
          if (target?.linkId !== linkId || target.sessionId !== row.sessionId ||
              target.participating || target.participantCount >= limit) return false;
          await store.addParticipant(row);
          return true;
        },
        async reissue(sessionId, userId, hash) {
          const row = await store.getSession(sessionId);
          if (row?.status !== "active") return null;
          if (row.ownerUserId !== userId && (!hash || !await store.hasParticipant(sessionId, userId))) return null;
          if (hash === null) return { linkId: null };
          const link = await editLink(hash);
          return link && link.sharedMapId === row.sharedMapId ? { linkId: link.id } : null;
        },
      };
    },
    async listUnclosed(mapId) {
      return [...sessions.values()].filter(
        (s) => s.sharedMapId === mapId && isOpenSession(s),
      );
    },
    async blockStarts(mapId) {
      if ([...sessions.values()].some((s) => s.sharedMapId === mapId && s.status === "creating")) return false;
      closing.add(mapId);
      return true;
    },
    async confirmDisconnect(id, key, confirmedAt) {
      const row = sessions.get(id);
      if (row?.status !== "ended" || row.artifactR2Key !== key) return false;
      const endedAt = row.disconnectPending ? confirmedAt : row.endedAt;
      sessions.set(id, { ...row, endedAt, disconnectPending: false });
      return true;
    },
    async checkStartQuota(ownerUserId, windowStartIso) {
      return isWithinStartQuota(ownerUserId, windowStartIso);
    },
    async insertSession(row, windowStartIso = computeWindowStartIso(row.createdAt, Date.now())) {
      if (row.sharedMapId !== null && closing.has(row.sharedMapId)) {
        return "blocked";
      }
      for (const existing of sessions.values()) {
        if (
          existing.ownerUserId === row.ownerUserId &&
          existing.localMapId === row.localMapId &&
          isOpenSession(existing)
        ) {
          return "already-exists";
        }
      }
      if (!isWithinStartQuota(row.ownerUserId, windowStartIso)) {
        return "quota-exceeded";
      }
      sessions.set(row.id, { roomPurged: false, ...row });
      return "inserted";
    },
    async getSession(id) {
      const row = sessions.get(id);
      return row ? { ...row } : null;
    },
    async findActiveBySharedMapId(sharedMapId) {
      const matches = [...sessions.values()]
        .filter((s) => s.sharedMapId === sharedMapId && s.status === "active")
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      return matches[0] ? { ...matches[0] } : null;
    },
    async findOpenByOwnerAndLocalMapId(ownerUserId, localMapId) {
      const matches = [...sessions.values()]
        .filter(
          (s) =>
            s.ownerUserId === ownerUserId &&
            s.localMapId === localMapId &&
            isOpenSession(s),
        )
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      return matches[0] ? { ...matches[0] } : null;
    },
    async findLatestEndedWithArtifact(ownerUserId, localMapId) {
      const matches = [...sessions.values()]
        .filter(
          (s) =>
            s.ownerUserId === ownerUserId &&
            s.localMapId === localMapId &&
            isConfirmedEnded(s),
        )
        .sort((a, b) => {
          const aEnd = a.endedAt ?? "";
          const bEnd = b.endedAt ?? "";
          return aEnd < bEnd ? 1 : -1;
        });
      return matches[0] ? { ...matches[0] } : null;
    },
    async updateStatus(id, status, patch = {}) {
      const current = sessions.get(id);
      if (!current) throw new Error("missing-session");
      sessions.set(id, {
        ...current,
        status,
        endedAt: patch.endedAt !== undefined ? patch.endedAt : current.endedAt,
        artifactR2Key:
          patch.artifactR2Key !== undefined ? patch.artifactR2Key : current.artifactR2Key,
      });
    },
    async completeSession(id, endedAt, artifactR2Key, allowMissingArtifact = false) {
      const current = sessions.get(id);
      if (!current) return false;
      const missingArtifact = current.status === "ended" && current.artifactR2Key === null;
      if (current.status !== "active" && !(allowMissingArtifact && missingArtifact)) return false;
      sessions.set(id, { ...current, status: "ended", disconnectPending: true, endedAt, artifactR2Key });
      return true;
    },
    async reopenEndedSession(id, artifactR2Key) {
      const current = sessions.get(id);
      if (!current?.disconnectPending || current.status !== "ended" || current.artifactR2Key !== artifactR2Key) {
        return false;
      }
      sessions.set(id, { ...current, status: "active", disconnectPending: false, endedAt: null, artifactR2Key: null });
      return true;
    },
    async markRoomPurged(id) {
      const row = sessions.get(id);
      if (row && isConfirmedEnded(row)) sessions.set(id, { ...row, roomPurged: true });
    },
    async listUnpurgedRooms(ownerUserId, limit) {
      const rows = [...sessions.values()].filter(
        (s) => s.ownerUserId === ownerUserId && !s.roomPurged && isConfirmedEnded(s),
      );
      return pickRandom(rows, limit).map((s) => s.id);
    },
    async listSupersededArtifacts(ownerUserId, supersededBefore, limit) {
      const confirmed = [...sessions.values()]
        .filter((s) => s.ownerUserId === ownerUserId)
        .filter(isConfirmedEnded);
      const observedNow = nowIso();
      for (const row of confirmed) {
        if (!artifactConfirmedObservedAt.has(row.id)) artifactConfirmedObservedAt.set(row.id, observedNow);
      }
      const rows = confirmed.filter(
        ({ roomPurged, localMapId, endedAt }) =>
          roomPurged &&
          endedAt !== null &&
          confirmed.some(
            (newer) => {
              const observedAt = artifactConfirmedObservedAt.get(newer.id);
              return newer.localMapId === localMapId &&
                newer.endedAt !== null &&
                newer.endedAt > endedAt &&
                newer.endedAt < supersededBefore &&
                observedAt !== undefined && observedAt < supersededBefore;
            },
          ),
      );
      return pickRandom(rows, limit).map((s) => ({ id: s.id, key: s.artifactR2Key }));
    },
    async clearArtifact(id, key) {
      const row = sessions.get(id);
      if (row?.artifactR2Key === key) {
        sessions.set(id, { ...row, artifactR2Key: null });
        artifactConfirmedObservedAt.delete(id);
      }
    },
    async addParticipant(row) {
      const key = participantKey(row.sessionId, row.userId);
      if (participants.has(key)) return;
      participants.set(key, { ...row });
    },
    async removeParticipant(sessionId, userId) {
      participants.delete(participantKey(sessionId, userId));
    },
    async listParticipants(sessionId) {
      return [...participants.values()]
        .filter((p) => p.sessionId === sessionId)
        .sort((a, b) => (a.joinedAt < b.joinedAt ? -1 : 1))
        .map((p) => ({ ...p }));
    },
    async hasParticipant(sessionId, userId) {
      return participants.has(participantKey(sessionId, userId));
    },
    async putArtifact(r2Key, body) {
      artifacts.set(r2Key, body);
    },
    async deleteArtifact(r2Key) {
      artifacts.delete(r2Key);
    },
    async getArtifact(r2Key) {
      return artifacts.get(r2Key) ?? null;
    },
  };
  return store;
}
