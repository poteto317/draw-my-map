import {
  classifyMessage,
  createAwareness,
  encodeAwarenessEntries,
  encodeAwarenessUpdate,
  encodeSyncStep1,
  encodeSyncUpdate,
  handleAwarenessMessage,
  handleSyncMessage,
  readAwarenessEntries,
  readSyncUpdatePayload,
} from "../src/yjsProtocol";
import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import * as syncProtocol from "y-protocols/sync";
import * as Y from "yjs";
import { MSG_AWARENESS, MSG_SYNC } from "../src/constants";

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

/** awareness メッセージを手で組む（state は JSON.stringify する。状態の JSON をそのまま書きたいときは stateJson） */
function awarenessMessage(
  entries: Array<{ clientID: number; clock: number; state?: unknown; stateJson?: string }>,
): Uint8Array {
  const inner = encoding.createEncoder();
  encoding.writeVarUint(inner, entries.length);
  for (const entry of entries) {
    encoding.writeVarUint(inner, entry.clientID);
    encoding.writeVarUint(inner, entry.clock);
    encoding.writeVarString(inner, entry.stateJson ?? JSON.stringify(entry.state ?? null));
  }
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_AWARENESS);
  encoding.writeVarUint8Array(encoder, encoding.toUint8Array(inner));
  return encoding.toUint8Array(encoder);
}

/** 後ろに余分な byte を持つ ArrayBuffer の subarray として data を返す（subarray の外を読まないことを確かめる） */
function withTrailingBytes(data: Uint8Array): Uint8Array {
  const padded = new Uint8Array(data.length + 64).fill(0x7f);
  padded.set(data);
  return padded.subarray(0, data.length);
}

describe("readAwarenessEntries・encodeAwarenessEntries", () => {
  const state = { userId: "u", selectedNodeIds: [1, 2], viewportCenter: { x: 1, y: 2 } };
  /** Awareness は状態の期限切れを確かめる interval を持つので、テストの後に destroy する */
  const awarenesses: Array<ReturnType<typeof createAwareness>> = [];
  function newAwareness() {
    const awareness = createAwareness(new Y.Doc());
    awarenesses.push(awareness);
    return awareness;
  }
  afterEach(() => {
    for (const awareness of awarenesses.splice(0)) awareness.doc.destroy();
  });

  /** 状態ありの a と状態 null の b を持つ awareness メッセージ */
  function twoClientMessage() {
    const awarenessA = newAwareness();
    const awarenessB = newAwareness();
    awarenessA.setLocalState(state);
    awarenessB.setLocalState(null);
    const a = awarenessA.clientID;
    const b = awarenessB.clientID;
    handleAwarenessMessage(awarenessA, encodeAwarenessUpdate(awarenessB, [b]));
    const message = encodeAwarenessUpdate(awarenessA, [a, b]);
    return { message, a, b, clockA: awarenessA.meta.get(a)!.clock, clockB: awarenessA.meta.get(b)!.clock };
  }

  it("y-protocols の項目を読む", () => {
    const { message, a, b, clockA, clockB } = twoClientMessage();
    expect(readAwarenessEntries(message)).toEqual([
      { clientID: a, clock: clockA, stateJson: JSON.stringify(state), hasState: true, nested: 8 },
      { clientID: b, clock: clockB, stateJson: "null", hasState: false, nested: 0 },
    ]);
  });

  it("入れ子の値を object・array と object のキーで数える", () => {
    expect(
      readAwarenessEntries(awarenessMessage([{ clientID: 1, clock: 1, state: { a: [{}, {}, {}] } }]))[0],
    ).toMatchObject({ hasState: true, nested: 6 });
    expect(readAwarenessEntries(awarenessMessage([{ clientID: 1, clock: 1, state: "text" }]))[0]).toMatchObject({
      hasState: true,
      nested: 0,
    });
    expect(readAwarenessEntries(awarenessMessage([{ clientID: 1, clock: 1, state: 5 }]))[0]).toMatchObject({
      hasState: true,
      nested: 0,
    });
  });

  it("作り直したメッセージを y-protocols で適用できる", () => {
    const { message, a, b, clockA } = twoClientMessage();
    const entries = readAwarenessEntries(message);

    const target = newAwareness();
    handleAwarenessMessage(target, encodeAwarenessEntries(entries.filter((entry) => entry.hasState)));
    expect(target.getStates().get(a)).toEqual(state);
    expect(target.meta.get(a)!.clock).toBe(clockA);
    expect(target.getStates().has(b)).toBe(false);
    expect(target.meta.has(b)).toBe(false);

    expect(encodeAwarenessEntries(entries)).toEqual(message);
  });

  it("途中で切れたメッセージで例外を投げる", () => {
    const { message } = twoClientMessage();
    expect(() => readAwarenessEntries(withTrailingBytes(message))).not.toThrow();
    for (let i = 0; i < message.length; i += 1) {
      expect(() => readAwarenessEntries(withTrailingBytes(message.subarray(0, i)))).toThrow();
    }
  });

  it("状態が JSON として読めないメッセージで例外を投げる", () => {
    expect(() => readAwarenessEntries(awarenessMessage([{ clientID: 1, clock: 1, stateJson: "{" }]))).toThrow();
  });

  it("種類が awareness でないメッセージで例外を投げる", () => {
    expect(() => readAwarenessEntries(Uint8Array.of(MSG_SYNC, 0))).toThrow();
  });

  /** 項目 1 個（clientID 1・clock 1）で、状態の長さと byte 列を直接書いた inner と、その後ろに外側の byte を足した awareness メッセージ */
  function rawStateMessage(stateLength: number, stateBytes: number[], outerTrailing: number[] = []): Uint8Array {
    const inner = Uint8Array.of(1, 1, 1, stateLength, ...stateBytes);
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MSG_AWARENESS);
    encoding.writeVarUint8Array(encoder, inner);
    encoding.writeUint8Array(encoder, Uint8Array.from(outerTrailing));
    return encoding.toUint8Array(encoder);
  }
  const utf8 = (text: string) => Array.from(new TextEncoder().encode(text));

  it("状態の長さが内側の update の外（外側の後ろの byte）にはみ出すメッセージで例外を投げる", () => {
    // 内側の "nul" の後ろに外側の "l" があり、内側の外まで読むと "null" として読めてしまう
    const message = rawStateMessage(4, utf8("nul"), utf8("l"));
    expect(() => readAwarenessEntries(withTrailingBytes(message))).toThrow();
    // 長さの確認が無く subarray で切り詰めると、"null" のまま JSON として読めてしまう
    expect(() => readAwarenessEntries(withTrailingBytes(rawStateMessage(5, utf8("null"))))).toThrow();
  });

  it("状態の先頭に BOM があるメッセージで例外を投げる（y-protocols と同じく BOM を落とさない）", () => {
    const bytes = [0xef, 0xbb, 0xbf, ...utf8("null")];
    expect(() => readAwarenessEntries(rawStateMessage(bytes.length, bytes))).toThrow();
  });

  it("状態が不正な UTF-8 のメッセージで例外を投げる", () => {
    expect(() => readAwarenessEntries(rawStateMessage(3, [0x22, 0xff, 0x22]))).toThrow();
  });
});

describe("適用の origin", () => {
  it("handleSyncMessage は渡した origin で文書に適用する", () => {
    const source = new Y.Doc();
    source.getMap("m").set("k", 1);
    const doc = new Y.Doc();
    const origins: unknown[] = [];
    doc.on("update", (_update: Uint8Array, origin: unknown) => origins.push(origin));
    const origin = {};

    handleSyncMessage(doc, encodeSyncUpdate(Y.encodeStateAsUpdate(source)), origin);
    source.destroy();
    doc.destroy();

    expect(origins).toHaveLength(1);
    expect(origins[0]).toBe(origin);
  });

  it("handleAwarenessMessage は渡した origin で awareness に適用する", () => {
    const awareness = createAwareness(new Y.Doc());
    const origins: unknown[] = [];
    awareness.on("update", (_changes: unknown, origin: unknown) => origins.push(origin));
    const origin = {};

    try {
      handleAwarenessMessage(awareness, awarenessMessage([{ clientID: 1, clock: 1, state: { name: "a" } }]), origin);
      expect(origins).toHaveLength(1);
      expect(origins[0]).toBe(origin);
    } finally {
      awareness.doc.destroy();
    }
  });
});
