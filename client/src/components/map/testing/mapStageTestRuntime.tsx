import { act, render } from "@testing-library/react";
import type { ReactElement } from "react";

/** Shared Pixi runtime contract for MapStage integration tests. */
export type MockPointerEvent = {
  globalX: number;
  globalY: number;
  pointerId: number;
  pointerType: string;
  composedPath: () => unknown[];
  stopPropagation: () => void;
  target?: unknown;
  shiftKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  button: number;
};

export type MockPointerHandler = (event: MockPointerEvent) => void;
export type StageEvent =
  | "pointerdown"
  | "pointermove"
  | "pointerup"
  | "pointerupoutside"
  | "pointercancel";

export type MockContainer = {
  addChild: jest.Mock;
  addChildAt: jest.Mock;
  removeChild: jest.Mock;
  removeChildren: jest.Mock;
  setChildIndex: jest.Mock;
  destroy: jest.Mock;
  destroyed: boolean;
  children: unknown[];
  handlers: Partial<Record<"pointerdown", MockPointerHandler>>;
  parent?: typeof mockStage | null;
  on: jest.Mock<void, [event: "pointerdown", handler: MockPointerHandler]>;
  position: { set: jest.Mock };
  scale: { set: jest.Mock };
  alpha?: number;
  visible?: boolean;
  eventMode?: string;
  cursor?: string;
};

export const mockStageHandlers: Partial<Record<StageEvent, MockPointerHandler>> = {};
export const mockNodePointerHandlers: Array<
  Partial<Record<"pointerdown", MockPointerHandler>>
> = [];
export const mockGraphicsPointerHandlers: Array<
  Partial<Record<"pointerdown", MockPointerHandler>>
> = [];
export const mockContainers: MockContainer[] = [];

export const mockStage = {
  removeChildren: jest.fn(() => []),
  addChild: jest.fn((child: MockContainer) => {
    child.parent = mockStage;
    syncNodeHandlers();
  }),
  removeChild: jest.fn((child: MockContainer) => {
    child.parent = null;
    syncNodeHandlers();
  }),
  on: jest.fn((event: StageEvent, handler: MockPointerHandler) => {
    mockStageHandlers[event] = handler;
  }),
  off: jest.fn((event: StageEvent, handler: MockPointerHandler) => {
    if (mockStageHandlers[event] === handler) delete mockStageHandlers[event];
  }),
  eventMode: "none",
  hitArea: null as unknown,
};

export function renderedNodeContainers(): MockContainer[] {
  const world = lastWorldContainer();
  if (world?.parent !== mockStage) return [];
  return world.children.flatMap((layer) => (layer as Partial<MockContainer>).children ?? [])
    .filter((child): child is MockContainer => Boolean((child as Partial<MockContainer>).handlers?.pointerdown));
}

function syncNodeHandlers(): void {
  mockNodePointerHandlers.splice(0, mockNodePointerHandlers.length, ...renderedNodeContainers().map((node) => node.handlers));
}

export function createMockPixiModule({ init }: { init?: () => Promise<void> } = {}) {
  return {
    Application: jest.fn().mockImplementation(() => {
      const screen = { x: 0, y: 0, width: 800, height: 600 };
      const resizeHandlers = new Set<(width: number, height: number) => void>();
      return {
        init: init ?? jest.fn().mockResolvedValue(undefined),
        destroy: jest.fn(),
        canvas: document.createElement("canvas"),
        stage: mockStage,
        screen,
        renderer: {
          on: jest.fn((_event, listener) => resizeHandlers.add(listener)),
          off: jest.fn((_event, listener) => resizeHandlers.delete(listener)),
          resize(width: number, height: number) {
            Object.assign(screen, { width, height });
            resizeHandlers.forEach((listener) => listener(width, height));
          },
        },
      };
    }),
    Graphics: jest.fn().mockImplementation(() => {
      const handlers: Partial<Record<"pointerdown", MockPointerHandler>> = {};
      return {
        clear: jest.fn().mockReturnThis(),
        destroy: jest.fn(),
        rect: jest.fn().mockReturnThis(),
        circle: jest.fn().mockReturnThis(),
        roundRect: jest.fn().mockReturnThis(),
        fill: jest.fn().mockReturnThis(),
        stroke: jest.fn().mockReturnThis(),
        moveTo: jest.fn().mockReturnThis(),
        lineTo: jest.fn().mockReturnThis(),
        bezierCurveTo: jest.fn().mockReturnThis(),
        on: jest.fn((event: "pointerdown", handler: MockPointerHandler) => {
          handlers[event] = handler;
          mockGraphicsPointerHandlers.push(handlers);
        }),
        alpha: 1,
        eventMode: "none",
        cursor: "default",
      };
    }),
    Text: jest.fn().mockImplementation(() => ({
      anchor: { set: jest.fn() },
      x: 0,
      y: 0,
      eventMode: "none",
    })),
    Container: jest.fn().mockImplementation(() => {
      const handlers: Partial<Record<"pointerdown", MockPointerHandler>> = {};
      const children: unknown[] = [];
      const container: MockContainer & {
        on: (event: "pointerdown", handler: MockPointerHandler) => void;
        cursor: string;
      } = {
        children,
        handlers,
        destroyed: false,
        destroy: jest.fn(() => { container.destroyed = true; }),
        addChild: jest.fn((...items: unknown[]) => children.push(...items)),
        addChildAt: jest.fn((item: unknown, index: number) => {
          children.splice(index, 0, item);
          syncNodeHandlers();
        }),
        removeChild: jest.fn((item: unknown) => {
          children.splice(children.indexOf(item), 1);
          syncNodeHandlers();
        }),
        removeChildren: jest.fn(() => children.splice(0)),
        setChildIndex: jest.fn((item: unknown, index: number) => {
          children.splice(children.indexOf(item), 1);
          children.splice(index, 0, item);
          syncNodeHandlers();
        }),
        position: { set: jest.fn() },
        scale: { set: jest.fn() },
        on: jest.fn((event: "pointerdown", handler: MockPointerHandler) => {
          handlers[event] = handler;
        }),
        eventMode: "none",
        cursor: "default",
      };
      mockContainers.push(container);
      return container;
    }),
  };
}

export function pointer(
  globalX: number,
  globalY: number,
  options: Pick<MockPointerEvent, "shiftKey" | "metaKey" | "ctrlKey" | "altKey" | "target">
    & Partial<Pick<MockPointerEvent, "pointerId" | "pointerType">>
    & { path?: unknown[] } = {},
): MockPointerEvent {
  const { path = [mockStage], ...eventOptions } = options;
  return {
    globalX,
    globalY,
    pointerId: 1,
    pointerType: "mouse",
    button: 0,
    composedPath: () => path,
    stopPropagation: jest.fn(),
    ...eventOptions,
  };
}

export async function renderReady(ui: ReactElement) {
  // 旧ヘッダー相当の全操作へ結合テストが到達できるよう、未設定時は全 Dock スロットを表示する
  // window.localStorage へのアクセス自体が例外のケースもあるため、解決も try 内で行う
  try {
    const { ensureUiPrefsDockAllVisibleForTests } = jest.requireActual<
      typeof import("@/testing/seedUiPrefsDockSlots")
    >("@/testing/seedUiPrefsDockSlots");
    ensureUiPrefsDockAllVisibleForTests();
  } catch {
    // 保護モード等: seed 不能でも描画は続行する
  }

  let result!: ReturnType<typeof render>;
  await act(async () => {
    result = render(ui);
    await Promise.resolve();
    await Promise.resolve();
  });
  return result;
}

export function mockStageBounds(container: HTMLElement, left = 0, top = 0) {
  jest.spyOn(container, "getBoundingClientRect").mockReturnValue({
    left,
    top,
    right: left + 800,
    bottom: top + 600,
    width: 800,
    height: 600,
    x: left,
    y: top,
    toJSON: () => ({}),
  });
}

export function lastWorldContainer(): MockContainer | undefined {
  return mockStage.addChild.mock.lastCall?.[0];
}

import { setViewportCullingEnabled } from "@/components/map/viewportCullingPolicy";

export { setViewportCullingEnabled } from "@/components/map/viewportCullingPolicy";

export function resetMapStageTestRuntime() {
  jest.clearAllMocks();
  for (const event of Object.keys(mockStageHandlers) as StageEvent[]) {
    delete mockStageHandlers[event];
  }
  mockNodePointerHandlers.length = 0;
  mockGraphicsPointerHandlers.length = 0;
  mockContainers.length = 0;
  setViewportCullingEnabled(false);
}
