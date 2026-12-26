import { assertNodesEditable, isRejectedByLock } from "@/domain/nodes/nodeEditLock";
import { NODE_LOCKED_MESSAGE } from "@/domain/nodes/nodeEditMessages";
import { nameComparisonKey } from "@/domain/shared/nameComparisonKey";
import { normalizeSingleLineName } from "@/domain/shared/normalizeSingleLineName";
import type { Node } from "@/types/node";

// 1 ノードに付けられるタグの件数の上限
export const NODE_TAGS_MAX_COUNT = 10;
// タグ名の長さの上限（string.length。空白をまとめた後の値に掛ける）
export const NODE_TAG_MAX_LENGTH = 30;
// 入力の長さの先行判定（前後の空白を削った後の length）。巨大な入力で空白のまとめなどの処理をしない（L-443）
export const NODE_TAG_INPUT_MAX_LENGTH = 256;

export type NodeTagNameFailureReason = "empty" | "too-long" | "invalid";

export type NodeTagNameResult =
  | { ok: true; name: string }
  | { ok: false; reason: NodeTagNameFailureReason };

export type AddNodeTagFailureReason =
  | NodeTagNameFailureReason
  | "node-missing"
  | "duplicate"
  | "too-many"
  | "locked";

export type AddNodeTagResult =
  | { ok: true; nodes: Node[] }
  | { ok: false; reason: AddNodeTagFailureReason };

// useNodes.addNodeTag の戻り値（ノード配列を含めない。AddNodeLinkOutcome と同じ分け方）
export type AddNodeTagOutcome =
  | { ok: true }
  | { ok: false; reason: AddNodeTagFailureReason };

// タグ名の入力を、保存する名前にする
export function normalizeNodeTagName(input: string): NodeTagNameResult {
  return normalizeSingleLineName(input, {
    inputMaxLength: NODE_TAG_INPUT_MAX_LENGTH,
    maxLength: NODE_TAG_MAX_LENGTH,
    countLength: (value) => value.length,
  });
}

// 同じタグとみなすもの（nameComparisonKey が同じ）は、最初に出てきたものを残して除く（順と表記は最初のもの。元の並びは変えない）。
// 統合の連結（nodeMerge.ts）と保存データの検証（mapDocumentNodeTags.ts）が使う
export function uniqueNodeTags(tags: readonly string[]): string[] {
  const keys = new Set<string>();
  const unique: string[] = [];
  for (const tag of tags) {
    const key = nameComparisonKey(tag);
    if (keys.has(key)) continue;
    keys.add(key);
    unique.push(tag);
  }
  return unique;
}

// 2 つのタグの並びが同じか（要素ごと。順も区別する）。undefined は空の並びと同じに扱う
export function areNodeTagsEqual(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  const left = a ?? [];
  const right = b ?? [];
  return left.length === right.length && left.every((tag, index) => tag === right[index]);
}

// 利用者向けの失敗の文言。empty は部品が文言を出さないので取らない
export function formatNodeTagFailure(reason: Exclude<AddNodeTagFailureReason, "empty">): string {
  switch (reason) {
    case "too-long":
      return `タグ名が長すぎます（${NODE_TAG_MAX_LENGTH} 文字まで）。`;
    case "invalid":
      return "タグ名に使えない文字が含まれています。";
    case "duplicate":
      return "同じタグがすでに追加されています。";
    case "too-many":
      return `タグは 1 つのノードに ${NODE_TAGS_MAX_COUNT} 件まで追加できます。`;
    case "node-missing":
      return "ノードが見つかりません。";
    case "locked":
      return NODE_LOCKED_MESSAGE;
    default: {
      const unreachable: never = reason;
      return unreachable;
    }
  }
}

// ノードのタグを tags にしたノードを返す（元のノードは変えない）。undefined・空の並びなら tags のキーごと外す
// （空配列や tags: undefined を残さない）。値の検証はしない（呼び出し側の責務）
export function withNodeTags(node: Node, tags: readonly string[] | undefined): Node {
  if (tags !== undefined && tags.length > 0) return { ...node, tags };
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- 分割代入で tags を除外するため
  const { tags: _removed, ...rest } = node;
  return rest;
}

// 1 ノードのタグの末尾に 1 件足す。検査の順: node-missing → タグ名の検査 → duplicate（nameComparisonKey が同じ）→ too-many。
// 成功時は対象のノードだけを新しいオブジェクトにし、ほかのノードは同じ参照のまま返す
export function addNodeTag(nodes: readonly Node[], id: number, input: string): AddNodeTagResult {
  const target = nodes.find((node) => node.id === id);
  if (target === undefined) return { ok: false, reason: "node-missing" };
  if (isRejectedByLock([id], nodes)) return { ok: false, reason: "locked" };
  const normalized = normalizeNodeTagName(input);
  if (!normalized.ok) return normalized;
  const current = target.tags ?? [];
  const key = nameComparisonKey(normalized.name);
  if (current.some((tag) => nameComparisonKey(tag) === key)) return { ok: false, reason: "duplicate" };
  if (current.length >= NODE_TAGS_MAX_COUNT) return { ok: false, reason: "too-many" };
  const nextTags = [...current, normalized.name];
  return { ok: true, nodes: nodes.map((node) => (node.id === id ? withNodeTags(node, nextTags) : node)) };
}

// 1 ノードからタグを 1 件消す。tag は保存されている名前と完全に一致するものだけを消す（表記違いは消さない）。
// 対象が無い・そのタグを持たないときは null（何も変えない）。最後の 1 件を消すと tags のキーごと外す
export function removeNodeTag(nodes: readonly Node[], id: number, tag: string): Node[] | null {
  if (!assertNodesEditable([id], nodes).ok) return null;
  const target = nodes.find((node) => node.id === id);
  const tags = target?.tags;
  if (tags === undefined || !tags.includes(tag)) return null;
  const nextTags = tags.filter((item) => item !== tag);
  return nodes.map((node) => (node.id === id ? withNodeTags(node, nextTags) : node));
}
