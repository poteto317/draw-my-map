/** @jest-environment node */

import { sessionFromAuth } from "../sessionFromAuth";

const mockAuth = jest.fn();
jest.mock("@/auth", () => ({ auth: () => mockAuth() }));

it("ログイン中は ID を持つセッションを返す", async () => {
  mockAuth.mockResolvedValue({ user: { id: "sub-1", email: "a@example.com", name: "Alice" } });
  await expect(sessionFromAuth()).resolves.toEqual({
    userId: "sub-1",
    email: "a@example.com",
    displayName: "Alice",
  });
});

it.each([
  ["未ログイン", null],
  ["ID の無い利用者", { user: { email: "a@example.com", name: "Alice" } }],
])("%sは null を返す", async (_case, session) => {
  mockAuth.mockResolvedValue(session);
  await expect(sessionFromAuth()).resolves.toBeNull();
});
