import { wrapShareWriteOnSuccess } from "@/components/share/wrapShareWriteOnSuccess";
import type { ShareResult } from "@/domain/share/shareResult";

describe("wrapShareWriteOnSuccess", () => {
  it("ok のときだけ onSuccess を呼び、結果はそのまま返す", async () => {
    const onSuccess = jest.fn();
    const write = jest.fn(async (): Promise<ShareResult<{ id: string }>> => ({
      ok: true,
      value: { id: "1" },
    }));
    const wrapped = wrapShareWriteOnSuccess(write, onSuccess);
    const result = await wrapped();
    expect(result).toEqual({ ok: true, value: { id: "1" } });
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it("失敗時は onSuccess を呼ばない", async () => {
    const onSuccess = jest.fn();
    const write = jest.fn(
      async (_arg: string, _n: number): Promise<ShareResult<null>> => ({
        ok: false,
        reason: "storage-error",
      }),
    );
    const wrapped = wrapShareWriteOnSuccess(write, onSuccess);
    const result = await wrapped("a", 1);
    expect(result).toEqual({ ok: false, reason: "storage-error" });
    expect(write).toHaveBeenCalledWith("a", 1);
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("onSuccess が undefined でも ok 時に落ちない", async () => {
    const write = jest.fn(async (): Promise<ShareResult<null>> => ({
      ok: true,
      value: null,
    }));
    const wrapped = wrapShareWriteOnSuccess(write, undefined);
    await expect(wrapped()).resolves.toEqual({ ok: true, value: null });
  });
});
