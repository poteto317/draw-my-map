/** @jest-environment node */
import type { NextAuthConfig, Session } from "next-auth";
import type { JWT } from "next-auth/jwt";

const mockGoogle = jest.fn();
const mockGet = jest.fn().mockReturnValue(new Response("GET result"));
const mockPost = jest.fn().mockReturnValue(new Response("POST result"));
const mockNextAuth = jest.fn().mockReturnValue({
  handlers: { GET: mockGet, POST: mockPost },
});

jest.mock("next-auth", () => ({
  __esModule: true,
  default: (config: NextAuthConfig) => mockNextAuth(config),
}));
jest.mock("next-auth/providers/google", () => ({
  __esModule: true,
  default: mockGoogle,
}));

function authConfig(): NextAuthConfig {
  jest.isolateModules(() => {
    jest.requireActual("@/auth");
  });
  return mockNextAuth.mock.lastCall![0];
}

describe("認証設定", () => {
  it("Google のみを使い、JWT セッションと認証エラーページを設定する", () => {
    const config = authConfig();

    expect(config.providers).toEqual([mockGoogle]);
    expect(config.session?.strategy).toBe("jwt");
    expect(config.pages?.error).toBe("/auth/error");
  });

  it("Google の sub を既存の JWT 識別子より優先する", async () => {
    const jwt = authConfig().callbacks!.jwt!;
    const token = await jwt({ token: { sub: "prior" }, user: {}, profile: { sub: "google-id" } });

    expect(token).toEqual({ sub: "google-id" });
  });

  it.each([undefined, {}, { sub: "" }])(
    "有効な Google の sub がなければ JWT の識別子を保持する (%j)",
    async (profile) => {
      const jwt = authConfig().callbacks!.jwt!;

      await expect(Promise.resolve(jwt({ token: { sub: "prior" }, user: {}, profile })))
        .resolves.toEqual({ sub: "prior" });
    },
  );

  function resolveSession(user: Session["user"] | undefined, token: JWT) {
    const callback = authConfig().callbacks!.session!;
    const session = { user, expires: "2026-12-04T00:00:00.000Z" };
    return callback({ session, token } as Parameters<typeof callback>[0]);
  }

  it("セッションの利用者 ID を JWT の識別子で上書きする", async () => {
    await expect(Promise.resolve(resolveSession({ id: "old", name: "利用者" }, { sub: "google-id" })))
      .resolves.toEqual({
        expires: "2026-12-04T00:00:00.000Z",
        user: { id: "google-id", name: "利用者" },
      });
  });

  it.each([undefined, ""])("JWT の識別子が欠けた場合は利用者を無効化する (%j)", async (sub) => {
    const session = await resolveSession({ id: "old", name: "利用者" }, { sub });

    expect(session.user).toBeUndefined();
    expect(session.expires).toBe("2026-12-04T00:00:00.000Z");
  });

  it("JWT に識別子があっても利用者のないセッションを認証済みにしない", async () => {
    expect((await resolveSession(undefined, { sub: "google-id" })).user).toBeUndefined();
  });
});

describe("認証 API ルート", () => {
  it.each([
    ["GET", mockGet],
    ["POST", mockPost],
  ] as const)("%s を対応する Auth.js ハンドラーへ渡す", async (method, handler) => {
    const route = await import("@/app/api/auth/[...nextauth]/route");
    const request = new (await import("next/server")).NextRequest("https://example.com/api/auth/session", {
      method,
    });

    const response = await route[method](request);

    expect(handler).toHaveBeenCalledWith(request);
    expect(await response.text()).toBe(`${method} result`);
  });
});
