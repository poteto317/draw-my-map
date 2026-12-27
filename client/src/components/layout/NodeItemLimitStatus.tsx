type NodeItemLimitStatusProps = {
  // 件数の要素の id（入力欄の aria-describedby が指す）
  id: string;
  count: number;
  max: number;
};

// 右パネルの各節の、件数と上限の案内
export function NodeItemLimitStatus({ id, count, max }: NodeItemLimitStatusProps) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2">
      <p id={id} className="text-xs text-zinc-500 dark:text-zinc-400">
        {`${count} / ${max} 件`}
      </p>
      {/* ライブリージョンは常に描画し、中身だけを替える */}
      <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
        {count >= max ? `上限（${max} 件）に達しました` : ""}
      </p>
    </div>
  );
}
