import { NOTE_TRUNCATE_WARNING, truncateExchangeNote } from "@/domain/exchange/exchangeNote";
import { NODE_NOTE_MAX_LENGTH, normalizeNodeNote } from "@/domain/nodes/nodeNote";

const EMOJI = "😀";

describe("truncateExchangeNote", () => {
  it("上限以内のメモはそのまま返し truncated は false", () => {
    const exact = "あ".repeat(NODE_NOTE_MAX_LENGTH);
    expect(truncateExchangeNote("短いメモ")).toEqual({ note: "短いメモ", truncated: false });
    expect(truncateExchangeNote(exact)).toEqual({ note: exact, truncated: false });
  });

  it("上限位置に絵文字がまたがるときは末尾の上位サロゲートを削り normalizeNodeNote と一致させる", () => {
    const note = `${"あ".repeat(NODE_NOTE_MAX_LENGTH - 1)}${EMOJI}`;
    const result = truncateExchangeNote(note);
    expect(result).toEqual({
      note: "あ".repeat(NODE_NOTE_MAX_LENGTH - 1),
      truncated: true,
    });
    expect(normalizeNodeNote(result.note)).toBe(result.note);
  });

  it("上限内に絵文字がちょうど収まるときは絵文字を残して切り詰める", () => {
    const note = `${"あ".repeat(NODE_NOTE_MAX_LENGTH - 2)}${EMOJI}x`;
    expect(truncateExchangeNote(note)).toEqual({
      note: `${"あ".repeat(NODE_NOTE_MAX_LENGTH - 2)}${EMOJI}`,
      truncated: true,
    });
  });

  it("警告文に上限文字数と切り詰めた旨が含まれる", () => {
    expect(NOTE_TRUNCATE_WARNING).toContain("10,000");
    expect(NOTE_TRUNCATE_WARNING).toMatch(/切り詰/);
  });
});
