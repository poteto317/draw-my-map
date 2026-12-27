import { SHARE_LIMITS } from "@/domain/share/shareLimits";
import { closeSharedRooms, disconnectLink, type CollabClosureDeps } from "@/server/collab/collabClosure";
import { createHash, randomBytes } from "node:crypto";
import { parseMapDocumentJson } from "@/domain/persistence/mapDocumentCodec";
import type { ShareWrite, WriteOutcome } from "./shareWrite";
import { planShareLinkCreate } from "@/domain/share/planShareLinkCreate";
import type { CreateShareValue, ShareLinkIssued } from "@/domain/share/shareLink";
import {
  assertIssuableLinkPermission,
  linkPermissionAllowsShareView,
  parseShareLinkPermission,
  type ShareLinkPermission,
} from "@/domain/share/shareLinkPermission";
import type { ShareListItem } from "@/domain/share/shareLocalMetaProjection";
import type { ShareResult } from "@/domain/share/shareResult";
import { requireOwner, type ShareSession } from "@/domain/share/shareSession";
import { guardStorage, STORAGE_ERROR } from "@/server/common/guardStorage";
import { loadShareDocumentFromRevision } from "@/server/share/loadShareDocumentFromRevision";
import { resolveShareViewByToken } from "@/server/share/resolveShareViewByToken";
import type { ShareCommentStore } from "@/server/share/shareCommentStore";
import type { ShareNotificationStore } from "@/server/share/shareNotificationStore";
import type { ShareLinkRecord, SharedMapRecord, ShareStore } from "@/server/share/shareStore";
import { isD1MissingTableError } from "@/server/common/d1Client";

export type { ShareListItem };

export type ShareServiceDeps = {
  collab?: CollabClosureDeps;
  store: ShareStore;
  commentStore: ShareCommentStore;
  notificationStore: ShareNotificationStore;
  tokenSecret: string;
  publicOrigin: string;
  nowIso?: () => string;
  createId?: () => string;
  createToken?: () => string;
};

function defaultId(): string {
  return crypto.randomUUID();
}

function defaultToken(): string {
  return randomBytes(32).toString("base64url");
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function revisionR2Key(sharedMapId: string, revisionId: string): string {
  return `shares/${sharedMapId}/${revisionId}.json`;
}

/** view/comment は /share、edit は /collab（参加入口を分離） */
function buildLinkUrl(origin: string, token: string, permission: ShareLinkPermission): string {
  const path = permission === "edit" ? "collab" : "share";
  return `${origin.replace(/\/$/, "")}/${path}/${token}`;
}

function toIssued(
  linkId: string,
  token: string,
  origin: string,
  permission: ShareLinkPermission,
): ShareLinkIssued {
  return {
    linkId,
    url: buildLinkUrl(origin, token, permission),
    token,
    permission,
  };
}

export async function requireOwnedMap(
  store: ShareStore,
  session: ShareSession,
  mapId: string,
): Promise<ShareResult<SharedMapRecord>> {
  const owner = requireOwner(session);
  if (!owner.ok) return owner;
  return guardStorage(async () => {
    const map = await store.getMap(mapId);
    if (!map || map.ownerUserId !== owner.value.userId) {
      return { ok: false, reason: "not-found" };
    }
    return { ok: true, value: map };
  });
}

async function requireOwnedLink(
  store: ShareStore,
  session: ShareSession,
  linkId: string,
): Promise<ShareResult<{ link: ShareLinkRecord; map: SharedMapRecord }>> {
  const owner = requireOwner(session);
  if (!owner.ok) return owner;
  return guardStorage(async () => {
    const link = await store.getLink(linkId);
    if (!link) return { ok: false, reason: "not-found" };
    const map = await store.getMap(link.sharedMapId);
    if (!map || map.ownerUserId !== owner.value.userId) {
      return { ok: false, reason: "not-found" };
    }
    return { ok: true, value: { link, map } };
  });
}

/** Phase 38 の DDL 未実行（コメント／通知の表が無い）だけは許容し、それ以外の失敗は投げ直す */
async function ignoreMissingOptionalShareTables(run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (error) {
    if (!isD1MissingTableError(error)) throw error;
  }
}

function validateDocumentJson(documentJson: string): ShareResult<string> {
  const parsed = parseMapDocumentJson(documentJson);
  if (!parsed.ok) return { ok: false, reason: "invalid-document" };
  return { ok: true, value: documentJson };
}

export function createShareService(deps: ShareServiceDeps) {
  const nowIso = deps.nowIso ?? (() => new Date().toISOString());
  const createId = deps.createId ?? defaultId;
  const createToken = deps.createToken ?? defaultToken;
  const { store, commentStore, notificationStore, tokenSecret, publicOrigin } = deps;

  async function cleanup(mapId: string) {
    for (const revision of await store.listRetiredRevisions(mapId)) {
      await store.deleteDocument(revision.r2Key);
      await store.deleteRetiredRevision(revision.id);
    }
  }

  async function publishDocument(change: ShareWrite, body: Uint8Array): Promise<WriteOutcome> {
    if (!change.revision) throw Error("missing-revision");
    if (!change.initial) await cleanup(change.mapId);
    const check = await store.checkShare(change);
    if (check !== "ok") return check;
    const key = change.revision.r2Key;
    await store.putDocument(key, body);
    // 通信例外は確定の有無が不明。明示的に拒否された場合だけ新規オブジェクトを消す。
    const outcome = await store.commitShare(change);
    if (outcome !== "ok") await store.deleteDocument(key);
    else if (!change.initial) await cleanup(change.mapId);
    return outcome;
  }

  return {
    async listMaps(session: ShareSession): Promise<ShareResult<ShareListItem[]>> {
      const owner = requireOwner(session);
      if (!owner.ok) return owner;
      return guardStorage(async () => {
        const maps = await store.listMapsByOwner(owner.value.userId);
        if (maps.length === 0) return { ok: true, value: [] };
        // 同時に読むと、間に作られた共有が「リンクの無いマップ」として出ることがある
        const links = await store.listLinksByOwner(owner.value.userId);
        const linksByMap = new Map<string, ShareListItem["links"][number][]>(maps.map((map) => [map.id, []]));
        for (const link of links) {
          linksByMap.get(link.sharedMapId)?.push({
            id: link.id,
            permission: link.permission,
            createdAt: link.createdAt,
            revokedAt: link.revokedAt,
            expiresAt: null,
          });
        }
        const items: ShareListItem[] = maps.map((map) => ({
          id: map.id,
          localMapId: map.localMapId,
          title: map.title,
          currentRevisionId: map.currentRevisionId,
          createdAt: map.createdAt,
          updatedAt: map.updatedAt,
          links: linksByMap.get(map.id) ?? [],
        }));
        return { ok: true, value: items };
      });
    },

    async createShare(
      session: ShareSession,
      input: { localMapId: string; title: string; documentJson: string },
    ): Promise<ShareResult<CreateShareValue>> {
      const owner = requireOwner(session);
      if (!owner.ok) return owner;
      if (
        !isNonEmptyString(input.localMapId) ||
        !isNonEmptyString(input.title) ||
        [...input.localMapId].length > SHARE_LIMITS.localMapId ||
        [...input.title].length > SHARE_LIMITS.title
      ) {
        return { ok: false, reason: "invalid-request" };
      }
      const doc = validateDocumentJson(input.documentJson);
      if (!doc.ok) return doc;

      const sharedMapId = createId();
      const revisionId = createId();
      const linkId = createId();
      const token = createToken();
      const createdAt = nowIso();
      const r2Key = revisionR2Key(sharedMapId, revisionId);
      const body = new TextEncoder().encode(doc.value);
      const contentSha256 = createHash("sha256").update(body).digest("hex");
      const linkPlan = planShareLinkCreate({
        id: linkId,
        sharedMapId,
        token,
        secret: tokenSecret,
        permission: "view",
      });

      return guardStorage(async () => {
        const ownerId = owner.value.userId;
        const outcome = await publishDocument(
          {
            owner: ownerId,
            mapId: sharedMapId,
            initial: {
              id: sharedMapId,
              ownerUserId: ownerId,
              localMapId: input.localMapId,
              title: input.title,
              currentRevisionId: null,
              createdAt,
              updatedAt: createdAt,
            },
            revision: {
              id: revisionId,
              sharedMapId,
              r2Key,
              byteSize: body.byteLength,
              contentSha256,
              publishedAt: createdAt,
            },
            link: {
              id: linkId,
              sharedMapId,
              tokenHash: linkPlan.tokenHash,
              permission: linkPlan.permission,
              createdAt,
              revokedAt: null,
              expiresAt: null,
            },
          },
          body,
        );
        if (outcome !== "ok") return { ok: false, reason: outcome };

        return {
          ok: true,
          value: {
            sharedMapId,
            link: toIssued(linkId, token, publicOrigin, linkPlan.permission),
          },
        };
      });
    },

    async publish(
      session: ShareSession,
      mapId: string,
      input: { documentJson: string },
    ): Promise<ShareResult<{ revisionId: string }>> {
      const owned = await requireOwnedMap(store, session, mapId);
      if (!owned.ok) return owned;
      const doc = validateDocumentJson(input.documentJson);
      if (!doc.ok) return doc;

      const revisionId = createId();
      const publishedAt = nowIso();
      const r2Key = revisionR2Key(mapId, revisionId);
      const body = new TextEncoder().encode(doc.value);
      const contentSha256 = createHash("sha256").update(body).digest("hex");
      return guardStorage(async () => {
        const outcome = await publishDocument(
          {
            owner: owned.value.ownerUserId,
            mapId,
            revision: {
              id: revisionId,
              sharedMapId: mapId,
              r2Key,
              byteSize: body.byteLength,
              contentSha256,
              publishedAt,
            },
          },
          body,
        );
        if (outcome !== "ok") return { ok: false, reason: outcome };
        return { ok: true, value: { revisionId } };
      });
    },

    async createLink(
      session: ShareSession,
      mapId: string,
      input: { permission?: string } = {},
    ): Promise<ShareResult<ShareLinkIssued>> {
      const owned = await requireOwnedMap(store, session, mapId);
      if (!owned.ok) return owned;
      if (owned.value.currentRevisionId === null) {
        return { ok: false, reason: "not-published" };
      }
      const permitted = assertIssuableLinkPermission(input.permission ?? "view");
      if (!permitted.ok) return permitted;

      const linkId = createId();
      const token = createToken();
      const createdAt = nowIso();
      const plan = planShareLinkCreate({
        id: linkId,
        sharedMapId: mapId,
        token,
        secret: tokenSecret,
        permission: permitted.value,
      });

      return guardStorage(async () => {
        const outcome = await store.commitShare({
          owner: owned.value.ownerUserId,
          mapId,
          link: {
            id: plan.id,
            sharedMapId: plan.sharedMapId,
            tokenHash: plan.tokenHash,
            permission: plan.permission,
            createdAt,
            revokedAt: null,
            expiresAt: plan.expiresAt,
          },
        });
        if (outcome !== "ok") return { ok: false, reason: outcome };
        return { ok: true, value: toIssued(linkId, token, publicOrigin, plan.permission) };
      });
    },

    async revokeLink(session: ShareSession, linkId: string): Promise<ShareResult<{ linkId: string }>> {
      const owned = await requireOwnedLink(store, session, linkId);
      if (!owned.ok) return owned;
      return guardStorage(async () => {
        await store.revokeLink(linkId, nowIso());
        if (owned.value.link.permission === "edit" && deps.collab) {
          await disconnectLink(deps.collab, owned.value.map.id, linkId);
        }
        return { ok: true, value: { linkId } };
      });
    },

    async reissueLink(session: ShareSession, linkId: string): Promise<ShareResult<ShareLinkIssued>> {
      const owned = await requireOwnedLink(store, session, linkId);
      if (!owned.ok) return owned;
      if (owned.value.map.currentRevisionId === null) {
        return { ok: false, reason: "not-published" };
      }
      if (owned.value.link.revokedAt !== null) {
        return { ok: false, reason: "not-found" };
      }
      // 旧リンクの権限を引き継ぐ。解釈できない権限のリンクは存在しないものとして扱う
      const permission = parseShareLinkPermission(owned.value.link.permission);
      if (permission === null) {
        return { ok: false, reason: "not-found" };
      }

      const newLinkId = createId();
      const token = createToken();
      const createdAt = nowIso();
      const plan = planShareLinkCreate({
        id: newLinkId,
        sharedMapId: owned.value.map.id,
        token,
        secret: tokenSecret,
        permission,
      });

      const committed = await guardStorage<null>(async () => {
        const outcome = await store.commitShare({
          owner: owned.value.map.ownerUserId,
          mapId: owned.value.map.id,
          replaces: linkId,
          link: {
            id: plan.id,
            sharedMapId: plan.sharedMapId,
            tokenHash: plan.tokenHash,
            permission: plan.permission,
            createdAt,
            revokedAt: null,
            expiresAt: plan.expiresAt,
          },
        });
        if (outcome !== "ok") return { ok: false, reason: outcome };
        return { ok: true, value: null };
      });
      if (!committed.ok) return committed;

      try {
        if (owned.value.link.permission === "edit" && deps.collab) {
          await disconnectLink(deps.collab, owned.value.map.id, linkId);
        }
      } catch {
        // 編集リンクの切断失敗時は新リンクを削除して補償
        try {
          await store.deleteLink(newLinkId);
        } catch {
          // 補償失敗時も storage-error（新が残る可能性は残リスク）
        }
        return STORAGE_ERROR;
      }

      return { ok: true, value: toIssued(newLinkId, token, publicOrigin, plan.permission) };
    },

    async deleteShare(
      session: ShareSession,
      mapId: string,
    ): Promise<ShareResult<{ sharedMapId: string; omittedNodeCount?: number }>> {
      const owned = await requireOwnedMap(store, session, mapId);
      if (!owned.ok) return owned;
      const revokedAt = nowIso();

      return guardStorage(async () => {
        const closed = deps.collab
          ? await closeSharedRooms(deps.collab, mapId, owned.value.ownerUserId, nowIso)
          : undefined;
        if (closed && !closed.ok) return closed;
        // 順序固定: 全リンク失効 → current null → 全 R2 削除 → DB 削除（リンク・リビジョン・コメント・スレッド・マップ）
        await store.revokeAllLinksByMap(mapId, revokedAt);
        await store.setCurrentRevision(mapId, null, revokedAt);
        const revisions = await store.listRevisionsByMap(mapId);
        for (const revision of revisions) {
          await store.deleteDocument(revision.r2Key);
        }
        await store.deleteLinksByMap(mapId);
        await store.deleteRevisionsByMap(mapId);
        await ignoreMissingOptionalShareTables(() => commentStore.deleteCommentsByMap(mapId));
        await ignoreMissingOptionalShareTables(() => commentStore.deleteThreadsByMap(mapId));
        await ignoreMissingOptionalShareTables(() => notificationStore.deleteBySharedMapId(mapId));
        await store.deleteMap(mapId);
        return { ok: true, value: { sharedMapId: mapId, ...closed?.value } };
      });
    },

    async viewByToken(
      token: string,
    ): Promise<ShareResult<{ documentJson: string; permission: ShareLinkPermission }>> {
      const resolved = await resolveShareViewByToken(store, token, tokenSecret);
      if (!resolved.ok) return resolved;
      // edit は /collab 専用。閲覧 API では存在を漏らさず not-found
      if (!linkPermissionAllowsShareView(resolved.value.permission)) {
        return { ok: false, reason: "not-found" };
      }
      const loaded = await loadShareDocumentFromRevision(store, resolved.value);
      if (!loaded.ok) return loaded;
      return {
        ok: true,
        value: {
          documentJson: loaded.value.documentJson,
          permission: resolved.value.permission,
        },
      };
    },
  };
}

export type ShareService = ReturnType<typeof createShareService>;
