/** @jest-environment node */

import { runWithConcurrency } from "@/server/common/runWithConcurrency";

function deferred(): {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: unknown) => void;
} {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function flush(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

describe("runWithConcurrency", () => {
  it("同時実行の最大が limit になり、全件を 1 回ずつ実行する", async () => {
    let active = 0;
    let maxActive = 0;
    const done: number[] = [];
    await runWithConcurrency([1, 2, 3, 4, 5, 6, 7], 3, async (item) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await flush();
      active -= 1;
      done.push(item);
    });
    expect(maxActive).toBe(3);
    expect(done.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("空いた枠は、ほかの枠の終わりを待たずに次の項目を始める", async () => {
    const slow = deferred();
    const started: string[] = [];
    const running = runWithConcurrency(["slow", "a", "b"], 2, async (item) => {
      started.push(item);
      if (item === "slow") await slow.promise;
    });
    await flush();
    expect(started).toEqual(["slow", "a", "b"]);
    slow.resolve();
    await running;
  });

  it("空の配列では実行しない", async () => {
    const run = jest.fn(async () => {});
    await runWithConcurrency([], 2, run);
    expect(run).not.toHaveBeenCalled();
  });

  it("例外の後は新しい項目を始めず、実行中の分を待ってから最初の例外を投げる", async () => {
    const unhandled = jest.fn();
    process.on("unhandledRejection", unhandled);
    try {
      const gates = [deferred(), deferred()];
      const started: number[] = [];
      let settled = false;
      const running = runWithConcurrency([0, 1, 2, 3], 2, (item) => {
        started.push(item);
        return gates[item].promise;
      });
      const outcome = running.then(
        () => "ok",
        (error: Error) => error.message,
      );
      void outcome.then(() => {
        settled = true;
      });

      gates[0].reject(new Error("first"));
      await flush();
      expect(settled).toBe(false);

      gates[1].reject(new Error("second"));
      await expect(outcome).resolves.toBe("first");
      await flush();
      expect(started).toEqual([0, 1]);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });

  it("run が同期的に投げても同じように止めて伝える", async () => {
    const started: number[] = [];
    await expect(
      runWithConcurrency([0, 1, 2], 2, (item) => {
        started.push(item);
        throw new Error("sync");
      }),
    ).rejects.toThrow("sync");
    expect(started).toEqual([0]);
  });
});
