import type {
  CollabSessionEndValue,
  CollabSessionGetValue,
  CollabSessionJoinValue,
  CollabSessionStartValue,
} from "@/domain/collab/collabApiDto";
import type { ShareResult } from "@/domain/share/shareResult";
import { createShareRequest, jsonRequest } from "@/services/http/shareRequest";

type FetchLike = typeof fetch;

export type CollabApiClient = {
  startSession: (input: {
    localMapId: string;
    sharedMapId?: string;
    documentJson?: string;
    seedFromArtifact?: boolean;
  }) => Promise<ShareResult<CollabSessionStartValue>>;
  joinSession: (input: {
    token: string;
  }) => Promise<ShareResult<CollabSessionJoinValue>>;
  endSession: (sessionId: string, update?: Uint8Array) => Promise<ShareResult<CollabSessionEndValue>>;
  /** 退出。D1 参加者削除（枠解放）。ルームは存続 */
  leaveSession: (sessionId: string) => Promise<ShareResult<void>>;
  getSession: (sessionId: string) => Promise<ShareResult<CollabSessionGetValue>>;
  /** reconnecting 用。短命 ticket（60 秒）を取り直す */
  reissueTicket: (sessionId: string, token?: string) => Promise<ShareResult<CollabSessionStartValue>>;
};

export function createCollabApiClient(fetchImpl?: FetchLike): CollabApiClient {
  const request = createShareRequest(fetchImpl);

  return {
    async startSession(input) {
      return request<CollabSessionStartValue>("/api/collab/sessions", jsonRequest("POST", input));
    },

    async joinSession(input) {
      return request<CollabSessionJoinValue>("/api/collab/join", jsonRequest("POST", input));
    },

    async endSession(sessionId, update) {
      const action = update === undefined ? "end" : "end-with-update";
      return request<CollabSessionEndValue>(
        `/api/collab/sessions/${encodeURIComponent(sessionId)}/${action}`,
        update === undefined
          ? { method: "POST" }
          : {
              method: "POST",
              headers: { "Content-Type": "application/octet-stream" },
              body: new Uint8Array(update),
            },
      );
    },

    async leaveSession(sessionId) {
      return request<void>(
        `/api/collab/sessions/${encodeURIComponent(sessionId)}/leave`,
        { method: "POST" },
      );
    },

    async getSession(sessionId) {
      return request<CollabSessionGetValue>(
        `/api/collab/sessions/${encodeURIComponent(sessionId)}`,
        { method: "GET" },
      );
    },

    async reissueTicket(sessionId, token) {
      return request<CollabSessionStartValue>(
        `/api/collab/sessions/${encodeURIComponent(sessionId)}/ticket`,
        token === undefined
          ? { method: "POST" }
          : jsonRequest("POST", { token }),
      );
    },
  };
}
