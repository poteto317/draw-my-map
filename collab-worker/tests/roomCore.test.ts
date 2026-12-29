import {
  COLLAB_EMPTY_ROOM_TTL_MS,
  COLLAB_MAX_CONNECTIONS,
  COLLAB_RECONNECT_GRACE_MS,
} from "../src/constants";
import { RoomConnectionCore } from "../src/roomCore";

describe("RoomConnectionCore", () => {
  it("8 人が参加中でも各自の 4 本目まで接続でき、9 人目は 429 になる", () => {
    const now = { t: 1_000 };
    const core = new RoomConnectionCore(() => now.t);
    for (let i = 0; i < COLLAB_MAX_CONNECTIONS; i++) {
      expect(core.connect(`u${i}`).ok).toBe(true);
    }
    expect(core.connect("over")).toEqual({
      ok: false,
      reason: "too-many-connections",
      status: 429,
    });

    for (let i = 0; i < COLLAB_MAX_CONNECTIONS; i++) {
      for (let tab = 2; tab <= 4; tab++) {
        expect(core.connect(`u${i}`).ok).toBe(true);
      }
    }
    expect(core.activeCount()).toBe(8);
    expect(core.occupiedSlots()).toBe(8);
  });

  it("同じ利用者の 5 本目を拒否し、切断した分だけ再利用できる", () => {
    let now = 1_000;
    const core = new RoomConnectionCore(() => now);
    const connected = { ok: true, userId: "u1", reconnecting: false };
    const rejected = { ok: false, reason: "too-many-connections", status: 429 };
    for (let i = 0; i < 4; i++) {
      expect(core.connect("u1")).toEqual(connected);
    }
    expect(core.connect("u1")).toEqual(rejected);
    expect(core.occupiedSlots()).toBe(1);

    expect(core.disconnect("u1")).toBe(false);
    expect(core.activeCount()).toBe(1);
    expect(core.connect("u1")).toEqual(connected);
    expect(core.connect("u1")).toEqual(rejected);

    for (let i = 0; i < 3; i++) {
      expect(core.disconnect("u1")).toBe(false);
    }
    expect(core.disconnect("u1")).toBe(true);
    expect(core.activeCount()).toBe(0);
    now += COLLAB_RECONNECT_GRACE_MS - 1;
    expect(core.occupiedSlots()).toBe(1);
    expect(core.connect("u1")).toEqual({ ...connected, reconnecting: true });
  });

  it("所有者切断後も他者は残る", () => {
    const core = new RoomConnectionCore(() => 1_000);
    core.connect("owner");
    core.connect("editor");
    core.disconnect("owner");
    expect(core.isConnected("editor")).toBe(true);
    expect(core.activeCount()).toBe(1);
  });

  it("2 分以内再接続可・2 分超で脱落フラグ", () => {
    const now = { t: 10_000 };
    const core = new RoomConnectionCore(() => now.t);
    core.connect("u1");
    core.disconnect("u1");
    now.t += COLLAB_RECONNECT_GRACE_MS - 1;
    expect(core.connect("u1")).toEqual({
      ok: true,
      userId: "u1",
      reconnecting: true,
    });
    core.disconnect("u1");
    now.t += COLLAB_RECONNECT_GRACE_MS + 1;
    expect(core.wasDroppedForGrace("u1")).toBe(true);
  });

  it("grace 超過で takeGraceDrops が userId を返し再取得は空", () => {
    const now = { t: 10_000 };
    const core = new RoomConnectionCore(() => now.t);
    core.connect("u1");
    core.connect("u2");
    core.disconnect("u1");
    core.disconnect("u2");
    expect(core.takeGraceDrops()).toEqual([]);
    now.t += COLLAB_RECONNECT_GRACE_MS + 1;
    expect(core.takeGraceDrops().sort()).toEqual(["u1", "u2"]);
    expect(core.takeGraceDrops()).toEqual([]);
    expect(core.wasDroppedForGrace("u1")).toBe(true);
  });

  it("nextDeadlineMs は grace 期限と空室 TTL の早い方", () => {
    const now = { t: 1_000 };
    const core = new RoomConnectionCore(() => now.t);
    core.connect("u1");
    core.disconnect("u1");
    expect(core.nextDeadlineMs()).toBe(1_000 + COLLAB_RECONNECT_GRACE_MS);
    now.t += COLLAB_RECONNECT_GRACE_MS + 1;
    expect(core.takeGraceDrops()).toEqual(["u1"]);
    // 空室 TTL（disconnect 時点の emptySince=1000）
    expect(core.nextDeadlineMs()).toBe(1_000 + COLLAB_EMPTY_ROOM_TTL_MS);
  });

  it("全員切断後 TTL で shouldEvacuate", () => {
    const now = { t: 0 };
    const core = new RoomConnectionCore(() => now.t);
    core.connect("u1");
    core.disconnect("u1");
    now.t += COLLAB_EMPTY_ROOM_TTL_MS - 1;
    expect(core.shouldEvacuate()).toBe(false);
    now.t += 2;
    expect(core.shouldEvacuate()).toBe(true);
  });

  it("同一 userId の複数接続は参照カウントし、片方切断では空室にならない", () => {
    const now = { t: 0 };
    const core = new RoomConnectionCore(() => now.t);
    expect(core.connect("u1").ok).toBe(true);
    expect(core.connect("u1").ok).toBe(true);
    expect(core.occupiedSlots()).toBe(1);
    expect(core.activeCount()).toBe(1);

    core.disconnect("u1");
    expect(core.isConnected("u1")).toBe(true);
    expect(core.activeCount()).toBe(1);
    now.t += COLLAB_EMPTY_ROOM_TTL_MS + 1;
    expect(core.shouldEvacuate()).toBe(false);

    core.disconnect("u1");
    expect(core.isConnected("u1")).toBe(false);
    expect(core.activeCount()).toBe(0);
  });

  it("occupiedSlots は grace 枠を含む", () => {
    const now = { t: 1_000 };
    const core = new RoomConnectionCore(() => now.t);
    core.connect("u1");
    core.disconnect("u1");
    expect(core.activeCount()).toBe(0);
    expect(core.occupiedSlots()).toBe(1);
  });
});

describe("RoomConnectionCore の境界状態", () => {
  it("未接続のユーザーを切断しても接続数が変わらない", () => {
    const core = new RoomConnectionCore();
    expect(core.isDestroyed()).toBe(false);
    expect(core.isConnected("unknown")).toBe(false);
    expect(core.disconnect("unknown")).toBe(false);
    expect(core.occupiedSlots()).toBe(0);

    core.connect("editor");
    expect(core.disconnect("editor")).toBe(true);
    expect(core.disconnect("editor")).toBe(false);
    expect(core.occupiedSlots()).toBe(1);
  });

  it("参加者の登録順にかかわらず最も早い猶予期限を返す", () => {
    let now = 1_000;
    const core = new RoomConnectionCore(() => now);
    core.connect("first");
    core.connect("second");
    core.connect("third");

    core.disconnect("second");
    now += 500;
    core.disconnect("first");
    now += 500;
    core.disconnect("third");

    expect(core.nextDeadlineMs()).toBe(1_000 + COLLAB_RECONNECT_GRACE_MS);
    now = 1_000 + COLLAB_RECONNECT_GRACE_MS;
    expect(core.takeGraceDrops()).toEqual(["second"]);
    expect(core.nextDeadlineMs()).toBe(1_500 + COLLAB_RECONNECT_GRACE_MS);
  });

  it("最初の空室チェックで TTL を開始し、破棄後に期限と枠を消去する", () => {
    let now = 1_000;
    const core = new RoomConnectionCore(() => now);
    expect(core.nextDeadlineMs()).toBe(now + COLLAB_EMPTY_ROOM_TTL_MS);
    expect(core.shouldEvacuate()).toBe(false);
    now += COLLAB_EMPTY_ROOM_TTL_MS;
    expect(core.shouldEvacuate()).toBe(true);

    core.markDestroyed();
    expect(core.isDestroyed()).toBe(true);
    expect(core.nextDeadlineMs()).toBeNull();
    expect(core.shouldEvacuate()).toBe(false);
    expect(core.occupiedSlots()).toBe(0);
    expect(core.connect("editor")).toEqual({ ok: false, reason: "room-gone" });
  });
});
