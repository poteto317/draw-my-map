import { createAwarenessOwnership } from "../src/awarenessOwnership";

type Session = { userId: string; name: string };
const alice1: Session = { userId: "alice", name: "alice1" };
const alice2: Session = { userId: "alice", name: "alice2" };
const bob: Session = { userId: "bob", name: "bob" };
const ROOM = 999;
const state = (clientID: number, clock = 1) => ({ clientID, clock, hasState: true });
const removal = (clientID: number, clock = 0) => ({ clientID, clock, hasState: false });
/** known は Worker の Awareness が見たことのある clientID と、その meta の clock */
function context(known: Record<number, number> = {}) {
  const clocks = new Map<number, number>([[ROOM, 0]]);
  for (const [id, clock] of Object.entries(known)) clocks.set(Number(id), clock);
  return { roomClientId: ROOM, clockOf: (id: number) => clocks.get(id) };
}

describe("createAwarenessOwnership", () => {
  it("最初の状態付きの項目は通り、claim になる", () => {
    const ownership = createAwarenessOwnership<Session>();
    expect(ownership.judge(alice1, [state(1)], context())).toEqual({
      admitted: [state(1)],
      claim: 1,
      rejectedState: false,
    });
  });

  it("judge は記録を変えない（commit しなければ別の接続も同じ clientID を名乗れる）", () => {
    const ownership = createAwarenessOwnership<Session>();
    ownership.judge(alice1, [state(1)], context());
    expect(ownership.judge(bob, [state(1)], context()).claim).toBe(1);
  });

  it("同じ接続の 2 つ目の clientID は落ち、1 つ目は通り続ける", () => {
    const ownership = createAwarenessOwnership<Session>();
    ownership.commit(alice1, 1);
    expect(ownership.judge(alice1, [state(2)], context())).toEqual({
      admitted: [],
      claim: null,
      rejectedState: true,
    });
    expect(ownership.judge(alice1, [state(1)], context())).toEqual({
      admitted: [state(1)],
      claim: 1,
      rejectedState: false,
    });
  });

  it("同じメッセージで 2 つ名乗ると 2 つ目が落ちる", () => {
    const ownership = createAwarenessOwnership<Session>();
    expect(ownership.judge(alice1, [state(1), state(2)], context())).toEqual({
      admitted: [state(1)],
      claim: 1,
      rejectedState: true,
    });
  });

  it("別の userId が持つ clientID は落ちる", () => {
    const ownership = createAwarenessOwnership<Session>();
    ownership.commit(alice1, 1);
    expect(ownership.judge(bob, [state(1)], context())).toEqual({
      admitted: [],
      claim: null,
      rejectedState: true,
    });
  });

  it("同じ userId の別の接続は通り、commit で持ち主が移る", () => {
    const ownership = createAwarenessOwnership<Session>();
    ownership.commit(alice1, 1);
    expect(ownership.judge(alice2, [state(1)], context())).toEqual({
      admitted: [state(1)],
      claim: 1,
      rejectedState: false,
    });
    ownership.commit(alice2, 1);
    expect(ownership.judge(bob, [state(1)], context())).toEqual({
      admitted: [],
      claim: null,
      rejectedState: true,
    });
  });

  it("移した後の古い接続の release は null で、新しい接続の release の後も別の userId は名乗れない", () => {
    const ownership = createAwarenessOwnership<Session>();
    ownership.commit(alice1, 1);
    ownership.commit(alice2, 1);

    expect(ownership.release(alice1)).toBeNull();
    expect(ownership.judge(alice2, [state(1)], context()).claim).toBe(1);
    expect(ownership.judge(bob, [state(1)], context()).rejectedState).toBe(true);

    expect(ownership.release(alice2)).toBe(1);
    expect(ownership.judge(bob, [state(1)], context())).toEqual({
      admitted: [],
      claim: null,
      rejectedState: true,
    });
    expect(ownership.judge(alice1, [state(1)], context()).claim).toBe(1);
  });

  it("release した clientID は、別の userId の接続には名乗れず、同じ userId の別の接続は名乗れる", () => {
    const ownership = createAwarenessOwnership<Session>();
    ownership.commit(alice1, 1);
    expect(ownership.release(alice1)).toBe(1);

    expect(ownership.judge(bob, [state(1)], context({ 1: 0 }))).toEqual({
      admitted: [],
      claim: null,
      rejectedState: true,
    });
    expect(ownership.judge(alice2, [state(1)], context({ 1: 0 }))).toEqual({
      admitted: [state(1)],
      claim: 1,
      rejectedState: false,
    });
  });

  it("他人が持つ clientID の null の項目は通り、claim にならず、持ち主も変わらない", () => {
    const ownership = createAwarenessOwnership<Session>();
    ownership.commit(alice1, 1);
    expect(ownership.judge(bob, [removal(1)], context({ 1: 0 }))).toEqual({
      admitted: [removal(1)],
      claim: null,
      rejectedState: false,
    });
    expect(ownership.judge(bob, [state(1)], context({ 1: 0 }))).toEqual({
      admitted: [],
      claim: null,
      rejectedState: true,
    });
    expect(ownership.judge(alice1, [state(1)], context({ 1: 0 })).claim).toBe(1);
  });

  it("状態ありと null を混ぜた 1 通は、受けた順を保ち、状態ありの clientID が claim になる", () => {
    const ownership = createAwarenessOwnership<Session>();
    expect(ownership.judge(alice1, [removal(5), state(1)], context({ 5: 0 }))).toEqual({
      admitted: [removal(5), state(1)],
      claim: 1,
      rejectedState: false,
    });
  });

  it("持ち主を移された古い接続は別の clientID を新しく名乗れる", () => {
    const ownership = createAwarenessOwnership<Session>();
    ownership.commit(alice1, 1);
    ownership.commit(alice2, 1);
    expect(ownership.judge(alice1, [state(2)], context())).toEqual({
      admitted: [state(2)],
      claim: 2,
      rejectedState: false,
    });
  });

  it("Worker 自身の clientID は、状態付きなら落として記録し、null なら黙って落とす", () => {
    const ownership = createAwarenessOwnership<Session>();
    expect(ownership.judge(alice1, [state(ROOM)], context())).toEqual({
      admitted: [],
      claim: null,
      rejectedState: true,
    });
    expect(ownership.judge(alice1, [removal(ROOM)], context())).toEqual({
      admitted: [],
      claim: null,
      rejectedState: false,
    });
  });

  it("null の項目は、見ていない clientID なら黙って落とし、見たことのある clientID なら通す", () => {
    const ownership = createAwarenessOwnership<Session>();
    expect(ownership.judge(alice1, [removal(5)], context())).toEqual({
      admitted: [],
      claim: null,
      rejectedState: false,
    });
    expect(ownership.judge(alice1, [removal(5)], context({ 5: 0 }))).toEqual({
      admitted: [removal(5)],
      claim: null,
      rejectedState: false,
    });
    expect(ownership.judge(alice1, [removal(5), removal(6)], context({ 5: 0 }))).toEqual({
      admitted: [removal(5)],
      claim: null,
      rejectedState: false,
    });
  });

  it("他人の clientID の null は、clock が Worker の見ている clock 以下なら通り、超えれば黙って落ちる", () => {
    const ownership = createAwarenessOwnership<Session>();
    ownership.commit(alice1, 1);
    expect(ownership.judge(bob, [removal(1, 3)], context({ 1: 3 })).admitted).toEqual([removal(1, 3)]);
    expect(ownership.judge(bob, [removal(1, 2)], context({ 1: 3 })).admitted).toEqual([removal(1, 2)]);
    expect(ownership.judge(bob, [removal(1, 4)], context({ 1: 3 }))).toEqual({
      admitted: [],
      claim: null,
      rejectedState: false,
    });
    expect(
      ownership.judge(bob, [removal(1, Number.MAX_SAFE_INTEGER), removal(5, 1)], context({ 1: 3, 5: 1 })),
    ).toEqual({ admitted: [removal(5, 1)], claim: null, rejectedState: false });
  });

  it("持ち主のいない（release した）clientID の null も、clock が見ている clock を超えれば落ちる", () => {
    const ownership = createAwarenessOwnership<Session>();
    ownership.commit(alice1, 1);
    ownership.release(alice1);
    expect(ownership.judge(alice2, [removal(1, 4)], context({ 1: 3 })).admitted).toEqual([]);
  });

  it("この接続が持ち主の clientID の null は、clock によらず通る", () => {
    const ownership = createAwarenessOwnership<Session>();
    ownership.commit(alice1, 1);
    expect(
      ownership.judge(alice1, [removal(1, Number.MAX_SAFE_INTEGER)], context({ 1: 3 })),
    ).toEqual({ admitted: [removal(1, Number.MAX_SAFE_INTEGER)], claim: null, rejectedState: false });
  });

  it("持ち主を移された古い接続は、その clientID の null を見ている clock より大きな clock で送れない", () => {
    const ownership = createAwarenessOwnership<Session>();
    ownership.commit(alice1, 1);
    ownership.commit(alice2, 1);
    expect(ownership.judge(alice1, [removal(1, 4)], context({ 1: 3 })).admitted).toEqual([]);
    expect(ownership.judge(alice2, [removal(1, 4)], context({ 1: 3 })).admitted).toEqual([removal(1, 4)]);
  });

  it("release を 2 回呼ぶと 2 回目は null、名乗っていない接続の release も null", () => {
    const ownership = createAwarenessOwnership<Session>();
    ownership.commit(alice1, 1);
    expect(ownership.release(alice1)).toBe(1);
    expect(ownership.release(alice1)).toBeNull();
    expect(ownership.release(bob)).toBeNull();
  });
});
