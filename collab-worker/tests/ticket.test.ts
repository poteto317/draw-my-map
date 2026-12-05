import { jest } from "@jest/globals";
import { issueCollabTicket, verifyCollabTicket } from "../src/ticket";

describe("collab-worker ticket", () => {
  const secret = "shared-ticket-secret";

  it("発行と検証が一致し、改ざんは null", async () => {
    const nowMs = Date.parse("2026-11-27T12:00:00.000Z");
    const ticket = await issueCollabTicket(
      { sessionId: "s1", userId: "u1" },
      secret,
      nowMs,
      60,
    );
    expect(await verifyCollabTicket(ticket, secret, nowMs)).toEqual({
      sessionId: "s1",
      userId: "u1",
      exp: Math.floor(nowMs / 1000) + 60,
    });
    expect(await verifyCollabTicket(ticket + "x", secret, nowMs)).toBeNull();
    expect(await verifyCollabTicket(ticket, "other", nowMs)).toBeNull();
  });

  it("失敗結果に ticket 平文を含めない", async () => {
    const nowMs = Date.now();
    const ticket = await issueCollabTicket(
      { sessionId: "s1", userId: "u1" },
      secret,
      nowMs,
    );
    const result = await verifyCollabTicket("bad." + ticket, secret, nowMs);
    expect(result).toBeNull();
    expect(JSON.stringify(result)).not.toContain(ticket);
  });
});

describe("チケットの入力検証", () => {
  const secret = "shared-ticket-secret";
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
    { sessionId: 0, userId: "editor", exp: futureExp },
    { sessionId: "map", userId: 0, exp: futureExp },
    { sessionId: "map", userId: "editor", exp: String(futureExp) },
    { sessionId: "", userId: "editor", exp: futureExp },
    { sessionId: "map", userId: "", exp: futureExp },
  ])("正しく署名された不正なクレーム %j を拒否する", async (claims) => {
    const payload = btoa(JSON.stringify(claims)).replace(/=+$/, "");
    await expect(verifyCollabTicket(await signPayload(payload), secret, now)).resolves.toBeNull();
  });

  it("有効期限の 1ms 前は受理し、期限ちょうどで拒否する", async () => {
    const claims = { sessionId: "map", userId: "editor", exp: now / 1000 + 1 };
    const ticket = await issueCollabTicket(claims, secret, now);
    await expect(verifyCollabTicket(ticket, secret, now + 999)).resolves.toEqual(claims);
    await expect(verifyCollabTicket(ticket, secret, now + 1000)).resolves.toBeNull();
  });
});

describe("秘密が使えないときのチケット検証", () => {
  const now = Date.parse("2026-12-05T12:00:00.000Z");

  it.each([undefined, "", "   "])("秘密 %p では null を返す", async (secret) => {
    const ticket = await issueCollabTicket({ sessionId: "s1", userId: "u1" }, "real-secret", now);
    expect(await verifyCollabTicket(ticket, secret, now)).toBeNull();
  });

  it("空白だけの秘密で署名したチケットも受け付けない", async () => {
    const ticket = await issueCollabTicket({ sessionId: "s1", userId: "u1" }, "   ", now);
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
