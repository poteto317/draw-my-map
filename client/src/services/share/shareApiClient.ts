import type { CreateShareValue, ShareLinkIssued } from "@/domain/share/shareLink";
import type { ShareLinkPermission } from "@/domain/share/shareLinkPermission";
import type { ShareListItem } from "@/domain/share/shareLocalMetaProjection";
import type { DeleteShareValue, ShareResult } from "@/domain/share/shareResult";

import { createShareRequest, jsonRequest } from "@/services/http/shareRequest";

export { parseShareResult, resolveFetch } from "@/services/http/shareRequest";

/** API client 側の別名（正本は domain ShareListItem） */
export type ShareListItemClient = ShareListItem;

export type ShareApiClient = {
  listMaps: () => Promise<ShareResult<ShareListItemClient[]>>;
  createShare: (input: {
    localMapId: string;
    title: string;
    documentJson: string;
  }) => Promise<ShareResult<CreateShareValue>>;
  publish: (
    sharedMapId: string,
    input: { documentJson: string },
  ) => Promise<ShareResult<{ revisionId: string }>>;
  createLink: (
    sharedMapId: string,
    permission: ShareLinkPermission,
  ) => Promise<ShareResult<ShareLinkIssued>>;
  revokeLink: (linkId: string) => Promise<ShareResult<void>>;
  reissueLink: (linkId: string) => Promise<ShareResult<ShareLinkIssued>>;
  deleteShare: (sharedMapId: string) => Promise<ShareResult<DeleteShareValue>>;
  /** permission はサーバーの生値（planShareViewLoad で parse する） */
  viewByToken: (
    token: string,
  ) => Promise<ShareResult<{ documentJson: string; permission: string }>>;
};

export function createShareApiClient(fetchImpl?: typeof fetch): ShareApiClient {
  const request = createShareRequest(fetchImpl);
  return {
    async listMaps() {
      return request("/api/share/maps", { method: "GET" });
    },
    async createShare(input) {
      return request("/api/share/maps", jsonRequest("POST", input));
    },
    async publish(sharedMapId, input) {
      return request(`/api/share/maps/${encodeURIComponent(sharedMapId)}/publish`, jsonRequest("POST", input));
    },
    async createLink(sharedMapId, permission) {
      return request(`/api/share/maps/${encodeURIComponent(sharedMapId)}/links`, jsonRequest("POST", { permission }));
    },
    async revokeLink(linkId) {
      return request(`/api/share/links/${encodeURIComponent(linkId)}/revoke`, { method: "POST" });
    },
    async reissueLink(linkId) {
      return request(`/api/share/links/${encodeURIComponent(linkId)}/reissue`, { method: "POST" });
    },
    async deleteShare(sharedMapId) {
      return request(`/api/share/maps/${encodeURIComponent(sharedMapId)}`, { method: "DELETE" });
    },
    async viewByToken(token) {
      return request(`/api/share/view/${encodeURIComponent(token)}`, { method: "GET" });
    },
  };
}
