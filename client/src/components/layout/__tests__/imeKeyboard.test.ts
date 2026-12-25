import type { KeyboardEvent } from "react";
import { isImeKeyEvent, suppressFormInputEnterKey } from "@/components/layout/imeKeyboard";

type KeyInit = { key?: string; isComposing?: boolean; keyCode?: number; repeat?: boolean };

function keyEvent({ key = "Enter", isComposing = false, keyCode = 13, repeat = false }: KeyInit = {}) {
  const preventDefault = jest.fn();
  const event = {
    key,
    keyCode,
    repeat,
    nativeEvent: { isComposing },
    preventDefault,
  } as unknown as KeyboardEvent<HTMLElement>;
  return { event, preventDefault };
}

describe("isImeKeyEvent", () => {
  it.each<[string, KeyInit, boolean]>([
    ["isComposing が真", { isComposing: true }, true],
    ["keyCode が 229", { keyCode: 229 }, true],
    ["変換中でない", {}, false],
    ["変換中でない押し続け", { repeat: true }, false],
  ])("%s", (_name, init, expected) => {
    expect(isImeKeyEvent(keyEvent(init).event)).toBe(expected);
  });
});

describe("suppressFormInputEnterKey", () => {
  it.each<[string, KeyInit]>([
    ["isComposing が真", { isComposing: true }],
    ["keyCode が 229", { keyCode: 229 }],
    ["押し続け", { repeat: true }],
  ])("%s の Enter は既定動作を止める", (_name, init) => {
    const { event, preventDefault } = keyEvent(init);

    suppressFormInputEnterKey(event);

    expect(preventDefault).toHaveBeenCalledTimes(1);
  });

  it.each<[string, KeyInit]>([
    ["単発の Enter", {}],
    ["変換中のほかのキー", { key: "a", isComposing: true, keyCode: 229 }],
    ["押し続けの Space", { key: " ", repeat: true }],
  ])("%s は止めない", (_name, init) => {
    const { event, preventDefault } = keyEvent(init);

    suppressFormInputEnterKey(event);

    expect(preventDefault).not.toHaveBeenCalled();
  });
});
