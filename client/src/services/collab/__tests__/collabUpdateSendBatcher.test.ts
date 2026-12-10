import {
  COLLAB_DOC_UPDATE_LIMIT,
  COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES,
  COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS,
} from "@/domain/collab/collabRoomPolicy";
import { createCollabUpdateSendBatcher } from "@/services/collab/collabUpdateSendBatcher";
import { createFakeCollabSendScheduler } from "@/services/collab/testing/fakeCollabSendScheduler";
import { maxSendsInWindow } from "@/services/collab/testing/sendWindowCount";
import { Y } from "@/services/collab/collabYjsProtocol";

const INTERVAL = COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS;
// 窓の先頭でも送れるので、通常送信の上限は windowMs / 間隔を切り上げる。
const MAX_SENDS_IN_WINDOW = Math.ceil(COLLAB_DOC_UPDATE_LIMIT.windowMs / INTERVAL);
// 間隔より短い操作の周期（間隔の 1/3）
const FAST_PERIOD_MS = Math.floor(INTERVAL / 3);

/** 本物の Y.Doc の update イベントから update を n 個作る（各 update は上限未満） */
function makeUpdates(
  count: number,
  payload = "x",
): { doc: Y.Doc; updates: Uint8Array[] } {
  const doc = new Y.Doc();
  const updates: Uint8Array[] = [];
  doc.on("update", (update: Uint8Array) => updates.push(update));
  const text = doc.getText("t");
  for (let i = 0; i < count; i += 1) text.insert(text.length, payload);
  return { doc, updates };
}

function setup(options: { maxBatchBytes?: number } = {}) {
  const fake = createFakeCollabSendScheduler();
  const send = jest.fn<void, [Uint8Array]>();
  const batcher = createCollabUpdateSendBatcher({
    send,
    mergeUpdates: (updates) => Y.mergeUpdates(updates),
    scheduler: fake.scheduler,
    ...options,
  });
  return { fake, send, batcher };
}

describe("createCollabUpdateSendBatcher", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("最初の 1 通はすぐ送る", () => {
    const { fake, send, batcher } = setup();
    const { updates } = makeUpdates(1);
    batcher.enqueue(updates[0]!);
    expect(send).toHaveBeenCalledTimes(1);
    expect(fake.pendingTimers()).toBe(0);
  });

  it("間隔内の update は積み、タイマー 1 本で 1 通にまとめて送る", () => {
    const { fake, send, batcher } = setup();
    const { doc, updates } = makeUpdates(3);
    updates.forEach((u) => batcher.enqueue(u));
    expect(send).toHaveBeenCalledTimes(1);
    expect(fake.pendingTimers()).toBe(1);
    fake.advance(INTERVAL);
    expect(send).toHaveBeenCalledTimes(2);
    const received = new Y.Doc();
    send.mock.calls.forEach(([u]) => Y.applyUpdate(received, u));
    expect(received.getText("t").toString()).toBe(doc.getText("t").toString());
  });

  it("間隔より短い周期の連続操作でも、窓の中の送信数が上限以下になる", () => {
    const { fake, send, batcher } = setup();
    const times: number[] = [];
    send.mockImplementation(() => times.push(fake.scheduler.now()));
    // 窓の 1.5 倍以上の通数を作る（空振り防止）
    const total =
      Math.ceil((MAX_SENDS_IN_WINDOW * 1.5 * INTERVAL) / FAST_PERIOD_MS) + 1;
    const { updates } = makeUpdates(total);
    updates.forEach((u) => {
      batcher.enqueue(u);
      fake.advance(FAST_PERIOD_MS);
    });
    fake.advance(INTERVAL);
    expect(times.length).toBeGreaterThanOrEqual(
      Math.ceil(MAX_SENDS_IN_WINDOW * 1.5),
    );
    expect(
      maxSendsInWindow(times, COLLAB_DOC_UPDATE_LIMIT.windowMs),
    ).toBeLessThanOrEqual(MAX_SENDS_IN_WINDOW);
  });

  it("満了時に間隔に届いていなければ送らず、タイマーを掛け直す", () => {
    const { fake, send, batcher } = setup();
    const { updates } = makeUpdates(2);
    updates.forEach((u) => batcher.enqueue(u));
    expect(send).toHaveBeenCalledTimes(1);
    fake.fireNextTimerEarly();
    expect(send).toHaveBeenCalledTimes(1);
    expect(fake.pendingTimers()).toBe(1);
    fake.advance(INTERVAL);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("時計の巻き戻りは経過済みとみなし、すぐ送る", () => {
    const { fake, send, batcher } = setup();
    const { updates } = makeUpdates(2);
    fake.setNow(INTERVAL * 10);
    batcher.enqueue(updates[0]!);
    fake.setNow(0);
    batcher.enqueue(updates[1]!);
    expect(send).toHaveBeenCalledTimes(2);
    expect(fake.pendingTimers()).toBe(0);
  });

  it("まとめると上限を超えるときは、積みを先に送り、新しい update はまとめずに送る", () => {
    const { updates } = makeUpdates(4);
    const [first, a, b, c] = updates as [
      Uint8Array,
      Uint8Array,
      Uint8Array,
      Uint8Array,
    ];
    const { fake, send, batcher } = setup({
      maxBatchBytes: a.byteLength + b.byteLength,
    });
    batcher.enqueue(first);
    send.mockClear();
    batcher.enqueue(a);
    batcher.enqueue(b);
    expect(send).not.toHaveBeenCalled();
    batcher.enqueue(c);
    expect(send).toHaveBeenCalledTimes(2);
    // 1 通目は積んでいた a と b をまとめたもの
    // （a・b は first に続く編集なので、first を先に適用した doc へ入れる）
    const received = new Y.Doc();
    Y.applyUpdate(received, first);
    Y.applyUpdate(received, send.mock.calls[0]![0]);
    expect(received.getText("t").toString()).toBe("xxx");
    expect(Array.from(send.mock.calls[1]![0])).toEqual(Array.from(c));
    expect(fake.pendingTimers()).toBe(0);
  });

  it("1 通だけで上限を超える update は、間隔内でもすぐ送る", () => {
    const { updates } = makeUpdates(2, "y".repeat(8));
    const [first, c] = updates as [Uint8Array, Uint8Array];
    const { send, batcher } = setup({ maxBatchBytes: c.byteLength - 1 });
    batcher.enqueue(first);
    send.mockClear();
    batcher.enqueue(c);
    expect(send).toHaveBeenCalledTimes(1);
    expect(Array.from(send.mock.calls[0]![0])).toEqual(Array.from(c));
  });

  it("flush は積みをすぐ送り、タイマーを消す", () => {
    const { fake, send, batcher } = setup();
    const { updates } = makeUpdates(2);
    updates.forEach((u) => batcher.enqueue(u));
    batcher.flush();
    expect(send).toHaveBeenCalledTimes(2);
    expect(fake.pendingTimers()).toBe(0);
  });

  it("積みが空の flush は send を呼ばず、前回の送信も進めない", () => {
    const { fake, send, batcher } = setup();
    const { updates } = makeUpdates(2);
    batcher.enqueue(updates[0]!);
    fake.advance(INTERVAL);
    batcher.flush();
    expect(send).toHaveBeenCalledTimes(1);
    batcher.enqueue(updates[1]!);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("dispose はタイマーを消して積みを捨て、以後は何も送らない", () => {
    const { fake, send, batcher } = setup();
    const { updates } = makeUpdates(3);
    batcher.enqueue(updates[0]!);
    batcher.enqueue(updates[1]!);
    batcher.dispose();
    expect(fake.pendingTimers()).toBe(0);
    batcher.flush();
    fake.advance(INTERVAL * 2);
    batcher.enqueue(updates[2]!);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("既定の scheduler は、作成後に入れた fake timers も使う", () => {
    const send = jest.fn<void, [Uint8Array]>();
    const batcher = createCollabUpdateSendBatcher({
      send,
      mergeUpdates: (updates) => Y.mergeUpdates(updates),
    });
    jest.useFakeTimers();
    const { updates } = makeUpdates(2);
    batcher.enqueue(updates[0]!);
    batcher.enqueue(updates[1]!);
    expect(send).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(INTERVAL);
    expect(send).toHaveBeenCalledTimes(2);
    batcher.dispose();
  });

  it("上限の定数は update 1 通より十分大きい", () => {
    const { updates } = makeUpdates(1);
    expect(updates[0]!.byteLength).toBeLessThan(
      COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES,
    );
  });
});
