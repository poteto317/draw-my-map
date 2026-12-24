import { hasForbiddenNameCharacter } from "@/domain/shared/forbiddenNameCharacter";

// 失敗したときにどの文字かが分かるように、テスト名は文字そのものから作る
function withCodePointLabel(characters: readonly string[]): [string, string][] {
  return characters.map((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return [`U+${codePoint.toString(16).toUpperCase().padStart(4, "0")}`, character];
  });
}

describe("hasForbiddenNameCharacter", () => {
  describe("制御文字", () => {
    it.each(withCodePointLabel(["\u0000", "\u0008", "\u000e", "\u001f", "\u007f", "\u009f"]))(
      "範囲の端の %s は拒否する",
      (_label, character) => {
        expect(hasForbiddenNameCharacter(character)).toBe(true);
      },
    );

    it.each(withCodePointLabel(["\u0009", "\u000d", "\u0020", "\u007e", "\u00a0"]))(
      "範囲のすぐ外の %s は拒否しない",
      (_label, character) => {
        expect(hasForbiddenNameCharacter(character)).toBe(false);
      },
    );
  });

  describe("見えない書式文字", () => {
    it.each(
      withCodePointLabel([
        "\u00ad",
        "\u200b",
        "\u200c",
        "\u200e",
        "\u2060",
        "\ufe0d",
        "\ufff8",
        "\ufff9",
        "\ufffa",
        "\ufffb",
        "\u{e0001}",
      ]),
    )("%s は拒否する", (_label, character) => {
      expect(hasForbiddenNameCharacter(character)).toBe(true);
    });

    it.each(withCodePointLabel(["\u200d", "\ufe0e", "\ufe0f"]))("絵文字に要る %s は許可する", (_label, character) => {
      expect(hasForbiddenNameCharacter(character)).toBe(false);
    });

    it.each(withCodePointLabel(["\ufe10", "\ufffc"]))("範囲のすぐ外の %s は許可する", (_label, character) => {
      expect(hasForbiddenNameCharacter(character)).toBe(false);
    });
  });

  it.each([
    ["空文字列", ""],
    ["ふつうの文字だけ", "abc"],
    ["U+200D で連結した絵文字", "\u{1f468}\u200d\u{1f469}\u200d\u{1f467}"],
    ["U+FE0F の付いた絵文字", "\u2764\ufe0f"],
  ])("%sは拒否しない", (_name, value) => {
    expect(hasForbiddenNameCharacter(value)).toBe(false);
  });

  it.each([
    ["制御文字 U+0000", "abc\u0000"],
    ["見えない書式文字 U+200B", "abc\u200b"],
    ["サロゲートペアの U+E0001", "abc\u{e0001}"],
    ["許可した U+200D の後の U+200B", "abc\u200d\u200b"],
  ])("末尾にある%sを拒否する", (_name, value) => {
    expect(hasForbiddenNameCharacter(value)).toBe(true);
  });
});
