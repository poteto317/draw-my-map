/**
 * 共同編集ルームの接続ポリシー正本（client / collab-worker で値を一致させる）。
 *
 * collab-worker 側: `collab-worker/src/constants.ts`
 * grace は `collabConnectionTypes.ts`、max は `server/collab/collabRoomClient.ts`。
 * close コード（`COLLAB_CLOSE_*`）もここが正本。
 * 変更時は対応する正本も同じ値にし、`collabRoomPolicy.sync.test.ts` が通ることを確認する。
 */

/** 全員切断後、成果物退避してルーム破棄するまでの TTL */
export const COLLAB_EMPTY_ROOM_TTL_MS = 5 * 60 * 1000;

/** 文書更新のレート制限（room・ユーザーあたり。step2 の応答を含む） */
export const COLLAB_DOC_UPDATE_LIMIT = { limit: 40, windowMs: 1_000 } as const;

/** awareness 更新のレート制限（接続あたり） */
export const COLLAB_AWARENESS_UPDATE_LIMIT = { limit: 20, windowMs: 1_000 } as const;

/** 文書または 1 通が Worker の上限を超えたときの WS close コード。再接続しない */
export const COLLAB_CLOSE_TOO_LARGE = 4413;

/** `4413` の理由: 適用後の文書が Worker の上限を超えた */
export const COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE = "document-too-large";

/** `4413` の理由: 1 通（またはその中の数）が Worker の上限を超えた */
export const COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE = "message-too-large";

/** client が専用の文言を出す、再接続しない close の理由 */
export type KnownTerminalCloseReason =
  | typeof COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE
  | typeof COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE;

/** 再接続しない close コードか */
export function isTerminalCollabCloseCode(code: number | undefined): boolean {
  return code === COLLAB_CLOSE_TOO_LARGE;
}

/**
 * 再接続しない close の理由のうち、client が専用の文言を出す理由なら返す（知らない理由は null）。
 * null のときは呼び出し側が汎用の "connection-error" の文言に倒す。
 */
export function knownTerminalCloseReason(reason: string): KnownTerminalCloseReason | null {
  if (reason === COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE) return COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE;
  if (reason === COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE) return COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE;
  return null;
}
