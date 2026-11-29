import { AI_STRUCTURE_LABEL_MAX_LENGTH } from "@/domain/aiAssist/aiAssistOutput";
import { normalizeVoiceMemoTranscript } from "@/domain/voice/normalizeVoiceMemoTranscript";

describe("normalizeVoiceMemoTranscript", () => {
  it("前後空白と制御文字を除去する", () => {
    expect(normalizeVoiceMemoTranscript("  あいう\u0001  ")).toBe("あいう");
  });

  it("空は null", () => {
    expect(normalizeVoiceMemoTranscript("   ")).toBeNull();
  });

  it("80 文字を超えても切り詰めない（ラベル上限は掛けない）", () => {
    const long = "あ".repeat(AI_STRUCTURE_LABEL_MAX_LENGTH + 20);
    expect(normalizeVoiceMemoTranscript(long)).toBe(long);
    expect(normalizeVoiceMemoTranscript(long)!.length).toBe(
      AI_STRUCTURE_LABEL_MAX_LENGTH + 20,
    );
  });
});