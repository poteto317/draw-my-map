import type { ShareCommentsScope } from "@/domain/share/shareComment";
import { resolveShareCommentCapabilities } from "@/domain/share/shareCommentCapabilities";
import { linkPermissionAllowsComments } from "@/domain/share/shareLinkPermission";
import { normalizeShareCommentAuthorName } from "@/domain/share/normalizeShareCommentAuthorName";
import type { ShareResult } from "@/domain/share/shareResult";
import { requireCommenter, type ShareCommenter, type ShareSession } from "@/domain/share/shareSession";
import { guardStorage } from "@/server/common/guardStorage";
import { resolveShareLinkByToken } from "@/server/share/resolveShareLinkByToken";
import type {
  ShareCommentRecord,
  ShareCommentThreadRecord,
} from "@/server/share/shareCommentStore";
import { requireOwnedMap } from "@/server/share/shareOwnership";
import type { SharedMapRecord } from "@/server/share/shareRecords";
import type { ShareStore } from "@/server/share/shareStore";

/** 解決済みの主体。操作関数はこれだけを受け取り、トークンやセッションを読み直さない */
export type CommentAccess = {
  readonly map: SharedMapRecord;
  /** null = 未ログイン（トークン経路の一覧だけで起こりうる）。displayName は正規化済み */
  readonly actor: {
    readonly userId: string;
    readonly displayName: string;
  } | null;
  readonly isOwner: boolean;
  readonly via: "token" | "owner";
};

type CommentAccessDeps = {
  store: ShareStore;
  tokenSecret: string;
  getSession: () => Promise<ShareSession>;
  getCommenter: () => Promise<ShareCommenter | null>;
};

const NOT_FOUND = { ok: false, reason: "not-found" } as const;
const UNAUTHENTICATED = { ok: false, reason: "unauthenticated" } as const;

function toActor(commenter: ShareCommenter | null): CommentAccess["actor"] {
  if (commenter === null) return null;
  return {
    userId: commenter.userId,
    displayName: normalizeShareCommentAuthorName(commenter.displayName),
  };
}

async function resolveTokenAccess(
  { store, tokenSecret, getCommenter }: CommentAccessDeps,
  token: string,
  requireActor: boolean,
): Promise<ShareResult<CommentAccess>> {
  const resolved = await resolveShareLinkByToken(store, token, tokenSecret);
  if (!resolved.ok) return resolved;
  // view リンクは所有者の判定まで進めない（リンクの種類も主体も漏らさない）
  if (!linkPermissionAllowsComments(resolved.value.permission))
    return NOT_FOUND;
  const commenter = await getCommenter();
  if (requireActor) {
    const required = requireCommenter(commenter);
    if (!required.ok) return required;
  }
  const map = resolved.value.map;
  return {
    ok: true,
    value: {
      map,
      actor: toActor(commenter),
      isOwner: commenter !== null && commenter.userId === map.ownerUserId,
      via: "token",
    },
  };
}

async function resolveOwnerAccess(
  { store, getSession, getCommenter }: CommentAccessDeps,
  sharedMapId: string,
): Promise<ShareResult<CommentAccess>> {
  const session = await getSession();
  const owned = await requireOwnedMap(store, session, sharedMapId);
  if (!owned.ok) return owned;
  const commenter = await getCommenter();
  // 同じ auth() 由来の 2 値が食い違うときは主体を確定できない（§4.1）
  if (
    commenter === null ||
    session === null ||
    commenter.userId !== session.userId
  ) {
    return UNAUTHENTICATED;
  }
  return {
    ok: true,
    value: {
      map: owned.value,
      actor: toActor(commenter),
      isOwner: true,
      via: "owner",
    },
  };
}

/** 404 / 401 をここで確定する。requireActor=true なら未ログインは unauthenticated */
export async function resolveCommentAccess(
  deps: CommentAccessDeps,
  scope: ShareCommentsScope,
  options: { requireActor: boolean },
): Promise<ShareResult<CommentAccess>> {
  return guardStorage(() =>
    scope.kind === "token"
      ? resolveTokenAccess(deps, scope.token, options.requireActor)
      : resolveOwnerAccess(deps, scope.sharedMapId),
  );
}

function capabilitiesOf(
  access: CommentAccess,
  thread: ShareCommentThreadRecord,
  comment: ShareCommentRecord | null,
) {
  return resolveShareCommentCapabilities({
    viewerUserId: access.actor?.userId ?? null,
    isOwner: access.isOwner,
    threadCreatedByUserId: thread.createdByUserId,
    commentAuthorUserId: comment?.authorUserId ?? null,
  });
}

/** 解決・再開とも */
export function canResolveThread(
  access: CommentAccess,
  thread: ShareCommentThreadRecord,
): boolean {
  return capabilitiesOf(access, thread, null).canResolve;
}

export function canDeleteComment(
  access: CommentAccess,
  thread: ShareCommentThreadRecord,
  comment: ShareCommentRecord,
): boolean {
  return capabilitiesOf(access, thread, comment).canDelete;
}
