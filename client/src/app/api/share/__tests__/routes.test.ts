/** @jest-environment node */
import { GET as getListShareMaps } from "../maps/route";
import { POST as postCreateShareMap } from "../maps/route";
import { DELETE as deleteDeleteShareMap } from "../maps/[id]/route";
import { POST as postCreateShareLink } from "../maps/[id]/links/route";
import { POST as postPublishShareMap } from "../maps/[id]/publish/route";
import { POST as postReissueShareLink } from "../links/[id]/reissue/route";
import { POST as postRevokeShareLink } from "../links/[id]/revoke/route";
import { GET as getViewShare } from "../view/[token]/route";
import { GET as getListCommentThreads } from "../maps/[id]/comment-threads/route";
import { POST as postCreateCommentThread } from "../maps/[id]/comment-threads/route";
import { POST as postReopenCommentThread } from "../maps/[id]/comment-threads/[threadId]/reopen/route";
import { POST as postReplyCommentThread } from "../maps/[id]/comment-threads/[threadId]/replies/route";
import { POST as postResolveCommentThread } from "../maps/[id]/comment-threads/[threadId]/resolve/route";
import { DELETE as deleteDeleteComment } from "../maps/[id]/comments/[commentId]/route";
import { GET as getListCommentParticipants } from "../maps/[id]/comment-participants/route";
import { GET as getListShareNotifications } from "../maps/[id]/notifications/route";
import { POST as postMarkShareNotificationsRead } from "../maps/[id]/notifications/read/route";
import { GET as getGetShareNotificationPrefs } from "../maps/[id]/notification-prefs/route";
import { PATCH as patchPatchShareNotificationPrefs } from "../maps/[id]/notification-prefs/route";
import { GET as getListCommentThreadsAsViewer } from "../view/[token]/comment-threads/route";
import { POST as postCreateCommentThreadAsViewer } from "../view/[token]/comment-threads/route";
import { POST as postReopenCommentThreadAsViewer } from "../view/[token]/comment-threads/[threadId]/reopen/route";
import { POST as postReplyCommentThreadAsViewer } from "../view/[token]/comment-threads/[threadId]/replies/route";
import { POST as postResolveCommentThreadAsViewer } from "../view/[token]/comment-threads/[threadId]/resolve/route";
import { DELETE as deleteDeleteCommentAsViewer } from "../view/[token]/comments/[commentId]/route";
import { GET as getListCommentParticipantsAsViewer } from "../view/[token]/comment-participants/route";
import { GET as getListShareNotificationsAsViewer } from "../view/[token]/notifications/route";
import { POST as postMarkShareNotificationsReadAsViewer } from "../view/[token]/notifications/read/route";
import { GET as getGetShareNotificationPrefsAsViewer } from "../view/[token]/notification-prefs/route";
import { PATCH as patchPatchShareNotificationPrefsAsViewer } from "../view/[token]/notification-prefs/route";
import {
  handleCreateShareLink,
  handleCreateShareMap,
  handleDeleteShareMap,
  handleListShareMaps,
  handlePublishShareMap,
  handleReissueShareLink,
  handleRevokeShareLink,
  handleViewShare,
} from "@/server/share/handleShareApi";
import {
  handleCreateCommentThread,
  handleDeleteComment,
  handleListCommentThreads,
  handleReopenCommentThread,
  handleReplyCommentThread,
  handleResolveCommentThread,
} from "@/server/share/handleShareCommentsApi";
import {
  handleListCommentParticipants,
  handleListShareNotifications,
  handleMarkShareNotificationsRead,
} from "@/server/share/handleShareNotificationsApi";
import {
  handleGetShareNotificationPrefs,
  handlePatchShareNotificationPrefs,
} from "@/server/share/handleShareNotificationPrefsApi";

jest.mock("@/auth", () => ({ auth: jest.fn() }));
jest.mock("@/server/share/handleShareApi", () => ({
  handleCreateShareLink: jest.fn(),
  handleCreateShareMap: jest.fn(),
  handleDeleteShareMap: jest.fn(),
  handleListShareMaps: jest.fn(),
  handlePublishShareMap: jest.fn(),
  handleReissueShareLink: jest.fn(),
  handleRevokeShareLink: jest.fn(),
  handleViewShare: jest.fn(),
}));
jest.mock("@/server/share/handleShareCommentsApi", () => ({
  handleCreateCommentThread: jest.fn(),
  handleDeleteComment: jest.fn(),
  handleListCommentThreads: jest.fn(),
  handleReopenCommentThread: jest.fn(),
  handleReplyCommentThread: jest.fn(),
  handleResolveCommentThread: jest.fn(),
}));
jest.mock("@/server/share/handleShareNotificationsApi", () => ({
  handleListCommentParticipants: jest.fn(),
  handleListShareNotifications: jest.fn(),
  handleMarkShareNotificationsRead: jest.fn(),
}));
jest.mock("@/server/share/handleShareNotificationPrefsApi", () => ({
  handleGetShareNotificationPrefs: jest.fn(),
  handlePatchShareNotificationPrefs: jest.fn(),
}));

const configuredEnv: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  CF_SHARE_TOKEN_SECRET: "test-token-secret",
  CF_SHARE_ACCOUNT_ID: "account",
  CF_SHARE_API_TOKEN: "test-api-token",
  CF_SHARE_D1_DATABASE_ID: "database",
  CF_SHARE_R2_ACCESS_KEY_ID: "test-access-key",
  CF_SHARE_R2_SECRET_ACCESS_KEY: "test-secret-key",
  CF_SHARE_R2_BUCKET: "bucket",
  CF_SHARE_R2_ENDPOINT: "https://r2.example.test",
};

const routes = [
  ["GET", "/api/share/maps", getListShareMaps, handleListShareMaps, []],
  ["POST", "/api/share/maps", postCreateShareMap, handleCreateShareMap, []],
  ["DELETE", "/api/share/maps/map-1", deleteDeleteShareMap, handleDeleteShareMap, ["map-1"]],
  ["POST", "/api/share/maps/map-1/links", postCreateShareLink, handleCreateShareLink, ["map-1"]],
  ["POST", "/api/share/maps/map-1/publish", postPublishShareMap, handlePublishShareMap, ["map-1"]],
  ["POST", "/api/share/links/map-1/reissue", postReissueShareLink, handleReissueShareLink, ["map-1"]],
  ["POST", "/api/share/links/map-1/revoke", postRevokeShareLink, handleRevokeShareLink, ["map-1"]],
  ["GET", "/api/share/view/link-token", getViewShare, handleViewShare, ["link-token"]],
  ["GET", "/api/share/maps/map-1/comment-threads", getListCommentThreads, handleListCommentThreads, [{ kind: "owner", sharedMapId: "map-1" }]],
  ["POST", "/api/share/maps/map-1/comment-threads", postCreateCommentThread, handleCreateCommentThread, [{ kind: "owner", sharedMapId: "map-1" }]],
  ["POST", "/api/share/maps/map-1/comment-threads/thread-1/reopen", postReopenCommentThread, handleReopenCommentThread, [{ kind: "owner", sharedMapId: "map-1" }, "thread-1"]],
  ["POST", "/api/share/maps/map-1/comment-threads/thread-1/replies", postReplyCommentThread, handleReplyCommentThread, [{ kind: "owner", sharedMapId: "map-1" }, "thread-1"]],
  ["POST", "/api/share/maps/map-1/comment-threads/thread-1/resolve", postResolveCommentThread, handleResolveCommentThread, [{ kind: "owner", sharedMapId: "map-1" }, "thread-1"]],
  ["DELETE", "/api/share/maps/map-1/comments/comment-1", deleteDeleteComment, handleDeleteComment, [{ kind: "owner", sharedMapId: "map-1" }, "comment-1"]],
  ["GET", "/api/share/maps/map-1/comment-participants", getListCommentParticipants, handleListCommentParticipants, [{ kind: "owner", sharedMapId: "map-1" }]],
  ["GET", "/api/share/maps/map-1/notifications", getListShareNotifications, handleListShareNotifications, [{ kind: "owner", sharedMapId: "map-1" }]],
  ["POST", "/api/share/maps/map-1/notifications/read", postMarkShareNotificationsRead, handleMarkShareNotificationsRead, [{ kind: "owner", sharedMapId: "map-1" }]],
  ["GET", "/api/share/maps/map-1/notification-prefs", getGetShareNotificationPrefs, handleGetShareNotificationPrefs, [{ kind: "owner", sharedMapId: "map-1" }]],
  ["PATCH", "/api/share/maps/map-1/notification-prefs", patchPatchShareNotificationPrefs, handlePatchShareNotificationPrefs, [{ kind: "owner", sharedMapId: "map-1" }]],
  ["GET", "/api/share/view/link-token/comment-threads", getListCommentThreadsAsViewer, handleListCommentThreads, [{ kind: "token", token: "link-token" }]],
  ["POST", "/api/share/view/link-token/comment-threads", postCreateCommentThreadAsViewer, handleCreateCommentThread, [{ kind: "token", token: "link-token" }]],
  ["POST", "/api/share/view/link-token/comment-threads/thread-1/reopen", postReopenCommentThreadAsViewer, handleReopenCommentThread, [{ kind: "token", token: "link-token" }, "thread-1"]],
  ["POST", "/api/share/view/link-token/comment-threads/thread-1/replies", postReplyCommentThreadAsViewer, handleReplyCommentThread, [{ kind: "token", token: "link-token" }, "thread-1"]],
  ["POST", "/api/share/view/link-token/comment-threads/thread-1/resolve", postResolveCommentThreadAsViewer, handleResolveCommentThread, [{ kind: "token", token: "link-token" }, "thread-1"]],
  ["DELETE", "/api/share/view/link-token/comments/comment-1", deleteDeleteCommentAsViewer, handleDeleteComment, [{ kind: "token", token: "link-token" }, "comment-1"]],
  ["GET", "/api/share/view/link-token/comment-participants", getListCommentParticipantsAsViewer, handleListCommentParticipants, [{ kind: "token", token: "link-token" }]],
  ["GET", "/api/share/view/link-token/notifications", getListShareNotificationsAsViewer, handleListShareNotifications, [{ kind: "token", token: "link-token" }]],
  ["POST", "/api/share/view/link-token/notifications/read", postMarkShareNotificationsReadAsViewer, handleMarkShareNotificationsRead, [{ kind: "token", token: "link-token" }]],
  ["GET", "/api/share/view/link-token/notification-prefs", getGetShareNotificationPrefsAsViewer, handleGetShareNotificationPrefs, [{ kind: "token", token: "link-token" }]],
  ["PATCH", "/api/share/view/link-token/notification-prefs", patchPatchShareNotificationPrefsAsViewer, handlePatchShareNotificationPrefs, [{ kind: "token", token: "link-token" }]],
] as const;

const params = {
  id: "map-1",
  token: "link-token",
  threadId: "thread-1",
  commentId: "comment-1",
};

afterEach(() => {
  jest.restoreAllMocks();
  jest.resetAllMocks();
});

describe.each(routes)("%s %s", (method, path, route, handler, handlerParams) => {
  const context = { params: Promise.resolve(params) };

  it("returns 503 when required configuration is absent", async () => {
    jest.replaceProperty(process, "env", { NODE_ENV: "test" });
    const request = new Request(new URL(path, "https://maps.example.test"), { method, headers: method === "GET" ? {} : { origin: "https://maps.example.test" } });

    const response = await route(request, context);

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, reason: "not-configured" });
    expect(handler).not.toHaveBeenCalled();
  });

  it("passes the request and route parameters to the handler", async () => {
    jest.replaceProperty(process, "env", configuredEnv);
    const request = new Request(new URL(path, "https://maps.example.test"), {
      method,
      headers: { origin: "https://maps.example.test", "x-forwarded-host": "untrusted.example.test" },
    });
    const expectedResponse = new Response("handler result", { status: 202 });
    jest.mocked(handler).mockResolvedValue(expectedResponse);

    await expect(route(request, context)).resolves.toBe(expectedResponse);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(request, ...handlerParams, expect.objectContaining({
      tokenSecret: configuredEnv.CF_SHARE_TOKEN_SECRET,
      publicOrigin: "https://maps.example.test",
    }));
  });

  it("passes trustedClientIp read from TRUSTED_IP_HEADER to the handler", async () => {
    jest.replaceProperty(process, "env", {
      ...configuredEnv,
      TRUSTED_IP_HEADER: "cf-connecting-ip",
    });
    const request = new Request(new URL(path, "https://maps.example.test"), { method, headers: method === "GET" ? {} : { origin: "https://maps.example.test" } });
    jest.mocked(handler).mockResolvedValue(new Response("handler result", { status: 202 }));

    await route(request, context);

    expect(handler).toHaveBeenCalledWith(request, ...handlerParams, expect.objectContaining({
      trustedClientIp: { kind: "single", header: "cf-connecting-ip" },
    }));
  });
});
