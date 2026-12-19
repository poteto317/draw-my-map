/** @jest-environment node */
import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { createEmailReservation } from "../emailLimit";

describe("宛先ごとのメール予約", () => {
  const db = new DatabaseSync(":memory:");
  let now = 0;
  const reserve = createEmailReservation({
    async exec(sql, params = []) {
      return { results: db.prepare(sql).all(...(params as SQLInputValue[])), meta: {} };
    },
  });
  beforeAll(() => {
    db.exec(readFileSync("../docs/setup/share-email-limit.sql", "utf8"));
    db.function("unixepoch", { varargs: true }, () => now / 1000);
  });
  afterAll(() => db.close());

  it("同時予約は表記違いも合わせて3通まで。別宛先は独立", async () => {
    const addresses = ["a@example.com", " A@example.COM ", "a@example.com", "a@example.com"];
    expect((await Promise.all(addresses.map(reserve))).filter(Boolean)).toHaveLength(3);
    expect(db.prepare("SELECT recipient_hash FROM share_email_limits").all())
      .toEqual([{ recipient_hash: expect.stringMatching(/^[a-f0-9]{64}$/) }]);
    expect(await reserve("b@example.com")).toBe(true);
  });

  it("各予約の600秒後に1枠ずつ空き、拒否は期限を延ばさない", async () => {
    for (const [ms, allowed] of [
      [0, true], [100, true], [200, true], [599999, false],
      [600000, true], [600099, false], [600100, true], [600199, false], [600200, true],
    ] as const) {
      now = ms;
      expect(await reserve("c@example.com")).toBe(allowed);
    }
  });
});
