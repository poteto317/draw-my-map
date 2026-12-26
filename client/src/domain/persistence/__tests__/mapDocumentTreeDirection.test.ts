import { normalizeMapDocumentTreeDirection, projectMapDocumentTreeDirection } from "@/domain/persistence/mapDocumentTreeDirection";

describe("normalizeMapDocumentTreeDirection", () => {
  it("欠落はlrを返す", () => {
    expect(normalizeMapDocumentTreeDirection(undefined)).toEqual({ ok: true, value: "lr" });
  });

  it.each(["lr", "tb"] as const)("有効な%sを返す", (direction) => {
    expect(normalizeMapDocumentTreeDirection(direction)).toEqual({ ok: true, value: direction });
  });

  it.each(["grid", 1, null, false])("不正な値%pを拒否する", (raw) => {
    expect(normalizeMapDocumentTreeDirection(raw)).toEqual({
      ok: false,
      error: "treeDirectionはlrまたはtbである必要があります。",
    });
  });
});

describe("projectMapDocumentTreeDirection", () => {
  it("lrのときキーを省略する", () => {
    expect(projectMapDocumentTreeDirection("lr")).toEqual({});
    expect(projectMapDocumentTreeDirection(undefined)).toEqual({});
  });

  it("tbのときだけ書き出す", () => {
    expect(projectMapDocumentTreeDirection("tb")).toEqual({ treeDirection: "tb" });
  });
});