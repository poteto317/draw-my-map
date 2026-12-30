import { jest } from "@jest/globals";
import { issueCollabTicket, verifyCollabTicket } from "../src/ticket";

describe("collab-worker ticket", () => {
  const secret = "k".repeat(32);

  it("発行と検証が一致し、改ざんは null", async () => {
    const nowMs = Date.parse("2026-11-27T12:00:00.000Z");
    const ticket = await issueCollabTicket(
      { sessionId: "s1", userId: "u1", linkId: null },
      secret,
      nowMs,
      60,
    );
    expect(await verifyCollabTicket(ticket, secret, nowMs)).toEqual({
      jti: expect.any(String),
      sessionId: "s1",
      userId: "u1",
      linkId: null,
      exp: Math.floor(nowMs / 1000) + 60,
    });
    expect(await verifyCollabTicket(ticket + "x", secret, nowMs)).toBeNull();
    expect(await verifyCollabTicket(ticket, "o".repeat(32), nowMs)).toBeNull();
  });

  it("失敗結果に ticket 平文を含めない", async () => {
    const nowMs = Date.now();
    const ticket = await issueCollabTicket(
      { sessionId: "s1", userId: "u1", linkId: null },
      secret,
      nowMs,
    );
    const result = await verifyCollabTicket("bad." + ticket, secret, nowMs);
    expect(result).toBeNull();
    expect(JSON.stringify(result)).not.toContain(ticket);
  });
});

describe("チケットの入力検証", () => {
  const secret = "k".repeat(32);
  const now = Date.UTC(2026, 11, 3);
  const futureExp = now / 1000 + 60;

  async function signPayload(payload: string): Promise<string> {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
    const sig = btoa(String.fromCharCode(...new Uint8Array(mac)))
      .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return `${payload}.${sig}`;
  }

  it.each(["", ".signature", "payload."])("形式不正のチケット %j を拒否する", async (ticket) => {
    await expect(verifyCollabTicket(ticket, secret, now)).resolves.toBeNull();
  });

  it.each(["a!", "a", btoa("{").replace(/=+$/, "")])("正しく署名された不正なペイロード %j を拒否する", async (payload) => {
    await expect(verifyCollabTicket(await signPayload(payload), secret, now)).resolves.toBeNull();
  });

  it.each([
    null,
    0,
    { jti: "bad", sessionId: "map", userId: "editor", linkId: null, exp: futureExp },
    { sessionId: 0, userId: "editor", linkId: null, exp: futureExp },
    { sessionId: "map", userId: 0, linkId: null, exp: futureExp },
    { sessionId: "map", userId: "editor", linkId: null, exp: String(futureExp) },
    { sessionId: "map", userId: "editor", linkId: "   ", exp: futureExp },
    { sessionId: "", userId: "editor", linkId: null, exp: futureExp },
    { sessionId: "map", userId: "", linkId: null, exp: futureExp },
  ])("正しく署名された不正なクレーム %j を拒否する", async (claims) => {
    const payload = btoa(JSON.stringify(claims && typeof claims === "object" ? { jti: crypto.randomUUID(), ...claims } : claims)).replace(/=+$/, "");
    await expect(verifyCollabTicket(await signPayload(payload), secret, now)).resolves.toBeNull();
  });

  it("有効期限の 1ms 前は受理し、期限ちょうどで拒否する", async () => {
    const claims = { sessionId: "map", userId: "editor", linkId: null, exp: now / 1000 + 1 };
    const ticket = await issueCollabTicket(claims, secret, now);
    await expect(verifyCollabTicket(ticket, secret, now + 999)).resolves.toMatchObject(claims);
    await expect(verifyCollabTicket(ticket, secret, now + 1000)).resolves.toBeNull();
  });
});

describe("秘密が使えないときのチケット検証", () => {
  const now = Date.parse("2026-12-05T12:00:00.000Z");

  it.each([undefined, "", "   "])("秘密 %p では null を返す", async (secret) => {
    const ticket = await issueCollabTicket({ sessionId: "s1", userId: "u1", linkId: null }, "real-secret", now);
    expect(await verifyCollabTicket(ticket, secret, now)).toBeNull();
  });

  it("空白だけの秘密で署名したチケットも受け付けない", async () => {
    const ticket = await issueCollabTicket({ sessionId: "s1", userId: "u1", linkId: null }, "   ", now);
    expect(await verifyCollabTicket(ticket, "   ", now)).toBeNull();
  });

  it("秘密が使えないときは署名を計算しない", async () => {
    const importKey = jest.spyOn(crypto.subtle, "importKey");
    try {
      expect(await verifyCollabTicket("a.b", undefined, now)).toBeNull();
      expect(importKey).not.toHaveBeenCalled();
    } finally {
      importKey.mockRestore();
    }
  });
});

describe("秘密の最小長（チケット検証）", () => {
  const now = Date.parse("2026-12-05T12:00:00.000Z");
  const claims = { sessionId: "s1", userId: "u1", linkId: null };

  // 境界はリテラル。対の 2 つは、同じ秘密で署名・検証し、長さだけが違う
  it("31 文字の秘密は同じ値で署名したチケットでも null、32 文字なら通る", async () => {
    const short = "a".repeat(31);
    const enough = "a".repeat(32);
    const shortTicket = await issueCollabTicket(claims, short, now);
    const enoughTicket = await issueCollabTicket(claims, enough, now);
    expect(await verifyCollabTicket(shortTicket, short, now)).toBeNull();
    expect(await verifyCollabTicket(enoughTicket, enough, now)).toEqual({
      jti: expect.any(String),
      ...claims,
      exp: Math.floor(now / 1000) + 60,
    });
  });

  it("前後の空白で水増しした 31 文字の秘密は null", async () => {
    const padded = `${"a".repeat(31)} `;
    const ticket = await issueCollabTicket(claims, padded, now);
    expect(await verifyCollabTicket(ticket, padded, now)).toBeNull();
  });
});
