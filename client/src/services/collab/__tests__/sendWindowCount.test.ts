import { maxSendsInWindow } from "@/services/collab/testing/sendWindowCount";

describe("maxSendsInWindow", () => {
  it("空配列は 0", () => {
    expect(maxSendsInWindow([], 1000)).toBe(0);
  });

  it("窓の内側に 3 件あれば 3", () => {
    expect(maxSendsInWindow([0, 300, 900], 1000)).toBe(3);
  });

  it("窓ちょうど（t + windowMs）の送信は数えない", () => {
    expect(maxSendsInWindow([0, 1000], 1000)).toBe(1);
    expect(maxSendsInWindow([0, 999], 1000)).toBe(2);
  });

  it("どの送信を起点にした窓でも最大を取る", () => {
    expect(maxSendsInWindow([0, 1000, 1100, 1200], 1000)).toBe(3);
  });

  it("並びが昇順でなくても同じ結果になる", () => {
    expect(maxSendsInWindow([1200, 0, 1100, 1000], 1000)).toBe(3);
  });
});
