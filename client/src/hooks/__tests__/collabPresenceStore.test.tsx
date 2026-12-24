import { act, render } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import type { PresenceMaps } from "@/domain/collab/collabRemotePresence";
import { createCollabPresenceStore, useCollabPresence } from "@/hooks/collabPresenceStore";

function maps(
  selections: [string, readonly number[]][] = [["a", [1, 2]]],
  viewports: [string, { x: number; y: number }][] = [["a", { x: 1, y: 2 }]],
): PresenceMaps {
  return { remoteSelections: new Map(selections), remoteViewports: new Map(viewports) };
}

function setup(initial: PresenceMaps = maps()) {
  const store = createCollabPresenceStore();
  store.publish(initial);
  const listener = jest.fn();
  const unsubscribe = store.subscribe(listener);
  return { store, listener, unsubscribe };
}

describe("collabPresenceStore", () => {
  it("初期の getSnapshot は空で、同じ参照を返し続ける", () => {
    const store = createCollabPresenceStore();
    expect(store.getSnapshot().remoteSelections.size).toBe(0);
    expect(store.getSnapshot().remoteViewports.size).toBe(0);
    expect(store.getSnapshot()).toBe(store.getSnapshot());
  });

  it("内容が同じ publish は通知せず、参照も変えない", () => {
    const { store, listener } = setup();
    const before = store.getSnapshot();
    store.publish(maps());
    expect(listener).not.toHaveBeenCalled();
    expect(store.getSnapshot()).toBe(before);
  });

  it.each<[string, PresenceMaps]>([
    ["選択の並び", maps([["a", [2, 1]]])],
    ["表示位置", maps(undefined, [["a", { x: 1, y: 3 }]])],
    ["利用者の増加", maps([["a", [1, 2]], ["b", [3]]], [["a", { x: 1, y: 2 }], ["b", { x: 0, y: 0 }]])],
    ["利用者の減少", maps([], [])],
  ])("%s の変化は通知する", (_name, next) => {
    const { store, listener } = setup();
    store.publish(next);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toBe(next);
  });

  it("「空配列」と「キーなし」の違いは通知する", () => {
    const { store, listener } = setup(maps([["a", []]]));
    store.publish(maps([]));
    expect(listener).toHaveBeenCalledTimes(1);
    store.publish(maps([["a", []]]));
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("clear は空に戻して一度だけ通知し、既に空なら通知しない", () => {
    const { store, listener } = setup();
    store.clear();
    expect(store.getSnapshot().remoteSelections.size).toBe(0);
    expect(store.getSnapshot().remoteViewports.size).toBe(0);
    expect(listener).toHaveBeenCalledTimes(1);
    store.clear();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("解除関数は冪等で、解除後は通知されない", () => {
    const { store, listener, unsubscribe } = setup();
    unsubscribe();
    unsubscribe();
    store.clear();
    expect(listener).not.toHaveBeenCalled();
  });

  it("例外を投げるリスナーがあっても残りへ通知する", () => {
    const store = createCollabPresenceStore();
    const rest = jest.fn();
    store.subscribe(() => {
      throw new Error("boom");
    });
    store.subscribe(rest);
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    expect(() => store.publish(maps())).not.toThrow();
    expect(rest).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });
});

describe("useCollabPresence", () => {
  it("内容が変わった publish でだけ再レンダーされる", () => {
    const store = createCollabPresenceStore();
    let renders = 0;
    let size = -1;
    function C() {
      size = useCollabPresence(store).remoteSelections.size;
      renders += 1;
      return null;
    }
    render(<C />);
    const base = renders;
    act(() => store.publish(maps()));
    expect(size).toBe(1);
    expect(renders).toBe(base + 1);
    act(() => store.publish(maps()));
    expect(renders).toBe(base + 1);
  });

  it("サーバーでの描画は、ストアの内容によらず空の値を使う", () => {
    const { store } = setup();
    function C() {
      return <p>{useCollabPresence(store).remoteSelections.size}</p>;
    }
    expect(renderToString(<C />)).toBe("<p>0</p>");
  });
});
