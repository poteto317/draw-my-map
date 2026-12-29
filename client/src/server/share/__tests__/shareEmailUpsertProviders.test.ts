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
  it("セッションの取得だけでは保存せず、明示した時点で保存する", async () => {
    const emailStore = createMemoryShareUserEmailStore();
    const { getSession, saveSessionEmail } = wrapShareProvidersWithEmailUpsert({
      getSession: async () => OWNER_SESSION,
      getCommenter: async () => OWNER_COMMENTER,
      emailStore,
      nowIso: () => "2026-12-01T00:00:00.000Z",
    });
    expect(await getSession()).toEqual(OWNER_SESSION);
    expect(emailStore.rows).toEqual([]);
    await saveSessionEmail();
    expect(emailStore.rows).toEqual([
      {
        userId: OWNER_ID,
        email: OWNER_EMAIL,
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
    ]);
  });

  it("投稿者の取得時に email を返さず、保存も後から行う", async () => {
    const emailStore = createMemoryShareUserEmailStore();
    const { getCommenter, saveSessionEmail } = wrapShareProvidersWithEmailUpsert({
      getSession: async () => ALICE_SESSION,
      getCommenter: async () => ALICE,
      emailStore,
      nowIso: () => "2026-12-01T01:00:00.000Z",
    });
    const commenter = await getCommenter();
    expect(commenter).toEqual(ALICE);
    expect(commenter).not.toHaveProperty("email");
    expect(emailStore.rows).toEqual([]);
    await saveSessionEmail();
    expect(emailStore.rows).toEqual([
      {
        userId: ALICE_ID,
        email: ALICE_EMAIL,
        updatedAt: "2026-12-01T01:00:00.000Z",
      },
    ]);
  });

  it("保存に失敗しても認証結果を保ち、次のリクエストまで再試行しない", async () => {
    const emailStore = createMemoryShareUserEmailStore({ failOnce: ["upsert"] });
    const upsert = jest.spyOn(emailStore, "upsert");
    const request = () => wrapShareProvidersWithEmailUpsert({
      getSession: async () => OWNER_SESSION,
      getCommenter: async () => OWNER_COMMENTER,
      emailStore,
    });
    const first = request();
    await first.getSession();
    await expect(first.saveSessionEmail()).resolves.toBeUndefined();
    await first.saveSessionEmail();
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(emailStore.rows).toEqual([]);
    expect(await first.getSession()).toEqual(OWNER_SESSION);
    expect(await first.getCommenter()).toEqual(OWNER_COMMENTER);

    const next = request();
    await next.getCommenter();
    await next.saveSessionEmail();
    expect(emailStore.rows).toMatchObject([{ userId: OWNER_ID, email: OWNER_EMAIL }]);
  });

  it.each([
    ["未ログイン", null],
    ["メールのない投稿者", ALICE],
  ] as const)("%sでは従来どおり投稿者を解決し、保存しない", async (_, commenter) => {
    const emailStore = createMemoryShareUserEmailStore();
    const fallback = jest.fn(async () => commenter);
    const { getSession, getCommenter, saveSessionEmail } = wrapShareProvidersWithEmailUpsert({
      getSession: async () => null,
      getCommenter: fallback,
      emailStore,
    });
    expect(await getSession()).toBeNull();
    expect(await getCommenter()).toEqual(commenter);
    expect(fallback).toHaveBeenCalledTimes(1);
    await saveSessionEmail();
    expect(emailStore.rows).toEqual([]);
  });

  it("保存のために認証を始めず、同じリクエストの認証も保存も 1 回に抑える", async () => {
    const emailStore = createMemoryShareUserEmailStore();
    const upsert = jest.spyOn(emailStore, "upsert");
    const session = jest.fn(async () => OWNER_SESSION);
    const fallback = jest.fn(async () => OWNER_COMMENTER);
    const { getSession, getCommenter, saveSessionEmail } = wrapShareProvidersWithEmailUpsert({
      getSession: session,
      getCommenter: fallback,
      emailStore,
    });
    await saveSessionEmail();
    expect(session).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
    await Promise.all([getSession(), getCommenter()]);
    await Promise.all([saveSessionEmail(), saveSessionEmail()]);
    expect(session).toHaveBeenCalledTimes(1);
    expect(fallback).not.toHaveBeenCalled();
    expect(upsert).toHaveBeenCalledTimes(1);
  });
});
