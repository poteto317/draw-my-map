import { getNodeDisplayLabel } from "@/domain/nodes/nodeDisplayLabel";

type NodeDetailTargetProps = {
  // 対象ノードのラベル（正規化する前の値）
  label: string;
};

// 右パネルの各節で、どのノードを編集しているかを示す
export function NodeDetailTarget({ label }: NodeDetailTargetProps) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-zinc-500 dark:text-zinc-400">対象ノード</span>
      <p
        className="line-clamp-3 break-words text-sm text-zinc-800 dark:text-zinc-100"
        title={label || undefined}
      >
        {getNodeDisplayLabel(label)}
      </p>
    </div>
  );
}
