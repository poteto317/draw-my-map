/** @jest-environment node */

import { after } from "next/server";
import { createCollabApiDepsFromEnv, notConfiguredResponse } from "../createCollabApiDeps";
import { sessionFromAuth } from "@/server/common/sessionFromAuth";

jest.mock("next/server", () => ({ after: jest.fn() }));

// client/src/app/api/collab/__tests__/routes.test.ts の configuredEnv と同じ値
const configuredEnv: Record<string, string | undefined> = {
  NODE_ENV: "test",
  CF_SHARE_TOKEN_SECRET: "test-token-secret",
  CF_SHARE_ACCOUNT_ID: "account",
  CF_SHARE_API_TOKEN: "test-api-token",
  CF_SHARE_D1_DATABASE_ID: "database",
  CF_SHARE_R2_ACCESS_KEY_ID: "test-access-key",
  CF_SHARE_R2_SECRET_ACCESS_KEY: "test-secret-key",
  CF_SHARE_R2_BUCKET: "bucket",
  CF_SHARE_R2_ENDPOINT: "https://r2.example.test",
  CF_COLLAB_TICKET_SECRET: "t".repeat(32),
  CF_COLLAB_WS_ORIGIN: "https://collab.example.test",
};

it("getSession に sessionFromAuth をそのまま渡す", () => {
  expect(createCollabApiDepsFromEnv(configuredEnv)?.getSession).toBe(sessionFromAuth);
});

it("設定が無いときの応答は 503 で、中間キャッシュに残さない", async () => {
  const response = notConfiguredResponse();
  expect(response.status).toBe(503);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ ok: false, reason: "not-configured" });
});

it("runAfter は next/server の after に処理を渡す", () => {
  const task = async () => {};
  createCollabApiDepsFromEnv(configuredEnv)?.runAfter?.(task);
  expect(jest.mocked(after).mock.calls).toEqual([[task]]);
});
