import { parseShareMentions } from "@/domain/share/parseShareMentions";

describe("parseShareMentions", () => {
  const participants = [
    { userId: "u1", displayName: "太郎" },
    { userId: "u2", displayName: "山田" },
    { userId: "u3", displayName: "山田太郎" },
  ];

  it("本文に @ が無ければ空", () => {
    expect(parseShareMentions("こんにちは", participants)).toEqual([]);
  });

  it("空本文は空", () => {
    expect(parseShareMentions("", participants)).toEqual([]);
  });

  it("ちょうど1人に完全一致したメンションを返す", () => {
    expect(parseShareMentions("よろしくお願いします @太郎", participants)).toEqual([
      { userId: "u1", displayName: "太郎" },
    ]);
  });

  it("最長一致を優先する（@山田太郎 は 山田太郎）", () => {
    expect(parseShareMentions("@山田太郎 見て", participants)).toEqual([
      { userId: "u3", displayName: "山田太郎" },
    ]);
  });

  it("短い名前だけのときは短い一致を使う", () => {
    expect(parseShareMentions("@山田 見て", participants)).toEqual([
      { userId: "u2", displayName: "山田" },
    ]);
  });

  it("同名が2人以上ならそのメンションは通知しない", () => {
    const ambiguous = [
      { userId: "a", displayName: "佐藤" },
      { userId: "b", displayName: "佐藤" },
      { userId: "c", displayName: "花子" },
    ];
    expect(parseShareMentions("@佐藤 と @花子", ambiguous)).toEqual([
      { userId: "c", displayName: "花子" },
    ]);
  });

  it("一致0件のメンションは無視する", () => {
    expect(parseShareMentions("@存在しない人 へ", participants)).toEqual([]);
  });

  it("同一 userId への重複 @ は1回に畳む", () => {
    expect(parseShareMentions("@太郎 と @太郎 もう一度", participants)).toEqual([
      { userId: "u1", displayName: "太郎" },
    ]);
  });

  it("複数人を順に解決する", () => {
    expect(parseShareMentions("@太郎 と @山田 へ", participants)).toEqual([
      { userId: "u1", displayName: "太郎" },
      { userId: "u2", displayName: "山田" },
    ]);
  });

  it("大文字小文字・空白は完全一致（部分一致や無視はしない）", () => {
    const mixed = [{ userId: "x", displayName: "Alice" }];
    expect(parseShareMentions("@alice", mixed)).toEqual([]);
    expect(parseShareMentions("@Alice", mixed)).toEqual([
      { userId: "x", displayName: "Alice" },
    ]);
    expect(parseShareMentions("@ Alice", mixed)).toEqual([]);
  });

  it("参加者に無い接頭辞だけの @ はスキップして続きを走査", () => {
    expect(parseShareMentions("@@太郎", participants)).toEqual([
      { userId: "u1", displayName: "太郎" },
    ]);
  });

  it("単語境界なしでも @表示名 を解決する（クライアント autocomplete と同じ）", () => {
    expect(parseShareMentions("foo@太郎 bar", participants)).toEqual([
      { userId: "u1", displayName: "太郎" },
    ]);
  });

  it("空白を含む表示名も完全一致する", () => {
    const spaced = [{ userId: "s", displayName: "山田 太郎" }];
    expect(parseShareMentions("hey @山田 太郎!", spaced)).toEqual([
      { userId: "s", displayName: "山田 太郎" },
    ]);
  });
});
