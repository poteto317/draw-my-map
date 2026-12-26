import {
  resolvePinnedRunStart,
  type PinnedRunStart,
} from "@/domain/nodes/nodePinnedRunPlacement";

type Input = Parameters<typeof resolvePinnedRunStart>[0];

describe("resolvePinnedRunStart", () => {
  it.each<[string, Input, PinnedRunStart]>([
    ["両側にピンが無い", { prevEnd: null, nextStart: null, size: 60, gap: 10 }, { kind: "unanchored" }],
    ["前だけ: 前の終わりから間隔を空ける", { prevEnd: 100, nextStart: null, size: 60, gap: 10 }, { kind: "start", value: 110 }],
    ["後ろだけ: 後ろの始まりの手前に詰める", { prevEnd: null, nextStart: 200, size: 60, gap: 10 }, { kind: "start", value: 130 }],
    ["両側: 空きがあれば前に寄せる", { prevEnd: 100, nextStart: 300, size: 60, gap: 10 }, { kind: "start", value: 110 }],
    ["両側: ちょうど収まる", { prevEnd: 100, nextStart: 180, size: 60, gap: 10 }, { kind: "start", value: 110 }],
    ["両側: 1 足りない", { prevEnd: 100, nextStart: 179, size: 60, gap: 10 }, { kind: "failed" }],
    ["両側: ピンの順が逆", { prevEnd: 300, nextStart: 100, size: 60, gap: 10 }, { kind: "failed" }],
    ["端が 0 でも、ピンがあるものとして扱う（前）", { prevEnd: 0, nextStart: null, size: 60, gap: 10 }, { kind: "start", value: 10 }],
    ["端が 0 でも、ピンがあるものとして扱う（後ろ）", { prevEnd: null, nextStart: 0, size: 60, gap: 10 }, { kind: "start", value: -70 }],
  ])("%s", (_name, input, expected) => {
    expect(resolvePinnedRunStart(input)).toEqual(expected);
  });

  it.each<[string, Input]>([
    ["前の終わりが無限大", { prevEnd: Infinity, nextStart: null, size: 60, gap: 10 }],
    ["後ろの始まりが NaN", { prevEnd: null, nextStart: NaN, size: 60, gap: 10 }],
    ["両側のうち後ろが無限大", { prevEnd: 0, nextStart: Infinity, size: 60, gap: 10 }],
    ["並びの大きさが無限大", { prevEnd: null, nextStart: 0, size: Infinity, gap: 10 }],
    ["桁落ちで前の間隔を足せない", { prevEnd: 1e20, nextStart: null, size: 60, gap: 10 }],
    ["桁落ちで後ろの間隔を引けない", { prevEnd: null, nextStart: 1e20, size: 60, gap: 10 }],
  ])("%sなら failed にする", (_name, input) => {
    expect(resolvePinnedRunStart(input)).toEqual({ kind: "failed" });
  });

  it("後ろだけのときは、間隔、並びの大きさの順に引く（丸めの結果を変えない）", () => {
    const value = 0.3 - 0.1 - 0.7;
    expect(value).not.toBe(0.3 - (0.1 + 0.7));
    expect(resolvePinnedRunStart({ prevEnd: null, nextStart: 0.3, size: 0.7, gap: 0.1 })).toEqual({ kind: "start", value });
  });
});
