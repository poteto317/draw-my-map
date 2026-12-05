/**
 * 接続ポリシー定数。
 * client 正本: `client/src/domain/collab/collabRoomPolicy.ts`（EMPTY TTL / DOC・AWARENESS rate）
 * 再接続猶予正本: `client/src/domain/collab/collabConnectionTypes.ts`
 * 同時接続上限正本: `client/src/server/collab/collabRoomClient.ts`
 * close コード正本: `client/src/domain/collab/collabRoomPolicy.ts`（`COLLAB_CLOSE_TOO_LARGE`・理由）。
 * 文書の上限（`COLLAB_MAX_DOC_*`）は Worker が正本で、client のテストは `client/src/testing/readCollabWorkerConstant.ts` で読む。
 * 変更時は client 側も同じ値にし、`collabRoomPolicy.sync.test.ts` が通ることを確認する。
 */

/** 同時接続上限（設計 §15。超過は 429） */
export const COLLAB_MAX_CONNECTIONS = 8;

/** 切断後の再接続猶予 */
export const COLLAB_RECONNECT_GRACE_MS = 2 * 60 * 1000;

/** 全員切断後の成果物退避 TTL（client domain/collab/collabRoomPolicy と同期） */
export const COLLAB_EMPTY_ROOM_TTL_MS = 5 * 60 * 1000;

export const COLLAB_DOC_UPDATE_LIMIT = { limit: 40, windowMs: 1_000 } as const;
export const COLLAB_AWARENESS_UPDATE_LIMIT = { limit: 20, windowMs: 1_000 } as const;

export const MSG_SYNC = 0;
export const MSG_AWARENESS = 1;

/** 文書の struct の数の上限（#120。生きた struct で約 66〜72 MB） */
export const COLLAB_MAX_DOC_STRUCTS = 150_000;

/** 文書の encodeStateAsUpdate の byte 数の上限（#120） */
export const COLLAB_MAX_DOC_BYTES = 2 * 1024 * 1024;

/** 適用後の文書が上限を超えたときの WS close コード（HTTP 413 + 4000。client で再接続しない） */
export const COLLAB_CLOSE_TOO_LARGE = 4413;

/** 適用後の文書が上限を超えるときの close の理由 */
export const COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE = "document-too-large";
