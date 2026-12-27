import { parseMapDocumentJson } from "@/domain/persistence/mapDocumentCodec";
import type {
  ShareCommentDeleteValue,
  ShareCommentListValue,
  ShareCommentsScope,
  ShareCommentThreadView,
} from "@/domain/share/shareComment";
import { normalizeShareCommentBody } from "@/domain/share/normalizeShareCommentBody";
import { normalizeShareCommentNodeLabel } from "@/domain/share/normalizeShareCommentNodeLabel";
import type { ShareResult } from "@/domain/share/shareResult";
import type { ShareCommenter, ShareSession } from "@/domain/share/shareSession";
import { guardStorage, STORAGE_ERROR } from "@/server/common/guardStorage";
import { loadCurrentShareDocument } from "@/server/share/loadCurrentShareDocument";
import {
  canDeleteComment,
  canResolveThread,
  resolveCommentAccess,
  type CommentAccess,
} from "@/server/share/shareCommentAccess";
import type {
  ShareCommentRecord,
  ShareCommentStore,
} from "@/server/share/shareCommentStore";
import { toThreadView } from "@/server/share/shareCommentViews";
import type { ShareNotificationService } from "@/server/share/shareNotificationService";
import type { ShareStore } from "@/server/share/shareStore";

export type ShareCommentServiceDeps = {
  store: ShareStore;
  commentStore: ShareCommentStore;
  /** 書込み成功後の通知。失敗時はサービスが Result を見てコメント／ステータスを補償する */
  notificationService: ShareNotificationService;
  tokenSecret: string;
  getSession: () => Promise<ShareSession>;
  getCommenter: () => Promise<ShareCommenter | null>;
  nowIso?: () => string;
  createId?: () => string;
};

export type ShareCommentService = {
  /** 404 / 401 をここで確定する。requireActor=true なら未ログインは unauthenticated */
  resolveAccess(
    scope: ShareCommentsScope,
    options: { requireActor: boolean },
  ): Promise<ShareResult<CommentAccess>>;
  list(access: CommentAccess): Promise<ShareResult<ShareCommentListValue>>;
  createThread(
    access: CommentAccess,
    input: { nodeId: number; body: string },
  ): Promise<ShareResult<ShareCommentThreadView>>;
  reply(
    access: CommentAccess,
    threadId: string,
    input: { body: string },
  ): Promise<ShareResult<ShareCommentThreadView>>;
  resolveThread(
    access: CommentAccess,
    threadId: string,
  ): Promise<ShareResult<ShareCommentThreadView>>;
  reopenThread(
    access: CommentAccess,
    threadId: string,
  ): Promise<ShareResult<ShareCommentThreadView>>;
  deleteComment(
    access: CommentAccess,
    commentId: string,
  ): Promise<ShareResult<ShareCommentDeleteValue>>;
};

type Actor = NonNullable<CommentAccess["actor"]>;

const NOT_FOUND = { ok: false, reason: "not-found" } as const;
const UNAUTHENTICATED = { ok: false, reason: "unauthenticated" } as const;
const COMMENT_LIMIT = { ok: false, reason: "comment-limit" } as const;
const INVALID_COMMENT = { ok: false, reason: "invalid-comment" } as const;

export function createShareCommentService(
  deps: ShareCommentServiceDeps,
): ShareCommentService {
  const nowIso = deps.nowIso ?? (() => new Date().toISOString());
  const createId = deps.createId ?? (() => crypto.randomUUID());
  const { store, commentStore, notificationService } = deps;

  /** 書込み後の確定値を読み直す。消えていれば not-found */
  async function reloadThreadView(
    access: CommentAccess,
    threadId: string,
  ): Promise<ShareResult<ShareCommentThreadView>> {
    const thread = await commentStore.getThread(access.map.id, threadId);
    if (!thread) return NOT_FOUND;
    const comments = await commentStore.listCommentsByThread(
      access.map.id,
      threadId,
    );
    return { ok: true, value: toThreadView(access, thread, comments) };
  }

  /** 新規スレッド／返信の通知失敗時: コメント（と空ならスレッド）を消す */
  async function compensateCommentWrite(
    sharedMapId: string,
    threadId: string,
    commentId: string,
    options: { deleteEmptyThread: boolean },
  ): Promise<void> {
    try {
      await commentStore.deleteComment(sharedMapId, commentId);
      if (options.deleteEmptyThread) {
        await commentStore.deleteCommentsByThread(sharedMapId, threadId);
        await commentStore.deleteThread(sharedMapId, threadId);
      } else {
        await commentStore.deleteThreadIfEmpty(sharedMapId, threadId);
      }
    } catch {
      // 補償失敗は握りつぶす
    }
  }

  /**
   * 解決・再開の共通手順:
   * (0) 読み取りと能力判定 → (1) 更新（changes 0 は冪等成功）→
   * (2) 実遷移時のみ通知 → 失敗時は自前遷移分だけステータス補償 → (3) 読み直し
   */
  async function transitionThread(
    access: CommentAccess,
    threadId: string,
    kind: "resolve" | "reopen",
    update: (actor: Actor) => Promise<number>,
  ): Promise<ShareResult<ShareCommentThreadView>> {
    const actor = access.actor;
    if (actor === null) return UNAUTHENTICATED;
    return guardStorage(async () => {
      const thread = await commentStore.getThread(access.map.id, threadId);
      if (!thread || !canResolveThread(access, thread))
        return NOT_FOUND;
      const previous = {
        resolvedByUserId: thread.resolvedByUserId,
        resolvedByName: thread.resolvedByName,
        resolvedAt: thread.resolvedAt,
        updatedAt: thread.updatedAt,
      };
      const changes = await update(actor);
      const didTransition = changes > 0;
      const notifyArgs = {
        sharedMapId: access.map.id,
        threadId,
        actorUserId: actor.userId,
        actorName: actor.displayName,
        didTransition,
      };
      const notified =
        kind === "resolve"
          ? await notificationService.notifyForResolve(notifyArgs)
          : await notificationService.notifyForReopen(notifyArgs);
      if (!notified.ok) {
        if (didTransition) {
          try {
            if (kind === "resolve") {
              await commentStore.reopenThread(
                access.map.id,
                threadId,
                previous.updatedAt,
              );
            } else if (
              previous.resolvedByUserId !== null &&
              previous.resolvedByName !== null &&
              previous.resolvedAt !== null
            ) {
              await commentStore.resolveThread(access.map.id, threadId, {
                userId: previous.resolvedByUserId,
                name: previous.resolvedByName,
                at: previous.resolvedAt,
              });
            }
          } catch {
            // 補償失敗は握りつぶす
          }
        }
        return STORAGE_ERROR;
      }
      return reloadThreadView(access, threadId);
    });
  }

  return {
    async resolveAccess(scope, options) {
      return resolveCommentAccess(deps, scope, options);
    },

    async list(access) {
      return guardStorage(async () => {
        const [threads, comments] = await Promise.all([
          commentStore.listThreadsByMap(access.map.id),
          commentStore.listCommentsByMap(access.map.id),
        ]);
        const commentsByThread = new Map<string, ShareCommentRecord[]>();
        for (const comment of comments) {
          const bucket = commentsByThread.get(comment.threadId);
          if (bucket) bucket.push(comment);
          else commentsByThread.set(comment.threadId, [comment]);
        }
        // コメント 0 件のスレッド（補償漏れ）とスレッドの無いコメントは返さない（§5.6）
        const views = threads.flatMap((thread) => {
          const threadComments = commentsByThread.get(thread.id);
          return threadComments
            ? [toThreadView(access, thread, threadComments)]
            : [];
        });
        const signedIn = access.actor !== null;
        return {
          ok: true,
          value: {
            threads: views,
            viewer: { signedIn, canPost: signedIn, isOwner: access.isOwner },
          },
        };
      });
    },

    async createThread(access, input) {
      const actor = access.actor;
      if (actor === null) return UNAUTHENTICATED;
      const body = normalizeShareCommentBody(input.body);
      if (!body.ok) return INVALID_COMMENT;
      if (access.map.currentRevisionId === null)
        return { ok: false, reason: "not-published" };

      return guardStorage(async () => {
        const loaded = await loadCurrentShareDocument(store, access.map);
        if (!loaded.ok) return loaded;
        const parsed = parseMapDocumentJson(loaded.value.documentJson);
        if (!parsed.ok) return STORAGE_ERROR;
        const node = parsed.value.nodes.find(
          (candidate) => candidate.id === input.nodeId,
        );
        if (!node) return { ok: false, reason: "invalid-node" };

        const sharedMapId = access.map.id;
        const threadId = createId();
        const commentId = createId();
        const createdAt = nowIso();
        const inserted = await commentStore.insertThreadWithinLimits({
          id: threadId,
          sharedMapId,
          nodeId: node.id,
          nodeLabelSnapshot: normalizeShareCommentNodeLabel(node.label),
          status: "open",
          createdByUserId: actor.userId,
          createdAt,
          updatedAt: createdAt,
          resolvedByUserId: null,
          resolvedByName: null,
          resolvedAt: null,
        });
        if (!inserted) return COMMENT_LIMIT;

        let failure: ShareResult<never> | null = null;
        try {
          const commentInserted = await commentStore.insertCommentWithinLimits({
            id: commentId,
            threadId,
            sharedMapId,
            authorUserId: actor.userId,
            authorName: actor.displayName,
            body: body.value,
            createdAt,
          });
          if (!commentInserted) failure = COMMENT_LIMIT;
        } catch {
          failure = STORAGE_ERROR;
        }
        if (failure !== null) {
          // 補償: コメントの無いスレッドを残さない。INSERT の例外は D1 側で commit 済みの
          // 可能性があるため、先にそのスレッドのコメントを消してからスレッドを消す（孤児コメントが
          // マップの上限を消費し続けないように）。コメントを消せなければスレッドは残す。
          // 補償の失敗は握りつぶす（コメント 0 件のスレッドは一覧に出ない）
          try {
            await commentStore.deleteCommentsByThread(sharedMapId, threadId);
            await commentStore.deleteThread(sharedMapId, threadId);
          } catch {
            // 握りつぶす
          }
          return failure;
        }

        // 新規スレッドは mention のみ（reply 通知なし）
        const notified = await notificationService.notifyForMentions({
          sharedMapId,
          threadId,
          commentId,
          actorUserId: actor.userId,
          actorName: actor.displayName,
          body: body.value,
        });
        if (!notified.ok) {
          await compensateCommentWrite(sharedMapId, threadId, commentId, {
            deleteEmptyThread: true,
          });
          return STORAGE_ERROR;
        }
        return reloadThreadView(access, threadId);
      });
    },

    async reply(access, threadId, input) {
      const actor = access.actor;
      if (actor === null) return UNAUTHENTICATED;
      const body = normalizeShareCommentBody(input.body);
      if (!body.ok) return INVALID_COMMENT;

      return guardStorage(async () => {
        const sharedMapId = access.map.id;
        const commentId = createId();
        const inserted = await commentStore.insertCommentWithinLimits({
          id: commentId,
          threadId,
          sharedMapId,
          authorUserId: actor.userId,
          authorName: actor.displayName,
          body: body.value,
          createdAt: nowIso(),
        });
        if (!inserted) {
          // 1 文の INSERT が通らなかったときだけ理由を分ける（L-862）
          const thread = await commentStore.getThread(sharedMapId, threadId);
          if (!thread) return NOT_FOUND;
          if (thread.status === "resolved")
            return { ok: false, reason: "thread-resolved" };
          return COMMENT_LIMIT;
        }

        const notifyArgs = {
          sharedMapId,
          threadId,
          commentId,
          actorUserId: actor.userId,
          actorName: actor.displayName,
          body: body.value,
        };
        const replyNotify = await notificationService.notifyForReply(notifyArgs);
        if (!replyNotify.ok) {
          await compensateCommentWrite(sharedMapId, threadId, commentId, {
            deleteEmptyThread: false,
          });
          return STORAGE_ERROR;
        }
        const mentionNotify =
          await notificationService.notifyForMentions(notifyArgs);
        if (!mentionNotify.ok) {
          // リクエストで書いた reply 通知も消してからコメント補償（設計 §4）
          await notificationService.deleteByIds(
            replyNotify.value.notificationIds,
          );
          await compensateCommentWrite(sharedMapId, threadId, commentId, {
            deleteEmptyThread: false,
          });
          return STORAGE_ERROR;
        }
        return reloadThreadView(access, threadId);
      });
    },

    async resolveThread(access, threadId) {
      return transitionThread(access, threadId, "resolve", (actor) =>
        commentStore.resolveThread(access.map.id, threadId, {
          userId: actor.userId,
          name: actor.displayName,
          at: nowIso(),
        }),
      );
    },

    async reopenThread(access, threadId) {
      return transitionThread(access, threadId, "reopen", () =>
        commentStore.reopenThread(access.map.id, threadId, nowIso()),
      );
    },

    async deleteComment(access, commentId) {
      if (access.actor === null) return UNAUTHENTICATED;

      return guardStorage(async () => {
        const sharedMapId = access.map.id;
        const comment = await commentStore.getComment(sharedMapId, commentId);
        if (!comment) return NOT_FOUND;
        const thread = await commentStore.getThread(
          sharedMapId,
          comment.threadId,
        );
        if (!thread) return NOT_FOUND;
        if (!canDeleteComment(access, thread, comment)) return NOT_FOUND;

        const deleted = await commentStore.deleteComment(
          sharedMapId,
          commentId,
        );
        if (deleted === 0) return NOT_FOUND;

        // 主処理は確定済み。空スレッドの後始末の失敗は失敗として返さない（L-575）
        let threadDeleted = false;
        try {
          threadDeleted =
            (await commentStore.deleteThreadIfEmpty(sharedMapId, thread.id)) >
            0;
        } catch {
          threadDeleted = false;
        }
        return { ok: true, value: { commentId, threadDeleted } };
      });
    },
  };
}
