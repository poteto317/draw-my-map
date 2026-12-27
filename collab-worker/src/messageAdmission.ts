import type { AwarenessOwnership } from "./awarenessOwnership.js";
import {
  COLLAB_MAX_AWARENESS_MESSAGE_BYTES,
  COLLAB_MAX_AWARENESS_STATE_NESTED,
  COLLAB_MAX_SYNC_STEP1_BYTES,
} from "./constants.js";
import type { DocumentBudget } from "./documentBudget.js";
import { judgeUpdateAdmission, type UpdateAdmissionVerdict } from "./updateAdmission.js";
import {
  type AwarenessEntry,
  encodeAwarenessEntries,
  readAwarenessEntries,
  readSyncUpdatePayload,
  type Y,
} from "./yjsProtocol.js";

/** sync メッセージの入場判定の結果 */
type SyncMessageVerdict = UpdateAdmissionVerdict | "invalid-message";

/** awareness メッセージの判定の結果 */
type AwarenessMessageVerdict =
  | { kind: "apply"; message: Uint8Array; claim: number | null; rejectedState: boolean }
  | { kind: "drop"; logReason: "awareness-too-large" | "invalid-message" | "awareness-client-limit" | null };

/**
 * awareness メッセージを適用してよいかを判定する（ログ・適用・commit は呼び出し側）。
 * 256 KiB を超える・状態の入れ子が上限を超えるなら awareness-too-large、読めなければ invalid-message で捨てる。
 * clientID の規則（awarenessOwnership）で通す項目を選び、一部を落としたら通す項目だけで作り直す。
 */
export function judgeAwarenessMessage<S extends { userId: string }>(options: {
  data: Uint8Array;
  session: S;
  ownership: Pick<AwarenessOwnership<S>, "judge">;
  /** Worker 自身の Awareness の clientID */
  roomClientId: number;
}): AwarenessMessageVerdict {
  const { data, session, ownership, roomClientId } = options;
  if (data.byteLength > COLLAB_MAX_AWARENESS_MESSAGE_BYTES) {
    return { kind: "drop", logReason: "awareness-too-large" };
  }
  let entries: AwarenessEntry[];
  try {
    entries = readAwarenessEntries(data);
  } catch {
    return { kind: "drop", logReason: "invalid-message" };
  }
  if (entries.some((entry) => entry.hasState && entry.nested > COLLAB_MAX_AWARENESS_STATE_NESTED)) {
    return { kind: "drop", logReason: "awareness-too-large" };
  }
  const { admitted, claim, rejectedState } = ownership.judge(session, entries, { roomClientId });
  if (admitted.length === 0) {
    return { kind: "drop", logReason: rejectedState ? "awareness-client-limit" : null };
  }
  const message = admitted.length === entries.length ? data : encodeAwarenessEntries(admitted);
  return { kind: "apply", message, claim, rejectedState };
}

/**
 * sync メッセージを適用してよいかを判定する（ログ・close はしない。呼び出し側が判定に応じて行う）。
 * step1 は 64 KiB（COLLAB_MAX_SYNC_STEP1_BYTES）までなら通す（state vector は読まない）。超えれば message-too-large。
 * step2・update は judgeUpdateAdmission で判定する（message-too-large・document-too-large は 4413 で閉じる）。
 * 使わない内容の種類・途中で切れた update は invalid-message（接続は閉じない）。
 */
export function judgeSyncMessage(options: {
  doc: Y.Doc;
  documentBudget: DocumentBudget;
  data: Uint8Array;
}): SyncMessageVerdict {
  const { doc, documentBudget, data } = options;
  try {
    const update = readSyncUpdatePayload(data);
    if (update === null) return data.byteLength > COLLAB_MAX_SYNC_STEP1_BYTES ? "message-too-large" : "admit";
    return judgeUpdateAdmission(doc, documentBudget, update);
  } catch {
    return "invalid-message";
  }
}
