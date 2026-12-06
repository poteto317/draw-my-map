import {
  COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE,
  COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE,
  COLLAB_CLOSE_TOO_LARGE,
  isTerminalCollabCloseCode,
  knownTerminalCloseReason,
} from "@/domain/collab/collabRoomPolicy";

describe("isTerminalCollabCloseCode", () => {
  it("4413 は再接続しないコード", () => {
    expect(COLLAB_CLOSE_TOO_LARGE).toBe(4413);
    expect(isTerminalCollabCloseCode(4413)).toBe(true);
  });

  it.each([undefined, 1000, 1006, 4401, 4410, 4429, 4400])("%p は再接続しないコードではない", (code) => {
    expect(isTerminalCollabCloseCode(code)).toBe(false);
  });
});

describe("knownTerminalCloseReason", () => {
  it("document-too-large はそのまま返す", () => {
    expect(knownTerminalCloseReason(COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE)).toBe("document-too-large");
  });

  it("message-too-large はそのまま返す", () => {
    expect(knownTerminalCloseReason(COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE)).toBe("message-too-large");
  });

  it.each(["", "unknown", "Document-Too-Large", "Message-Too-Large", "connection-error"])("%p は知らない理由として null を返す", (reason) => {
    expect(knownTerminalCloseReason(reason)).toBeNull();
  });
});
