import { COLLAB_SYNC_TIMEOUT_MS } from "@/domain/collab/collabRoomPolicy";
import { createCollabSyncGate } from "@/services/collab/collabSyncGate";

describe("createCollabSyncGate", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  function setup(role: "owner" | "editor" = "owner") {
    const onTimeout = jest.fn();
    return { onTimeout, gate: createCollabSyncGate({ role, onTimeout }) };
  }

  it("接続し直してもタイマーを数え直さず 1 回だけ通知する", () => {
    const { gate, onTimeout } = setup();
    gate.begin();
    jest.advanceTimersByTime(COLLAB_SYNC_TIMEOUT_MS - 1);
    gate.begin();
    jest.advanceTimersByTime(1);
    expect(onTimeout).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("接続ごとに 1 回だけ開き、開いた後はタイマーを張らない", () => {
    const { gate, onTimeout } = setup();
    gate.begin();
    expect(gate.tryOpen(() => "pending")).toBe(false);
    expect(gate.tryOpen(() => "ready")).toBe(true);
    const readStatus = jest.fn(() => "ready" as const);
    expect(gate.tryOpen(readStatus)).toBe(false);
    expect(readStatus).not.toHaveBeenCalled();
    gate.begin();
    expect(jest.getTimerCount()).toBe(0);
    expect(gate.tryOpen(readStatus)).toBe(true);
    expect(onTimeout).not.toHaveBeenCalled();
  });

  it("空の文書は所有者だけ開く", () => {
    expect(setup("owner").gate.tryOpen(() => "empty")).toBe(true);
    expect(setup("editor").gate.tryOpen(() => "empty")).toBe(false);
  });

  it("取り消すとタイムアウトしない", () => {
    const { gate, onTimeout } = setup();
    gate.begin();
    gate.cancelTimeout();
    jest.advanceTimersByTime(COLLAB_SYNC_TIMEOUT_MS);
    expect(onTimeout).not.toHaveBeenCalled();
  });
});
