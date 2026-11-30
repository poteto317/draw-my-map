import { distinctCommentAuthorIds } from "@/domain/share/distinctCommentAuthorIds";

describe("distinctCommentAuthorIds", () => {
  it("exclude 以外を出現順・重複なしで返す", () => {
    expect(
      distinctCommentAuthorIds(
        [
          { authorUserId: "a" },
          { authorUserId: "b" },
          { authorUserId: "a" },
          { authorUserId: "c" },
          { authorUserId: "b" },
        ],
        "c",
      ),
    ).toEqual(["a", "b"]);
  });

  it("全員 exclude か空なら空配列", () => {
    expect(distinctCommentAuthorIds([], "x")).toEqual([]);
    expect(
      distinctCommentAuthorIds([{ authorUserId: "x" }, { authorUserId: "x" }], "x"),
    ).toEqual([]);
  });
});
