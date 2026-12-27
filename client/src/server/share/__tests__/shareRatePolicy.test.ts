/** @jest-environment node */

import { tokenHash } from "@/domain/share/tokenHash";
import type { FixedWindowRateLimiter } from "@/server/common/fixedWindowRateLimit";
import {
  processShareViewRateLimiter,
  shareOwnerRateKey,
  shareViewRateKeys,
  takeShareViewRateLimit,
} from "@/server/share/shareRatePolicy";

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

describe("takeShareViewRateLimit", () => {
  const IP_KEY = "view:ip:203.0.113.1";
  const TOKEN_KEY = `view:${tokenHash("plain-token", "secret")}`;
  const request = new Request("http://localhost/", {
    headers: { "cf-connecting-ip": "203.0.113.1" },
  });
  const policy = {
    trustedClientIp: { kind: "single", header: "cf-connecting-ip" },
    tokenSecret: "secret",
  } as const;

  it.each([
    { name: "どちらの枠も空いていれば許可する", denied: null, taken: true, keys: [IP_KEY, TOKEN_KEY] },
    { name: "IP の枠で拒んだらトークンの枠は取らない", denied: IP_KEY, taken: false, keys: [IP_KEY] },
    { name: "トークンの枠だけでも拒む", denied: TOKEN_KEY, taken: false, keys: [IP_KEY, TOKEN_KEY] },
  ])("$name", ({ denied, taken, keys }) => {
    const recorded: string[] = [];
    const viewRateLimiter: FixedWindowRateLimiter = {
      take(key) {
        recorded.push(key);
        return key !== denied;
      },
      size: () => 0,
    };

    expect(takeShareViewRateLimit(request, "plain-token", { ...policy, viewRateLimiter })).toBe(taken);
    expect(recorded).toEqual(keys);
  });

  it("制限器の差し込みが無ければ、プロセスで共有するものを使う", () => {
    const take = jest.spyOn(processShareViewRateLimiter, "take").mockReturnValue(true);
    try {
      expect(takeShareViewRateLimit(request, "plain-token", policy)).toBe(true);
      expect(take.mock.calls).toEqual([[IP_KEY], [TOKEN_KEY]]);
    } finally {
      take.mockRestore();
    }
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
