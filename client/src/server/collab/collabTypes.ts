export type {
  CollabSessionEndValue,
  CollabSessionGetValue,
  CollabSessionJoinValue,
  CollabSessionStartValue,
  CollabTicketClaims,
} from "@/domain/collab/collabApiDto";

/** D1 collab_sessions 行。creating = DO seed 前。公開参加は active のみ */
export type CollabSessionStatus = "creating" | "active" | "ended" | "failed";

export type CollabSessionRow = {
  id: string;
  ownerUserId: string;
  localMapId: string;
  sharedMapId: string | null;
  disconnectPending?: boolean;
  status: CollabSessionStatus;
  artifactR2Key: string | null;
  createdAt: string;
  endedAt: string | null;
  /** ルーム文書を削除済みか。getSession と listUnclosed だけが読む。ほかの取得と、D1 に列が無い環境では undefined */
  roomPurged?: boolean;
};

export type CollabParticipantRow = {
  sessionId: string;
  userId: string;
  joinedAt: string;
};
