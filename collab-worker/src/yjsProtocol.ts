import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import * as awarenessProtocol from "y-protocols/awareness";
import * as syncProtocol from "y-protocols/sync";
import * as Y from "yjs";
import { MSG_AWARENESS, MSG_SYNC } from "./constants.js";

export function createRoomDoc(): Y.Doc {
  return new Y.Doc();
}

export function applySeedUpdate(doc: Y.Doc, update: Uint8Array): void {
  Y.applyUpdate(doc, update, "seed");
}

export function encodeStateAsUpdate(doc: Y.Doc): Uint8Array {
  return Y.encodeStateAsUpdate(doc);
}

export function createAwareness(doc: Y.Doc): awarenessProtocol.Awareness {
  return new awarenessProtocol.Awareness(doc);
}

/** 新規接続向け: sync step1 */
export function encodeSyncStep1(doc: Y.Doc): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_SYNC);
  syncProtocol.writeSyncStep1(encoder, doc);
  return encoding.toUint8Array(encoder);
}

/** 文書 update を sync メッセージに包む（純変換） */
export function encodeSyncUpdate(update: Uint8Array): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_SYNC);
  syncProtocol.writeUpdate(encoder, update);
  return encoding.toUint8Array(encoder);
}

export type InboundMessageKind = "sync" | "awareness" | "unknown";

export function classifyMessage(data: Uint8Array): InboundMessageKind {
  try {
    const decoder = decoding.createDecoder(data);
    const type = decoding.readVarUint(decoder);
    if (type === MSG_SYNC) return "sync";
    if (type === MSG_AWARENESS) return "awareness";
    return "unknown";
  } catch {
    return "unknown";
  }
}

/**
 * クライアント sync メッセージを適用し、応答バイナリ（あれば）を返す。
 */
export function handleSyncMessage(
  doc: Y.Doc,
  data: Uint8Array,
  origin: unknown = null,
): Uint8Array | null {
  const decoder = decoding.createDecoder(data);
  decoding.readVarUint(decoder); // type
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_SYNC);
  const messageType = syncProtocol.readSyncMessage(decoder, encoder, doc, origin);
  // step2 や update の応答が空なら送らない
  if (encoding.length(encoder) > 1) {
    return encoding.toUint8Array(encoder);
  }
  // messageType 未使用だが read 副作用のため参照
  void messageType;
  return null;
}

/** 前提の内容が届くのを待っている更新（構造・削除）が文書にあるか */
export function hasPendingUpdate(doc: Y.Doc): boolean {
  return doc.store.pendingStructs !== null || doc.store.pendingDs !== null;
}

/**
 * sync メッセージが step2・update なら中の update を返し、step1 なら null を返す。
 * 読めない・未知の sync 種別なら例外を投げる（呼び出し側で invalid-message として捨てる）。
 */
export function readSyncUpdatePayload(data: Uint8Array): Uint8Array | null {
  const decoder = decoding.createDecoder(data);
  decoding.readVarUint(decoder); // MSG_SYNC
  const syncType = decoding.readVarUint(decoder);
  if (syncType === syncProtocol.messageYjsSyncStep1) return null;
  if (
    syncType === syncProtocol.messageYjsSyncStep2 ||
    syncType === syncProtocol.messageYjsUpdate
  ) {
    return decoding.readVarUint8Array(decoder);
  }
  throw new Error("unknown-sync-message");
}

export function handleAwarenessMessage(
  awareness: awarenessProtocol.Awareness,
  data: Uint8Array,
  origin: unknown = null,
): void {
  const decoder = decoding.createDecoder(data);
  decoding.readVarUint(decoder);
  awarenessProtocol.applyAwarenessUpdate(
    awareness,
    decoding.readVarUint8Array(decoder),
    origin,
  );
}

export function encodeAwarenessUpdate(
  awareness: awarenessProtocol.Awareness,
  changedClients: number[],
): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_AWARENESS);
  encoding.writeVarUint8Array(
    encoder,
    awarenessProtocol.encodeAwarenessUpdate(awareness, changedClients),
  );
  return encoding.toUint8Array(encoder);
}

/** awareness メッセージの 1 項目（状態は JSON 文字列のまま持つ。JSON.parse の結果は返さない） */
export type AwarenessEntry = {
  clientID: number;
  clock: number;
  stateJson: string;
  /** 状態が null でない */
  hasState: boolean;
  /** 状態の入れ子の値の数（object・array と object のキー） */
  nested: number;
};

/** lib0 の utf8TextDecoder と同じ設定にして、y-protocols（readVarString）と受理する状態の範囲をそろえる */
const strictUtf8Decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/**
 * 長さ len の byte 列を decoder の配列の内側から取り出す。
 * subarray の外（同じ ArrayBuffer の後ろ）を読まないことを lib0 の版に頼らず、ここで確かめる（lib0 0.2.120 の readUint8Array も確かめている）。
 */
function readBoundedBytes(decoder: decoding.Decoder, len: number): Uint8Array {
  if (len > decoder.arr.length - decoder.pos) {
    throw new Error("unexpected-end-of-awareness-message");
  }
  const bytes = decoder.arr.subarray(decoder.pos, decoder.pos + len);
  decoder.pos += len;
  return bytes;
}

/** JSON の値の入れ子の値の数（array は 1、null でない object は 1 とキーの数）を明示的なスタックで数える */
function countNestedValues(value: unknown): number {
  let count = 0;
  const stack: unknown[] = [value];
  while (stack.length > 0) {
    const current = stack.pop();
    if (Array.isArray(current)) {
      count += 1;
      for (const item of current) stack.push(item);
    } else if (current !== null && typeof current === "object") {
      const values = Object.values(current);
      count += 1 + values.length;
      for (const item of values) stack.push(item);
    }
  }
  return count;
}

/**
 * awareness メッセージ（MSG_AWARENESS ＋ varUint8Array の update）の項目を読む（y-protocols 1.0.7 と同じ形式）。
 * 状態は JSON.parse して null かを見て入れ子の値を数え、結果は捨てる。
 * 長さが足りない・JSON として読めない・種類が awareness でないときは例外を投げる。
 */
export function readAwarenessEntries(data: Uint8Array): AwarenessEntry[] {
  const outer = decoding.createDecoder(data);
  if (decoding.readVarUint(outer) !== MSG_AWARENESS) {
    throw new Error("not-awareness-message");
  }
  const update = readBoundedBytes(outer, decoding.readVarUint(outer));
  const decoder = decoding.createDecoder(update);
  const count = decoding.readVarUint(decoder);
  const entries: AwarenessEntry[] = [];
  for (let i = 0; i < count; i += 1) {
    const clientID = decoding.readVarUint(decoder);
    const clock = decoding.readVarUint(decoder);
    const stateJson = strictUtf8Decoder.decode(
      readBoundedBytes(decoder, decoding.readVarUint(decoder)),
    );
    const state: unknown = JSON.parse(stateJson);
    entries.push({
      clientID,
      clock,
      stateJson,
      hasState: state !== null,
      nested: countNestedValues(state),
    });
  }
  return entries;
}

/** 項目から awareness メッセージ（MSG_AWARENESS 付き）を作り直す。stateJson はそのまま書く */
export function encodeAwarenessEntries(entries: readonly AwarenessEntry[]): Uint8Array {
  const inner = encoding.createEncoder();
  encoding.writeVarUint(inner, entries.length);
  for (const entry of entries) {
    encoding.writeVarUint(inner, entry.clientID);
    encoding.writeVarUint(inner, entry.clock);
    encoding.writeVarString(inner, entry.stateJson);
  }
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_AWARENESS);
  encoding.writeVarUint8Array(encoder, encoding.toUint8Array(inner));
  return encoding.toUint8Array(encoder);
}

export { awarenessProtocol, Y };
