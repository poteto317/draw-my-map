import {
  classifyMessage,
  encodeSyncStep1,
  encodeSyncUpdate,
  readSyncUpdatePayload,
} from "../src/yjsProtocol";
import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import * as syncProtocol from "y-protocols/sync";
import * as Y from "yjs";
import { MSG_SYNC } from "../src/constants";

describe("encodeSyncUpdate", () => {
  it("sync update メッセージとして分類できる", () => {
    const doc = new Y.Doc();
    doc.getMap("m").set("k", 1);
    const update = Y.encodeStateAsUpdate(doc);
    const msg = encodeSyncUpdate(update);
    expect(classifyMessage(msg)).toBe("sync");

    const decoder = decoding.createDecoder(msg);
    expect(decoding.readVarUint(decoder)).toBe(MSG_SYNC);
    const encoder = encoding.createEncoder();
    syncProtocol.readSyncMessage(decoder, encoder, new Y.Doc(), null);
  });
});

it.each([[[]], [[0x80]]])("不完全なメッセージ種別 %j を unknown として扱う", (bytes) => {
  expect(classifyMessage(Uint8Array.from(bytes))).toBe("unknown");
});

function syncMessage(syncType: number, payload: Uint8Array): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_SYNC);
  encoding.writeVarUint(encoder, syncType);
  encoding.writeVarUint8Array(encoder, payload);
  return encoding.toUint8Array(encoder);
}

describe("readSyncUpdatePayload", () => {
  const source = new Y.Doc();
  source.getMap("m").set("k", 1);
  const update = Y.encodeStateAsUpdate(source);

  it("step1 は null を返す", () => {
    expect(readSyncUpdatePayload(encodeSyncStep1(new Y.Doc()))).toBeNull();
  });

  it("step2 と update は中の update を返す", () => {
    expect(readSyncUpdatePayload(syncMessage(syncProtocol.messageYjsSyncStep2, update))).toEqual(update);
    expect(readSyncUpdatePayload(encodeSyncUpdate(update))).toEqual(update);
  });

  it.each([
    ["sync 種別が無い", Uint8Array.of(MSG_SYNC)],
    ["未知の sync 種別", Uint8Array.of(MSG_SYNC, 9)],
    ["長さが足りない", Uint8Array.of(MSG_SYNC, 2, 5, 1)],
  ])("%s メッセージで例外を投げる", (_label, data) => {
    expect(() => readSyncUpdatePayload(data)).toThrow();
  });
});
