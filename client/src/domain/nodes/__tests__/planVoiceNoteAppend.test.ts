import {
  NODE_NOTE_MAX_LENGTH,
  NODE_NOTE_MERGE_JOINER,
  planVoiceNoteAppend,
} from "@/domain/nodes/nodeNote";

describe("planVoiceNoteAppend", () => {
  it("既存メモが無いときは transcript のみ（区切りなし）", () => {
    expect(planVoiceNoteAppend(undefined, "音声テキスト")).toEqual({
      ok: true,
      note: "音声テキスト",
    });
  });

  it("既存メモがあるときは空行区切りで末尾に追記する", () => {
    expect(planVoiceNoteAppend("前", "追記")).toEqual({
      ok: true,
      note: `前${NODE_NOTE_MERGE_JOINER}追記`,
    });
  });

  it("上限を超えるなら note-too-long（切り詰めない）", () => {
    const current = "あ".repeat(NODE_NOTE_MAX_LENGTH - 3);
    expect(planVoiceNoteAppend(current, "要約")).toEqual({
      ok: false,
      reason: "note-too-long",
    });
  });

  it("追記の結果がちょうど上限なら通り、1 文字超えると note-too-long", () => {
    const exact = "あ".repeat(NODE_NOTE_MAX_LENGTH - 4);
    const result = planVoiceNoteAppend(exact, "要約");
    expect(result.ok && result.note.length).toBe(NODE_NOTE_MAX_LENGTH);
    expect(planVoiceNoteAppend(`${exact}あ`, "要約")).toEqual({
      ok: false,
      reason: "note-too-long",
    });
  });

  it("追記後の note が現在と同じなら unchanged", () => {
    expect(planVoiceNoteAppend("元のメモ", "")).toEqual({
      ok: false,
      reason: "unchanged",
    });
  });

  it("正規化後が空なら unchanged（空の ok:true note を出さない）", () => {
    expect(planVoiceNoteAppend(undefined, "   ")).toEqual({
      ok: false,
      reason: "unchanged",
    });
  });

  it("normalizeNodeNote を通したうえで結合する（末尾サロゲート保護）", () => {
    const loneHigh = "\uD83D";
    const result = planVoiceNoteAppend(undefined, `途中${loneHigh}`);
    expect(result).toEqual({ ok: true, note: "途中" });
  });
});