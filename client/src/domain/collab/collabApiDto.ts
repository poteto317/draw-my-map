/**
 * Collab API のクライアント／サーバー共有 DTO（services が server を import しないため domain に置く）。
 */

export type CollabSessionStartValue = {
  sessionId: string;
  ticket: string;
  wsUrl: string;
};

/** join の戻り。participantAdded が false のときは既に参加中（別タブ等）で、未接続の後始末では leave しない。 */
export type CollabSessionJoinValue = CollabSessionStartValue & {
  participantAdded: boolean;
};

export type CollabSessionEndValue = {
  documentJson: string;
};

export type CollabSessionGetValue = {
  id: string;
  localMapId: string;
  sharedMapId: string | null;
  status: "creating" | "active" | "ended" | "failed";
  hasArtifact: boolean;
  createdAt: string;
  endedAt: string | null;
};

export type CollabTicketClaims = {
  sessionId: string;
  userId: string;
  exp: number;
};
