import { NODE_EMPTY_FIELDS } from "@/domain/nodes/nodeEquality";
import { parseMapDocumentJson } from "@/domain/persistence/mapDocumentCodec";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// デコーダーは検証だけに使い、未知の属性や順序を保った元の文書から空値だけを除く。
function withoutEmptyNodeFields(json: string): string | null {
  const raw: unknown = JSON.parse(json);
  if (!isRecord(raw) || raw.version !== 3 || !Array.isArray(raw.nodes)) return null;
  // 重複キーや丸められる数値など、再直列化で情報が変わる入力は競合扱いにする。
  const indent = json.startsWith("{\n") ? 2 : 0;
  const suffix = json.slice(json.trimEnd().length);
  const serialize = () => JSON.stringify(raw, null, indent) + suffix;
  if (serialize() !== json) return null;
  for (const node of raw.nodes) {
    if (!isRecord(node)) return null;
    for (const { key, empty } of NODE_EMPTY_FIELDS) {
      const value = node[key];
      if (empty === "string" ? value === "" : Array.isArray(value) && value.length === 0) {
        delete node[key];
      }
    }
  }
  // illustration の空文字は通常の読み込みで拒否されるため、空値の除去後に検証する。
  const normalized = serialize();
  return parseMapDocumentJson(normalized).ok ? normalized : null;
}

export function areMapSnapshotsEqual(before: string | null, after: string | null): boolean {
  if (before === after) return true;
  if (before === null || after === null) return false;
  try {
    const baseline = withoutEmptyNodeFields(before);
    return baseline !== null && baseline === withoutEmptyNodeFields(after);
  } catch {
    // 深い未知属性などで再直列化できない場合も上書きしない。
    return false;
  }
}
