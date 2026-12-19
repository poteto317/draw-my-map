/** 件数は所有者単位。文字数は Unicode コードポイント単位。 */
export const SHARE_LIMITS = {
  maps: 100,
  activeLinks: 500,
  revisions: 500,
  revisionsPerMap: 10,
  title: 200,
  localMapId: 128,
} as const;

export const SHARE_QUOTA_EXCEEDED = "quota-exceeded";
