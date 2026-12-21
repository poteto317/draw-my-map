/** @jest-environment node */

import { tokenHash } from "@/domain/share/tokenHash";
import { shareOwnerRateKey, shareViewRateKeys } from "@/server/share/shareRatePolicy";

describe("shareViewRateKeys", () => {
  it("IP キーを先に、トークンは keyed hash のキーで返す（平文を載せない）", () => {
    const keys = shareViewRateKeys("203.0.113.1", "plain-token", "secret");
    expect(keys).toEqual([
      "view:ip:203.0.113.1",
      `view:${tokenHash("plain-token", "secret")}`,
    ]);
    expect(keys[1]).not.toContain("plain-token");
  });

  it("空トークンは view:empty の共有キーにする", () => {
    expect(shareViewRateKeys("unknown", "", "secret")).toEqual([
      "view:ip:unknown",
      "view:empty",
    ]);
  });
});

describe("shareOwnerRateKey", () => {
  it("ログイン中はユーザー ID のキーにする", () => {
    expect(shareOwnerRateKey({ userId: "user-1", email: "user-1@example.com", displayName: null })).toBe("owner:user-1");
  });

  it("未ログインは owner:anonymous の共有キーにする", () => {
    expect(shareOwnerRateKey(null)).toBe("owner:anonymous");
  });
});
