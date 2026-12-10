import {
  COLLAB_DOC_UPDATE_LIMIT,
  COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES,
  COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS,
} from "@/domain/collab/collabRoomPolicy";

describe("ローカル update の送信の間隔と大きさ", () => {
  it("同じユーザーの 2 タブで通常送信に加えて step2 と終了時の flush の枠が残る", () => {
    // 窓の先頭でも送れるので、割り切れないときは切り上げる。
    const updatesPerTab = Math.ceil(
      COLLAB_DOC_UPDATE_LIMIT.windowMs / COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS,
    );
    const extraMessagesPerTab = 2; // step2 と終了時の flush が各 1 通。
    expect(2 * (updatesPerTab + extraMessagesPerTab)).toBeLessThanOrEqual(
      COLLAB_DOC_UPDATE_LIMIT.limit,
    );
  });

  it("まとめる大きさの上限は正の整数", () => {
    expect(Number.isInteger(COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES)).toBe(true);
    expect(COLLAB_LOCAL_UPDATE_BATCH_MAX_BYTES).toBeGreaterThan(0);
  });
});
