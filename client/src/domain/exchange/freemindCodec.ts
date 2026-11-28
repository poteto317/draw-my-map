import type { ForestItem } from "@/domain/nodes/nodeForestInsertion";
import { NODE_NOTE_MAX_LENGTH, formatNodeNoteLength } from "@/domain/nodes/nodeNote";

export type FreemindDecodeResult =
  | { ok: true; items: ForestItem[]; warnings?: string[] }
  | { ok: false; reason: string };

function nodeLabel(node: Element): string {
  return node.getAttribute("TEXT") ?? "";
}

function notePlainText(node: Element): string | undefined {
  const richContents = node.querySelectorAll(":scope > richcontent");
  for (const rich of Array.from(richContents)) {
    if (rich.getAttribute("TYPE") !== "NOTE") continue;
    const text = rich.textContent ?? "";
    if (text !== "") return text;
  }
  return undefined;
}

const NOTE_TRUNCATE_WARNING = `ノートを ${formatNodeNoteLength(NODE_NOTE_MAX_LENGTH)} 文字に切り詰めました`;

function truncateNote(note: string, truncatedOnce: { value: boolean }): string {
  if (note.length <= NODE_NOTE_MAX_LENGTH) return note;
  truncatedOnce.value = true;
  return note.slice(0, NODE_NOTE_MAX_LENGTH);
}

function collectNodeItems(map: Element): { items: ForestItem[]; warnings: string[] } {
  const items: ForestItem[] = [];
  const noteTruncated = { value: false };
  const roots = map.querySelectorAll(":scope > node");
  type Frame = { element: Element; parentIndex: number | null };
  const stack: Frame[] = [];
  const rootList = Array.from(roots);
  for (let index = rootList.length - 1; index >= 0; index -= 1) {
    stack.push({ element: rootList[index]!, parentIndex: null });
  }
  while (stack.length > 0) {
    const { element, parentIndex } = stack.pop()!;
    const label = nodeLabel(element);
    const rawNote = notePlainText(element);
    const item: ForestItem = { label, parentIndex };
    if (rawNote !== undefined) {
      item.note = truncateNote(rawNote, noteTruncated);
    }
    const itemIndex = items.length;
    items.push(item);
    const children = element.querySelectorAll(":scope > node");
    const childList = Array.from(children);
    for (let index = childList.length - 1; index >= 0; index -= 1) {
      stack.push({ element: childList[index]!, parentIndex: itemIndex });
    }
  }
  // 切詰警告は decode 全体で同一文を1回だけ（Preview の key={warning} 重複を避ける）
  return {
    items,
    warnings: noteTruncated.value ? [NOTE_TRUNCATE_WARNING] : [],
  };
}

export function decodeFreemind(text: string): FreemindDecodeResult {
  const trimmed = text.trim();
  if (trimmed === "") return { ok: false, reason: "empty" };

  const doc = new DOMParser().parseFromString(trimmed, "text/xml");
  const parserError = doc.querySelector("parsererror");
  if (parserError) return { ok: false, reason: "freemind-invalid-xml" };

  const map = doc.querySelector("map");
  if (!map) return { ok: false, reason: "empty" };

  const { items, warnings } = collectNodeItems(map);
  if (items.length === 0) return { ok: false, reason: "empty" };

  if (warnings.length > 0) return { ok: true, items, warnings };
  return { ok: true, items };
}
