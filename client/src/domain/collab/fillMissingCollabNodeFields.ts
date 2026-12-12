import { RECT_HEIGHT, RECT_WIDTH } from "@/config/shapes";
import { DEFAULT_NODE_IMPORTANCE } from "@/domain/nodes/nodeImportance";
import { hasOwn } from "@/domain/shared/unknownRecord";

// id は補わない（Y.Map のキーと照合する）。任意キーも補わない
const MISSING_FIELD_VALUES = {
  parentId: null,
  x: 0,
  y: 0,
  width: RECT_WIDTH,
  height: RECT_HEIGHT,
  label: "",
  importance: DEFAULT_NODE_IMPORTANCE,
} as const;

/**
 * 共同編集の Y.Doc から読んだノードの、欠けた必須キーを固定の既定値で補う。
 * 並行して書いたキーを Yjs の Undo / Redo が消すことがあるため。値があるキーは不正でも変えない（検証で拒む）。
 * 全員が同じ投影を得るよう、既定値は定数だけにする。欠けが無ければ渡したオブジェクトをそのまま返す。
 */
export function fillMissingCollabNodeFields(
  raw: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const missing = Object.entries(MISSING_FIELD_VALUES).filter(
    ([key]) => !hasOwn(raw, key),
  );
  if (missing.length === 0) return raw;
  return { ...raw, ...Object.fromEntries(missing) };
}
