/** @jest-environment node */

import { createCollabRoomClientFromConfig } from "@/server/collab/createCollabApiDeps";
import { createUnimplementedCollabRoomClient } from "@/server/collab/collabRoomClient";

describe("createCollabRoomClientFromConfig", () => {
  beforeEach(() => {
    jest.spyOn(globalThis, "fetch").mockRejectedValue(new Error("通信失敗"));
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("serviceSecret 無しは未実装クライアント", async () => {
    const room = createCollabRoomClientFromConfig({
      wsOrigin: "wss://collab.example.test",
      serviceSecret: null,
    });
    expect(await room.seed("s", new Uint8Array([1]))).toEqual({
      ok: false,
      reason: "seed-failed",
    });
    expect(fetch).not.toHaveBeenCalled();
    // 差し替え可能であること（型・契約）
    const unimplemented = createUnimplementedCollabRoomClient();
    expect(typeof unimplemented.seed).toBe("function");
  });

  it.each([
    ["exportYjsUpdate", "export-failed"],
    ["destroyIfUnchanged", "destroy-failed"],
    ["purge", "purge-failed"],
  ] as const)("serviceSecret 無しの %s は通信せずに %s を返す", async (method, reason) => {
    const room = createCollabRoomClientFromConfig({
      wsOrigin: "wss://collab.example.test",
      serviceSecret: null,
    });
    await expect(room[method]("session-1", Uint8Array.of(1, 2))).resolves.toEqual({ ok: false, reason });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("serviceSecret ありは HTTP クライアント（失敗も seed-failed）", async () => {
    const room = createCollabRoomClientFromConfig({
      wsOrigin: "https://collab.example.test",
      serviceSecret: "svc",
    });
    const result = await room.seed("s", new Uint8Array([1]));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith("https://collab.example.test/rooms/s/seed", expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({ Authorization: "Bearer svc" }),
      body: Buffer.from([1]),
    }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("seed-failed");
  });
});
