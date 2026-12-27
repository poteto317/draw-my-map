import { LOCKED_NODE_BORDER_COLOR, NODE_BORDER_COLOR } from "@/services/pixi/nodeColors";
import type { PixiConstructors } from "@/services/pixi/pixiTypes";
import type { Node } from "@/types/node";
import type { Graphics, Text } from "pixi.js";

const CORNER_MARKER_RADIUS = 6;
const CORNER_MARKER_BORDER_WIDTH = 2;
const CORNER_MARKER_BORDER_COLOR = 0xffffff;

function createCornerMarker(
  constructors: PixiConstructors,
  x: number,
  y: number,
  color: number,
): Graphics {
  const marker = new constructors.Graphics();
  marker.circle(x, y, CORNER_MARKER_RADIUS)
    .fill({ color })
    .stroke({ width: CORNER_MARKER_BORDER_WIDTH, color: CORNER_MARKER_BORDER_COLOR });
  return marker;
}

// 「リンクあり」の印。ノードの右上の角に重ねる小さな円（枠の通常色 `NODE_BORDER_COLOR` と同じ青、白い縁）。キャンバス表示専用で、画像書き出しには出さない
const LINK_MARKER_COLOR = NODE_BORDER_COLOR;

// URL を 1 件以上持つノードだけに印を作る。中心は右上の角（x + width, y）なので、ラベル（折り返し幅 width - 16）にも
// イラスト（中央）にも重ならない。選択・接続先の色には影響されない。eventMode は親の Container のまま（表示専用）
export function createNodeLinkMarker(constructors: PixiConstructors, node: Node): Graphics | null {
  if (node.links === undefined || node.links.length === 0) return null;
  return createCornerMarker(constructors, node.x + node.width, node.y, LINK_MARKER_COLOR);
}

// ピン印。左上の角を中心にした琥珀色の円（白い縁）。リンク印（右上・青）と位置・色で区別する。表示専用
const PIN_MARKER_COLOR = 0xf59e0b;

export function createNodePinMarker(
  constructors: PixiConstructors,
  node: Node,
  pinnedNodeIds: ReadonlySet<number>,
): Graphics | null {
  if (!pinnedNodeIds.has(node.id)) return null;
  return createCornerMarker(constructors, node.x, node.y, PIN_MARKER_COLOR);
}

// 編集ロックの印。右下の角を中心にした zinc 色の円（白い縁）。ピン・リンク印と位置で区別する
const LOCK_MARKER_COLOR = LOCKED_NODE_BORDER_COLOR;

export function createNodeLockMarker(constructors: PixiConstructors, node: Node): Graphics | null {
  if (node.locked !== true) return null;
  return createCornerMarker(
    constructors, node.x + node.width, node.y + node.height, LOCK_MARKER_COLOR,
  );
}

// コメント件数バッジ。左下の角を中心にした青い円と白い件数。左上=ピン・右上=リンク・右下=ロックの角印と
// 進捗バッジ（下段中央）に重ならない位置にする。表示専用
export const COMMENT_BADGE_RADIUS = 7;
const COMMENT_BADGE_COLOR = 0x2563eb;
const COMMENT_BADGE_TEXT_COLOR = 0xffffff;
const COMMENT_BADGE_FONT_SIZE = 9;
const COMMENT_BADGE_MAX_EXACT_COUNT = 9;

/** 印なしの共有定数。印を出さない描画元（ShareMapView の view リンク・テスト用ハーネス）がここから import する */
export const EMPTY_COMMENT_NODE_COUNTS: ReadonlyMap<number, number> = new Map();

export function formatCommentBadgeText(count: number): string {
  return count > COMMENT_BADGE_MAX_EXACT_COUNT ? `${COMMENT_BADGE_MAX_EXACT_COUNT}+` : String(count);
}

export function createNodeCommentBadge(
  constructors: PixiConstructors,
  node: Node,
  count: number | undefined,
): { circle: Graphics; text: Text } | null {
  if (count === undefined || count <= 0) return null;
  const cx = node.x;
  const cy = node.y + node.height;
  const circle = new constructors.Graphics();
  circle.circle(cx, cy, COMMENT_BADGE_RADIUS).fill({ color: COMMENT_BADGE_COLOR });
  const text = new constructors.Text({
    text: formatCommentBadgeText(count),
    style: { fontSize: COMMENT_BADGE_FONT_SIZE, fill: COMMENT_BADGE_TEXT_COLOR },
  });
  text.anchor.set(0.5);
  text.x = cx;
  text.y = cy;
  return { circle, text };
}
