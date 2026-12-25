import {
  NODE_NOTE_MAX_LENGTH,
  formatNodeNoteLength,
  stripTrailingHighSurrogate,
} from "@/domain/nodes/nodeNote";

export const NOTE_TRUNCATE_WARNING = `ノートを ${formatNodeNoteLength(NODE_NOTE_MAX_LENGTH)} 文字に切り詰めました`;

export type TruncatedExchangeNote = {
  note: string;
  truncated: boolean;
};

// 取り込み時のメモを上限（NODE_NOTE_MAX_LENGTH）に切り詰める。
// 上限位置がサロゲートペアの途中にあたるときは、保存時の normalizeNodeNote と同じ規則で
// 末尾の対になっていない上位サロゲートを削る（L-636）。上限以内の値はそのまま返す。
export function truncateExchangeNote(note: string): TruncatedExchangeNote {
  if (note.length <= NODE_NOTE_MAX_LENGTH) return { note, truncated: false };
  return {
    note: stripTrailingHighSurrogate(note.slice(0, NODE_NOTE_MAX_LENGTH)),
    truncated: true,
  };
}
