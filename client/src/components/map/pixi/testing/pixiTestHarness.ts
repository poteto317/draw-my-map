type PointerHandler = (event: unknown) => void;

type MockContainer = {
  children: unknown[];
  addChild: jest.Mock;
  addChildAt: jest.Mock;
  removeChild: jest.Mock;
  removeChildren: jest.Mock;
  setChildIndex: jest.Mock;
  destroyed: boolean;
  position: { set: jest.Mock };
  scale: { set: jest.Mock };
  on: jest.Mock;
  eventMode: string;
  cursor: string;
  destroy: jest.Mock;
};

export function createPixiTestHarness() {
  const children: unknown[] = [];
  const containerHandlers: Array<Record<string, PointerHandler>> = [];
  const containers: MockContainer[] = [];
  const stage = {
    children,
    addChildAt: jest.fn((child: { parent?: unknown }, index: number) => {
      child.parent = stage;
      children.splice(index, 0, child);
    }),
    setChildIndex: jest.fn((child: unknown, index: number) => {
      children.splice(children.indexOf(child), 1);
      children.splice(index, 0, child);
    }),
    removeChildren: jest.fn(() => children.splice(0)),
    addChild: jest.fn((child: { parent?: unknown }) => {
      child.parent = stage;
      children.push(child);
    }),
    removeChild: jest.fn((child: { parent?: unknown }) => {
      child.parent = null;
      children.splice(children.indexOf(child), 1);
    }),
  };
  const Graphics = jest.fn().mockImplementation(() => ({
    clear: jest.fn().mockReturnThis(),
    roundRect: jest.fn().mockReturnThis(),
    rect: jest.fn().mockReturnThis(),
    circle: jest.fn().mockReturnThis(),
    fill: jest.fn().mockReturnThis(),
    stroke: jest.fn().mockReturnThis(),
    moveTo: jest.fn().mockReturnThis(),
    lineTo: jest.fn().mockReturnThis(),
    bezierCurveTo: jest.fn().mockReturnThis(),
    on: jest.fn(),
    eventMode: "none",
    cursor: "default",
    destroyed: false,
    destroy: jest.fn(function (this: { destroyed: boolean }) { this.destroyed = true; }),
  }));
  const Text = jest.fn().mockImplementation((
    options: { style?: { fontSize?: number; wordWrapWidth?: number } } | unknown,
  ) => {
    const style = options !== null && typeof options === "object" && "style" in options
      ? (options as { style?: { fontSize?: number; wordWrapWidth?: number } }).style
      : undefined;
    return {
      options,
      anchor: { set: jest.fn() },
      x: 0,
      y: 0,
      width: style?.wordWrapWidth ?? 50,
      height: style?.fontSize ?? 14,
      destroy: jest.fn(),
    };
  });
  const Sprite = jest.fn().mockImplementation((texture: unknown) => ({
    texture,
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    destroy: jest.fn(),
  }));
  const Texture = { from: jest.fn() };
  const Container = jest.fn().mockImplementation(() => {
    const handlers: Record<string, PointerHandler> = {};
    const children: unknown[] = [];
    const container: MockContainer = {
      children,
      destroyed: false,
      addChild: jest.fn((...added: unknown[]) => children.push(...added)),
      addChildAt: jest.fn((child: unknown, index: number) => children.splice(index, 0, child)),
      removeChild: jest.fn((child: unknown) => children.splice(children.indexOf(child), 1)),
      removeChildren: jest.fn(() => children.splice(0)),
      setChildIndex: jest.fn((child: unknown, index: number) => {
        children.splice(children.indexOf(child), 1);
        children.splice(index, 0, child);
      }),
      position: { set: jest.fn() },
      scale: { set: jest.fn() },
      on: jest.fn((event: string, handler: PointerHandler) => {
        handlers[event] = handler;
      }),
      eventMode: "none",
      cursor: "default",
      destroy: jest.fn(() => { container.destroyed = true; }),
    };
    containers.push(container);
    containerHandlers.push(handlers);
    return container;
  });

  return {
    children,
    stage,
    Graphics,
    Text,
    Container,
    Sprite,
    Texture,
    constructors: { Graphics, Text, Container, Sprite, Texture },
    app: { stage },
    containerHandlers,
    containers,
  };
}
