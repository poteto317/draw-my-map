/** @jest-environment node */

import { createCollabRoomClientFromConfig } from "@/server/collab/createCollabApiDeps";
import { createResendEmailSender } from "@/server/share/resendEmailSender";
import { createShareClientsFromConfig } from "@/server/share/shareConfig";
import {
  COLLAB_ROOM_FETCH_TIMEOUT_MS,
  D1_FETCH_TIMEOUT_MS,
  R2_FETCH_TIMEOUT_MS,
  RESEND_FETCH_TIMEOUT_MS,
} from "@/services/share/externalFetchTimeouts";

describe("外向き fetch のタイムアウトの配線（本番の組み立て・#115）", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  function setup() {
    const controllers: AbortController[] = [];
    const timeoutSpy = jest.spyOn(AbortSignal, "timeout").mockImplementation(() => {
      const controller = new AbortController();
      controllers.push(controller);
      return controller.signal;
    });
    // 実ネットワークに出さない。D1・R2・collab・Resend のどれにも成功する応答
    const fetchSpy = jest.spyOn(globalThis, "fetch").mockImplementation(
      async () =>
        new Response(
          JSON.stringify({ success: true, result: [{ results: [], success: true }], errors: [] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );
    return { controllers, timeoutSpy, fetchSpy };
  }

  function lastInit(fetchSpy: jest.SpyInstance): RequestInit {
    return fetchSpy.mock.calls[fetchSpy.mock.calls.length - 1]![1] as RequestInit;
  }

  const shareConfig = {
    tokenSecret: "token-secret",
    d1: { accountId: "acct", apiToken: "api-token-secret", databaseId: "db" },
    r2: {
      accessKeyId: "AKIAEXAMPLE",
      secretAccessKey: "secretAccessKeyValue",
      bucket: "share-bucket",
      endpoint: "https://acct.r2.cloudflarestorage.com",
    },
  };

  it("createShareClientsFromConfig の D1 は D1 の定数、R2 は R2 の定数で signal を付ける", async () => {
    const { controllers, timeoutSpy, fetchSpy } = setup();
    const { d1, r2 } = createShareClientsFromConfig(shareConfig);

    await d1.exec("SELECT 1");
    expect(timeoutSpy).toHaveBeenLastCalledWith(D1_FETCH_TIMEOUT_MS);
    expect(lastInit(fetchSpy).signal).toBe(controllers[controllers.length - 1]!.signal);

    await r2.putObject("shares/a.json", new Uint8Array([1]));
    expect(timeoutSpy).toHaveBeenLastCalledWith(R2_FETCH_TIMEOUT_MS);
    expect(lastInit(fetchSpy).signal).toBe(controllers[controllers.length - 1]!.signal);
  });

  it("createCollabRoomClientFromConfig（serviceSecret あり）は共同編集の定数で signal を付ける", async () => {
    const { controllers, timeoutSpy, fetchSpy } = setup();
    const room = createCollabRoomClientFromConfig({
      wsOrigin: "https://collab.example.test",
      serviceSecret: "svc",
    });

    await room.seed("s1", new Uint8Array([1]));

    expect(timeoutSpy).toHaveBeenLastCalledWith(COLLAB_ROOM_FETCH_TIMEOUT_MS);
    expect(lastInit(fetchSpy).signal).toBe(controllers[controllers.length - 1]!.signal);
  });

  it("createResendEmailSender（fetchImpl 省略）は Resend の定数で signal を付ける", async () => {
    const { controllers, timeoutSpy, fetchSpy } = setup();
    const sender = createResendEmailSender({ apiKey: "re_test", from: "notify@example.com" });

    await sender.send({ to: "user@example.com", subject: "s", text: "t" });

    expect(timeoutSpy).toHaveBeenLastCalledWith(RESEND_FETCH_TIMEOUT_MS);
    expect(lastInit(fetchSpy).signal).toBe(controllers[controllers.length - 1]!.signal);
  });
});
