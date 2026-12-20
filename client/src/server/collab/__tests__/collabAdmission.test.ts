/** @jest-environment node */
import { COLLAB_MAX_CONNECTIONS } from "../collabRoomClient";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { tokenHash } from "@/domain/share/tokenHash";
import { createCloudflareShareStore } from "@/server/share/shareStore";
import type { R2Client } from "@/services/share/r2Client";
import { createCloudflareCollabStore } from "../collabStore";
import { createCollabService } from "../collabService";
import { createMemoryCollabRoomClient } from "../testing/memoryCollabRoomClient";

const owner = { userId: "o", email: "o@example.com", displayName: null };
const guest = { ...owner, userId: "g" };
const token = "edit";
let db: DatabaseSync;
afterEach(() => db.close());

function setup() {
  db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE shared_maps(id PRIMARY KEY, owner_user_id, local_map_id, title, current_revision_id, created_at, updated_at);
    CREATE TABLE share_links(id PRIMARY KEY, shared_map_id, token_hash, permission, created_at, revoked_at, expires_at);
    CREATE TABLE collab_sessions(id PRIMARY KEY, owner_user_id, shared_map_id, local_map_id, status, created_at, ended_at, disconnect_pending, artifact_r2_key);
    CREATE TABLE collab_participants(session_id, user_id, joined_at, PRIMARY KEY(session_id,user_id));
    INSERT INTO shared_maps(id) VALUES ('m');
    INSERT INTO collab_sessions(id,owner_user_id,shared_map_id,status) VALUES ('s','o','m','active');
  `);
  db.prepare("INSERT INTO share_links(id,shared_map_id,token_hash,permission) VALUES ('l','m',?,'edit')")
    .run(tokenHash(token,"secret"));
  const exec = jest.fn(async (sql: string, params: unknown[] = []) => ({
    results: db.prepare(sql).all(...params as SQLInputValue[]), meta: {},
  }));
  const r2 = {} as R2Client;
  const room = createMemoryCollabRoomClient({ ticketSecret: "ticket" });
  const service = createCollabService({
    store: createCloudflareCollabStore({ exec }, r2),
    shareStore: createCloudflareShareStore({ exec }, r2),
    room, tokenSecret: "secret", ticketSecret: "ticket", wsOrigin: "wss://example.com",
  });
  return { service, exec, room };
}

it.each([undefined, token])("所有者の再発行は D1 1回（%s）", async (input) => {
  const { service, exec } = setup();
  expect((await service.reissueTicket(owner, "s", input)).ok).toBe(true);
  expect(exec).toHaveBeenCalledTimes(1);
});

it("新規参加と再参加はそれぞれ D1 3回以内", async () => {
  const { service, exec } = setup();
  for (const participantAdded of [true, false]) {
    exec.mockClear();
    await expect(service.joinSession(guest, { token })).resolves.toMatchObject({ ok: true, value: { participantAdded } });
    expect(exec.mock.calls.length).toBeLessThanOrEqual(3);
  }
});

it.each(["UPDATE share_links SET revoked_at='now'", "UPDATE collab_sessions SET status='ended'"])(
  "接続数確認中の変更後は参加登録しない（%s）", async sql => {
    const { service, room } = setup();
    jest.spyOn(room,"getConnectionCount").mockImplementationOnce(async () => {
      db.exec(sql);
      return { ok: true, value: 0 };
    });
    expect((await service.joinSession(guest,{ token })).ok).toBe(false);
    expect(db.prepare("SELECT * FROM collab_participants").all()).toEqual([]);
  },
);

it("非所有者の再発行には参加と有効な編集リンクの両方が必要", async () => {
  const { service } = setup();
  const denied = { ok: false, reason: "not-found" };
  await expect(service.reissueTicket(guest, "s", token)).resolves.toEqual(denied);
  await expect(service.joinSession(guest, { token })).resolves.toMatchObject({ ok: true });
  await expect(service.reissueTicket(guest, "s")).resolves.toEqual(denied);
  await expect(service.reissueTicket(guest, "s", token)).resolves.toMatchObject({ ok: true });
  db.exec("UPDATE share_links SET permission='view'");
  for (const user of [owner, guest]) {
    await expect(service.reissueTicket(user, "s", token)).resolves.toEqual(denied);
  }
});

it("接続数確認中に満員になれば登録を拒否する", async () => {
  const { service, room } = setup();
  jest.spyOn(room, "getConnectionCount").mockImplementationOnce(async () => {
    for (let i = 0; i < COLLAB_MAX_CONNECTIONS; i++) {
      db.prepare("INSERT INTO collab_participants VALUES ('s', ?, 'now')").run(String(i));
    }
    return { ok: true, value: 0 };
  });
  await expect(service.joinSession(guest, { token })).resolves.toEqual({ ok: false, reason: "connection-limit" });
  expect(db.prepare("SELECT * FROM collab_participants").all()).toHaveLength(COLLAB_MAX_CONNECTIONS);
});
