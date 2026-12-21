import { createShareApiClient, parseShareResult } from "../shareApiClient";

describe.each([
  ["同期例外", () => { throw new Error("offline"); }],
  ["非同期拒否", () => Promise.reject(new Error("offline"))],
] as const)("fetch の%s", (_, fetchImpl) => {
  const client = createShareApiClient(fetchImpl);
  const operations = {
    listMaps: client.listMaps,
    createShare: () => client.createShare({ localMapId: "id", title: "", documentJson: "{}" }),
    publish: () => client.publish("id", { documentJson: "{}" }),
    createLink: () => client.createLink("id", "view"),
    revokeLink: () => client.revokeLink("id"),
    reissueLink: () => client.reissueLink("id"),
    deleteShare: () => client.deleteShare("id"),
    viewByToken: () => client.viewByToken("token"),
  };
  it.each(Object.entries(operations))("%s は network-error を返す", async (_, run) => {
    await expect(run()).resolves.toEqual({ ok: false, reason: "network-error" });
  });
});

it.each([
  [null, { reason: "invalid-response" }],
  [{ ok: 1 }, { reason: "invalid-response" }],
  [{ ok: false, reason: 1 }, { reason: "unknown" }],
  [{ ok: false, reason: "invalid-document", omittedNodeCount: 2 },
    { reason: "invalid-document", omittedNodeCount: 2 }],
  [{ ok: false, reason: "invalid-document", omittedNodeCount: -1 },
    { reason: "invalid-document" }],
])("応答 %j を正規化する", async (body, expected) => {
  const response = { json: async () => body } as Response;
  await expect(parseShareResult(response)).resolves.toEqual({ ok: false, ...expected });
});

it("本文なしの POST はヘッダーを追加せず、不正な JSON を invalid-response にする", async () => {
  const fetchImpl = jest.fn().mockResolvedValue({ json: async () => JSON.parse("{") });
  await expect(createShareApiClient(fetchImpl).revokeLink("a/b")).resolves.toEqual({
    ok: false, reason: "invalid-response",
  });
  expect(fetchImpl).toHaveBeenCalledWith("/api/share/links/a%2Fb/revoke", { method: "POST" });
});
