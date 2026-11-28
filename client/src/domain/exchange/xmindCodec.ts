import { unzipSync, strFromU8 } from "fflate";
import {
  EXCHANGE_MAX_FILE_BYTES,
  EXCHANGE_MAX_TEXT_LENGTH,
} from "@/domain/exchange/exchangeLimits";
import type { ForestItem } from "@/domain/nodes/nodeForestInsertion";
import { NODE_NOTE_MAX_LENGTH, formatNodeNoteLength } from "@/domain/nodes/nodeNote";

export type XmindDecodeResult =
  | { ok: true; items: ForestItem[]; warnings?: string[] }
  | { ok: false; reason: string };

const CONTENT_JSON_NAME = "content.json";

type XmindTopic = {
  title?: unknown;
  notes?: unknown;
  children?: unknown;
};

function isContentJsonEntry(name: string): boolean {
  return name === CONTENT_JSON_NAME || name.endsWith(`/${CONTENT_JSON_NAME}`);
}

function topicLabel(topic: XmindTopic): string {
  return typeof topic.title === "string" ? topic.title : "";
}

function topicPlainNote(topic: XmindTopic): string | undefined {
  const notes = topic.notes;
  if (notes === null || typeof notes !== "object" || Array.isArray(notes)) {
    return undefined;
  }
  const plain = (notes as { plain?: unknown }).plain;
  if (plain === null || typeof plain !== "object" || Array.isArray(plain)) {
    return undefined;
  }
  const content = (plain as { content?: unknown }).content;
  if (typeof content !== "string" || content === "") return undefined;
  return content;
}

const NOTE_TRUNCATE_WARNING = `ノートを ${formatNodeNoteLength(NODE_NOTE_MAX_LENGTH)} 文字に切り詰めました`;

function truncateNote(note: string, truncatedOnce: { value: boolean }): string {
  if (note.length <= NODE_NOTE_MAX_LENGTH) return note;
  truncatedOnce.value = true;
  return note.slice(0, NODE_NOTE_MAX_LENGTH);
}

function attachedChildren(topic: XmindTopic): XmindTopic[] {
  const children = topic.children;
  if (children === null || typeof children !== "object" || Array.isArray(children)) {
    return [];
  }
  const attached = (children as { attached?: unknown }).attached;
  if (!Array.isArray(attached)) return [];
  const result: XmindTopic[] = [];
  for (const child of attached) {
    if (child !== null && typeof child === "object" && !Array.isArray(child)) {
      result.push(child as XmindTopic);
    }
  }
  return result;
}

function collectTopicItems(root: XmindTopic): {
  items: ForestItem[];
  warnings: string[];
} {
  const items: ForestItem[] = [];
  const noteTruncated = { value: false };
  type Frame = { topic: XmindTopic; parentIndex: number | null };
  const stack: Frame[] = [{ topic: root, parentIndex: null }];
  while (stack.length > 0) {
    const { topic, parentIndex } = stack.pop()!;
    const label = topicLabel(topic);
    const rawNote = topicPlainNote(topic);
    const item: ForestItem = { label, parentIndex };
    if (rawNote !== undefined) {
      item.note = truncateNote(rawNote, noteTruncated);
    }
    const itemIndex = items.length;
    items.push(item);
    const children = attachedChildren(topic);
    for (let index = children.length - 1; index >= 0; index -= 1) {
      stack.push({ topic: children[index]!, parentIndex: itemIndex });
    }
  }
  // 切詰警告は decode 全体で同一文を1回だけ（Preview の key={warning} 重複を避ける）
  return {
    items,
    warnings: noteTruncated.value ? [NOTE_TRUNCATE_WARNING] : [],
  };
}

function extractSheets(root: unknown):
  | { ok: true; sheets: unknown[] }
  | { ok: false; reason: string } {
  if (Array.isArray(root)) return { ok: true, sheets: root };
  if (root !== null && typeof root === "object") {
    const sheets = (root as { sheets?: unknown }).sheets;
    if (Array.isArray(sheets)) return { ok: true, sheets };
  }
  return { ok: false, reason: "invalid-root" };
}

function chooseContentJsonEntry(
  candidates: readonly { name: string; originalSize: number }[],
): { name: string; originalSize: number } | undefined {
  // ネスト fallback は非標準 ZIP 向けの意図的対応（ルート優先、無ければ先頭の */content.json）
  return (
    candidates.find((entry) => entry.name === CONTENT_JSON_NAME) ?? candidates[0]
  );
}

function extractContentJson(bytes: Uint8Array):
  | { ok: true; text: string }
  | { ok: false; reason: string } {
  const candidates: { name: string; originalSize: number }[] = [];
  try {
    unzipSync(bytes, {
      filter(file) {
        if (isContentJsonEntry(file.name)) {
          candidates.push({
            name: file.name,
            originalSize: file.originalSize,
          });
        }
        return false;
      },
    });
  } catch {
    return { ok: false, reason: "invalid-zip" };
  }

  const chosen = chooseContentJsonEntry(candidates);
  if (!chosen) return { ok: false, reason: "xmind-legacy" };
  // originalSize は未圧縮バイト。文字数上限（TEXT_LENGTH）ではなく FILE_BYTES と比較する。
  if (chosen.originalSize > EXCHANGE_MAX_FILE_BYTES) {
    return { ok: false, reason: "file-too-large" };
  }

  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter(file) {
        return file.name === chosen.name;
      },
    });
  } catch {
    return { ok: false, reason: "invalid-zip" };
  }

  const entry = files[chosen.name];
  if (!entry) return { ok: false, reason: "xmind-legacy" };

  const text = strFromU8(entry);
  if (text.length > EXCHANGE_MAX_TEXT_LENGTH) {
    return { ok: false, reason: "too-long" };
  }
  return { ok: true, text };
}

export function decodeXmind(bytes: ArrayBuffer | Uint8Array): XmindDecodeResult {
  const data =
    bytes instanceof Uint8Array
      ? bytes
      : new Uint8Array(bytes);

  if (data.byteLength > EXCHANGE_MAX_FILE_BYTES) {
    return { ok: false, reason: "file-too-large" };
  }

  const extracted = extractContentJson(data);
  if (!extracted.ok) return extracted;

  let parsed: unknown;
  try {
    parsed = JSON.parse(extracted.text);
  } catch {
    return { ok: false, reason: "invalid-json" };
  }

  const sheetsResult = extractSheets(parsed);
  if (!sheetsResult.ok) return sheetsResult;

  const { sheets } = sheetsResult;
  if (sheets.length === 0) return { ok: false, reason: "empty" };

  const firstSheet = sheets[0];
  if (
    firstSheet === null ||
    typeof firstSheet !== "object" ||
    Array.isArray(firstSheet)
  ) {
    return { ok: false, reason: "empty" };
  }

  const rootTopic = (firstSheet as { rootTopic?: unknown }).rootTopic;
  if (
    rootTopic === null ||
    rootTopic === undefined ||
    typeof rootTopic !== "object" ||
    Array.isArray(rootTopic)
  ) {
    return { ok: false, reason: "empty" };
  }

  const warnings: string[] = [];
  if (sheets.length > 1) {
    warnings.push(
      `先頭シートのみ取り込みました（残り ${sheets.length - 1} シートは無視）`,
    );
  }

  const collected = collectTopicItems(rootTopic as XmindTopic);
  warnings.push(...collected.warnings);
  if (collected.items.length === 0) return { ok: false, reason: "empty" };

  if (warnings.length > 0) {
    return { ok: true, items: collected.items, warnings };
  }
  return { ok: true, items: collected.items };
}
