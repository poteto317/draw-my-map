/**
 * Collab API のクライアント／サーバー共有 DTO（services が server を import しないため domain に置く）。
 */

export type CollabSessionStartValue = {
  omittedNodeCount?: number;
  sessionId: string;
  ticket: string;
  wsUrl: string;
};

/** join の成功値。participantAdded は、この join が参加者行を挿入したときだけ true。 */
export type CollabSessionJoinValue = CollabSessionStartValue & {
  participantAdded: boolean;
};

export type CollabSessionEndValue = {
  omittedNodeCount?: number;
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
  jti: string;
  sessionId: string;
  userId: string;
  linkId: string | null;
  exp: number;
};
