import { verifyCollabTicket } from "../src/ticket";

// client の collabTicket.test.ts で issueCollabTicket の出力と照合する固定ベクタ。
const ticket =
  "eyJzZXNzaW9uSWQiOiJzLWludGVyb3AiLCJ1c2VySWQiOiJ1LWludGVyb3AiLCJsaW5rSWQiOiJsaW5rIiwiZXhwIjoxNzk1NzgwODYwLCJqdGkiOiIxMjM0NTY3OC0xMjM0LTQxMjMtODEyMy0xMjM0NTY3ODlhYmMifQ.l95VyM5oXwqArqYrNcuInr_moWIEtqy-LQej4kRAD9w";

describe("ticket interop (Next HMAC ↔ Worker verify)", () => {
  it("Node 発行チケットを Worker verify が受け入れる", async () => {
    const nowMs = Date.parse("2026-11-27T12:00:00.000Z");
    const secret = "i".repeat(32);
    expect(await verifyCollabTicket(ticket, secret, nowMs)).toEqual({
      jti: "12345678-1234-4123-8123-123456789abc",
      sessionId: "s-interop",
      userId: "u-interop", linkId: "link",
      exp: Math.floor(nowMs / 1000) + 60,
    });
  });
});

it("旧形式の署名済みチケットを拒否する", async () => {
  expect(await verifyCollabTicket("eyJzZXNzaW9uSWQiOiJzLWludGVyb3AiLCJ1c2VySWQiOiJ1LWludGVyb3AiLCJleHAiOjE3OTU3ODA4NjB9.b8xVTwCpqUAWJ6_mW8B_1ZjKlP3UaDp9nsx5s-i2KFQ", "i".repeat(32), 1795780800000)).toBeNull();
});

it("jti のない旧券を拒否する", async () => {
  expect(await verifyCollabTicket("eyJzZXNzaW9uSWQiOiJzLWludGVyb3AiLCJ1c2VySWQiOiJ1LWludGVyb3AiLCJsaW5rSWQiOiJsaW5rIiwiZXhwIjoxNzk1NzgwODYwfQ.HL_zCGlwAscCtuJ6HsVb9ACj-2RTszvZg2zZ7nqXVVU", "i".repeat(32), 1795780800000)).toBeNull();
});
