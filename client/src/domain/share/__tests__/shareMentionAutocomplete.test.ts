import {
  filterMentionCandidates,
  findMentionQueryAtCursor,
  insertMentionAtQuery,
} from "@/domain/share/shareMentionAutocomplete";

describe("findMentionQueryAtCursor", () => {
  it("@ の直後で空クエリを返す", () => {
    expect(findMentionQueryAtCursor("hello @", 7)).toEqual({ start: 6, query: "" });
  });

  it("部分入力のクエリを返す", () => {
    expect(findMentionQueryAtCursor("hi @山", 5)).toEqual({ start: 3, query: "山" });
  });

  it("空白後の @ だけをメンション開始とみなす", () => {
    expect(findMentionQueryAtCursor("a@b", 3)).toBeNull();
    expect(findMentionQueryAtCursor("a @b", 4)).toEqual({ start: 2, query: "b" });
  });

  it("クエリに空白が入ると無効", () => {
    expect(findMentionQueryAtCursor("@山 田", 4)).toBeNull();
  });
});

describe("filterMentionCandidates", () => {
  const names = ["山田", "山田太郎", "佐藤"];

  it("空クエリは全件", () => {
    expect(filterMentionCandidates(names, "")).toEqual(names);
  });

  it("前方一致で絞る（大小区別あり）", () => {
    expect(filterMentionCandidates(names, "山")).toEqual(["山田", "山田太郎"]);
    expect(filterMentionCandidates(["Alice", "alice"], "A")).toEqual(["Alice"]);
  });
});

describe("insertMentionAtQuery", () => {
  it("@クエリを @表示名 に置き換える", () => {
    expect(insertMentionAtQuery("hi @山", { start: 3, query: "山" }, 5, "山田")).toEqual({
      text: "hi @山田 ",
      cursor: 7,
    });
  });
});
