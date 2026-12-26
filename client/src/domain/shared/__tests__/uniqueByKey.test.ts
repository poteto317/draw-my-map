import { uniqueByKey } from "@/domain/shared/uniqueByKey";

describe("uniqueByKey", () => {
  it("鍵が同じものは最初に出てきたものだけを、元の順で残す", () => {
    const first = { key: "a", value: 1 };
    const second = { key: "b", value: 2 };
    const sameAsFirst = { key: "a", value: 3 };
    const input = [first, second, sameAsFirst];

    const unique = uniqueByKey(input, (item) => item.key);

    expect(unique).toHaveLength(2);
    expect(unique[0]).toBe(first);
    expect(unique[1]).toBe(second);
    expect(input).toEqual([first, second, sameAsFirst]);
  });

  it("空の並びは、新しい空の並びになる", () => {
    const input: string[] = [];
    const unique = uniqueByKey(input, (item) => item);
    expect(unique).toEqual([]);
    expect(unique).not.toBe(input);
  });
});
