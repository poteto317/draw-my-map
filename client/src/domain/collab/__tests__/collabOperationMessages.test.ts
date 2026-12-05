import { collabOperationFailureMessage } from "@/domain/collab/collabOperationMessages";
import {
  COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE,
  knownTerminalCloseReason,
} from "@/domain/collab/collabRoomPolicy";

describe("collabOperationFailureMessage", () => {
  it("document-too-large は文書が大きくなりすぎた旨の文言を返す", () => {
    expect(collabOperationFailureMessage("document-too-large")).toBe(
      "共同編集の文書が大きくなりすぎたため、接続を終了しました。",
    );
  });

  it("knownTerminalCloseReason が返す 4413 の理由は専用の文言になる（汎用の文言に倒れない）", () => {
    const reason = knownTerminalCloseReason(COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE);
    expect(reason).not.toBeNull();
    expect(collabOperationFailureMessage(reason!)).toBe(
      "共同編集の文書が大きくなりすぎたため、接続を終了しました。",
    );
  });
});
