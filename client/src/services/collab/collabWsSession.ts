import { isTerminalCollabCloseCode } from "@/domain/collab/collabRoomPolicy";
import type { CollabConnectionState } from "@/domain/collab/collabConnectionTypes";

/** WebSocket の close イベントのコードと理由 */
export type CollabWsCloseEvent = { code: number; reason: string };

export type CollabWsTransportHandlers = {
  onOpen: () => void;
  onMessage: (data: Uint8Array) => void;
  /** close イベントのコードと理由。取れない transport では省略する */
  onClose: (event?: CollabWsCloseEvent) => void;
  onError: (message: string) => void;
};

/** ブラウザ WebSocket を差し替え可能にする（Jest 用） */
export type CollabWsTransport = {
  connect(url: string, handlers: CollabWsTransportHandlers, ticket: string): void;
  send(data: Uint8Array): void;
  close(): void;
};

export type CollabWsSessionOptions = {
  wsUrl: string;
  ticket: string;
  transport: CollabWsTransport;
  /** close による再接続ではコードだけを渡す。 */
  onStateChange?: (state: CollabConnectionState, closeCode?: number) => void;
  /** 受信バイナリ（Yjs sync / awareness）。ticket 平文は渡さない */
  onMessage?: (data: Uint8Array) => void;
  /** 再接続しない close コード（`isTerminalCollabCloseCode`）で閉じられたとき。error にする前に呼ぶ。配線漏れを型で検出するため必須（L-060） */
  onTerminalClose: (event: CollabWsCloseEvent) => void;
};

export type CollabWsSession = {
  getState(): CollabConnectionState;
  /** 任意で新しい短命 ticket を渡して接続／再接続する */
  connect(nextTicket?: string): void;
  disconnect(): void;
  send(data: Uint8Array): void;
};

function ticketPrefix(): Uint8Array {
  return new TextEncoder().encode("ticket:");
}

function encodeTicketMessage(ticket: string): Uint8Array {
  const prefix = ticketPrefix();
  const ticketBytes = new TextEncoder().encode(ticket);
  const out = new Uint8Array(prefix.length + ticketBytes.length);
  out.set(prefix, 0);
  out.set(ticketBytes, prefix.length);
  return out;
}

/**
 * 共同編集 WS セッションの接続状態機械。
 * ticket 送信後、サーバー応答（受理）を受けてから active。
 * 受理前の切断は auth 失敗として error（reconnecting にしない）。
 */
export function createCollabWsSession(options: CollabWsSessionOptions): CollabWsSession {
  let state: CollabConnectionState = "closed";
  let generation = 0;
  /** 一度でも受理済みなら再接続中の一時失敗は reconnecting に戻す（初回 auth 失敗のみ error） */
  let everAccepted = false;
  let ticket = options.ticket;

  function setState(next: CollabConnectionState, closeCode?: number): void {
    state = next;
    options.onStateChange?.(next, closeCode);
  }

  return {
    getState() {
      return state;
    },

    connect(nextTicket?: string) {
      if (typeof nextTicket === "string" && nextTicket.length > 0) {
        ticket = nextTicket;
      }
      const current = ++generation;
      const connectionTicket = ticket;
      let ticketSent = false;
      let ticketAccepted = false;
      setState("connecting");
      options.transport.connect(options.wsUrl, {
        onOpen: () => {
          if (current !== generation) return;
          if (!ticketSent) {
            options.transport.send(encodeTicketMessage(connectionTicket));
            ticketSent = true;
          }
          // active は ticket 受理（最初のサーバーメッセージ）まで待つ
        },
        onMessage: (data) => {
          if (current !== generation) return;
          if (!ticketAccepted && state === "connecting") {
            ticketAccepted = true;
            everAccepted = true;
            setState("active");
          }
          options.onMessage?.(data);
        },
        onClose: (event) => {
          if (current !== generation) return;
          if (state === "error" || state === "closed") return;
          // サーバーが再接続しても解消しない理由で閉じた（文書の上限超過など）
          if (event && isTerminalCollabCloseCode(event.code)) {
            options.onTerminalClose(event);
            setState("error");
            return;
          }
          // 初回 ticket 未受理の切断のみ error。再接続試行の失敗は grace 内 reconnecting
          if (!ticketAccepted && !everAccepted) {
            setState("error");
            return;
          }
          setState("reconnecting", event?.code);
        },
        onError: () => {
          if (current !== generation) return;
          if (everAccepted) {
            setState("reconnecting");
            return;
          }
          setState("error");
        },
      }, connectionTicket);
    },

    disconnect() {
      generation++;
      options.transport.close();
      setState("closed");
    },

    send(data) {
      if (state !== "active") return;
      options.transport.send(data);
    },
  };
}
