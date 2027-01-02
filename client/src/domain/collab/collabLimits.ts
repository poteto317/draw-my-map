/** 件数は所有者単位。文字数は Unicode コードポイント単位。 */
export const COLLAB_LIMITS = {
  /** SHARE_LIMITS.localMapId と同じ 128 文字（domain/collab を独立させるため重複定義し、テストで一致を保証する）。 */
  localMapId: 128,
  openSessionsPerOwner: 5,
  sessionsPerDayPerOwner: 20,
  sessionWindowMs: 24 * 60 * 60 * 1000,
  retainedArtifactsPerOwner: 200,
  /** 新しい成果物に置き換えられた成果物を、削除せずに残す期間 */
  supersededArtifactRetentionMs: 7 * 24 * 60 * 60 * 1000,
} as const;

export const COLLAB_QUOTA_EXCEEDED = "quota-exceeded";
