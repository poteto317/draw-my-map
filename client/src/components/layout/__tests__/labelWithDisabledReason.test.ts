import { labelWithDisabledReason } from "@/components/layout/labelWithDisabledReason";

describe("labelWithDisabledReason", () => {
  it.each<[string, string | null | undefined, string]>([
    ["理由あり", "書き出し中です", "共有（書き出し中です）"],
    ["undefined", undefined, "共有"],
    ["null", null, "共有"],
    ["空文字", "", "共有"],
  ])("%s", (_name, reason, expected) => {
    expect(labelWithDisabledReason("共有", reason)).toBe(expected);
  });
});
