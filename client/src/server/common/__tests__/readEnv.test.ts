/** @jest-environment node */
import { readEnv } from "@/server/common/readEnv";

describe("readEnv", () => {
  it.each<[string, Record<string, string | undefined>, string | undefined]>([
    ["名前が無い", {}, undefined],
    ["値が undefined", { NAME: undefined }, undefined],
    ["空", { NAME: "" }, undefined],
    ["空白・タブ・改行だけ", { NAME: " \t\n" }, undefined],
    ["前後の空白・改行を除く", { NAME: " \tvalue\n" }, "value"],
    ["途中の空白は残す", { NAME: "a b" }, "a b"],
    ["大文字・小文字を変えない", { NAME: "Value" }, "Value"],
    ["0 は値として返す", { NAME: "0" }, "0"],
    ["ほかの名前の値を返さない", { OTHER: "value" }, undefined],
  ])("%s", (_name, env, expected) => {
    expect(readEnv(env, "NAME")).toBe(expected);
  });
});
