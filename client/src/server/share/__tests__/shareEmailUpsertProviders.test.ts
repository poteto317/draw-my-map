/** @jest-environment node */

import type { ShareCommenter, ShareSession } from "@/domain/share/shareSession";
import { wrapShareProvidersWithEmailUpsert } from "@/server/share/shareEmailUpsertProviders";
import { createMemoryShareUserEmailStore } from "@/server/share/testing/memoryShareUserEmailStore";

const OWNER_ID = "sub-owner-0001";
const ALICE_ID = "sub-alice-0002";
const OWNER_EMAIL = "owner@example.com";
const ALICE_EMAIL = "alice@example.com";
const OWNER_SESSION: ShareSession = {
  userId: OWNER_ID,
  email: OWNER_EMAIL,
  displayName: "所有者",
};
const ALICE_SESSION: ShareSession = {
  userId: ALICE_ID,
  email: ALICE_EMAIL,
  displayName: "Alice",
};
const OWNER_COMMENTER: ShareCommenter = {
  userId: OWNER_ID,
  displayName: "所有者",
};
const ALICE: ShareCommenter = { userId: ALICE_ID, displayName: "Alice" };

describe("wrapShareProvidersWithEmailUpsert", () => {
  it("getSession 成功時に email を upsert する", async () => {
    const emailStore = createMemoryShareUserEmailStore();
    const { getSession } = wrapShareProvidersWithEmailUpsert({
      getSession: async () => OWNER_SESSION,
      getCommenter: async () => OWNER_COMMENTER,
      emailStore,
      nowIso: () => "2026-12-01T00:00:00.000Z",
    });
    expect(await getSession()).toEqual(OWNER_SESSION);
    expect(emailStore.rows).toEqual([
      {
        userId: OWNER_ID,
        email: OWNER_EMAIL,
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
    ]);
  });

  it("getCommenter 成功時にセッション email を upsert し、commenter に email を載せない", async () => {
    const emailStore = createMemoryShareUserEmailStore();
    const { getCommenter } = wrapShareProvidersWithEmailUpsert({
      getSession: async () => ALICE_SESSION,
      getCommenter: async () => ALICE,
      emailStore,
      nowIso: () => "2026-12-01T01:00:00.000Z",
    });
    const commenter = await getCommenter();
    expect(commenter).toEqual(ALICE);
    expect(commenter).not.toHaveProperty("email");
    expect(emailStore.rows).toEqual([
      {
        userId: ALICE_ID,
        email: ALICE_EMAIL,
        updatedAt: "2026-12-01T01:00:00.000Z",
      },
    ]);
  });

  it("upsert 失敗でも getSession / getCommenter の結果は変えない", async () => {
    const emailStore = createMemoryShareUserEmailStore({ failOnce: ["upsert"] });
    const { getSession } = wrapShareProvidersWithEmailUpsert({
      getSession: async () => OWNER_SESSION,
      getCommenter: async () => OWNER_COMMENTER,
      emailStore,
      nowIso: () => "2026-12-01T02:00:00.000Z",
    });
    await expect(getSession()).resolves.toEqual(OWNER_SESSION);
    const failingAgain = createMemoryShareUserEmailStore({
      failOnce: ["upsert"],
    });
    const wrapped = wrapShareProvidersWithEmailUpsert({
      getSession: async () => ALICE_SESSION,
      getCommenter: async () => ALICE,
      emailStore: failingAgain,
      nowIso: () => "2026-12-01T02:00:00.000Z",
    });
    await expect(wrapped.getCommenter()).resolves.toEqual(ALICE);
    expect(failingAgain.rows).toEqual([]);
  });

  it("未ログインは upsert しない", async () => {
    const emailStore = createMemoryShareUserEmailStore();
    const { getSession, getCommenter } = wrapShareProvidersWithEmailUpsert({
      getSession: async () => null,
      getCommenter: async () => null,
      emailStore,
    });
    expect(await getSession()).toBeNull();
    expect(await getCommenter()).toBeNull();
    expect(emailStore.rows).toEqual([]);
  });

  it("同一ラップ内では getSession を1回だけ呼び、upsert も1回", async () => {
    const emailStore = createMemoryShareUserEmailStore();
    let sessionCalls = 0;
    let commenterCalls = 0;
    const { getSession, getCommenter } = wrapShareProvidersWithEmailUpsert({
      getSession: async () => {
        sessionCalls += 1;
        return OWNER_SESSION;
      },
      getCommenter: async () => {
        commenterCalls += 1;
        return OWNER_COMMENTER;
      },
      emailStore,
      nowIso: () => "2026-12-01T03:00:00.000Z",
    });
    await expect(getSession()).resolves.toEqual(OWNER_SESSION);
    await expect(getCommenter()).resolves.toEqual(OWNER_COMMENTER);
    expect(sessionCalls).toBe(1);
    expect(commenterCalls).toBe(0);
    expect(emailStore.rows).toHaveLength(1);
  });
});
