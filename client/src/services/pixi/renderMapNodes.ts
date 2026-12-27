import { createRetainedLayer } from "@/services/pixi/retainedLayer";
import type { TaskProgress } from "@/domain/nodes/nodeTaskProgress";
import {
  computeTaskProgressMapLabelLayout,
  formatTaskProgressMapBadgeText,
  resolveTaskProgressMapBody,
  shouldShowTaskProgressMapBadge,
} from "@/domain/nodes/nodeTaskProgressMapLayout";
import type { PixiConstructors } from "@/services/pixi/pixiTypes";
import type { MapVisibilityTarget } from "@/services/pixi/mapVisibilityAnimator";
import { nodeVisibilityKey } from "@/services/pixi/mapVisibilityKeys";
import { createNodeVisibilityTarget } from "@/services/pixi/pixiVisibilityTarget";
import { HIGHLIGHT_DIM_ALPHA } from "@/domain/nodes/highlightSets";
import { resolveLabelTextPresentation } from "@/domain/nodes/labelTextStyle";
import {
  resolveLearnLabelDisplay,
  type LearnLabelDisplayContext,
} from "@/domain/map/mapLearnMode";
import { getNodeIllustrationRect } from "@/domain/nodes/nodeIllustration";
import type { Node } from "@/types/node";
import {
  NODE_KIND_BAR_FALLBACK_COLORS,
  NODE_KIND_BAR_WIDTH_PX,
  type NodeKind,
} from "@/types/nodeKind";
import { createNodeHitArea } from "@/services/pixi/nodeHitArea";
import {
  appendNodeResizeHandles,
  RESIZE_HANDLE_SIZE,
  type ResizeHandlePointerDown,
} from "@/services/pixi/renderNodeResizeHandles";
import {
  LOCKED_NODE_BORDER_COLOR,
  NODE_BORDER_COLOR,
  NODE_LABEL_FILL,
} from "@/services/pixi/nodeColors";
import {
  createNodeIconText,
  createNodeLabelText,
  createNodeLabelUnderline,
} from "@/services/pixi/renderNodeLabel";
import {
  createNodeCommentBadge,
  createNodeLinkMarker,
  createNodeLockMarker,
  createNodePinMarker,
} from "@/services/pixi/renderNodeMarkers";
import type { Container, FederatedPointerEvent, Graphics, Sprite, Text, Texture } from "pixi.js";

function nodeKindBarPixiColor(kind: NodeKind): number {
  return Number.parseInt(NODE_KIND_BAR_FALLBACK_COLORS[kind].slice(1), 16);
}

export type RenderMapNodesOptions = {
  nodes: readonly Node[];
  /** 省略不可（L-060） */
  learnDisplay: LearnLabelDisplayContext;
  taskProgress: ReadonlyMap<number, TaskProgress>;
  selectedNodeIds: readonly number[];
  editingNodeId: number | null;
  connectionTargetNodeId: number | null;
  // 並べ替えのドラッグ中のノード。元の位置で半透明にする
  siblingReorderSourceNodeId: number | null;
  onNodePointerDown: (nodeId: number, event: FederatedPointerEvent) => void;
  visibleKeys?: ReadonlySet<string>;
  /** 空集合 = 強調オフ（全ノード通常 alpha）。省略不可（L-060） */
  highlightNodeIds: ReadonlySet<number>;
  /** ピン済みノード。空集合 = 印なし */
  pinnedNodeIds: ReadonlySet<number>;
  // キーは data URL
  illustrationTextures?: ReadonlyMap<string, Texture>;
  /** 未解決コメントスレッド数。0 のノードはキーを持たない。空 Map = 印なし。省略不可（L-060） */
  commentNodeCounts: ReadonlyMap<number, number>;
  /**
   * 単一選択かつ非 locked のとき 8 ハンドルを出す。省略時は false（既存描画を壊さない）。
   * 保護モード／編集不可は呼び出し側で false にする。
   */
  resizeHandlesEnabled?: boolean;
  onResizeHandlePointerDown?: ResizeHandlePointerDown;
};

const DRAGGED_NODE_ALPHA = 0.5;

function resolveNodeContentAlpha(
  nodeId: number,
  options: Pick<RenderMapNodesOptions, "siblingReorderSourceNodeId" | "highlightNodeIds">,
): number {
  let contentAlpha = 1;
  if (nodeId === options.siblingReorderSourceNodeId) {
    contentAlpha = Math.min(contentAlpha, DRAGGED_NODE_ALPHA);
  }
  if (options.highlightNodeIds.size > 0 && !options.highlightNodeIds.has(nodeId)) {
    contentAlpha = Math.min(contentAlpha, HIGHLIGHT_DIM_ALPHA);
  }
  return contentAlpha;
}

function createNodeShape(
  constructors: PixiConstructors,
  node: Node,
  state: { isSelected: boolean; isConnectionTarget: boolean; isLocked: boolean },
): Graphics {
  const { isSelected, isConnectionTarget, isLocked } = state;
  const graphics = new constructors.Graphics();
  const borderColor = isConnectionTarget
    ? 0x10b981
    : isSelected
      ? 0x2563eb
      : isLocked
        ? LOCKED_NODE_BORDER_COLOR
        : NODE_BORDER_COLOR;
  graphics.rect(node.x, node.y, node.width, node.height)
    .fill({ color: isConnectionTarget ? 0xecfdf5 : isSelected ? 0xeff6ff : 0xffffff })
    .stroke({
      width: isConnectionTarget || isSelected ? 3 : 2,
      color: borderColor,
    });
  return graphics;
}

function createNodeIllustrationSprite(
  constructors: PixiConstructors,
  node: Node,
  textures: ReadonlyMap<string, Texture> | undefined,
): Sprite | null {
  const illustrationTexture = node.illustration === undefined
    ? undefined
    : textures?.get(node.illustration);
  if (illustrationTexture === undefined) return null;

  const rect = getNodeIllustrationRect(node);
  const sprite = new constructors.Sprite(illustrationTexture);
  sprite.x = rect.x;
  sprite.y = rect.y;
  sprite.width = rect.size;
  sprite.height = rect.size;
  return sprite;
}

function createNodeKindBar(constructors: PixiConstructors, node: Node): Graphics | null {
  if (node.kind === undefined) return null;
  const bar = new constructors.Graphics();
  // glow なし（fill のみ）
  bar.rect(node.x, node.y, NODE_KIND_BAR_WIDTH_PX, node.height)
    .fill({ color: nodeKindBarPixiColor(node.kind) });
  return bar;
}

function resolveNodeRenderState(
  node: Node,
  options: RenderMapNodesOptions,
  selectedIds: ReadonlySet<number>,
) {
  const visibilityKey = nodeVisibilityKey(node.id);
  const isVisible = options.visibleKeys?.has(visibilityKey) ?? true;
  const isEditing = node.id === options.editingNodeId;
  const isSelected = selectedIds.has(node.id);
  const isConnectionTarget = node.id === options.connectionTargetNodeId;
  const isLocked = node.locked === true;
  // Container の alpha は表示のフェードが使うので、子要素の alpha で半透明にする
  const contentAlpha = resolveNodeContentAlpha(node.id, options);
  // ハンドルは Container 子のため、hitArea がノード矩形だけだと Pixi hitPrune で外側半分が死ぬ
  const showResizeHandles = options.resizeHandlesEnabled === true
    && !isLocked
    && selectedIds.size === 1
    && isSelected
    && options.onResizeHandlePointerDown !== undefined;
  // 見えていないノードを、進捗や件数の変化だけで描き直さない
  const progress = isVisible ? options.taskProgress.get(node.id) : undefined;
  const commentCount = isVisible ? options.commentNodeCounts.get(node.id) : undefined;
  return {
    isVisible, isEditing, isSelected, isConnectionTarget, isLocked, contentAlpha, showResizeHandles,
    progress, commentCount,
  };
}

/** 進捗を出すときだけ、ラベル一式を縮めた上段と、下段の進捗の文字を作る。出さなければ null */
function createTaskProgressDisplay(
  constructors: PixiConstructors,
  node: Node,
  progress: TaskProgress | undefined,
  { text, icon, underline }: { text: Text; icon: Text | null; underline: Graphics | null },
): { upper: Container; badge: Text } | null {
  const body = resolveTaskProgressMapBody(node);
  if (!shouldShowTaskProgressMapBadge(progress, body) || !progress) return null;

  const layout = computeTaskProgressMapLabelLayout(node, {
    textWidth: text.width,
    textHeight: text.height,
    textY: text.y,
    iconWidth: icon?.width,
    iconX: icon?.x,
    iconHeight: icon?.height,
    hasUnderline: underline !== null,
  }, body);
  const upper = new constructors.Container();
  upper.scale.set(layout.upper.scale);
  upper.position.set(layout.upper.x, layout.upper.y);
  upper.addChild(text);
  if (icon) upper.addChild(icon);
  if (underline) upper.addChild(underline);

  const badge = new constructors.Text({
    text: formatTaskProgressMapBadgeText(progress),
    style: { fontSize: 10, fill: NODE_LABEL_FILL },
  });
  badge.anchor.set(0.5);
  badge.x = layout.badge.x;
  badge.y = layout.badge.y;
  if (badge.scale) {
    badge.scale.set(Math.min(1, body.innerWidth / Math.max(1, badge.width)));
  }
  return { upper, badge };
}

function registerNodePointerDown(
  container: Container,
  nodeId: number,
  handler: RenderMapNodesOptions["onNodePointerDown"],
): void {
  container.on("pointerdown", (event: FederatedPointerEvent) => handler(nodeId, event));
}

type NodePointerHandlers = Pick<RenderMapNodesOptions, "onNodePointerDown" | "onResizeHandlePointerDown">;

function createRenderedNode(
  constructors: PixiConstructors,
  node: Node,
  options: RenderMapNodesOptions,
  state: ReturnType<typeof resolveNodeRenderState>,
  handlers: NodePointerHandlers = options,
): Container {
  const { isVisible, isEditing, isSelected, isConnectionTarget, isLocked, contentAlpha, showResizeHandles } = state;
  const container = new constructors.Container();
  container.alpha = isVisible ? 1 : 0;
  container.visible = isVisible;
  container.eventMode = isVisible ? "static" : "none";
  container.cursor = isVisible ? "pointer" : "default";
  container.hitArea = createNodeHitArea(
    node,
    showResizeHandles ? { extraPadding: RESIZE_HANDLE_SIZE / 2 } : undefined,
  );
  registerNodePointerDown(container, node.id, handlers.onNodePointerDown);

  const shape = createNodeShape(constructors, node, { isSelected, isConnectionTarget, isLocked });
  shape.alpha = contentAlpha;
  container.addChild(shape);

  const kindBar = createNodeKindBar(constructors, node);
  if (kindBar !== null) {
    kindBar.alpha = contentAlpha;
    container.addChild(kindBar);
  }

  const sprite = createNodeIllustrationSprite(constructors, node, options.illustrationTextures);
  if (sprite !== null) {
    sprite.alpha = contentAlpha;
    container.addChild(sprite);
  }

  if (!isEditing) {
    const text = createNodeLabelText(constructors, node, options.learnDisplay);
    text.alpha = contentAlpha;
    const icon = createNodeIconText(constructors, node, text);
    if (icon !== null) {
      icon.alpha = contentAlpha;

    }
    const underline = createNodeLabelUnderline(constructors, node, text);
    if (underline !== null) {
      underline.alpha = contentAlpha;

    }
    const progressDisplay = createTaskProgressDisplay(constructors, node, state.progress, { text, icon, underline });
    if (progressDisplay !== null) {
      progressDisplay.badge.alpha = contentAlpha;
      container.addChild(progressDisplay.upper);
      container.addChild(progressDisplay.badge);
    } else {
      container.addChild(text);
      if (icon) container.addChild(icon);
      if (underline) container.addChild(underline);
    }
  }

  const marker = createNodeLinkMarker(constructors, node);
  if (marker !== null) {
    marker.alpha = contentAlpha;
    container.addChild(marker);
  }

  const pinMarker = createNodePinMarker(constructors, node, options.pinnedNodeIds);
  if (pinMarker !== null) {
    pinMarker.alpha = contentAlpha;
    container.addChild(pinMarker);
  }

  const lockMarker = createNodeLockMarker(constructors, node);
  if (lockMarker !== null) {
    lockMarker.alpha = contentAlpha;
    container.addChild(lockMarker);
  }

  // 件数を読めるよう角印より手前に描く
  const commentBadge = createNodeCommentBadge(constructors, node, state.commentCount);
  if (commentBadge !== null) {
    commentBadge.circle.alpha = contentAlpha;
    commentBadge.text.alpha = contentAlpha;
    container.addChild(commentBadge.circle);
    container.addChild(commentBadge.text);
  }

  // ハンドルは印より手前。単一選択・非 locked・編集可のときだけ
  if (showResizeHandles) {
    appendNodeResizeHandles(
      container,
      constructors,
      node,
      handlers.onResizeHandlePointerDown!,
    );
  }

  return container;
}

/** 保持レイヤーを 1 回だけ更新する一括描画のラッパー。描画ロジックは createRetainedMapNodes に集約している。本番は createMapSceneRenderer 経由で createRetainedMapNodes を使い、このラッパーはノード描画の単体テスト用に残している。 */
export function renderMapNodes(
  stage: Container,
  constructors: PixiConstructors,
  options: RenderMapNodesOptions,
): Map<string, MapVisibilityTarget> {
  return createRetainedMapNodes(stage, constructors).update(options);
}

function nodeDrawingInputs(node: Node, options: RenderMapNodesOptions, state: ReturnType<typeof resolveNodeRenderState>) {
  const { text, realLabelForWidth } = resolveLearnLabelDisplay(node, options.learnDisplay);
  const style = resolveLabelTextPresentation(node);
  return [
    node.width, node.height, text, realLabelForWidth, style.fontSize, style.fontWeight,
    style.textDecoration, node.illustration !== undefined,
    node.illustration === undefined ? undefined : options.illustrationTextures?.get(node.illustration),
    node.kind, node.icon, Boolean(node.links?.length), options.pinnedNodeIds.has(node.id),
    state.progress?.percent, state.progress?.remaining, state.commentCount,
    state.isEditing, state.isSelected, state.isConnectionTarget, state.isLocked,
    state.contentAlpha, state.showResizeHandles,
  ];
}

/** ノードの内容が同じ間は Pixi の実体を維持し、座標は親 Container で更新する。 */
export function createRetainedMapNodes(layer: Container, constructors: PixiConstructors) {
  const retained = createRetainedLayer<{
    drawing: ReturnType<typeof nodeDrawingInputs>;
    x: number;
    y: number;
  }>(layer, 128);
  let onNodePointerDown: RenderMapNodesOptions["onNodePointerDown"];
  let onResizeHandlePointerDown: RenderMapNodesOptions["onResizeHandlePointerDown"];
  const handlers: NodePointerHandlers = {
    onNodePointerDown: (id, event) => onNodePointerDown(id, event),
    onResizeHandlePointerDown: (id, handle, event) => onResizeHandlePointerDown?.(id, handle, event),
  };

  return {
    clearWaiting: retained.clearWaiting,
    update(options: RenderMapNodesOptions, existingKeys?: ReadonlySet<string>): Map<string, MapVisibilityTarget> {
      onNodePointerDown = options.onNodePointerDown;
      onResizeHandlePointerDown = options.onResizeHandlePointerDown;
      const selectedIds = new Set(options.selectedNodeIds);
      return retained.update(options.nodes, (node, previous) => {
        const key = nodeVisibilityKey(node.id);
        const state = resolveNodeRenderState(node, options, selectedIds);
        const drawing = nodeDrawingInputs(node, options, state);
        if (previous?.inputs.drawing.every((value, index) => value === drawing[index])) {
          // レイヤーから外れていた間に変わった可視性を復帰時だけ同期する。
          if (!previous.display.parent) {
            previous.target.setOpacity(state.isVisible ? 1 : 0);
            previous.target.setInteractive(state.isVisible);
            previous.target.setRendered(state.isVisible);
          }
          if (previous.inputs.x !== node.x || previous.inputs.y !== node.y) {
            previous.display.position.set(node.x, node.y);
            previous.inputs.x = node.x;
            previous.inputs.y = node.y;
          }
          return previous;
        }
        const container = createRenderedNode(
          constructors, { ...node, x: 0, y: 0 }, options, state, handlers,
        );
        container.position.set(node.x, node.y);
        return {
          inputs: { drawing, x: node.x, y: node.y },
          display: container,
          target: createNodeVisibilityTarget(key, container),
        };
      }, (node) => nodeVisibilityKey(node.id), existingKeys);
    },
  };
}
