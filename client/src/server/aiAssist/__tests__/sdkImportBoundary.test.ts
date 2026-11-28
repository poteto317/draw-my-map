/** @jest-environment node */
import fs from "node:fs";
import path from "node:path";

const SRC = path.join(__dirname, "..", "..", "..");
const AI_ASSIST_DIR = path.join(SRC, "server", "aiAssist");
const STT_DIR = path.join(SRC, "server", "stt");
const OPENAI_ALLOWED = new Set([AI_ASSIST_DIR, STT_DIR].map((d) => `${d}${path.sep}`));
const ANTHROPIC_ALLOWED = `${AI_ASSIST_DIR}${path.sep}`;
// 静的 import・動的 import・require・副作用 import を拾う
const SDK_IMPORT = /(?:from\s+|import\s*\(\s*|require\s*\(\s*|import\s+)["'](@anthropic-ai\/sdk|openai)(\/[^"']*)?["']/;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "__tests__" ? [] : sourceFiles(full);
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}

function isAllowedForImport(file: string, specifier: RegExpMatchArray | null): boolean {
  if (specifier === null) return true;
  const pkg = specifier[1];
  if (pkg === "openai") return [...OPENAI_ALLOWED].some((dir) => file.startsWith(dir));
  return file.startsWith(ANTHROPIC_ALLOWED);
}

describe("AI の SDK の import の境界", () => {
  it.each([
    ["anthropicTextGenerator.ts", AI_ASSIST_DIR],
    ["openaiTextGenerator.ts", AI_ASSIST_DIR],
    ["openaiWhisperTranscriber.ts", STT_DIR],
  ])("陽性対照: 許可ディレクトリの %s の import は正規表現に一致する", (name, dir) => {
    expect(SDK_IMPORT.test(fs.readFileSync(path.join(dir, name), "utf8"))).toBe(true);
  });

  it.each([
    "import x from \"openai\";",
    "import \"@anthropic-ai/sdk\";",
    "const m = await import(\"openai/resources\");",
    "const m = require('@anthropic-ai/sdk');",
  ])("正規表現は import の書き方 %s を拾う", (source) => {
    expect(SDK_IMPORT.test(source)).toBe(true);
  });

  it("@anthropic-ai/sdk は server/aiAssist の外、openai は server/aiAssist と server/stt の外から import しない", () => {
    const offenders = sourceFiles(SRC)
      .filter((file) => {
        const match = SDK_IMPORT.exec(fs.readFileSync(file, "utf8"));
        SDK_IMPORT.lastIndex = 0;
        return match !== null && !isAllowedForImport(file, match);
      })
      .map((file) => path.relative(SRC, file));
    expect(offenders).toEqual([]);
  });
});
