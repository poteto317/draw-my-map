import { renderHook } from "@testing-library/react";
import { useLazyClient } from "@/hooks/useLazyClient";

type Client = { name: string };

function setup(injected?: Client) {
  const create = jest.fn((): Client => ({ name: "既定" }));
  const rendered = renderHook(
    (props: { injected: Client | undefined }) => useLazyClient(props.injected, create),
    { initialProps: { injected } },
  );
  return { ...rendered, create };
}

describe("useLazyClient", () => {
  it("注入した値を優先し、既定の値を作らない", () => {
    const injected = { name: "注入" };
    const { result, create } = setup(injected);

    expect(result.current()).toBe(injected);
    expect(create).not.toHaveBeenCalled();
  });

  it("描画だけでは作らない", () => {
    const { rerender, create } = setup();
    rerender({ injected: undefined });

    expect(create).not.toHaveBeenCalled();
  });

  it("最初に使うときに 1 回だけ作り、再描画の後も使い回す", () => {
    const { result, rerender, create } = setup();
    const client = result.current();

    expect(client).toEqual({ name: "既定" });
    expect(result.current()).toBe(client);
    rerender({ injected: undefined });
    expect(result.current()).toBe(client);
    expect(create).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["注入した値がある", { name: "注入" }],
    ["注入した値が無い", undefined],
  ])("%sとき、再描画で参照が変わらない", (_label, injected) => {
    const { result, rerender } = setup(injected);
    const first = result.current;
    // 既定の値を作った後の再描画でも変わらないことを見る
    first();
    rerender({ injected });

    expect(result.current).toBe(first);
  });

  it("注入した値が後で変わると新しい値を返し、外れると作成済みの既定の値へ戻る", () => {
    const { result, rerender, create } = setup();
    const client = result.current();
    const before = result.current;
    const injected = { name: "注入" };

    rerender({ injected });
    expect(result.current).not.toBe(before);
    expect(result.current()).toBe(injected);

    rerender({ injected: undefined });
    expect(result.current()).toBe(client);
    expect(create).toHaveBeenCalledTimes(1);
  });
});
