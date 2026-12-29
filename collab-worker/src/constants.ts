/**
 * 接続ポリシー定数。
 * client 正本: `client/src/domain/collab/collabRoomPolicy.ts`（EMPTY TTL / DOC・AWARENESS rate）
 * 再接続猶予正本: `client/src/domain/collab/collabConnectionTypes.ts`
 * 同時接続上限正本: `client/src/server/collab/collabRoomClient.ts`
 * close コード正本: `client/src/domain/collab/collabRoomPolicy.ts`（`COLLAB_CLOSE_*`）。
 * 文書の上限（`COLLAB_MAX_DOC_*`）は Worker が正本で、client のテストは `client/src/testing/readCollabWorkerConstant.ts` で読む。
 * 変更時は client 側も同じ値にし、`collabRoomPolicy.sync.test.ts` が通ることを確認する。
 */

/** ルームごとの利用者数の上限（再接続の猶予中も 1 人と数える） */
export const COLLAB_MAX_CONNECTIONS = 8;

/** 1 人が同じルームで同時に開ける認証済み WebSocket の上限 */
export const COLLAB_MAX_SOCKETS_PER_USER = 4;

/** 切断後の再接続猶予 */
export const COLLAB_RECONNECT_GRACE_MS = 2 * 60 * 1000;

/** 全員切断後の成果物退避 TTL（client domain/collab/collabRoomPolicy と同期） */
export const COLLAB_EMPTY_ROOM_TTL_MS = 5 * 60 * 1000;

export const COLLAB_DOC_UPDATE_LIMIT = { limit: 40, windowMs: 1_000 } as const;
export const COLLAB_AWARENESS_UPDATE_LIMIT = { limit: 20, windowMs: 1_000 } as const;

export const MSG_SYNC = 0;
export const MSG_AWARENESS = 1;

/**
 * 文書の struct の数の上限（#120、#100 で 150,000 から下げた。最悪の形で約 53 MB。メモリの合計の見積もりは #100 の設計書）。
 * 1 通の中の削除範囲の数の上限にも使う（updateAdmission）。
 */
export const COLLAB_MAX_DOC_STRUCTS = 100_000;

/** 文書の encodeStateAsUpdate の byte 数の上限（#120） */
export const COLLAB_MAX_DOC_BYTES = 2 * 1024 * 1024;

/** 適用後の文書が上限を超えたときの WS close コード（HTTP 413 + 4000。client で再接続しない） */
export const COLLAB_CLOSE_TOO_LARGE = 4413;

/** 適用後の文書が上限を超えるときの close の理由 */
export const COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE = "document-too-large";

/** 1 通が大きすぎるときの close の理由（`4413`） */
export const COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE = "message-too-large";

/** 利用者数または接続本数の上限で新しい接続を拒否する WS close コード */
export const COLLAB_CLOSE_TOO_MANY_CONNECTIONS = 4429;

/** 認証後の 1 通の上限（文書の上限 2 MiB ＋ 512 KiB。Worker の作り直し後の step2 を通すため） */
export const COLLAB_MAX_MESSAGE_BYTES = (2 * 1024 + 512) * 1024;

/** 認証前の 1 通（チケット）の上限 */
export const COLLAB_MAX_TICKET_MESSAGE_BYTES = 4 * 1024;

/** sync の step1（state vector の問い合わせ）の 1 通の上限 */
export const COLLAB_MAX_SYNC_STEP1_BYTES = 64 * 1024;

/** awareness の 1 通の上限 */
export const COLLAB_MAX_AWARENESS_MESSAGE_BYTES = 256 * 1024;

/** 入れ子の値（ContentAny の中の object・array と object のキー）の数の上限。文書全体と 1 通の両方に使う */
export const COLLAB_MAX_DOC_NESTED_VALUES = 250_000;

/** 1 つの struct の中の値（入れ子の中まで数えた値と object のキー）の数の上限 */
export const COLLAB_MAX_STRUCT_VALUES = 450_000;

/** awareness の状態の入れ子の値（object・array と object のキー）の数の上限 */
export const COLLAB_MAX_AWARENESS_STATE_NESTED = 64;
