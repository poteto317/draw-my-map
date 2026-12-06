import * as Y from "yjs";
import type { DocumentGrowth } from "./documentBudget.js";
import { scanUpdate } from "./yjsUpdateScan.js";

/*
 * Worker の Y.Doc に update を適用したときの増え方の見積もり、今の文書の大きさの測定（measureDocumentSize）と、
 * 文書の struct の数（pending の予約を含む）。
 * Yjs の内部構造（store・Item の分割）に依存する部分をここに閉じ、上限の判定は documentBudget.ts が持つ。
 */

/** 分割 1 個あたりの state の増分の見積もり（item の見出し: info・origin・rightOrigin・長さ。設計書「決めたこと」） */
export const SPLIT_STATE_BYTES = 20;

/**
 * Worker の文書で clock の位置にある Item が長さ 2 以上で、その位置で分かれるか。
 * by が "deletion" なら削除済みの Item は分けない（Yjs の readAndApplyDeleteSet は削除済みの struct を分けない）。
 * origin・rightOrigin（by が "origin"）は削除済みでも分ける。
 */
function splitsExistingItem(
  doc: Y.Doc,
  client: number,
  clock: number,
  side: "after" | "before",
  by: "origin" | "deletion",
): boolean {
  if (clock >= Y.getState(doc.store, client)) return false;
  const structs = doc.store.clients.get(client);
  if (!structs) return false;
  const struct = structs[Y.findIndexSS(structs, clock)];
  // Yjs が分けるのは Item だけ（GC は分けない）。長さ 1 は分けられない
  if (!(struct instanceof Y.Item) || struct.length < 2) return false;
  if (by === "deletion" && struct.deleted) return false;
  return side === "after"
    ? clock < struct.id.clock + struct.length - 1 // origin・削除の終わり: 最後以外を指すと後ろで分かれる
    : clock > struct.id.clock; // rightOrigin・削除の始まり: 最初以外を指すと前で分かれる
}

/**
 * update から Worker の文書にすでにある部分を除いた残り（新しい部分）を Y.diffUpdate で取り出し、
 * その新しい部分を scanUpdate で数える（Y.diffUpdate は値を実体化する。数える走査は実体化しない）。
 * 呼び出し側（updateAdmission.judgeUpdateAdmission）は、Y.diffUpdate の前に受けた update 全体を scanUpdate で走査し、
 * 使わない内容の種類と 1 通の中の数を確かめてからこの関数を呼ぶ。
 * lowerBound は decode した後に数える増加（measureNovelGrowth）以下の値（分割を数えないため）。
 * 読めない update・使わない内容の種類では例外を投げる。
 */
export function readNovelUpdate(
  doc: Y.Doc,
  update: Uint8Array,
): { novel: Uint8Array; lowerBound: DocumentGrowth } {
  const novel = Y.diffUpdate(update, Y.encodeStateVector(doc));
  const scan = scanUpdate(novel);
  return { novel, lowerBound: { structs: scan.structs, bytes: novel.byteLength, nested: scan.nested } };
}

/**
 * 新しい部分（readNovelUpdate の novel）を decode して、Worker の文書に適用した後の増分を見積もる。
 * structs = 新しい struct の数 + 分割数、bytes = 新しい部分の byte 数 + 分割数 × SPLIT_STATE_BYTES。
 * 分割数 = Worker の文書の分割（Item の内側を指す origin・rightOrigin・削除範囲の端）
 *        + update の中の分割の上界（長さ 2 以上の Item の（長さ − 1）の合計）。
 * nested は走査の値をそのまま返す（分割で入れ子の値は増えない）。
 * novel を読めなければ例外を投げる。
 */
export function measureNovelGrowth(doc: Y.Doc, novel: Uint8Array, nested: number): DocumentGrowth {
  const { structs, ds } = Y.decodeUpdate(novel);
  let newStructs = 0;
  let splits = 0;
  for (const struct of structs) {
    if (struct instanceof Y.Skip) continue;
    newStructs++;
    if (!(struct instanceof Y.Item)) continue;
    if (struct.length > 1) splits += struct.length - 1;
    const { origin, rightOrigin } = struct;
    if (origin && splitsExistingItem(doc, origin.client, origin.clock, "after", "origin")) splits++;
    if (rightOrigin && splitsExistingItem(doc, rightOrigin.client, rightOrigin.clock, "before", "origin")) {
      splits++;
    }
  }
  for (const [client, deletes] of ds.clients) {
    for (const range of deletes) {
      if (splitsExistingItem(doc, client, range.clock, "before", "deletion")) splits++;
      if (splitsExistingItem(doc, client, range.clock + range.len - 1, "after", "deletion")) splits++;
    }
  }
  return {
    structs: newStructs + splits,
    bytes: novel.byteLength + splits * SPLIT_STATE_BYTES,
    nested,
  };
}

/**
 * 今の文書の encodeStateAsUpdate の byte 数と、その中の入れ子の値の数（documentBudget の measureDocument）。
 * 文書は seed・sync とも scanUpdate を通った内容だけで作られる前提で、state の走査は例外を投げない。
 * encodeStateAsUpdate を作るので重い。必要なときだけ呼ぶ。
 */
export function measureDocumentSize(doc: Y.Doc): { bytes: number; nested: number } {
  const state = Y.encodeStateAsUpdate(doc);
  return { bytes: state.byteLength, nested: scanUpdate(state).nested };
}

type PendingCount = {
  structsUpdate: Uint8Array;
  count: number;
};
const pendingCounts = new WeakMap<Y.Doc, PendingCount>();

/**
 * pending の struct を、解けたときに増えうる数の予約として数える。
 * Item は「長さ + 2」: 自身 1 + origin・rightOrigin による既存の Item の分割 2
 * + 後から届く update に内側を指される分割（長さ − 1）。
 * pending の Item の origin・rightOrigin の先は、受け取った時点の文書にまだ無いことがあり、
 * measureNovelGrowth はその分割を数えられないため（後から届く Item の（長さ − 1）はその時点の判定で一度使われるだけ）。
 * GC は分かれないので 1、Skip は 0。
 * pending は V2 形式で保存される（yjs 13.6 の readUpdateV2）ので decodeUpdateV2 で読む。
 */
function reservePendingStructs(update: Uint8Array): number {
  let reserved = 0;
  for (const struct of Y.decodeUpdateV2(update).structs) {
    if (struct instanceof Y.Skip) continue;
    reserved += struct instanceof Y.Item ? struct.length + 2 : 1;
  }
  return reserved;
}

/**
 * 文書の struct の数。依存の欠けた pending の struct は、解けたときに増えうる数の予約として足す。
 * pending の数は、pendingStructs の update が変わったとき（参照で比べる）だけ数え直す。
 */
export function countDocStructs(doc: Y.Doc): number {
  let total = 0;
  for (const structs of doc.store.clients.values()) total += structs.length;
  // pendingDs は削除範囲だけで struct を持たない（予約は 0）ので見ない。分割は対象が届いた update の（長さ − 1）に収まる
  const structsUpdate = doc.store.pendingStructs?.update ?? null;
  if (!structsUpdate) return total;
  const cached = pendingCounts.get(doc);
  if (cached && cached.structsUpdate === structsUpdate) return total + cached.count;
  const count = reservePendingStructs(structsUpdate);
  pendingCounts.set(doc, { structsUpdate, count });
  return total + count;
}
