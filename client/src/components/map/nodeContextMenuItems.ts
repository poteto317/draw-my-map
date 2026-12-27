import type { BranchLayoutDirection } from "@/types/branchLayout";

// 右クリックメニューの項目の並び。件数・最初のフォーカス・描画・最大の高さは、すべてここから求める
export const NODE_CONTEXT_MENU_ITEM_IDS = [
  "illustration",
  "extract",
  "relationAdd",
  "relationConnect",
  "groupCreate",
  "branchGroup",
  "layoutPinned",
] as const;

export type NodeContextMenuItemId = (typeof NODE_CONTEXT_MENU_ITEM_IDS)[number];

export const BRANCH_DIRECTION_ITEMS: readonly {
  direction: BranchLayoutDirection;
  label: string;
}[] = [
  { direction: "lr", label: "右へ（lr）" },
  { direction: "rl", label: "左へ（rl）" },
  { direction: "tb", label: "下へ（tb）" },
  { direction: "bt", label: "上へ（bt）" },
];

/** 見出し + 4 方向 + 「文書の既定に戻す」 */
export const BRANCH_LAYOUT_MENU_ITEM_COUNT = 1 + BRANCH_DIRECTION_ITEMS.length + 1;

export const NODE_CONTEXT_MENU_MAX_ITEM_COUNT =
  NODE_CONTEXT_MENU_ITEM_IDS.length + BRANCH_LAYOUT_MENU_ITEM_COUNT;

export const NODE_CONTEXT_MENU_ITEM_CLASS_NAME = "w-full rounded px-3 py-2 text-left text-sm text-zinc-800 hover:bg-zinc-100 focus:bg-zinc-100 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:text-zinc-100 dark:hover:bg-zinc-700 dark:focus:bg-zinc-700";
