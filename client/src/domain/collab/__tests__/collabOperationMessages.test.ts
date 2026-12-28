import { COLLAB_QUOTA_EXCEEDED } from "@/domain/collab/collabLimits";
import { collabOperationFailureMessage } from "@/domain/collab/collabOperationMessages";
import {
  COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE,
  COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE,
  knownTerminalCloseReason,
} from "@/domain/collab/collabRoomPolicy";

describe("collabOperationFailureMessage", () => {
  it("document-too-large は文書が大きくなりすぎた旨の文言を返す", () => {
    expect(collabOperationFailureMessage("document-too-large")).toBe(
      "共同編集の文書が大きくなりすぎたため、接続を終了しました。",
    );
  });

  it("session-left-open は接続失敗とセッションが残っていることを返す", () => {
    expect(collabOperationFailureMessage("session-left-open")).toBe(
      "共同編集の接続に失敗しました。セッションは残っています。",
    );
  });

  it("message-too-large は送信するデータが大きすぎる旨の文言を返す", () => {
    expect(collabOperationFailureMessage("message-too-large")).toBe(
      "送信するデータが大きすぎるため、共同編集の接続を終了しました。",
    );
  });

  it.each([
    [COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE, "共同編集の文書が大きくなりすぎたため、接続を終了しました。"],
    [COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE, "送信するデータが大きすぎるため、共同編集の接続を終了しました。"],
  ])("knownTerminalCloseReason が返す 4413 の理由 %p は専用の文言になる（汎用の文言に倒れない）", (closeReason, message) => {
    const reason = knownTerminalCloseReason(closeReason);
    expect(reason).not.toBeNull();
    expect(collabOperationFailureMessage(reason!)).toBe(message);
  });

  it("quota-exceeded は上限到達の専用文言を返す", () => {
    expect(collabOperationFailureMessage(COLLAB_QUOTA_EXCEEDED)).toBe(
      "共同編集セッションの上限（同時進行数・24時間の開始数・保持成果物数のいずれか）に達したため開始できません。進行中のセッションの終了や時間をおいた再試行で解消しない場合は、管理者に連絡してください。",
    );
  });
});
