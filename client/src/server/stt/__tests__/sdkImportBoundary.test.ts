/** @jest-environment node */
import fs from "node:fs";
import path from "node:path";

const STT_DIR = path.join(__dirname, "..");
const SDK_IMPORT =
  /(?:from\s+|import\s*\(\s*|require\s*\(\s*|import\s+)["'](@anthropic-ai\/sdk|openai)(\/[^"']*)?["']/;

describe("AI SDK の import の境界（STT 陽性対照）", () => {
  it("openaiWhisperTranscriber.ts は openai を import する", () => {
    const source = fs.readFileSync(path.join(STT_DIR, "openaiWhisperTranscriber.ts"), "utf8");
    expect(SDK_IMPORT.test(source)).toBe(true);
  });
});