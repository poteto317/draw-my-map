import { verifyCollabTicket } from "../src/ticket";

// client の collabTicket.test.ts で issueCollabTicket の出力と照合する固定ベクタ。
const ticket =
  "eyJzZXNzaW9uSWQiOiJzLWludGVyb3AiLCJ1c2VySWQiOiJ1LWludGVyb3AiLCJleHAiOjE3OTU3ODA4NjB9.nKDYwGB4LokQKOwZkq7ZiXiKtHqj--KL_ZAZztUs_1U";

describe("ticket interop (Next HMAC ↔ Worker verify)", () => {
  it("Node 発行チケットを Worker verify が受け入れる", async () => {
    const nowMs = Date.parse("2026-11-27T12:00:00.000Z");
    const secret = "interop-secret";
    expect(await verifyCollabTicket(ticket, secret, nowMs)).toEqual({
      sessionId: "s-interop",
      userId: "u-interop",
      exp: Math.floor(nowMs / 1000) + 60,
    });
  });
});
