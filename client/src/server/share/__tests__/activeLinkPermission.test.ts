/** @jest-environment node */

import { activeLinkPermission } from "@/server/share/activeLinkPermission";
import type { ShareLinkRecord, SharedMapRecord } from "@/server/share/shareRecords";

const createdAt = "2026-12-03T01:00:00.000Z";
const updatedAt = "2026-12-03T02:00:00.000Z";

const link: ShareLinkRecord = {
  id: "link-id",
  sharedMapId: "map-id",
  tokenHash: "hash",
  permission: "comment",
  createdAt,
  revokedAt: null,
  expiresAt: null,
};

const map: SharedMapRecord = {
  id: "map-id",
  ownerUserId: "owner",
  localMapId: "local",
  title: "地図",
  currentRevisionId: "revision",
  createdAt,
  updatedAt,
};

describe("activeLinkPermission", () => {
  it.each(["view", "comment", "edit"] as const)(
    "未失効で公開中のリンクは、行の権限 %s を返す",
    (permission) => {
      expect(activeLinkPermission({ link: { ...link, permission }, map })).toBe(permission);
    },
  );

  it.each([
    ["失効したリンク", { link: { ...link, revokedAt: updatedAt }, map }],
    ["未公開のマップ", { link, map: { ...map, currentRevisionId: null } }],
    ["未知の権限", { link: { ...link, permission: "admin" }, map }],
  ])("%sは null", (_case, found) => {
    expect(activeLinkPermission(found)).toBeNull();
  });
});
