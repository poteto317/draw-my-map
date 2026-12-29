/**
 * collab-worker/src/constants.ts の実値と domain / server 正本の一致。
 * コピー照合はしない。worker 側を変えたら対応する正本も同じ値に更新する。
 */
import { COLLAB_RECONNECT_GRACE_MS } from "@/domain/collab/collabConnectionTypes";
import {
  COLLAB_AWARENESS_UPDATE_LIMIT,
  COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE,
  COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE,
  COLLAB_CLOSE_TOO_LARGE,
  COLLAB_CLOSE_TOO_MANY_CONNECTIONS,
  COLLAB_DOC_UPDATE_LIMIT,
  COLLAB_EMPTY_ROOM_TTL_MS,
  COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS,
  COLLAB_MAX_DOC_BYTES,
  COLLAB_MAX_END_UPDATE_BYTES,
} from "@/domain/collab/collabRoomPolicy";
import {
  COLLAB_MAX_CONNECTIONS,
  COLLAB_MAX_SOCKETS_PER_USER,
} from "@/server/collab/collabRoomClient";
import { readCollabWorkerConstant } from "@/testing/readCollabWorkerConstant";

describe("collabRoomPolicy sync with collab-worker", () => {
  it("EMPTY TTL / DOC・AWARENESS rate / grace / 利用者数とソケット数の上限が worker constants と一致する", () => {
    expect(COLLAB_EMPTY_ROOM_TTL_MS).toBe(readCollabWorkerConstant("COLLAB_EMPTY_ROOM_TTL_MS"));
    expect(COLLAB_DOC_UPDATE_LIMIT).toEqual(readCollabWorkerConstant("COLLAB_DOC_UPDATE_LIMIT"));
    expect(COLLAB_AWARENESS_UPDATE_LIMIT).toEqual(
      readCollabWorkerConstant("COLLAB_AWARENESS_UPDATE_LIMIT"),
    );
    expect(COLLAB_RECONNECT_GRACE_MS).toBe(readCollabWorkerConstant("COLLAB_RECONNECT_GRACE_MS"));
    expect(COLLAB_MAX_CONNECTIONS).toBe(readCollabWorkerConstant("COLLAB_MAX_CONNECTIONS"));
    expect(COLLAB_MAX_SOCKETS_PER_USER).toBe(readCollabWorkerConstant("COLLAB_MAX_SOCKETS_PER_USER"));
  });

  it("awareness の送信間隔は、2 タブ分の通常送信と終了時の送信を接続あたりの上限内に収める", () => {
    // 各タブの通常送信（窓の先頭でも送れるので切り上げ）と、各タブ 2 通分の余裕を足して上限以下
    const perTab = Math.ceil(
      COLLAB_AWARENESS_UPDATE_LIMIT.windowMs / COLLAB_LOCAL_AWARENESS_PUBLISH_INTERVAL_MS,
    );
    expect(perTab * 2 + 2 * 2).toBeLessThanOrEqual(COLLAB_AWARENESS_UPDATE_LIMIT.limit);
  });

  it("文書・終了 update のバイト上限が Worker と一致する", () => {
    expect(COLLAB_MAX_DOC_BYTES).toBe(readCollabWorkerConstant("COLLAB_MAX_DOC_BYTES"));
    expect(COLLAB_MAX_END_UPDATE_BYTES).toBe(readCollabWorkerConstant("COLLAB_MAX_MESSAGE_BYTES"));
  });

  it("接続上限で拒否するときの close コードが Worker と一致する", () => {
    expect(COLLAB_CLOSE_TOO_MANY_CONNECTIONS).toBe(
      readCollabWorkerConstant("COLLAB_CLOSE_TOO_MANY_CONNECTIONS"),
    );
  });

  it("文書が大きすぎるときの close コードと理由が worker constants と一致する", () => {
    expect(COLLAB_CLOSE_TOO_LARGE).toBe(readCollabWorkerConstant("COLLAB_CLOSE_TOO_LARGE"));
    expect(COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE).toBe(
      readCollabWorkerConstant("COLLAB_CLOSE_REASON_DOCUMENT_TOO_LARGE"),
    );
    expect(COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE).toBe(
      readCollabWorkerConstant("COLLAB_CLOSE_REASON_MESSAGE_TOO_LARGE"),
    );
  });
});
