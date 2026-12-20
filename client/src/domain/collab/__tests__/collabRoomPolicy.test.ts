import {
  collabReconnectDelayMs,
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

  it.each([undefined, 1000, 1006, 4401, 4429, 4400])("%p は再接続しないコードではない", (code) => {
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

it.each([
  [0, 0, 0],
  [1, 1000, 1200],
  [2, 1600, 2400],
  [3, 3200, 4800],
  [4, 6400, 9600],
  [5, 12000, 15000],
  [100, 12000, 15000],
])("失敗 %i 回の再試行は範囲内に一様に分散する", (failures, min, max) => {
  expect(collabReconnectDelayMs(failures, 0)).toBe(min);
  expect(collabReconnectDelayMs(failures, 0.5)).toBe((min + max) / 2);
  expect(collabReconnectDelayMs(failures, 0.999999)).toBe(max);
});
