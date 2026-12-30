import { jest } from "@jest/globals";

/** 1 件目を保留したまま 2 件目を成功させ、期限と中止が送信ごとに独立していることを確かめる。 */
export async function expectCallbackTimeout(
  post: (fetchImpl: typeof fetch) => Promise<boolean>,
  timeoutMs: number,
) {
  const first = new AbortController();
  const second = new AbortController();
  const fetchImpl = jest.fn<typeof fetch>()
    .mockImplementationOnce((_, init) => new Promise((_, reject) => {
      const signal = init!.signal!;
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }))
    .mockResolvedValue(new Response(null, { status: 204 }));
  const timeout = jest.spyOn(AbortSignal, "timeout")
    .mockReturnValueOnce(first.signal).mockReturnValueOnce(second.signal);
  const completed = jest.fn();
  let pending: Promise<unknown>;
  try {
    pending = post(fetchImpl).then(completed);
    expect(await post(fetchImpl)).toBe(true);
    expect(timeout.mock.calls).toEqual([[timeoutMs], [timeoutMs]]);
    expect(fetchImpl.mock.calls[0][1]?.signal).toBe(first.signal);
    expect(fetchImpl.mock.calls[1][1]?.signal).toBe(second.signal);
    expect(completed).not.toHaveBeenCalled();
  } finally {
    first.abort();
    timeout.mockRestore();
  }
  await pending;
  expect(completed).toHaveBeenCalledWith(false);
}
