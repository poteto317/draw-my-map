import * as decoding from "lib0/decoding";
import * as Y from "yjs";

/** update を実体化せずに読み通して数えた値 */
export type UpdateScan = {
  /** GC と Item の数（Skip は数えない） */
  structs: number;
  /** ContentAny の中の object・array の数と object のキーの数の合計 */
  nested: number;
  /** struct ごとの値の数（入れ子の中まで数えた値と object のキー）の最大 */
  maxStructValues: number;
  /** 削除範囲の数 */
  deleteRanges: number;
};

/** info の下位 5 bit（内容の番号） */
const CONTENT_REF_BITS = 31;
const BIT_PARENT_SUB = 32;
const BIT_RIGHT_ORIGIN = 64;
const BIT_ORIGIN = 128;
const SKIP_INFO = 10;

const CONTENT_DELETED = 1;
const CONTENT_TYPE = 7;
const CONTENT_ANY = 8;
/** ContentType の型番号のうち Y.Map */
const TYPE_REF_MAP = 1;

/** lib0 の writeAny のタグ */
const ANY_UNDEFINED = 127;
const ANY_NULL = 126;
const ANY_INTEGER = 125;
const ANY_FLOAT32 = 124;
const ANY_FLOAT64 = 123;
const ANY_BIGINT64 = 122;
const ANY_FALSE = 121;
const ANY_TRUE = 120;
const ANY_STRING = 119;
const ANY_OBJECT = 118;
const ANY_ARRAY = 117;
const ANY_BYTES = 116;

/** 1 byte を読む（lib0 の readUint8 は末尾を越えても例外を投げないため、境界を自分で確かめる） */
function readByte(decoder: decoding.Decoder): number {
  if (decoder.pos >= decoder.arr.length) throw new Error("unexpected-end");
  return decoding.readUint8(decoder);
}

function skipBytes(decoder: decoding.Decoder, length: number): void {
  if (length > decoder.arr.length - decoder.pos) throw new Error("unexpected-end");
  decoder.pos += length;
}

/** 長さ付きの byte 列（文字列・キー・Uint8Array）を、中身を読まずに飛ばす */
function skipVarBytes(decoder: decoding.Decoder): void {
  skipBytes(decoder, decoding.readVarUint(decoder));
}

/** lib0 の readVarInt は 1 byte 目を境界の確認なしで読むため、先に確かめる（2 byte 目以降は lib0 が確かめる） */
function skipVarIntChecked(decoder: decoding.Decoder): void {
  if (decoder.pos >= decoder.arr.length) throw new Error("unexpected-end");
  decoding.readVarInt(decoder);
}

/**
 * ContentAny の値を 1 つ、明示的なスタックでたどって読み飛ばす。
 * 返り値は値の数（入れ子の中まで数えた値と object のキー）と、object・array とキーの数。
 */
function skipAnyValue(decoder: decoding.Decoder): { values: number; nested: number } {
  let values = 0;
  let nested = 0;
  /** 残りの読む数。kind が "pair" なら キーと値の組、"value" なら値 */
  const stack: { kind: "value" | "pair"; remaining: number }[] = [{ kind: "value", remaining: 1 }];
  while (stack.length > 0) {
    const top = stack[stack.length - 1];
    if (top.remaining === 0) {
      stack.pop();
      continue;
    }
    top.remaining -= 1;
    if (top.kind === "pair") {
      skipVarBytes(decoder);
      nested += 1;
      values += 1;
    }
    const tag = readByte(decoder);
    values += 1;
    switch (tag) {
      case ANY_UNDEFINED:
      case ANY_NULL:
      case ANY_FALSE:
      case ANY_TRUE:
        break;
      case ANY_INTEGER:
        skipVarIntChecked(decoder);
        break;
      case ANY_FLOAT32:
        skipBytes(decoder, 4);
        break;
      case ANY_FLOAT64:
      case ANY_BIGINT64:
        skipBytes(decoder, 8);
        break;
      case ANY_STRING:
      case ANY_BYTES:
        skipVarBytes(decoder);
        break;
      case ANY_OBJECT:
        nested += 1;
        stack.push({ kind: "pair", remaining: decoding.readVarUint(decoder) });
        break;
      case ANY_ARRAY:
        nested += 1;
        stack.push({ kind: "value", remaining: decoding.readVarUint(decoder) });
        break;
      default:
        throw new Error("unsupported-any-tag");
    }
  }
  return { values, nested };
}

/**
 * Yjs の V1 の update を、値を実体化せずに読み通して数える（yjs 13.6.33 の lazyStructReaderGenerator と同じ読み方）。
 * 地図の Y.Doc が使う内容（ContentDeleted・ContentAny・Y.Map の ContentType）以外、途中で切れた update では例外を投げる。
 * 文字列と byte 列は長さだけ読んで飛ばす（readAny・readVarString は呼ばない）。
 * yjs・lib0 の版を上げるときは tests/yjsUpdateScan.test.ts（Y.decodeUpdate の数と一致するか）で確かめる。
 * 許す内容の種類を変えるときは client/src/domain/collab/__tests__/mapDocumentYjsContentKinds.test.ts の一覧も合わせる。
 */
export function scanUpdate(update: Uint8Array): UpdateScan {
  const rest = new Y.UpdateDecoderV1(decoding.createDecoder(update)).restDecoder;
  let structs = 0;
  let nested = 0;
  let maxStructValues = 0;
  let deleteRanges = 0;

  const numOfStateUpdates = decoding.readVarUint(rest);
  for (let i = 0; i < numOfStateUpdates; i += 1) {
    const numberOfStructs = decoding.readVarUint(rest);
    decoding.readVarUint(rest); // client
    decoding.readVarUint(rest); // clock
    for (let j = 0; j < numberOfStructs; j += 1) {
      const info = readByte(rest);
      if (info === SKIP_INFO) {
        decoding.readVarUint(rest); // 長さ
        continue;
      }
      structs += 1;
      const contentRef = info & CONTENT_REF_BITS;
      if (contentRef === 0) {
        decoding.readVarUint(rest); // GC の長さ
        continue;
      }
      if (info & BIT_ORIGIN) {
        decoding.readVarUint(rest);
        decoding.readVarUint(rest);
      }
      if (info & BIT_RIGHT_ORIGIN) {
        decoding.readVarUint(rest);
        decoding.readVarUint(rest);
      }
      // origin と rightOrigin が両方無いときだけ親と parentSub が書かれている（yjs の cantCopyParentInfo）
      if ((info & (BIT_ORIGIN | BIT_RIGHT_ORIGIN)) === 0) {
        if (decoding.readVarUint(rest) === 1) {
          skipVarBytes(rest); // 親の名前
        } else {
          decoding.readVarUint(rest);
          decoding.readVarUint(rest);
        }
        if (info & BIT_PARENT_SUB) skipVarBytes(rest);
      }
      switch (contentRef) {
        case CONTENT_DELETED:
          decoding.readVarUint(rest);
          break;
        case CONTENT_TYPE:
          if (decoding.readVarUint(rest) !== TYPE_REF_MAP) throw new Error("unsupported-content");
          break;
        case CONTENT_ANY: {
          const count = decoding.readVarUint(rest);
          let structValues = 0;
          for (let k = 0; k < count; k += 1) {
            const value = skipAnyValue(rest);
            structValues += value.values;
            nested += value.nested;
          }
          maxStructValues = Math.max(maxStructValues, structValues);
          break;
        }
        default:
          throw new Error("unsupported-content");
      }
    }
  }

  const numClients = decoding.readVarUint(rest);
  for (let i = 0; i < numClients; i += 1) {
    decoding.readVarUint(rest); // client
    const numberOfDeletes = decoding.readVarUint(rest);
    deleteRanges += numberOfDeletes;
    for (let j = 0; j < numberOfDeletes; j += 1) {
      decoding.readVarUint(rest); // clock
      decoding.readVarUint(rest); // len
    }
  }

  return { structs, nested, maxStructValues, deleteRanges };
}
