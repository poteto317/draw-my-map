import { restoreOriginals } from "@/services/persistence/journalRollback";
import { createRecordingStorage } from "@/testing/mapLibraryTestStorage";

const JOURNAL = "journal";
const ENTRIES = [
  { key: "b", value: "b の原本" },
  { key: "new", value: null },
  { key: "a", value: "a の原本" },
];
const initial = { [JOURNAL]: "記録", a: "書いた a", b: "書いた b", new: "書いた new", other: "無関係" };

describe("restoreOriginals", () => {
  it("渡した順に戻し、null は削除して、最後にジャーナルを消す", () => {
    const { storage, operations, entries } = createRecordingStorage({ initial });

    expect(restoreOriginals(storage, ENTRIES, JOURNAL)).toBe(true);
    expect(operations).toEqual([
      { type: "setItem", key: "b", value: "b の原本" },
      { type: "removeItem", key: "new" },
      { type: "setItem", key: "a", value: "a の原本" },
      { type: "removeItem", key: JOURNAL },
    ]);
    expect(entries()).toEqual({ a: "a の原本", b: "b の原本", other: "無関係" });
  });

  it("空の文字列は削除せずに書き戻す", () => {
    const { storage, entries } = createRecordingStorage({ initial });

    expect(restoreOriginals(storage, [{ key: "a", value: "" }], JOURNAL)).toBe(true);
    expect(entries().a).toBe("");
  });

  it.each(["b", "new", "a"])("%s を戻せなくても残りを試し、ジャーナルに触らず false を返す", (failedKey) => {
    const { storage, operations, entries } = createRecordingStorage({
      initial,
      failSetItem: (key) => key === failedKey,
      failRemoveItem: (key) => key === failedKey,
    });

    expect(restoreOriginals(storage, ENTRIES, JOURNAL)).toBe(false);
    expect(operations.map(({ key }) => key)).toEqual(["b", "new", "a"]);
    expect(entries()[JOURNAL]).toBe("記録");
  });

  it("ジャーナルを消せなければ、原本を戻したまま false を返す", () => {
    const { storage, entries } = createRecordingStorage({
      initial,
      failRemoveItem: (key) => key === JOURNAL,
    });

    expect(restoreOriginals(storage, ENTRIES, JOURNAL)).toBe(false);
    expect(entries()).toEqual({ [JOURNAL]: "記録", a: "a の原本", b: "b の原本", other: "無関係" });
  });

  it("戻すものが無ければ、ジャーナルだけを消す", () => {
    const { storage, operations } = createRecordingStorage({ initial });

    expect(restoreOriginals(storage, [], JOURNAL)).toBe(true);
    expect(operations).toEqual([{ type: "removeItem", key: JOURNAL }]);
  });
});
