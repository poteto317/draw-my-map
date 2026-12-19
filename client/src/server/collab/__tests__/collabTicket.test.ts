/** @jest-environment node */

import {
  issueCollabTicket,
  verifyCollabTicket,
} from "@/server/collab/collabTicket";

describe("collabTicket", () => {
  const secret = "ticket-secret";

  it("Worker の相互運用テストと同じ ticket を発行する", () => {
    const ticket = issueCollabTicket(
      { sessionId: "s-interop", userId: "u-interop", linkId: "link" },
      "i".repeat(32),
      Date.parse("2026-11-27T12:00:00.000Z"),
      60,
    );
    // collab-worker/tests/ticketInterop.test.ts で Worker の検証に使う固定ベクタ。
    expect(ticket).toBe(
      "eyJzZXNzaW9uSWQiOiJzLWludGVyb3AiLCJ1c2VySWQiOiJ1LWludGVyb3AiLCJsaW5rSWQiOiJsaW5rIiwiZXhwIjoxNzk1NzgwODYwfQ.HL_zCGlwAscCtuJ6HsVb9ACj-2RTszvZg2zZ7nqXVVU",
    );
  });

  it("発行した ticket を検証できる", () => {
    const nowMs = Date.parse("2026-11-27T12:00:00.000Z");
    const ticket = issueCollabTicket(
      { sessionId: "s1", userId: "u1", linkId: null },
      secret,
      nowMs,
      60,
    );
    expect(ticket.includes(".")).toBe(true);
    const claims = verifyCollabTicket(ticket, secret, nowMs);
    expect(claims).toEqual({
      sessionId: "s1",
      userId: "u1",
      linkId: null,
      exp: Math.floor(nowMs / 1000) + 60,
    });
  });

  it("改ざん・期限切れ・別秘密は null", () => {
    const nowMs = Date.parse("2026-11-27T12:00:00.000Z");
    const ticket = issueCollabTicket(
      { sessionId: "s1", userId: "u1", linkId: null },
      secret,
      nowMs,
      60,
    );
    expect(verifyCollabTicket(ticket + "x", secret, nowMs)).toBeNull();
    expect(verifyCollabTicket(ticket, "other", nowMs)).toBeNull();
    expect(verifyCollabTicket(ticket, secret, nowMs + 61_000)).toBeNull();
  });

  it("exp が now 以下なら拒否する", () => {
    const nowMs = Date.parse("2026-11-27T12:00:00.000Z");
    const nowSec = Math.floor(nowMs / 1000);
    const atNow = issueCollabTicket(
      { sessionId: "s1", userId: "u1", linkId: null, exp: nowSec },
      secret,
      nowMs,
    );
    expect(verifyCollabTicket(atNow, secret, nowMs)).toBeNull();

    const past = issueCollabTicket(
      { sessionId: "s1", userId: "u1", linkId: null, exp: nowSec - 1 },
      secret,
      nowMs,
    );
    expect(verifyCollabTicket(past, secret, nowMs)).toBeNull();

    const future = issueCollabTicket(
      { sessionId: "s1", userId: "u1", linkId: null, exp: nowSec + 1 },
      secret,
      nowMs,
    );
    expect(verifyCollabTicket(future, secret, nowMs)?.exp).toBe(nowSec + 1);
  });
});

it("旧形式の署名済みチケットを拒否する", async () => {
  expect(verifyCollabTicket("eyJzZXNzaW9uSWQiOiJzLWludGVyb3AiLCJ1c2VySWQiOiJ1LWludGVyb3AiLCJleHAiOjE3OTU3ODA4NjB9.b8xVTwCpqUAWJ6_mW8B_1ZjKlP3UaDp9nsx5s-i2KFQ", "i".repeat(32), 1795780800000)).toBeNull();
});
