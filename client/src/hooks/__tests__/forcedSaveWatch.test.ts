import { observeForcedSave } from "@/hooks/forcedSaveWatch";

describe("observeForcedSave", () => {
  const force = { snapshot: "forced-json", baseRevision: 2, anchored: false };

  function watch(revision: number, current = force) {
    return { force: current, seenRevision: revision };
  }

  it("入力の印と見た世代を書き換えない", () => {
    const input = watch(1);
    observeForcedSave(input, 2, "see");
    expect(input).toEqual(watch(1));
  });

  it("要求世代を見たら文字列を残して印を付ける", () => {
    expect(observeForcedSave(watch(1), 2, "see").force).toEqual({
      snapshot: "forced-json",
      baseRevision: 2,
      anchored: true,
    });
  });

  it("要求世代を見たあとの別の世代では文字列を捨てる", () => {
    const seen = observeForcedSave(watch(1), 2, "see");
    expect(observeForcedSave(seen, 3, "see").force).toBeNull();
  });

  it("印が付く前の +1 だけは付け替えて残し、その次の世代では捨てる", () => {
    const advanced = observeForcedSave(watch(1), 3, "see");
    expect(advanced.force).toEqual({ snapshot: "forced-json", baseRevision: 3, anchored: true });
    expect(observeForcedSave(advanced, 4, "see").force).toBeNull();
  });

  it("1世代を超える飛びは要求文字列を捨てる", () => {
    expect(observeForcedSave(watch(1), 4, "see").force).toBeNull();
  });

  it("印が無ければ null", () => {
    expect(observeForcedSave({ force: null, seenRevision: 0 }, 1, "see").force).toBeNull();
  });

  it("書かないあいだは同じ世代を見ても印を付けず、続く +1 だけ文字列を残す", () => {
    const held = observeForcedSave(watch(2), 2, "skip");
    expect(held.force).toEqual(force);
    expect(held.seenRevision).toBe(2);
    expect(observeForcedSave(held, 3, "skip").force).toEqual({
      snapshot: "forced-json",
      baseRevision: 3,
      anchored: true,
    });
  });

  it("書くときは同じ世代で印を付け、続く別の世代では捨てる", () => {
    const seen = observeForcedSave(watch(2), 2, "see");
    expect(seen.force).toEqual({
      snapshot: "forced-json",
      baseRevision: 2,
      anchored: true,
    });
    expect(observeForcedSave(seen, 3, "see").force).toBeNull();
  });
});
