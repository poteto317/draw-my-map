import { jest } from "@jest/globals";
import type { CollabEnv } from "../src/CollabRoom";
import { COLLAB_EMPTY_ROOM_TTL_MS } from "../src/constants";
import * as protocol from "../src/yjsProtocol";

const TICKET_SECRET = "t".repeat(32);
const SERVICE_SECRET = "s".repeat(32);

// Yjs encodes an empty document as a nonempty update. Simulate an encoder
// returning zero bytes to exercise the room's defensive handling.
jest.unstable_mockModule("../src/yjsProtocol", () => ({
  ...protocol,
  encodeStateAsUpdate: () => new Uint8Array(0),
}));

const { CollabRoom } = await import("../src/CollabRoom");

afterAll(() => {
  jest.unstable_unmockModule("../src/yjsProtocol");
});

afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

function createRoom(overrides: Partial<CollabEnv> = {}) {
  jest.useFakeTimers({ now: 0 });
  const storage = {
    get: async () => undefined,
    setAlarm: jest.fn<(deadline: number) => Promise<void>>().mockResolvedValue(),
    put: jest.fn<() => Promise<void>>().mockResolvedValue(),
  };
  const env: CollabEnv = {
    COLLAB_ROOM: {} as DurableObjectNamespace,
    TICKET_SECRET,
    SERVICE_SECRET,
    ARTIFACT_EVACUATE_URL: "https://api.example.test/evacuate",
    ...overrides,
  };
  const room = new CollabRoom({ storage } as unknown as DurableObjectState, env);
  return { room, storage };
}

it("エンコーダーが 0 バイトを返した場合、export は本文なしの 404 を返す", async () => {
  const { room } = createRoom();
  const response = await room.fetch(new Request("https://worker.example.test/rooms/map/export", {
    headers: { Authorization: `Bearer ${SERVICE_SECRET}` },
  }));

  expect(response.status).toBe(404);
  expect(response.body).toBeNull();
});

it("空室 TTL 到達時、0 バイトの成果物を退避せずルームを破棄する", async () => {
  const { room, storage } = createRoom();
  const fetchMock = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));

  await room.alarm();
  expect(storage.setAlarm).toHaveBeenLastCalledWith(COLLAB_EMPTY_ROOM_TTL_MS);
  jest.setSystemTime(COLLAB_EMPTY_ROOM_TTL_MS);
  await room.alarm();

  expect(fetchMock).not.toHaveBeenCalled();
  expect(storage.put).toHaveBeenCalledTimes(1);
  expect(storage.put).toHaveBeenCalledWith("ended", new Uint8Array());
  await expect(room.fetch(new Request("https://worker.example.test/collab/map", {
    headers: { Upgrade: "websocket" },
  }))).resolves.toMatchObject({ status: 410 });
});

it("0 バイトの成果物では、SERVICE_SECRET が未設定でも秘密の欠落を記録しない", async () => {
  const log = jest.spyOn(console, "log").mockImplementation(() => {});
  const { room, storage } = createRoom({ SERVICE_SECRET: undefined });

  await room.alarm();
  jest.setSystemTime(COLLAB_EMPTY_ROOM_TTL_MS);
  await room.alarm();

  expect(storage.put).toHaveBeenCalledWith("ended", new Uint8Array());
  expect(log).not.toHaveBeenCalledWith("service-secret-missing");
});
