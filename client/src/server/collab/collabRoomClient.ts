export type CollabRoomExportResult =
  | { ok: true; value: Uint8Array }
  | { ok: false; reason: "export-failed" | "export-empty" };

export type CollabConnectionCountResult =
  | { ok: true; value: number }
  | { ok: false; reason: "connection-count-failed" };

/**
 * Durable Object のルームを操作する境界。本番は Worker の管理 API を呼び、テストはメモリの実装を渡す。
 * ticket / token 平文をログに出さないこと。
 */
export type CollabRoomClient = {
  seed(sessionId: string, yjsUpdate: Uint8Array): Promise<
    { ok: true } | { ok: false; reason: "seed-failed" }
  >;
  exportYjsUpdate(sessionId: string, update?: Uint8Array): Promise<CollabRoomExportResult>;
  /**
   * ルームの利用者数（接続中と再接続の猶予中の合計。同じ利用者の複数タブは 1 人分）。
   * Worker／ネットワーク失敗は ok:false（fail-closed。0 に倒さない）。
   */
  getConnectionCount(sessionId: string): Promise<CollabConnectionCountResult>;
  revokeLink(sessionId: string, linkId: string): Promise<
    { ok: true } | { ok: false; reason: "revoke-failed" }
  >;
  destroyIfUnchanged(sessionId: string, update: Uint8Array): Promise<
    { ok: true } | { ok: false; reason: "destroy-failed" | "room-changed" }
  >;
  /** destroyIfUnchanged で終えたルームの文書を消す。削除済みでも成功する */
  purge(sessionId: string): Promise<{ ok: true } | { ok: false; reason: "purge-failed" }>;
};

/** ルームごとの利用者数の上限（再接続の猶予中も 1 人と数える） */
export const COLLAB_MAX_CONNECTIONS = 8;

/** 1 人が同じルームで同時に開ける認証済み WebSocket の上限 */
export const COLLAB_MAX_SOCKETS_PER_USER = 4;

/**
 * 設定不足時のプレースホルダ。
 * 本番は `createHttpCollabRoomClient`、Jest は `createMemoryCollabRoomClient` に差し替える。
 */
export function createUnimplementedCollabRoomClient(): CollabRoomClient {
  return {
    async seed() {
      return { ok: false, reason: "seed-failed" };
    },
    async exportYjsUpdate() {
      return { ok: false, reason: "export-failed" };
    },
    async getConnectionCount() {
      return { ok: false, reason: "connection-count-failed" };
    },
    async revokeLink() {
      return { ok: false, reason: "revoke-failed" };
    },
    async destroyIfUnchanged() {
      return { ok: false, reason: "destroy-failed" };
    },
    async purge() {
      return { ok: false, reason: "purge-failed" };
    },
  };
}
