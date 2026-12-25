import type { MouseEvent } from "react";

// フォルダー管理の画面（一覧・名前変更・削除確認）で共有するボタンと入力欄の見た目

export const folderScreenButtonClassName =
  "shrink-0 rounded-md bg-zinc-100 px-3 py-1 text-sm text-zinc-700 transition-colors disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:bg-zinc-700 dark:text-zinc-200";

export const folderScreenDangerButtonClassName =
  "shrink-0 rounded-md border border-red-600 px-3 py-1 text-sm text-red-600 transition-colors hover:bg-red-50 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:border-red-400 dark:text-red-400 dark:hover:bg-zinc-700";

export const folderScreenInputClassName =
  "w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100";

// ダブルクリックの 2 回目（detail > 1）では実行しない。
// フォルダー管理のほか、ゴミ箱・マップの削除確認・設定・ドックなどの画面のボタンでも使う
export function guardSingleClick(handler: (() => void) | undefined) {
  return (event: MouseEvent<HTMLButtonElement>) => {
    if (event.detail > 1) return;
    handler?.();
  };
}
