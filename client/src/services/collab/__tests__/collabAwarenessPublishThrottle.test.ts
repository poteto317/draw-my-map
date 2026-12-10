import {
  COLLAB_AWARENESS_UPDATE_LIMIT,
  COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS,
} from "@/domain/collab/collabRoomPolicy";
import { createCollabAwarenessPublishThrottle } from "@/services/collab/collabAwarenessPublishThrottle";
import type { CollabSendScheduler } from "@/services/collab/collabUpdateSendBatcher";
import { createFakeCollabSendScheduler } from "@/services/collab/testing/fakeCollabSendScheduler";
import { maxSendsInWindow } from "@/services/collab/testing/sendWindowCount";

const INTERVAL = COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS;
// 操作の周期（間隔より短い）
const FAST_PERIOD_MS = Math.floor(INTERVAL / 8);

function setup() {
  const fake = createFakeCollabSendScheduler();
  const publish = jest.fn();
  const throttle = createCollabAwarenessPublishThrottle({
    publish,
    scheduler: fake.scheduler,
  });
  return { fake, publish, throttle };
}

describe("createCollabAwarenessPublishThrottle", () => {
  it("最初の request() はその場で publish を呼ぶ", () => {
    const { publish, throttle } = setup();
    throttle.request();
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("間隔内の request() は publish を呼ばず、タイマーは 1 本だけで、間隔がたつと 1 回だけ publish を呼ぶ", () => {
    const { fake, publish, throttle } = setup();
    throttle.request();
    fake.advance(1);
    throttle.request();
    throttle.request();
    throttle.request();
    expect(publish).toHaveBeenCalledTimes(1);
    expect(fake.pendingTimers()).toBe(1);
    fake.advance(INTERVAL);
    expect(publish).toHaveBeenCalledTimes(2);
    expect(fake.pendingTimers()).toBe(0);
  });

  it("連続した request() でも送信回数が間隔と接続あたりの上限を超えない", () => {
    const { fake, publish, throttle } = setup();
    const times: number[] = [];
    publish.mockImplementation(() => times.push(fake.scheduler.now()));
    const total = 3 * COLLAB_AWARENESS_UPDATE_LIMIT.windowMs;
    for (let t = 0; t < total; t += 16) {
      throttle.request();
      fake.advance(16);
    }
    fake.advance(INTERVAL);
    const max = maxSendsInWindow(times, COLLAB_AWARENESS_UPDATE_LIMIT.windowMs);
    expect(max).toBeLessThanOrEqual(
      Math.ceil(COLLAB_AWARENESS_UPDATE_LIMIT.windowMs / INTERVAL),
    );
    expect(max).toBeLessThanOrEqual(COLLAB_AWARENESS_UPDATE_LIMIT.limit);
  });

  it("最後の request() の後に時計を進めると、最後の値で publish が呼ばれる", () => {
    const fake = createFakeCollabSendScheduler();
    let value = 0;
    const sent: number[] = [];
    const throttle = createCollabAwarenessPublishThrottle({
      publish: () => sent.push(value),
      scheduler: fake.scheduler,
    });
    for (let i = 1; i <= 5; i++) {
      value = i;
      throttle.request();
      fake.advance(FAST_PERIOD_MS);
    }
    fake.advance(INTERVAL);
    expect(sent[sent.length - 1]).toBe(5);
  });

  it("満了時にまだ間隔がたっていなければ掛け直す", () => {
    const { fake, publish, throttle } = setup();
    throttle.request();
    fake.advance(1);
    throttle.request();
    fake.fireNextTimerEarly();
    expect(publish).toHaveBeenCalledTimes(1);
    expect(fake.pendingTimers()).toBe(1);
    fake.advance(INTERVAL);
    expect(publish).toHaveBeenCalledTimes(2);
  });

  it("時計が巻き戻ったときは経過済みとして扱い、その場で publish を呼ぶ", () => {
    const { fake, publish, throttle } = setup();
    fake.advance(1000);
    throttle.request();
    fake.setNow(0);
    throttle.request();
    expect(publish).toHaveBeenCalledTimes(2);
  });

  it("flush() はタイマーを消して即 publish を呼び、以後同じ区間で追加の送信が無い", () => {
    const { fake, publish, throttle } = setup();
    const times: number[] = [];
    publish.mockImplementation(() => times.push(fake.scheduler.now()));
    throttle.request();
    fake.advance(1);
    throttle.request();
    throttle.flush();
    expect(publish).toHaveBeenCalledTimes(2);
    expect(fake.pendingTimers()).toBe(0);
    fake.advance(INTERVAL * 3);
    expect(publish).toHaveBeenCalledTimes(2);
    expect(maxSendsInWindow(times, INTERVAL)).toBeLessThanOrEqual(2);
    expect(maxSendsInWindow(times, COLLAB_AWARENESS_UPDATE_LIMIT.windowMs)).toBeLessThanOrEqual(
      COLLAB_AWARENESS_UPDATE_LIMIT.limit,
    );
  });

  it("flush() はタイマーが掛かっていなければ何もしない", () => {
    const { publish, throttle } = setup();
    throttle.flush();
    expect(publish).not.toHaveBeenCalled();
    throttle.request();
    throttle.flush();
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("dispose() 後は request・flush・dispose 前に掛けたタイマーの満了で publish を呼ばない", () => {
    const fake = createFakeCollabSendScheduler();
    // clearTimeout が効かない scheduler で、dispose 後の満了を再現する
    const scheduler: CollabSendScheduler = { ...fake.scheduler, clearTimeout: () => {} };
    const publish = jest.fn();
    const throttle = createCollabAwarenessPublishThrottle({ publish, scheduler });
    throttle.request();
    fake.advance(1);
    throttle.request();
    expect(fake.pendingTimers()).toBe(1);
    throttle.dispose();
    fake.advance(INTERVAL * 2);
    throttle.request();
    throttle.flush();
    fake.advance(INTERVAL * 2);
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("dispose() は掛かっているタイマーを消す", () => {
    const { fake, throttle } = setup();
    throttle.request();
    fake.advance(1);
    throttle.request();
    throttle.dispose();
    expect(fake.pendingTimers()).toBe(0);
  });

  describe("既定の scheduler", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it("Jest の fake timers の下で実際に間引く", () => {
      const publish = jest.fn();
      const throttle = createCollabAwarenessPublishThrottle({ publish });
      throttle.request();
      throttle.request();
      throttle.request();
      expect(publish).toHaveBeenCalledTimes(1);
      jest.advanceTimersByTime(INTERVAL * 2);
      expect(publish).toHaveBeenCalledTimes(2);
      throttle.dispose();
    });
  });
});
