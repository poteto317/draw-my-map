/** @jest-environment node */
import { createOpenAIClientOptions } from "@/server/common/openaiClientOptions";

describe("createOpenAIClientOptions", () => {
  // 定数を import せず文字どおりの値で比べる（送信先の書き間違いを見つけるため）
  it("渡したキー・時間の上限と、固定の送信先・組織なし・再試行なし・ログ off を返す（L-752）", () => {
    expect(createOpenAIClientOptions("sk-test-a", 1234)).toStrictEqual({
      apiKey: "sk-test-a",
      organization: null,
      project: null,
      baseURL: "https://api.openai.com/v1",
      timeout: 1234,
      maxRetries: 0,
      logLevel: "off",
    });
  });
});
