"use client";

import { preloadBranchExtract, preloadRelationPartnerPicker } from "@/components/layout/preloadDialogs";
import { getIllustrationActionLabel } from "@/domain/illustration/illustrationActionLabel";
import type { Point } from "@/domain/map/mapGeometry";
import { NODE_CONTEXT_MENU_ATTRIBUTE } from "@/hooks/nodeContextMenuDom";
import {
  measureNodeContextMenuHeight,
  NODE_CONTEXT_MENU_WIDTH,
} from "@/components/map/nodeContextMenuLayout";
import { NodeContextMenuBranchLayout } from "@/components/map/NodeContextMenuBranchLayout";
import {
  BRANCH_LAYOUT_MENU_ITEM_COUNT,
  NODE_CONTEXT_MENU_ITEM_CLASS_NAME,
  NODE_CONTEXT_MENU_ITEM_IDS,
  type NodeContextMenuItemId,
} from "@/components/map/nodeContextMenuItems";
import type { BranchLayoutDirection } from "@/types/branchLayout";

type NodeContextMenuItem = {
  visible: boolean;
  label: string;
  disabled: boolean;
  onClick: (() => void) | undefined;
  preload?: () => void;
};

type NodeContextMenuProps = {
  position: Point;
  hasIllustration?: boolean;
  /** 未指定ならイラスト項目を出さない（N6/N7 等をイラスト配線から独立させる） */
  onGenerateIllustration?: () => void;
  extractVisible?: boolean;
  extractDisabled?: boolean;
  onBeginBranchExtract?: () => void;
  relationAddVisible?: boolean;
  relationAddDisabled?: boolean;
  onBeginRelationAdd?: () => void;
  relationConnectVisible?: boolean;
  relationConnectDisabled?: boolean;
  onConnectRelation?: () => void;
  groupCreateVisible?: boolean;
  groupCreateDisabled?: boolean;
  onCreateGroup?: () => void;
  branchGroupVisible?: boolean;
  branchGroupDisabled?: boolean;
  onCreateBranchGroup?: () => void;
  layoutPinnedVisible?: boolean;
  layoutPinnedDisabled?: boolean;
  layoutPinnedAction?: "pin" | "unpin";
  onToggleLayoutPinned?: () => void;
  branchLayoutVisible?: boolean;
  branchLayoutDisabled?: boolean;
  branchLayoutCurrent?: BranchLayoutDirection;
  branchLayoutHasExplicit?: boolean;
  onSetBranchLayout?: (direction: BranchLayoutDirection | null) => void;
};

export function NodeContextMenu({
  position,
  hasIllustration = false,
  onGenerateIllustration,
  extractVisible = false,
  extractDisabled = false,
  onBeginBranchExtract,
  relationAddVisible = false,
  relationAddDisabled = false,
  onBeginRelationAdd,
  relationConnectVisible = false,
  relationConnectDisabled = false,
  onConnectRelation,
  groupCreateVisible = false,
  groupCreateDisabled = false,
  onCreateGroup,
  branchGroupVisible = false,
  branchGroupDisabled = false,
  onCreateBranchGroup,
  layoutPinnedVisible = false,
  layoutPinnedDisabled = false,
  layoutPinnedAction = "pin",
  onToggleLayoutPinned,
  branchLayoutVisible = false,
  branchLayoutDisabled = false,
  branchLayoutCurrent = "lr",
  branchLayoutHasExplicit = false,
  onSetBranchLayout,
}: NodeContextMenuProps) {
  const items: Record<NodeContextMenuItemId, NodeContextMenuItem> = {
    illustration: {
      visible: onGenerateIllustration !== undefined,
      label: getIllustrationActionLabel(hasIllustration),
      disabled: false,
      onClick: onGenerateIllustration,
    },
    extract: {
      visible: extractVisible,
      label: "枝を別マップに切り出す",
      disabled: extractDisabled,
      onClick: onBeginBranchExtract,
      preload: preloadBranchExtract,
    },
    relationAdd: {
      visible: relationAddVisible,
      label: "関連線を追加",
      disabled: relationAddDisabled,
      onClick: onBeginRelationAdd,
      preload: preloadRelationPartnerPicker,
    },
    relationConnect: {
      visible: relationConnectVisible,
      label: "関連線で結ぶ",
      disabled: relationConnectDisabled,
      onClick: onConnectRelation,
    },
    groupCreate: {
      visible: groupCreateVisible,
      label: "グループ化",
      disabled: groupCreateDisabled,
      onClick: onCreateGroup,
    },
    branchGroup: {
      visible: branchGroupVisible,
      label: "この枝をグループ化",
      disabled: branchGroupDisabled,
      onClick: onCreateBranchGroup,
    },
    layoutPinned: {
      visible: layoutPinnedVisible,
      label: layoutPinnedAction === "unpin" ? "固定を解除" : "位置を固定",
      disabled: layoutPinnedDisabled,
      onClick: onToggleLayoutPinned,
    },
  };
  const shownIds = NODE_CONTEXT_MENU_ITEM_IDS.filter(
    (id) => items[id].visible && items[id].onClick !== undefined,
  );
  const branchLayoutShown = branchLayoutVisible && onSetBranchLayout !== undefined;
  const height = measureNodeContextMenuHeight(
    shownIds.length + (branchLayoutShown ? BRANCH_LAYOUT_MENU_ITEM_COUNT : 0),
  );

  return (
    <div
      role="menu"
      aria-label="ノードメニュー"
      {...{ [NODE_CONTEXT_MENU_ATTRIBUTE]: "" }}
      className="absolute z-20 flex flex-col gap-0 rounded-md border border-zinc-200 bg-white p-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-800"
      style={{ left: position.x, top: position.y, width: NODE_CONTEXT_MENU_WIDTH, height }}
      onDoubleClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
      onMouseDown={(event) => event.preventDefault()}
    >
      {shownIds.map((id, index) => {
        const item = items[id];
        return (
          <button
            key={id}
            type="button"
            role="menuitem"
            autoFocus={index === 0}
            disabled={item.disabled}
            onPointerEnter={item.preload}
            onFocus={item.preload}
            onClick={item.onClick}
            className={NODE_CONTEXT_MENU_ITEM_CLASS_NAME}
            onMouseDown={(event) => event.preventDefault()}
          >
            {item.label}
          </button>
        );
      })}
      {branchLayoutShown && (
        <NodeContextMenuBranchLayout
          disabled={branchLayoutDisabled}
          current={branchLayoutCurrent}
          hasExplicit={branchLayoutHasExplicit}
          autoFocusFirst={shownIds.length === 0}
          onSetBranchLayout={onSetBranchLayout}
        />
      )}
    </div>
  );
}
