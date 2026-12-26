import { searchableUrls } from "@/domain/search/searchableUrl";

describe("searchableUrls", () => {
  it.each<[string, string, string[]]>([
    [
      "パーセントエンコードを含めば、元の形と戻した形を順に返す（大文字小文字は変えない）",
      "https://Example.com/%E3%83%91%E3%82%B9",
      ["https://Example.com/%E3%83%91%E3%82%B9", "https://Example.com/パス"],
    ],
    ["戻しても同じなら 1 つだけ返す", "https://example.com/Report", ["https://example.com/Report"]],
    ["decodeURI できなければ元の形だけを返す", "https://example.com/%E3%81", ["https://example.com/%E3%81"]],
  ])("%s", (_name, url, expected) => {
    expect(searchableUrls(url)).toEqual(expected);
  });
});
