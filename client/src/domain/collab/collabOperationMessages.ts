import { COLLAB_QUOTA_EXCEEDED } from "@/domain/collab/collabLimits";
import { COLLAB_MESSAGES } from "@/domain/collab/collabMessages";
import {
  COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE,
  COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE,
} from "@/domain/collab/collabRoomPolicy";

/** API reason → ユーザー向け文言（ticket/token 平文は出さない） */
export function collabOperationFailureMessage(reason: string): string {
  switch (reason) {
    case "unauthenticated":
      return COLLAB_MESSAGES.startUnauthenticated;
    case "no-active-session":
      return "アクティブな共同編集セッションがありません。";
    case "not-found":
      return "共同編集セッションが見つかりません。";
    case "rate-limited":
      return "操作が多すぎます。しばらくしてから再試行してください。";
    case "too-many-connections":
      return "同時接続の上限に達しています。";
    case COLLAB_QUOTA_EXCEEDED:
      return "共同編集セッションの上限（同時進行数・24時間の開始数・保持成果物数のいずれか）に達したため開始できません。進行中のセッションの終了や時間をおいた再試行で解消しない場合は、管理者に連絡してください。";
    case "id-collision":
      return "ローカルのノード ID が衝突しています。整理してから開始してください。";
    case "invalid-document":
      return "マップ文書が不正なため共同編集を開始できません。";
    case "seed-failed":
      return "共同編集ルームの準備に失敗しました。";
    case "export-failed":
    case "export-empty":
      return "共同編集の結果を取得できませんでした。セッションは継続中です。";
    case "link-revoked":
      return "編集リンクが失効したため、接続を終了しました。";
    case "room-ended":
    case "room-gone":
      return "共同編集が終了しました。";
    case "connection-error":
      return "共同編集の接続に失敗しました。";
    case "session-left-open":
      return "共同編集の接続に失敗しました。セッションは残っています。";
    case COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE:
      return "共同編集の文書が大きくなりすぎたため、接続を終了しました。";
    case COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE:
      return "送信するデータが大きすぎるため、共同編集の接続を終了しました。";
    case "dropped-grace":
      return COLLAB_MESSAGES.droppedGrace;
    default:
      return "共同編集の操作に失敗しました。";
  }
}
