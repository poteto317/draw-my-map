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
  COLLAB_DOC_UPDATE_LIMIT,
  COLLAB_EMPTY_ROOM_TTL_MS,
  COLLAB_MAX_END_UPDATE_BYTES,
} from "@/domain/collab/collabRoomPolicy";
import { COLLAB_MAX_CONNECTIONS } from "@/server/collab/collabRoomClient";
import { readCollabWorkerConstant } from "@/testing/readCollabWorkerConstant";

describe("collabRoomPolicy sync with collab-worker", () => {
  it("EMPTY TTL / DOC・AWARENESS rate / grace / maxConnections が worker constants と一致する", () => {
    expect(COLLAB_EMPTY_ROOM_TTL_MS).toBe(readCollabWorkerConstant("COLLAB_EMPTY_ROOM_TTL_MS"));
    expect(COLLAB_DOC_UPDATE_LIMIT).toEqual(readCollabWorkerConstant("COLLAB_DOC_UPDATE_LIMIT"));
    expect(COLLAB_AWARENESS_UPDATE_LIMIT).toEqual(
      readCollabWorkerConstant("COLLAB_AWARENESS_UPDATE_LIMIT"),
    );
    expect(COLLAB_RECONNECT_GRACE_MS).toBe(readCollabWorkerConstant("COLLAB_RECONNECT_GRACE_MS"));
    expect(COLLAB_MAX_CONNECTIONS).toBe(readCollabWorkerConstant("COLLAB_MAX_CONNECTIONS"));
  });

  it("終了 update のバイト上限が Worker と一致する", () => {
    expect(COLLAB_MAX_END_UPDATE_BYTES).toBe(readCollabWorkerConstant("COLLAB_MAX_MESSAGE_BYTES"));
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
