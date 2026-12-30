import { jest } from "@jest/globals";
import { issueCollabTicket, verifyCollabTicket } from "../src/ticket";
import { COLLAB_WS_AUTH_TIMEOUT_MS } from "../src/wsAuthTimeout";
import {
  createRoom,
  deferred,
  NOW,
  registerRoomHooks,
  sockets,
  TICKET_SECRET,
} from "./collabRoomFixture";

registerRoomHooks();

const claims = { sessionId: "map", userId: "editor", linkId: null };

it("プロトコル情報のない Upgrade はチケットを消費せず 401 で拒否する", async () => {
  const data = new Map<string, unknown>();
  const { request, storage } = createRoom({}, data);
  const response = await request("/collab/map", { headers: { Upgrade: "websocket" } });
  expect(response.status).toBe(401);
  expect(storage.transaction).not.toHaveBeenCalled();
  expect(data.size).toBe(0);
  expect(sockets).toHaveLength(0);
});

it.each([
  { reason: "invalid-ticket", elapsed: 1_000, secret: TICKET_SECRET },
  { reason: "ticket-secret-missing", elapsed: 0, secret: undefined },
  { reason: "ticket-secret-too-short", elapsed: 0, secret: "short-test-secret" },
])("Upgrade に使ったチケットを初回送信で拒否し、$reason だけを記録する", async ({
  reason, elapsed, secret,
}) => {
  const { open, env, admin } = createRoom();
  const ticket = await issueCollabTicket(claims, TICKET_SECRET, NOW, 1);
  const socket = await open(claims.userId, { ticket });
  expect(elapsed).toBeLessThan(COLLAB_WS_AUTH_TIMEOUT_MS);
  jest.advanceTimersByTime(elapsed);
  expect(socket.close).not.toHaveBeenCalled();
  // 初回送信時の防御処理を調べるため、テスト用の設定だけを変更する。
  env.TICKET_SECRET = secret;
  await socket.authenticate(claims.userId);

  expect(socket.close.mock.calls).toEqual([[4401, "unauthorized"]]);
  expect(jest.mocked(console.log).mock.calls).toEqual([[`ws-auth-failed reason=${reason}`]]);
  expect(socket.send).not.toHaveBeenCalled();
  await expect((await admin("connections")).json()).resolves.toEqual({ count: 0 });
});

it("チケット消費の確定後、応答前に破棄すると記録を残し、接続を作らず 410 を返す", async () => {
  const data = new Map<string, unknown>();
  const { storage, upgrade, admin } = createRoom({}, data);
  const exp = NOW / 1000 + 60;
  const ticket = await issueCollabTicket({ ...claims, exp }, TICKET_SECRET, NOW);
  const verified = await verifyCollabTicket(ticket, TICKET_SECRET, NOW);
  expect(verified).not.toBeNull();
  const used = `used:${verified!.jti}`;
  const transaction = storage.transaction.getMockImplementation()!;
  const committed = deferred<boolean>();
  const resume = deferred();
  storage.transaction.mockImplementationOnce(async callback => {
    const result = await transaction(callback);
    committed.resolve(result);
    await resume.promise;
    return result;
  });

  const pending = upgrade(ticket);
  let response: Response;
  try {
    await expect(Promise.race([committed.promise, pending])).resolves.toBe(true);
    expect(data.get(used)).toBe(exp);
    expect(sockets).toHaveLength(0);
    expect((await admin("destroy", "POST")).status).toBe(204);
  } finally {
    resume.resolve();
    response = await pending;
  }
  expect(response.status).toBe(410);
  expect(sockets).toHaveLength(0);
  expect(data).toEqual(new Map<string, unknown>([[used, exp], ["ended", new Uint8Array()]]));
});
