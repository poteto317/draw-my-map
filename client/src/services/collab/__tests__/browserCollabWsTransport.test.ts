/** @jest-environment node */
import { createCollabWsSession } from "../collabWsSession";
import { createBrowserCollabWsTransport } from "@/services/collab/browserCollabWsTransport";

class TestSocket extends EventTarget {
  static readonly instances: TestSocket[] = [];
  binaryType?: BinaryType;
  readonly send = jest.fn();
  readonly close = jest.fn();

  constructor(readonly url: string, readonly protocols: string[]) {
    super();
    TestSocket.instances.push(this);
  }
}

function handlers() {
  return { onOpen: jest.fn(), onMessage: jest.fn(), onClose: jest.fn(), onError: jest.fn() };
}

const originalSocket = Object.getOwnPropertyDescriptor(globalThis, "WebSocket");

beforeEach(() => {
  TestSocket.instances.length = 0;
  Object.defineProperty(globalThis, "WebSocket", { configurable: true, value: TestSocket });
});

afterEach(() => {
  jest.restoreAllMocks();
  if (originalSocket) Object.defineProperty(globalThis, "WebSocket", originalSocket);
  else Reflect.deleteProperty(globalThis, "WebSocket");
});

it("forwards connection events and normalizes text, buffer, and blob frames to bytes", async () => {
  const transport = createBrowserCollabWsTransport();
  const events = handlers();
  transport.connect("wss://collab.example.test/session", events, "token");

  const [socket] = TestSocket.instances;
  expect(socket.url).toBe("wss://collab.example.test/session");
  expect(socket.binaryType).toBe("arraybuffer");

  socket.dispatchEvent(new Event("open"));
  socket.dispatchEvent(new MessageEvent("message", { data: "地図" }));
  socket.dispatchEvent(new MessageEvent("message", { data: Uint8Array.of(1, 2).buffer }));
  const blob = new Blob([Uint8Array.of(3, 4)]);
  const blobBytes = blob.arrayBuffer();
  jest.spyOn(blob, "arrayBuffer").mockReturnValue(blobBytes);
  socket.dispatchEvent(new MessageEvent("message", { data: blob }));
  socket.dispatchEvent(new MessageEvent("message", { data: 42 }));
  socket.dispatchEvent(new Event("error"));
  socket.dispatchEvent(new Event("close"));

  await blobBytes;
  expect(events.onOpen).toHaveBeenCalledTimes(1);
  expect(events.onMessage.mock.calls).toEqual([
    [new TextEncoder().encode("地図")],
    [Uint8Array.of(1, 2)],
    [Uint8Array.of(3, 4)],
  ]);
  expect(events.onError).toHaveBeenCalledWith("ws-error");
  expect(events.onClose).toHaveBeenCalledTimes(1);
});

it("closes the previous connection and sends only on the active socket", () => {
  const transport = createBrowserCollabWsTransport();
  const payload = Uint8Array.of(1);
  transport.send(payload);
  transport.close();

  transport.connect("wss://collab.example.test/first", handlers(), "token");
  transport.send(payload);
  transport.connect("wss://collab.example.test/second", handlers(), "token");
  const [first, second] = TestSocket.instances;

  expect(first.close).toHaveBeenCalledTimes(1);
  expect(first.send).toHaveBeenCalledTimes(1);
  const update = Uint8Array.of(2);
  transport.send(update);
  expect(second.send).toHaveBeenCalledWith(update);

  transport.close();
  transport.close();
  transport.send(payload);
  expect(second.close).toHaveBeenCalledTimes(1);
  expect(second.send).toHaveBeenCalledTimes(1);
});

it("close イベントのコードと理由を onClose に渡す", () => {
  const transport = createBrowserCollabWsTransport();
  const events = handlers();
  transport.connect("wss://collab.example.test/session", events, "token");
  const [socket] = TestSocket.instances;
  socket.dispatchEvent(Object.assign(new Event("close"), { code: 4413, reason: "document-too-large" }));
  expect(events.onClose).toHaveBeenCalledWith({ code: 4413, reason: "document-too-large" });
});

it("初回と再接続で URL を維持し、候補と先頭フレームに同じ券を使う", () => {
  const wsUrl = "wss://collab.example.test/session";
  const session = createCollabWsSession({
    wsUrl, ticket: "first", transport: createBrowserCollabWsTransport(), onTerminalClose: jest.fn(),
  });
  session.connect();
  const [first] = TestSocket.instances;
  first.dispatchEvent(new Event("open"));
  session.connect("second");
  const second = TestSocket.instances[1];
  first.dispatchEvent(new Event("open"));
  first.dispatchEvent(new MessageEvent("message", { data: "late" }));
  first.dispatchEvent(new Event("close"));
  expect(session.getState()).toBe("connecting");
  expect(second.send).not.toHaveBeenCalled();
  second.dispatchEvent(new Event("open"));
  for (const [socket, ticket] of [[first, "first"], [second, "second"]] as const) {
    expect(socket.url).toBe(wsUrl);
    expect(socket.protocols).toEqual(["dmm-v1", "ticket." + ticket]);
    expect(socket.send).toHaveBeenCalledWith(new TextEncoder().encode("ticket:" + ticket));
  }
});

it("コンストラクタ例外のチケットを公開しない", () => {
  Object.defineProperty(globalThis, "WebSocket", { value: class {
    constructor() { throw new Error("ticket.secret"); }
  } });
  const events = handlers();
  createBrowserCollabWsTransport().connect("wss://collab.example.test", events, "secret");
  expect(events.onError).toHaveBeenCalledWith("ws-error");
});
