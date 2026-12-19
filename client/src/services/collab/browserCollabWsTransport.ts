import type { CollabWsTransport } from "@/services/collab/collabWsSession";

/** ブラウザ標準 WebSocket を CollabWsTransport に適合 */
export function createBrowserCollabWsTransport(): CollabWsTransport {
  let socket: WebSocket | null = null;

  return {
    connect(url, handlers, ticket) {
      socket?.close();
      socket = null;
      try {
        socket = new WebSocket(url, ["dmm-v1", `ticket.${ticket}`]);
      } catch {
        // ブラウザの例外には候補の文字列が含まれることがある。
        handlers.onError("ws-error");
        return;
      }
      socket.binaryType = "arraybuffer";
      socket.addEventListener("open", () => handlers.onOpen());
      socket.addEventListener("message", (event) => {
        if (typeof event.data === "string") {
          handlers.onMessage(new TextEncoder().encode(event.data));
          return;
        }
        if (event.data instanceof ArrayBuffer) {
          handlers.onMessage(new Uint8Array(event.data));
          return;
        }
        if (event.data instanceof Blob) {
          void event.data.arrayBuffer().then((buf) => {
            handlers.onMessage(new Uint8Array(buf));
          });
        }
      });
      socket.addEventListener("close", (event) =>
        handlers.onClose({ code: event.code, reason: event.reason }),
      );
      socket.addEventListener("error", () => handlers.onError("ws-error"));
    },
    send(data) {
      socket?.send(data as Uint8Array<ArrayBuffer>);
    },
    close() {
      socket?.close();
      socket = null;
    },
  };
}
