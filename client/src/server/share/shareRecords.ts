export type SharedMapRecord = {
  id: string;
  ownerUserId: string;
  localMapId: string;
  title: string;
  currentRevisionId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ShareRevisionRecord = {
  id: string;
  sharedMapId: string;
  r2Key: string;
  byteSize: number;
  contentSha256: string;
  publishedAt: string;
};

export type ShareLinkRecord = {
  id: string;
  sharedMapId: string;
  tokenHash: string;
  permission: string;
  createdAt: string;
  revokedAt: string | null;
  expiresAt: null;
};

/** 閲覧の 1 クエリ結果。revision はマップの current_revision_id に一致する行 */
export type ShareViewRecord = {
  link: ShareLinkRecord;
  map: SharedMapRecord;
  revisionId: string;
  r2Key: string;
  contentSha256: string;
};
