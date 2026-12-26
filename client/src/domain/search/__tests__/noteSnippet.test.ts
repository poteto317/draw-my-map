import { extractNoteSnippet, indexNote } from "@/domain/search/noteSnippet";

function snippetOf(note: string, normalizedQuery: string): string {
  const index = indexNote(note);
  return extractNoteSnippet(index, normalizedQuery, index.normalized.indexOf(normalizedQuery));
}

describe("noteSnippet", () => {
  it("80 コードポイント以内なら、改行を半角スペースにして全文を返す", () => {
    expect(snippetOf("一行目\r\n目印\n終", "目印")).toBe("一行目 目印 終");
  });

  it("長いメモは、一致の前後を同じ長さだけ残して両端を省略記号にする", () => {
    expect(snippetOf(`${"あ".repeat(100)}目印${"い".repeat(100)}`, "目印")).toBe(
      `…${"あ".repeat(38)}目印${"い".repeat(38)}…`,
    );
  });

  it("正規化で長さが変わる文字の後ろでも、元の文字の位置で抜粋する", () => {
    // ㍿ は NFKC で 4 文字、ｶﾞ は 1 文字になる
    expect(snippetOf(`${"㍿".repeat(100)}ｶﾞ目印${"い".repeat(100)}`, "ガ目印")).toBe(
      `…${"㍿".repeat(37)}ｶﾞ目印${"い".repeat(37)}…`,
    );
  });
});
