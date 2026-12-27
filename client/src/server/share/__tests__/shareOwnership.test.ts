/** @jest-environment node */

import type { ShareSession } from "@/domain/share/shareSession";
import { requireOwnedLink, requireOwnedMap } from "@/server/share/shareOwnership";
import type { ShareLinkRecord, SharedMapRecord } from "@/server/share/shareRecords";
import { createMemoryShareStore } from "@/server/share/testing/memoryShareStore";

const NOW = "2026-11-26T00:00:00.000Z";
const OWNER: ShareSession = {
  userId: "owner",
  email: "owner@example.com",
  displayName: null,
};
const OTHER: ShareSession = {
  userId: "other",
  email: "other@example.com",
  displayName: null,
};

const map: SharedMapRecord = {
  id: "map-1",
  ownerUserId: "owner",
  localMapId: "local-1",
  title: "地図",
  currentRevisionId: null,
  createdAt: NOW,
  updatedAt: NOW,
};

const link: ShareLinkRecord = {
  id: "link-1",
  sharedMapId: map.id,
  tokenHash: "hash",
  permission: "view",
  createdAt: NOW,
  revokedAt: null,
  expiresAt: null,
};

async function setup() {
  const store = createMemoryShareStore();
  await store.insertMap(map);
  await store.insertLink(link);
  await store.insertLink({ ...link, id: "orphan-link", sharedMapId: "missing-map" });
  return {
    store,
    getMap: jest.spyOn(store, "getMap"),
    getLink: jest.spyOn(store, "getLink"),
  };
}

const failure = (reason: string) => ({ ok: false, reason });

describe("requireOwnedMap", () => {
  it("所有者ならマップを返す", async () => {
    const { store } = await setup();
    expect(await requireOwnedMap(store, OWNER, map.id)).toEqual({ ok: true, value: map });
  });

  it("未ログインは unauthenticated で、ストアを読まない", async () => {
    const { store, getMap } = await setup();
    expect(await requireOwnedMap(store, null, map.id)).toEqual(failure("unauthenticated"));
    expect(getMap).not.toHaveBeenCalled();
  });

  it.each([
    ["無いマップ", OWNER, "missing"],
    ["他人のマップ", OTHER, map.id],
  ])("%sは not-found", async (_name, session, mapId) => {
    const { store } = await setup();
    expect(await requireOwnedMap(store, session, mapId)).toEqual(failure("not-found"));
  });

  it("ストアの例外は storage-error", async () => {
    const { store, getMap } = await setup();
    getMap.mockRejectedValue(new Error("boom"));
    expect(await requireOwnedMap(store, OWNER, map.id)).toEqual(failure("storage-error"));
  });
});

describe("requireOwnedLink", () => {
  it("所有者ならリンクとマップを返す", async () => {
    const { store } = await setup();
    expect(await requireOwnedLink(store, OWNER, link.id)).toEqual({
      ok: true,
      value: { link, map },
    });
  });

  it("未ログインは unauthenticated で、ストアを読まない", async () => {
    const { store, getMap, getLink } = await setup();
    expect(await requireOwnedLink(store, null, link.id)).toEqual(failure("unauthenticated"));
    expect(getLink).not.toHaveBeenCalled();
    expect(getMap).not.toHaveBeenCalled();
  });

  it.each([
    ["無いリンク", OWNER, "missing"],
    ["マップの無いリンク", OWNER, "orphan-link"],
    ["他人のリンク", OTHER, link.id],
  ])("%sは not-found", async (_name, session, linkId) => {
    const { store } = await setup();
    expect(await requireOwnedLink(store, session, linkId)).toEqual(failure("not-found"));
  });

  it.each(["getLink", "getMap"] as const)("%s の例外は storage-error", async (name) => {
    const fx = await setup();
    fx[name].mockRejectedValue(new Error("boom"));
    expect(await requireOwnedLink(fx.store, OWNER, link.id)).toEqual(failure("storage-error"));
  });
});
