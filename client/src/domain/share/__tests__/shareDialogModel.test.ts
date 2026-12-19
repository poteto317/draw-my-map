import {
  formatShareLinkPermissionLabel,
  formatShareLocalMetaSummary,
  listShareDialogLinksForMap,
} from "@/domain/share/shareDialogModel";
import { SHARE_MESSAGES } from "@/domain/share/shareMessages";

describe("formatShareLocalMetaSummary", () => {
  it("missing / read-error / present を区別する", () => {
    expect(formatShareLocalMetaSummary({ status: "missing" })).toBe(SHARE_MESSAGES.notShared);
    expect(formatShareLocalMetaSummary({ status: "read-error", error: "x" })).toBe(
      SHARE_MESSAGES.localMetaReadError,
    );
    expect(formatShareLocalMetaSummary({
      status: "present",
      value: {
        sharedMapId: "sm-1",
        lastPublishedAt: "2026-11-01T00:00:00.000Z",
        linkActive: true,
      },
    })).toBe(`${SHARE_MESSAGES.lastPublished}: 2026-11-01T00:00:00.000Z / ${SHARE_MESSAGES.linkActive}`);
    expect(formatShareLocalMetaSummary({
      status: "present",
      value: {
        sharedMapId: "sm-1",
        lastPublishedAt: null,
        linkActive: false,
      },
    })).toBe(`${SHARE_MESSAGES.neverPublished} / ${SHARE_MESSAGES.linkInactive}`);
  });
});

describe("listShareDialogLinksForMap", () => {
  const list = [
    {
      id: "sm-1",
      localMapId: "map-1",
      links: [
        { id: "l1", createdAt: "2026-11-01T00:00:00.000Z", revokedAt: null, permission: "view" },
        { id: "lc", createdAt: "2026-11-02T00:00:00.000Z", revokedAt: null, permission: "comment" },
        { id: "le", createdAt: "2026-11-02T12:00:00.000Z", revokedAt: null, permission: "edit" },
        { id: "lx", createdAt: "2026-11-03T00:00:00.000Z", revokedAt: null, permission: "admin" },
        {
          id: "l0",
          createdAt: "2026-10-01T00:00:00.000Z",
          revokedAt: "2026-10-02T00:00:00.000Z",
          permission: "view",
        },
      ],
    },
  ];

  it("present でない・一覧に無いときは空", () => {
    expect(listShareDialogLinksForMap(list, "map-1", { status: "missing" })).toEqual([]);
    expect(listShareDialogLinksForMap(list, "map-1", { status: "read-error", error: "e" })).toEqual([]);
    expect(listShareDialogLinksForMap(list, "map-other", {
      status: "present",
      value: { sharedMapId: "sm-other", lastPublishedAt: null, linkActive: true },
    })).toEqual([]);
  });

  it("失効した閲覧リンクを除き、permission を解釈する（revoked 除外・未知の値は null）", () => {
    expect(listShareDialogLinksForMap(list, "map-1", {
      status: "present",
      value: { sharedMapId: "sm-1", lastPublishedAt: null, linkActive: true },
    })).toEqual([
      { revoked: false, id: "l1", createdAt: "2026-11-01T00:00:00.000Z", permission: "view" },
      { revoked: false, id: "lc", createdAt: "2026-11-02T00:00:00.000Z", permission: "comment" },
      { revoked: false, id: "le", createdAt: "2026-11-02T12:00:00.000Z", permission: "edit" },
      { revoked: false, id: "lx", createdAt: "2026-11-03T00:00:00.000Z", permission: null },
    ]);
  });
});

describe("formatShareLinkPermissionLabel", () => {
  it("閲覧 / コメント可 / 編集可 / 不明 を返す", () => {
    expect(formatShareLinkPermissionLabel("view")).toBe(SHARE_MESSAGES.permissionView);
    expect(formatShareLinkPermissionLabel("comment")).toBe(SHARE_MESSAGES.permissionComment);
    expect(formatShareLinkPermissionLabel("edit")).toBe(SHARE_MESSAGES.permissionEdit);
    expect(formatShareLinkPermissionLabel(null)).toBe(SHARE_MESSAGES.permissionUnknown);
    expect(SHARE_MESSAGES.permissionView).toBe("閲覧");
    expect(SHARE_MESSAGES.permissionComment).toBe("コメント可");
    expect(SHARE_MESSAGES.permissionEdit).toBe("編集可");
    expect(SHARE_MESSAGES.permissionUnknown).toBe("不明");
  });
});
