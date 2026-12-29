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

/**
 * 初回の同期（Worker の step2 の受け取り）を待つ時間。2 MiB の受信を遅い回線でも待つ。
 * client だけの値（Worker に対応する定数は無い）。
 */
export const COLLAB_SYNC_TIMEOUT_MS = 30_000;

/** 文書更新のレート制限（room・ユーザーあたり。step2 の応答を含む） */
export const COLLAB_DOC_UPDATE_LIMIT = { limit: 40, windowMs: 1_000 } as const;

/**
 * ローカルの doc update を WebSocket へ送る最小の間隔。
 * Worker は COLLAB_DOC_UPDATE_LIMIT をユーザー単位で（step2 の応答も含めて）数えるので、
 * 同じユーザーの 2 タブに通常送信を 18 通ずつ割り当て、step2 と終了時の flush に
 * 各タブ 2 通分を残す。56ms は 1 秒の窓に通常送信を 18 通までに収める最小の整数間隔。
 * 接続と再接続では step1 も数えるが、その間は編集ロックで通常送信が無い（同じユーザーの別タブの送信とは窓を分け合う）。
 */
export const COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS = 56;

/**
 * 送信待ちをまとめる大きさの上限（byte）。Worker のメッセージサイズ制限に
 * 余裕を持たせる。Worker は入れ子の値の数も別途検査する。
 */
export const COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES = 256 * 1024;

/** 退避・seed で受け取る文書のバイト上限。 */
export const COLLAB_MAX_DOC_BYTES = 2 * 1024 * 1024;

/** 終了 API が受け付ける Yjs update の上限。Worker の COLLAB_MAX_MESSAGE_BYTES と揃える。 */
export const COLLAB_MAX_END_UPDATE_BYTES = (2 * 1024 + 512) * 1024;

/** awareness 更新のレート制限（接続あたり） */
export const COLLAB_AWARENESS_UPDATE_LIMIT = { limit: 20, windowMs: 1_000 } as const;

/**
 * ローカルの awareness を送る最小の間隔。Worker は COLLAB_AWARENESS_UPDATE_LIMIT を
 * 接続あたりで数え、同じユーザーの 2 タブがそれぞれ送るので、通常送信を 8 通ずつ
 * （窓の先頭でも送れるので 1 秒 / 125ms の切り上げ）に収め、終了時の送信に各タブ 2 通分を残す。
 */
export const COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS = 125;

/** 文書または 1 通が Worker の上限を超えたときの WS close コード。再接続しない */
export const COLLAB_CLOSE_TOO_LARGE = 4413;

/** `4413` の理由: 適用後の文書が Worker の上限を超えた */
export const COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE = "document-too-large";

/** `4413` の理由: 1 通（またはその中の数）が Worker の上限を超えた */
export const COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE = "message-too-large";

/** 利用者数または接続本数の上限で拒否されたときの WS close コード。再接続の猶予中は再試行する */
export const COLLAB_CLOSE_TOO_MANY_CONNECTIONS = 4429;

/** client が専用の文言を出す、再接続しない close の理由 */
export type KnownTerminalCloseReason =
  | "link-revoked"
  | "room-ended"
  | "room-gone"
  | typeof COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE
  | typeof COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE;

/** 再接続しない close コードか */
export function isTerminalCollabCloseCode(code: number | undefined): boolean {
  return code === 4403 || code === 4410 || code === COLLAB_CLOSE_TOO_LARGE;
}

/**
 * 再接続しない close の理由のうち、client が専用の文言を出す理由なら返す（知らない理由は null）。
 * null のときは呼び出し側が汎用の "connection-error" の文言に倒す。
 */
export function knownTerminalCloseReason(reason: string): KnownTerminalCloseReason | null {
  if (reason === "link-revoked" || reason === "room-ended" || reason === "room-gone") return reason;
  if (reason === COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE) return COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE;
  if (reason === COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE) return COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE;
  return null;
}

/** クライアントの再接続。上限到達後も再試行が集中しないよう、分散範囲を先に絞る。 */
const RECONNECT_MIN_MS = 1_000;
const RECONNECT_MAX_MS = 15_000;
const RECONNECT_JITTER = 0.2;

export function collabReconnectDelayMs(failures: number, random: number): number {
  if (failures === 0) return 0;
  const base = Math.min(RECONNECT_MAX_MS, RECONNECT_MIN_MS * 2 ** (failures - 1));
  const min = Math.max(RECONNECT_MIN_MS, base * (1 - RECONNECT_JITTER));
  const max = Math.min(RECONNECT_MAX_MS, base * (1 + RECONNECT_JITTER));
  return Math.round(min + random * (max - min));
}
