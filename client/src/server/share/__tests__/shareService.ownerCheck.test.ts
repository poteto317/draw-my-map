/** @jest-environment node */
import {
  createMapDocument,
  serializeMapDocument,
} from "@/domain/persistence/mapDocumentCodec";
import { encodeDocumentJson } from "@/server/collab/collabDocumentCodec";
import { createMemoryCollabRoomClient } from "@/server/collab/testing/memoryCollabRoomClient";
import { createMemoryCollabStore } from "@/server/collab/testing/memoryCollabStore";
import { createFixedWindowRateLimiter } from "@/server/common/fixedWindowRateLimit";
import {
  handleCreateShareLink,
  handleCreateShareMap,
  handleDeleteShareMap,
  handlePublishShareMap,
  handleReissueShareLink,
  handleRevokeShareLink,
} from "@/server/share/handleShareApi";
import type { ShareApiDeps } from "@/server/share/shareApiDeps";
import { SHARE_OWNER_RATE_LIMIT } from "@/server/share/shareRatePolicy";
import { createMemoryShareCommentStore } from "@/server/share/testing/memoryShareCommentStore";
import { createMemoryShareNotificationStore } from "@/server/share/testing/memoryShareNotificationStore";
import {
  createMemoryShareStore,
  unusedClients,
} from "@/server/share/testing/memoryShareStore";
import { createTestNode } from "@/testing/createTestNode";

const SECRET = "test-token-secret";

const DOCUMENT_JSON = serializeMapDocument(
  createMapDocument([createTestNode({ id: 1, parentId: null, label: "根" })], "manual"),
);

function request(method: string, body?: unknown): Request {
  return new Request("http://localhost/", {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function okValue<T>(response: Response): Promise<T> {
  expect(response.status).toBe(200);
  return ((await response.json()) as { value: T }).value;
}

/** 公開済みの共有・edit リンク・有効な共同編集セッションを用意し、その後で書き込みの監視を始める */
async function sharedMapWithEditSession() {
  const store = createMemoryShareStore();
  const collabStore = createMemoryCollabStore();
  const room = createMemoryCollabRoomClient({ ticketSecret: SECRET });
  const deps: ShareApiDeps = {
    ...unusedClients(),
    collab: { store: collabStore, room },
    getSession: async () => ({ userId: "user-1", email: "a@example.com", displayName: null }),
    getCommenter: async () => null,
    tokenSecret: SECRET,
    publicOrigin: "http://localhost:3000",
    trustedClientIp: { kind: "none" },
    store,
    commentStore: createMemoryShareCommentStore(),
    notificationStore: createMemoryShareNotificationStore(),
    ownerRateLimiter: createFixedWindowRateLimiter(SHARE_OWNER_RATE_LIMIT),
  };

  const { sharedMapId: mapId } = await okValue<{ sharedMapId: string }>(
    await handleCreateShareMap(
      request("POST", { localMapId: "local-1", title: "地図", documentJson: DOCUMENT_JSON }),
      deps,
    ),
  );
  const { linkId } = await okValue<{ linkId: string }>(
    await handleCreateShareLink(request("POST", { permission: "edit" }), mapId, deps),
  );
  await collabStore.insertSession({
    id: "session-1",
    ownerUserId: "user-1",
    localMapId: "local-1",
    sharedMapId: mapId,
    status: "active",
    artifactR2Key: null,
    createdAt: "now",
    endedAt: null,
  });
  const update = encodeDocumentJson(DOCUMENT_JSON);
  if (!update.ok) throw new Error("encode");
  await room.seed("session-1", update.value);

  // 準備でも commitShare などを呼ぶため、監視は準備の後に付ける
  const writes = [
    ...(
      [
        "commitShare",
        "putDocument",
        "revokeLink",
        "revokeAllLinksByMap",
        "setCurrentRevision",
        "deleteLink",
        "deleteDocument",
        "deleteMap",
      ] as const
    ).map((method) => jest.spyOn(store, method)),
    jest.spyOn(room, "revokeLink"),
    jest.spyOn(room, "destroyIfUnchanged"),
    jest.spyOn(collabStore, "blockStarts"),
  ];
  return { store, deps, mapId, linkId, writes };
}

type Target = { deps: ShareApiDeps; mapId: string; linkId: string };

const publish = ({ deps, mapId }: Target) =>
  handlePublishShareMap(request("POST", { documentJson: DOCUMENT_JSON }), mapId, deps);
const createLink = ({ deps, mapId }: Target) =>
  handleCreateShareLink(request("POST", { permission: "view" }), mapId, deps);
const revokeLink = ({ deps, linkId }: Target) =>
  handleRevokeShareLink(request("POST"), linkId, deps);
const reissueLink = ({ deps, linkId }: Target) =>
  handleReissueShareLink(request("POST"), linkId, deps);
const deleteShare = ({ deps, mapId }: Target) =>
  handleDeleteShareMap(request("DELETE"), mapId, deps);

describe("所有者の確認中のストア例外", () => {
  it.each([
    ["publish", "getMap", publish],
    ["createLink", "getMap", createLink],
    ["revokeLink", "getMap", revokeLink],
    ["reissueLink", "getMap", reissueLink],
    ["deleteShare", "getMap", deleteShare],
    ["revokeLink", "getLink", revokeLink],
    ["reissueLink", "getLink", reissueLink],
  ] as const)(
    "%s は %s の例外を 502 の storage-error にし、書き込みも切断もしない",
    async (_name, failing, call) => {
      const { store, writes, ...target } = await sharedMapWithEditSession();
      const read = jest.spyOn(store, failing).mockRejectedValue(new Error("d1-secret-detail"));

      const response = await call(target);

      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({ ok: false, reason: "storage-error" });
      expect(read).toHaveBeenCalledTimes(1);
      for (const write of writes) expect(write).not.toHaveBeenCalled();
    },
  );
});
