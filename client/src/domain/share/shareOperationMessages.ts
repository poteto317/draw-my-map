import { SHARE_QUOTA_EXCEEDED } from "@/domain/share/shareLimits";
import { SHARE_MESSAGES } from "@/domain/share/shareMessages";

/** API reason → ユーザー向け文言（プロバイダ生エラーは出さない） */
export function shareOperationFailureMessage(reason: string): string {
  if (reason === "unauthenticated") return SHARE_MESSAGES.unauthenticated;
  if (reason === SHARE_QUOTA_EXCEEDED) return SHARE_MESSAGES.quotaExceeded;
  return SHARE_MESSAGES.operationFailed;
}
