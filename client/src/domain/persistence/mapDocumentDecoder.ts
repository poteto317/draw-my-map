import { validateMapDocumentGraph } from "@/domain/persistence/mapDocumentGraph";
import { normalizeMapDocumentNode } from "@/domain/persistence/mapDocumentNode";
import {
  normalizeMapDocumentOptionalFields,
  projectMapDocumentOptionalFields,
} from "@/domain/persistence/mapDocumentOptionalFields";
import { projectMapDocumentTreeDirection } from "@/domain/persistence/mapDocumentTreeDirection";
import { isRecord } from "@/domain/shared/unknownRecord";
import type { MapDocumentResult, MapDocumentV3, MapDocumentVersion } from "@/types/mapDocument";
import type { Node } from "@/types/node";

type ParsedMapDocumentJson = {
  document: MapDocumentV3;
  sourceVersion: MapDocumentVersion;
};

export function parseMapDocumentJsonWithVersion(
  json: string,
): MapDocumentResult<ParsedMapDocumentJson> {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return { ok: false, error: "JSONを解析できませんでした。" };
  }

  if (!isRecord(value)) {
    return { ok: false, error: "マップデータの形式が不正です。" };
  }

  const record = value;
  if (record.version !== 1 && record.version !== 2 && record.version !== 3) {
    return { ok: false, error: "未対応のマップ形式です。" };
  }
  if (record.layoutMode !== "manual" && record.layoutMode !== "auto") {
    return { ok: false, error: "レイアウトモードが不正です。" };
  }
  if (!Array.isArray(record.nodes)) {
    return { ok: false, error: "ノード一覧が不正です。" };
  }

  const nodes: Node[] = [];
  for (const [index, candidate] of record.nodes.entries()) {
    const normalized = normalizeMapDocumentNode(candidate, index, record.version);
    if (!normalized.ok) return normalized;
    nodes.push(normalized.value);
  }

  const graph = validateMapDocumentGraph(nodes);
  if (!graph.ok) return graph;

  // version 1・2 に任意項目は無いので、書かれていても読まない（不正でも失敗にしない）
  const optionalFields = normalizeMapDocumentOptionalFields(
    record.version === 3 ? record : {},
    graph.value,
  );
  if (!optionalFields.ok) return optionalFields;
  const { treeDirection, layoutSpacing } = optionalFields.value;

  return {
    ok: true,
    value: {
      document: {
        version: 3,
        layoutMode: record.layoutMode,
        nodes: graph.value,
        // layoutSpacing は、読み込みでは既定値と同じでも残す。キーの順を保つため、共有の書き出しより前に置く
        ...projectMapDocumentTreeDirection(treeDirection),
        ...(layoutSpacing === undefined ? {} : { layoutSpacing }),
        ...projectMapDocumentOptionalFields(optionalFields.value),
      },
      sourceVersion: record.version,
    },
  };
}

export function parseMapDocumentJson(
  json: string,
): MapDocumentResult<MapDocumentV3> {
  const parsed = parseMapDocumentJsonWithVersion(json);
  if (!parsed.ok) return parsed;
  return { ok: true, value: parsed.value.document };
}
