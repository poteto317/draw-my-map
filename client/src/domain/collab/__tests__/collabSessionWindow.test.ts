import { COLLAB_LIMITS } from "@/domain/collab/collabLimits";
import { computeWindowStartIso } from "@/domain/collab/collabSessionWindow";

const BASE_ISO = "2026-12-28T12:00:00.000Z";
const BASE_MS = Date.parse(BASE_ISO);

describe("computeWindowStartIso", () => {
  it("有効な ISO 日時から 24 時間前を返す", () => {
    expect(computeWindowStartIso(BASE_ISO, 0)).toBe(
      new Date(BASE_MS - COLLAB_LIMITS.sessionWindowMs).toISOString(),
    );
  });

  it("非有限日時（'now' 等）では RangeError を投げず fallbackMs 基準で算出する", () => {
    expect(() => computeWindowStartIso("now", BASE_MS)).not.toThrow();
    expect(computeWindowStartIso("now", BASE_MS)).toBe(
      new Date(BASE_MS - COLLAB_LIMITS.sessionWindowMs).toISOString(),
    );
    expect(computeWindowStartIso("", BASE_MS)).toBe(
      new Date(BASE_MS - COLLAB_LIMITS.sessionWindowMs).toISOString(),
    );
  });
});
