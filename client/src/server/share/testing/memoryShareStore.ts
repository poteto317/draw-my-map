import { SHARE_LIMITS, SHARE_QUOTA_EXCEEDED } from "@/domain/share/shareLimits";
import type { ShareWrite, WriteOutcome } from "../shareWrite";
import type {
  ShareLinkRecord,
  ShareRevisionRecord,
  ShareStore,
  SharedMapRecord,
} from "@/server/share/shareStore";

/** API 契約テスト用のインメモリ Store */
export function createMemoryShareStore(): ShareStore {
  const maps = new Map<string, SharedMapRecord>();
  const revisions = new Map<string, ShareRevisionRecord>();
  const links = new Map<string, ShareLinkRecord>();
  const objects = new Map<string, Uint8Array>();

  const retired = new Set<string>();
  function check({ mapId, owner, initial, revision, link, replaces }: ShareWrite): WriteOutcome {
    const owned = [...maps.values()].filter((m) => m.ownerUserId === owner);
    const ids = new Set(owned.map((m) => m.id));
    if (initial) {
      if (owned.some((m) => m.localMapId === initial.localMapId)) return "already-exists";
      if (maps.has(mapId)) return "storage-error";
      if (ids.size >= SHARE_LIMITS.maps) return SHARE_QUOTA_EXCEEDED;
    } else if (!ids.has(mapId) || !maps.get(mapId)?.currentRevisionId) return "storage-error";
    if (replaces) {
      const old = links.get(replaces);
      if (!old || old.revokedAt !== null || old.sharedMapId !== mapId) return "storage-error";
    } else if (
      link &&
      [...links.values()].filter((l) => ids.has(l.sharedMapId) && l.revokedAt === null).length >=
        SHARE_LIMITS.activeLinks
    )
      return SHARE_QUOTA_EXCEEDED;
    if (revision) {
      const rows = [...revisions.values()].filter((r) => ids.has(r.sharedMapId));
      const local = rows.filter((r) => r.sharedMapId === mapId);
      if (local.some((r) => retired.has(r.id)) || revisions.has(revision.id)) return "storage-error";
      if (
        rows.length - local.length + Math.min(local.length + 1, SHARE_LIMITS.revisionsPerMap) >
        SHARE_LIMITS.revisions
      )
        return SHARE_QUOTA_EXCEEDED;
    }
    return "ok";
  }

  function activeLinkAndMap(tokenHash: string): {
    link: ShareLinkRecord;
    map: SharedMapRecord;
  } | null {
    const link =
      [...links.values()].find((l) => l.tokenHash === tokenHash && l.revokedAt === null) ?? null;
    if (!link) return null;
    const map = maps.get(link.sharedMapId);
    if (!map) return null;
    return { link, map };
  }

  return {
    async checkShare(change) {
      return check(change);
    },
    async commitShare(change) {
      // 判定から確定まで await を挟まない。
      const outcome = check(change);
      if (outcome !== "ok") return outcome;
      const { initial, mapId, revision, link, replaces } = change;
      if (initial) maps.set(mapId, initial);
      if (revision) {
        revisions.set(revision.id, revision);
        maps.set(mapId, {
          ...maps.get(mapId)!,
          currentRevisionId: revision.id,
          updatedAt: revision.publishedAt,
        });
        const rows = [...revisions.values()].filter((r) => r.sharedMapId === mapId);
        for (const r of rows.reverse().slice(SHARE_LIMITS.revisionsPerMap)) retired.add(r.id);
      }
      if (link) {
        if (replaces) links.set(replaces, { ...links.get(replaces)!, revokedAt: link.createdAt });
        links.set(link.id, link);
      }
      return "ok";
    },
    async listRetiredRevisions(mapId) {
      return [...revisions.values()].filter((r) => r.sharedMapId === mapId && retired.has(r.id));
    },
    async deleteRetiredRevision(id) {
      if (retired.delete(id)) revisions.delete(id);
    },
    async listMapsByOwner(ownerUserId) {
      return [...maps.values()]
        .filter((m) => m.ownerUserId === ownerUserId)
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
    },
    async getMap(id) {
      return maps.get(id) ?? null;
    },
    async findMapByOwnerAndLocalMapId(ownerUserId, localMapId) {
      return (
        [...maps.values()].find((m) => m.ownerUserId === ownerUserId && m.localMapId === localMapId) ??
        null
      );
    },
    async insertMap(row) {
      maps.set(row.id, { ...row });
    },
    async setCurrentRevision(mapId, revisionId, updatedAt) {
      const map = maps.get(mapId);
      if (!map) throw new Error("missing-map");
      maps.set(mapId, { ...map, currentRevisionId: revisionId, updatedAt });
      if (revisionId === null) {
        for (const [id, link] of links) {
          if (link.sharedMapId === mapId && link.revokedAt === null)
            links.set(id, { ...link, revokedAt: updatedAt });
        }
      }
    },
    async deleteMap(id) {
      maps.delete(id);
    },
    async insertRevision(row) {
      revisions.set(row.id, { ...row });
    },
    async listRevisionsByMap(sharedMapId) {
      return [...revisions.values()].filter((r) => r.sharedMapId === sharedMapId);
    },
    async getRevision(id) {
      return revisions.get(id) ?? null;
    },
    async deleteRevisionsByMap(sharedMapId) {
      for (const [id, row] of revisions) {
        if (row.sharedMapId === sharedMapId) {
          revisions.delete(id);
          retired.delete(id);
        }
      }
    },
    async insertLink(row) {
      links.set(row.id, { ...row, expiresAt: null });
    },
    async getLink(id) {
      return links.get(id) ?? null;
    },
    async listLinksByOwner(ownerUserId) {
      return [...links.values()]
        .filter((l) => maps.get(l.sharedMapId)?.ownerUserId === ownerUserId)
        .sort((a, b) => (a.createdAt === b.createdAt ? 0 : a.createdAt < b.createdAt ? -1 : 1));
    },
    async findLinkByTokenHash(tokenHash) {
      return [...links.values()].find((l) => l.tokenHash === tokenHash) ?? null;
    },
    async findLinkAndMapByTokenHash(tokenHash) {
      return activeLinkAndMap(tokenHash);
    },
    async findShareViewByTokenHash(tokenHash) {
      const found = activeLinkAndMap(tokenHash);
      if (!found || found.map.currentRevisionId === null) return null;
      const revision = revisions.get(found.map.currentRevisionId);
      if (!revision) return null;
      return {
        link: found.link,
        map: found.map,
        revisionId: revision.id,
        r2Key: revision.r2Key,
        contentSha256: revision.contentSha256,
      };
    },
    async revokeLink(id, revokedAt) {
      const link = links.get(id);
      if (!link || link.revokedAt !== null) return;
      links.set(id, { ...link, revokedAt });
    },
    async revokeAllLinksByMap(sharedMapId, revokedAt) {
      for (const [id, link] of links) {
        if (link.sharedMapId === sharedMapId && link.revokedAt === null) {
          links.set(id, { ...link, revokedAt });
        }
      }
    },
    async deleteLink(id) {
      links.delete(id);
    },
    async deleteLinksByMap(sharedMapId) {
      for (const [id, link] of links) {
        if (link.sharedMapId === sharedMapId) links.delete(id);
      }
    },
    async putDocument(r2Key, body) {
      objects.set(r2Key, body);
    },
    async getDocument(r2Key) {
      return objects.get(r2Key) ?? null;
    },
    async deleteDocument(r2Key) {
      objects.delete(r2Key);
    },
  };
}

/** Jest 用のダミー D1/R2（store を直接渡すとき用） */
export function unusedClients(): {
  d1: { exec: jest.Mock };
  r2: { putObject: jest.Mock; getObject: jest.Mock; deleteObject: jest.Mock };
} {
  return {
    d1: { exec: jest.fn() },
    r2: {
      putObject: jest.fn(),
      getObject: jest.fn(),
      deleteObject: jest.fn(),
    },
  };
}
