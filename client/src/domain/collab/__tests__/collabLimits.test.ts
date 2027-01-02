import { COLLAB_LIMITS, COLLAB_QUOTA_EXCEEDED } from "@/domain/collab/collabLimits";
import { SHARE_LIMITS } from "@/domain/share/shareLimits";

describe("COLLAB_LIMITS", () => {
  it("localMapId は SHARE_LIMITS.localMapId（128）と一致する", () => {
    expect(COLLAB_LIMITS.localMapId).toBe(SHARE_LIMITS.localMapId);
    expect(COLLAB_LIMITS.localMapId).toBe(128);
  });

  it("設計書どおりの件数・期間上限とエラーコードを定義する", () => {
    expect(COLLAB_LIMITS).toEqual({
      localMapId: 128,
      openSessionsPerOwner: 5,
      sessionsPerDayPerOwner: 20,
      sessionWindowMs: 24 * 60 * 60 * 1000,
      retainedArtifactsPerOwner: 200,
      supersededArtifactRetentionMs: 7 * 24 * 60 * 60 * 1000,
    });
    expect(COLLAB_QUOTA_EXCEEDED).toBe("quota-exceeded");
  });
});
