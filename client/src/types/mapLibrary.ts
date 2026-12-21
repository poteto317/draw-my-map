export type MapIndexEntry = {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
};

export type MapFolder = {
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
  readonly updatedAt: string;
};

export type MapUserMeta = {
  readonly favorite?: boolean; // true のみ保持（false はキー省略）
  readonly lastOpenedAt?: string; // 厳密 ISO 8601（UTC）
  readonly folderId?: string; // 所属フォルダー ID（未分類はキー省略）
  readonly archivedAt?: string; // 厳密 ISO 8601（UTC）。キーあり＝アーカイブ（Phase 27・060）
};
