import {
  NOTE_TRUNCATE_WARNING,
  truncateExchangeNote,
} from "@/domain/exchange/exchangeNote";
import type { ForestItem } from "@/domain/nodes/nodeForestInsertion";

type ForestItemReader<T> = {
  childrenOf: (source: T) => readonly T[];
  labelOf: (source: T) => string;
  noteOf: (source: T) => string | undefined;
};

// 根の一覧を深さ優先で辿り、親が子より前に並ぶ項目の一覧にする。深いファイルでスタックがあふれないよう、再帰を使わない
export function collectForestItems<T>(
  roots: readonly T[],
  { childrenOf, labelOf, noteOf }: ForestItemReader<T>,
): ForestItem[] {
  const items: ForestItem[] = [];
  const stack: { source: T; parentIndex: number | null }[] = [];
  // 後ろから積み、取り出す順を文書の順にする
  function push(sources: readonly T[], parentIndex: number | null) {
    for (let index = sources.length - 1; index >= 0; index -= 1) {
      stack.push({ source: sources[index]!, parentIndex });
    }
  }
  push(roots, null);
  while (stack.length > 0) {
    const { source, parentIndex } = stack.pop()!;
    const item: ForestItem = { label: labelOf(source), parentIndex };
    const note = noteOf(source);
    if (note !== undefined) item.note = note;
    const itemIndex = items.length;
    items.push(item);
    push(childrenOf(source), itemIndex);
  }
  return items;
}

export function collectForestItemsWithTruncatedNotes<T>(
  roots: readonly T[],
  reader: ForestItemReader<T>,
): { items: ForestItem[]; warnings: string[] } {
  let noteTruncated = false;
  const items = collectForestItems(roots, {
    ...reader,
    noteOf: (source) => {
      const rawNote = reader.noteOf(source);
      if (rawNote === undefined) return undefined;
      const result = truncateExchangeNote(rawNote);
      noteTruncated = noteTruncated || result.truncated;
      return result.note;
    },
  });
  // 切詰警告は decode 全体で同一文を1回だけ（Preview の key={warning} 重複を避ける）
  return {
    items,
    warnings: noteTruncated ? [NOTE_TRUNCATE_WARNING] : [],
  };
}
