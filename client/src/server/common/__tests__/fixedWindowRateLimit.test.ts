/** @jest-environment node */

import { createFixedWindowRateLimiter } from "@/server/common/fixedWindowRateLimit";

describe("createFixedWindowRateLimiter", () => {
  it("窓内の limit 回まで許可し、超過で拒否する", () => {
    let now = 1_000;
    const limiter = createFixedWindowRateLimiter({
      limit: 2,
      windowMs: 1_000,
      now: () => now,
    });
    expect(limiter.take("a")).toBe(true);
    expect(limiter.take("a")).toBe(true);
    expect(limiter.take("a")).toBe(false);
    now = 2_001;
    expect(limiter.take("a")).toBe(true);
  });

  it("take 時に期限切れバケットを GC し、size が減る", () => {
    let now = 1_000;
    const limiter = createFixedWindowRateLimiter({
      limit: 2,
      windowMs: 1_000,
      now: () => now,
    });
    expect(limiter.take("a")).toBe(true);
    expect(limiter.take("b")).toBe(true);
    expect(limiter.take("c")).toBe(true);
    expect(limiter.size()).toBe(3);

    now = 2_001;
    // 新しいキーの allow で期限切れ a/b/c を掃除し、d だけ残る
    expect(limiter.take("d")).toBe(true);
    expect(limiter.size()).toBe(1);
  });
});

it("時計逆行後に追加した枠を期限ちょうどに回収し、有効枠は維持する", () => {
  let now = 10;
  const limiter = createFixedWindowRateLimiter({
    limit: 2, windowMs: 20, maxBuckets: 2, now: () => now,
  });
  expect(limiter.take("a")).toBe(true);
  now = 0;
  expect(limiter.take("b")).toBe(true);
  now = 19;
  expect(limiter.take("c")).toBe(false);
  expect(limiter.take("a")).toBe(true);
  now = 20;
  expect(limiter.take("c")).toBe(true);
  expect(limiter.take("a")).toBe(false);
  expect(limiter.size()).toBe(2);
  now = 30;
  expect(limiter.size()).toBe(1);
  expect(limiter.take("a")).toBe(true);
});

it("通常時も満杯時も Map の全件反復を行わない", () => {
  const limiter = createFixedWindowRateLimiter({
    limit: 1, windowMs: 20, maxBuckets: 2, now: () => 0,
  });
  const iteration = jest.spyOn(Map.prototype, Symbol.iterator);
  try {
    limiter.take("a");
    limiter.take("b");
    limiter.take("c");
    limiter.take("d");
    expect(iteration.mock.calls.length).toBe(0);
  } finally {
    iteration.mockRestore();
  }
});

it("既定で 10,000 枠まで保持し、挿入順にかかわらず期限順に回収する", () => {
  let now = 0;
  const limiter = createFixedWindowRateLimiter({ limit: 1, windowMs: 20_000, now: () => now });
  for (let i = 0; i < 10_000; i++) {
    now = (i * 7919) % 10_000;
    limiter.take(String(i));
  }
  expect(limiter.size()).toBe(10_000);
  expect(limiter.take("overflow")).toBe(false);
  now = 24_999;
  expect(limiter.size()).toBe(5_000);
  now = 29_999;
  expect(limiter.size()).toBe(0);
});
