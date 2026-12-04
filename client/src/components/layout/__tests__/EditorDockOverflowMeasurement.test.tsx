import { createRef } from "react";
import { act, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { EditorDock, type EditorDockSlot } from "@/components/layout/EditorDock";
import { useEditorDockOverflowMeasurement } from "@/components/layout/useEditorDockOverflowMeasurement";
import type { DockSlotId } from "@/domain/dock/dockSlotCatalog";

function slot(id: DockSlotId, label: string): EditorDockSlot {
  return { id, node: <button type="button">{label}</button> };
}

describe("EditorDock overflow 計測（jsdom 契約）", () => {
  const originalClientWidth = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "clientWidth",
  );

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalClientWidth) {
      Object.defineProperty(HTMLElement.prototype, "clientWidth", originalClientWidth);
    }
  });

  function installNarrowLayoutPollution(slotWidth = 90, containerWidth = 240) {
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get(this: HTMLElement) {
        if (this.getAttribute("data-testid") === "editor-dock-slots") {
          return containerWidth;
        }
        return originalClientWidth?.get?.call(this) ?? 0;
      },
    });
    jest
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        const isSlot = this.classList.contains("editor-dock__slot");
        const isTrigger = this.classList.contains("editor-dock__overflow-trigger");
        const width = isSlot ? slotWidth : isTrigger ? 64 : 0;
        return {
          x: 0,
          y: 0,
          left: 0,
          top: 0,
          right: width,
          bottom: 24,
          width,
          height: 24,
          toJSON: () => ({}),
        } as DOMRect;
      });
  }

  it("jsdom では自動計測せず、狭幅モック下でも全スロットを primary に出す", () => {
    installNarrowLayoutPollution();
    render(
      <EditorDock
        slots={[
          slot("undoRedo", "A"),
          slot("commandPalette", "B"),
          slot("wheelZoom", "C"),
          slot("importance", "D"),
          slot("duplicateBranch", "枝を複製"),
        ]}
        onCustomize={jest.fn()}
        customizeButtonRef={createRef()}
        isNarrowViewport={false}
      />,
    );
    expect(screen.getByRole("button", { name: "枝を複製" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "その他" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "枝を複製" }));
  });

  it("スロット集合が増えたとき、短いときの計測値で後ろのスロットを隠さない", () => {
    installNarrowLayoutPollution();
    const shortSlots: EditorDockSlot[] = [
      slot("undoRedo", "スロットA"),
      slot("commandPalette", "スロットB"),
    ];
    const longSlots: EditorDockSlot[] = [
      slot("undoRedo", "スロットA"),
      slot("commandPalette", "スロットB"),
      slot("wheelZoom", "スロットC"),
      slot("importance", "スロットD"),
    ];
    const { rerender } = render(
      <EditorDock
        slots={shortSlots}
        onCustomize={jest.fn()}
        customizeButtonRef={createRef()}
        isNarrowViewport={false}
      />,
    );
    const dock = screen.getByTestId("editor-dock");
    rerender(
      <EditorDock
        slots={longSlots}
        onCustomize={jest.fn()}
        customizeButtonRef={createRef()}
        isNarrowViewport={false}
      />,
    );
    expect(within(dock).getByRole("button", { name: "スロットC" })).toBeInTheDocument();
    expect(within(dock).getByRole("button", { name: "スロットD" })).toBeInTheDocument();
    expect(
      within(dock).queryByRole("button", { name: "その他" }),
    ).not.toBeInTheDocument();
  });
});

describe("useEditorDockOverflowMeasurement", () => {
  const slots = [{ id: "undoRedo" }, { id: "commandPalette" }, { id: "wheelZoom" }] as const;

  function setup(containerWidth: number, triggerWidth: number | null) {
    const container = document.createElement("div");
    const trigger = triggerWidth === null ? null : document.createElement("button");
    const slotElements = slots.map(({ id }) => {
      const element = document.createElement("div");
      element.className = "editor-dock__slot";
      element.dataset.slotId = id;
      jest.spyOn(element, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 90 }));
      container.appendChild(element);
      return element;
    });
    const measureContainer = jest.spyOn(container, "getBoundingClientRect")
      .mockReturnValue(DOMRect.fromRect({ width: containerWidth }));
    if (trigger && triggerWidth !== null) {
      jest.spyOn(trigger, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: triggerWidth }));
    }
    const slotsRef = { current: container };
    const overflowTriggerMeasureRef = { current: trigger };
    const hook = renderHook(
      ({ currentSlots }) => useEditorDockOverflowMeasurement({
        slots: currentSlots,
        slotsRef,
        overflowTriggerMeasureRef,
        enabled: true,
        forceMeasure: true,
        slotGapPx: 5,
      }),
      { initialProps: { currentSlots: slots as readonly { id: DockSlotId }[] } },
    );
    return { ...hook, container, measureContainer, slotElements };
  }

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("サイズ変更を監視し、overflow に移したスロットの実測幅も使う", () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
    const observe = jest.fn();
    const disconnect = jest.fn();
    const constructor = jest.fn<void, [() => void]>();
    class TestResizeObserver {
      constructor(update: () => void) { constructor(update); }
      observe = observe;
      disconnect = disconnect;
    }
    Object.defineProperty(globalThis, "ResizeObserver", { configurable: true, value: TestResizeObserver });
    try {
      const { result, container, measureContainer, slotElements, unmount } = setup(250, 65);
      expect(result.current).toBeNull();
      expect(observe).toHaveBeenCalledWith(container);
      act(() => jest.advanceTimersToNextFrame());
      expect(result.current).toBe(1);

      slotElements[1]!.remove();
      slotElements[2]!.remove();
      measureContainer.mockReturnValue(DOMRect.fromRect({ width: 255 }));
      act(() => constructor.mock.calls[0]?.[0]());
      expect(result.current).toBe(2);
      unmount();
      expect(disconnect).toHaveBeenCalledTimes(1);
    } finally {
      if (original) Object.defineProperty(globalThis, "ResizeObserver", original);
      else Reflect.deleteProperty(globalThis, "ResizeObserver");
    }
  });

  it("スロット集合の変更で前の計測値を捨て、未計測の ID を primary に出す", () => {
    const { result, rerender } = setup(200, null);
    act(() => jest.advanceTimersToNextFrame());
    expect(result.current).toBe(2);
    rerender({ currentSlots: [{ id: "undoRedo" }, { id: "importance" }] });
    expect(result.current).toBeNull();
    act(() => jest.advanceTimersToNextFrame());
    expect(result.current).toBe(2);
  });

  it("レイアウト未確定、または測定中に例外が出ても全スロットを表示する", () => {
    const { result, rerender, measureContainer } = setup(0, null);
    act(() => jest.advanceTimersToNextFrame());
    expect(result.current).toBe(3);
    measureContainer.mockImplementation(() => { throw new Error("レイアウト未確定"); });
    rerender({ currentSlots: [...slots] });
    act(() => jest.advanceTimersToNextFrame());
    expect(result.current).toBe(3);
  });

  it("初回計測より先にアンマウントしたとき、予約したフレームを取り消す", () => {
    const { result, measureContainer, unmount } = setup(200, null);
    unmount();
    act(() => jest.advanceTimersToNextFrame());
    expect(result.current).toBeNull();
    expect(measureContainer).not.toHaveBeenCalled();
  });
});
