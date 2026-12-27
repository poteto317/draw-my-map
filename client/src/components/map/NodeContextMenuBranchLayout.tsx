"use client";

import {
  BRANCH_DIRECTION_ITEMS,
  NODE_CONTEXT_MENU_ITEM_CLASS_NAME,
} from "@/components/map/nodeContextMenuItems";
import type { BranchLayoutDirection } from "@/types/branchLayout";

type NodeContextMenuBranchLayoutProps = {
  disabled: boolean;
  current: BranchLayoutDirection;
  hasExplicit: boolean;
  autoFocusFirst: boolean;
  onSetBranchLayout: (direction: BranchLayoutDirection | null) => void;
};

export function NodeContextMenuBranchLayout({
  disabled,
  current,
  hasExplicit,
  autoFocusFirst,
  onSetBranchLayout,
}: NodeContextMenuBranchLayoutProps) {
  return (
    <>
      <div
        role="presentation"
        className="px-3 py-1 text-xs font-medium text-zinc-500 dark:text-zinc-400"
      >
        この枝の配置方向
      </div>
      {BRANCH_DIRECTION_ITEMS.map((item, index) => (
        <button
          key={item.direction}
          type="button"
          role="menuitemradio"
          aria-checked={current === item.direction && hasExplicit}
          autoFocus={autoFocusFirst && index === 0}
          disabled={disabled}
          onClick={() => onSetBranchLayout(item.direction)}
          className={NODE_CONTEXT_MENU_ITEM_CLASS_NAME}
          onMouseDown={(event) => event.preventDefault()}
        >
          {item.label}
        </button>
      ))}
      <button
        type="button"
        role="menuitem"
        disabled={disabled || !hasExplicit}
        onClick={() => onSetBranchLayout(null)}
        className={NODE_CONTEXT_MENU_ITEM_CLASS_NAME}
        onMouseDown={(event) => event.preventDefault()}
      >
        文書の既定に戻す
      </button>
    </>
  );
}
