// 指定がなければヘッダーを返す前に、status があれば json() が呼ばれた時点から中断を待つ。
export function stalledFetch(status?: number) {
  const started = Promise.withResolvers<AbortSignal>();
  const pending = Promise.withResolvers<Response>();
  const fetchImpl: typeof fetch = async (_url, init) => {
    const signal = init?.signal;
    if (!signal) throw new Error("上流にシグナルが渡されていません");
    const waitForAbort = () => {
      const abort = () => pending.reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      started.resolve(signal);
      return pending.promise.finally(() => signal.removeEventListener("abort", abort));
    };
    if (status === undefined) return waitForAbort();
    const response = new Response(null, { status });
    response.json = waitForAbort;
    return response;
  };
  return { fetchImpl, started: started.promise, release: () => pending.resolve(new Response()) };
}
