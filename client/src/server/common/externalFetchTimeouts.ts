/**
 * 外向き fetch のタイムアウト（ミリ秒）。呼び出しごとに新しい `AbortSignal.timeout` へ渡す（#115）。
 * 環境変数にはしない（設定ミスで無制限に戻るのを避ける）。値の見直しはこのファイル 1 箇所で行う。
 */

/** D1 REST の 1 文（JSON のやり取り）。通常は数十〜数百 ms。コメント作成は直列に数回呼ぶので 1 回の上限は短めにする */
export const D1_FETCH_TIMEOUT_MS = 8_000;

/** R2 の put / get / delete。本文は最大でも数百 KiB（共有の本文上限 256 KiB）なので D1 よりやや長くする */
export const R2_FETCH_TIMEOUT_MS = 10_000;

/** 共同編集 Worker の管理 API。Durable Object の起動と Yjs の seed / export を含むためやや長いが、管理 API なので 10 秒を上限にする */
export const COLLAB_ROOM_FETCH_TIMEOUT_MS = 10_000;

/** Resend の送信。小さな JSON で、メールは best-effort なのでコメント API を長く待たせない */
export const RESEND_FETCH_TIMEOUT_MS = 8_000;
