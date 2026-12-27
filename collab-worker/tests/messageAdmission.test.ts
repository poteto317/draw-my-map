import { jest } from "@jest/globals";
import * as encoding from "lib0/encoding";
import * as syncProtocol from "y-protocols/sync";
import { createAwarenessOwnership } from "../src/awarenessOwnership";
import {
  COLLAB_MAX_AWARENESS_MESSAGE_BYTES,
  COLLAB_MAX_AWARENESS_STATE_NESTED,
  COLLAB_MAX_DOC_NESTED_VALUES,
  COLLAB_MAX_SYNC_STEP1_BYTES,
  MSG_AWARENESS,
  MSG_SYNC,
} from "../src/constants";
import type { DocumentBudget } from "../src/documentBudget";
import { judgeAwarenessMessage, judgeSyncMessage } from "../src/messageAdmission";
import { encodeSyncUpdate, readAwarenessEntries, Y } from "../src/yjsProtocol";

const ROOM_CLIENT_ID = 900;

/** awareness メッセージを項目から作る。state は JSON 文字列のまま渡す */
function awarenessMessage(entries: Array<{ clientID: number; stateJson: string }>): Uint8Array {
  const inner = encoding.createEncoder();
  encoding.writeVarUint(inner, entries.length);
  for (const { clientID, stateJson } of entries) {
    encoding.writeVarUint(inner, clientID);
    encoding.writeVarUint(inner, 1);
    encoding.writeVarString(inner, stateJson);
  }
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_AWARENESS);
  encoding.writeVarUint8Array(encoder, encoding.toUint8Array(inner));
  return encoding.toUint8Array(encoder);
}

/** 全体がちょうど totalBytes の awareness メッセージ */
function awarenessOfSize(totalBytes: number): Uint8Array {
  const messageOf = (pad: number) =>
    awarenessMessage([{ clientID: 101, stateJson: JSON.stringify("x".repeat(pad)) }]);
  const message = messageOf(totalBytes - (messageOf(totalBytes).byteLength - totalBytes));
  expect(message.byteLength).toBe(totalBytes);
  return message;
}

/** 入れ子の値の数がちょうど count の状態 */
function nestedState(count: number): string {
  return JSON.stringify(Array.from({ length: count - 1 }, () => []));
}

describe("judgeAwarenessMessage", () => {
  function judge(data: Uint8Array) {
    const session = { userId: "alice" };
    const ownership = createAwarenessOwnership<typeof session>();
    return judgeAwarenessMessage({ data, session, ownership, roomClientId: ROOM_CLIENT_ID });
  }

  it("大きさはちょうど上限なら通し、1 byte 超えると awareness-too-large", () => {
    expect(judge(awarenessOfSize(COLLAB_MAX_AWARENESS_MESSAGE_BYTES)).kind).toBe("apply");
    expect(judge(awarenessOfSize(COLLAB_MAX_AWARENESS_MESSAGE_BYTES + 1)))
      .toEqual({ kind: "drop", logReason: "awareness-too-large" });
  });

  it("読めない本文は invalid-message", () => {
    expect(judge(awarenessMessage([{ clientID: 101, stateJson: "{" }])))
      .toEqual({ kind: "drop", logReason: "invalid-message" });
  });

  it("大きさの超過と読めない本文が重なれば awareness-too-large", () => {
    const stateJson = `{${"x".repeat(COLLAB_MAX_AWARENESS_MESSAGE_BYTES)}`;
    expect(judge(awarenessMessage([{ clientID: 101, stateJson }])))
      .toEqual({ kind: "drop", logReason: "awareness-too-large" });
  });

  it("状態の入れ子はちょうど上限なら通し、1 つ超えると awareness-too-large", () => {
    const atLimit = nestedState(COLLAB_MAX_AWARENESS_STATE_NESTED);
    const overLimit = nestedState(COLLAB_MAX_AWARENESS_STATE_NESTED + 1);
    expect(judge(awarenessMessage([{ clientID: 101, stateJson: atLimit }])).kind).toBe("apply");
    expect(judge(awarenessMessage([{ clientID: 101, stateJson: overLimit }])))
      .toEqual({ kind: "drop", logReason: "awareness-too-large" });
  });

  it("状態付きの項目をすべて落とすと awareness-client-limit", () => {
    expect(judge(awarenessMessage([{ clientID: ROOM_CLIENT_ID, stateJson: "{}" }])))
      .toEqual({ kind: "drop", logReason: "awareness-client-limit" });
  });

  it("持っていない clientID の null だけなら、理由なしで落とす", () => {
    expect(judge(awarenessMessage([{ clientID: 101, stateJson: "null" }])))
      .toEqual({ kind: "drop", logReason: null });
  });

  it("一部を落とすと、通す項目だけで作り直す", () => {
    const verdict = judge(awarenessMessage([
      { clientID: 101, stateJson: '{"name":"a"}' },
      { clientID: ROOM_CLIENT_ID, stateJson: "{}" },
    ]));
    expect(verdict).toMatchObject({ kind: "apply", claim: 101, rejectedState: true });
    if (verdict.kind !== "apply") return;
    expect(readAwarenessEntries(verdict.message))
      .toEqual([expect.objectContaining({ clientID: 101, clock: 1, stateJson: '{"name":"a"}' })]);
  });

  it("すべて通すなら、受け取った配列をそのまま返す", () => {
    const data = awarenessMessage([{ clientID: 101, stateJson: '{"name":"a"}' }]);
    const verdict = judge(data);
    expect(verdict).toMatchObject({ kind: "apply", claim: 101, rejectedState: false });
    if (verdict.kind !== "apply") return;
    expect(verdict.message).toBe(data);
  });
});

/** 全体がちょうど totalBytes の step1（中の state vector は読まれない） */
function step1OfSize(totalBytes: number): Uint8Array {
  const data = new Uint8Array(totalBytes);
  data[0] = MSG_SYNC;
  data[1] = syncProtocol.messageYjsSyncStep1;
  return data;
}

function updateWith(value: unknown): Uint8Array {
  const doc = new Y.Doc();
  doc.getMap("map").set("key", value);
  const update = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return update;
}

describe("judgeSyncMessage", () => {
  function setup(admitted: boolean) {
    const doc = new Y.Doc();
    const admit = jest.fn<DocumentBudget["admit"]>().mockReturnValue(admitted);
    const judge = (data: Uint8Array) => judgeSyncMessage({ doc, documentBudget: { admit }, data });
    return { doc, admit, judge };
  }

  it("step1 はちょうど上限なら文書の枠を見ずに通し、1 byte 超えると message-too-large", () => {
    const { admit, judge } = setup(false);
    expect(judge(step1OfSize(COLLAB_MAX_SYNC_STEP1_BYTES))).toBe("admit");
    expect(judge(step1OfSize(COLLAB_MAX_SYNC_STEP1_BYTES + 1))).toBe("message-too-large");
    expect(admit).not.toHaveBeenCalled();
  });

  it("1 通の中の数が上限を超える update は、文書の枠を見ずに message-too-large", () => {
    const { admit, judge } = setup(true);
    const value = Array.from({ length: COLLAB_MAX_DOC_NESTED_VALUES }, () => ({}));
    expect(judge(encodeSyncUpdate(updateWith(value)))).toBe("message-too-large");
    expect(admit).not.toHaveBeenCalled();
  });

  it("文書の枠に入らない update は document-too-large", () => {
    expect(setup(false).judge(encodeSyncUpdate(updateWith("a")))).toBe("document-too-large");
  });

  it("途中で切れた update と未知の種別は invalid-message", () => {
    const { judge } = setup(true);
    expect(judge(encodeSyncUpdate(updateWith("a")).slice(0, -1))).toBe("invalid-message");
    expect(judge(Uint8Array.of(MSG_SYNC, 9))).toBe("invalid-message");
  });

  it("枠に入る update は、今の文書に無い分で判定して admit を返し、文書には適用しない", () => {
    const { doc, admit, judge } = setup(true);
    const update = updateWith("a");
    expect(judge(encodeSyncUpdate(update))).toBe("admit");
    expect(admit.mock.calls[0]![0].structs).toBe(1);
    expect(doc.getMap("map").size).toBe(0);

    Y.applyUpdate(doc, update);
    expect(judge(encodeSyncUpdate(update))).toBe("admit");
    expect(admit.mock.calls[1]![0].structs).toBe(0);
  });
});
