import { act, renderHook, waitFor } from "@testing-library/react";
import type { ShareCommentParticipantsValue } from "@/domain/share/shareNotification";
import type { ShareResult } from "@/domain/share/shareResult";
import { useShareMentionCandidates } from "@/hooks/useShareMentionCandidates";
import type { ShareNotificationsApiClient } from "@/services/share/shareNotificationsApiClient";

const SCOPE = { kind: "owner" as const, sharedMapId: "sm-1" };

function createApi(
  responses: Array<ShareResult<ShareCommentParticipantsValue>>,
): ShareNotificationsApiClient {
  let index = 0;
  return {
    list: jest.fn(),
    markRead: jest.fn(),
    listParticipants: jest.fn(async () => {
      const value = responses[Math.min(index, responses.length - 1)]!;
      index += 1;
      return value;
    }),
  } as unknown as ShareNotificationsApiClient;
}

describe("useShareMentionCandidates", () => {
  it("enabled のとき参加者の displayName を返す", async () => {
    const api = createApi([
      { ok: true, value: { participants: [{ displayName: "山田" }, { displayName: "佐藤" }] } },
    ]);
    const { result } = renderHook(() =>
      useShareMentionCandidates({
        scope: SCOPE,
        enabled: true,
        api,
      }),
    );
    await waitFor(() => expect(result.current.displayNames).toEqual(["山田", "佐藤"]));
    expect(api.listParticipants).toHaveBeenCalledTimes(1);
  });

  it("reload で参加者を取り直す（コメント書込み後の invalidate）", async () => {
    const api = createApi([
      { ok: true, value: { participants: [{ displayName: "山田" }] } },
      {
        ok: true,
        value: { participants: [{ displayName: "山田" }, { displayName: "新規" }] },
      },
    ]);
    const { result } = renderHook(() =>
      useShareMentionCandidates({
        scope: SCOPE,
        enabled: true,
        api,
      }),
    );
    await waitFor(() => expect(result.current.displayNames).toEqual(["山田"]));

    await act(async () => {
      result.current.reload();
    });
    await waitFor(() => expect(result.current.displayNames).toEqual(["山田", "新規"]));
    expect(api.listParticipants).toHaveBeenCalledTimes(2);
  });

  it("enabled が false なら空配列で取得しない", async () => {
    const api = createApi([
      { ok: true, value: { participants: [{ displayName: "山田" }] } },
    ]);
    const { result } = renderHook(() =>
      useShareMentionCandidates({
        scope: SCOPE,
        enabled: false,
        api,
      }),
    );
    expect(result.current.displayNames).toEqual([]);
    expect(api.listParticipants).not.toHaveBeenCalled();
  });

  describe("ok のときだけ names を差し替え（L-001 / L-002）", () => {
    it("取得失敗では直前の候補を残す", async () => {
      const api = createApi([
        { ok: true, value: { participants: [{ displayName: "山田" }] } },
        { ok: false, reason: "storage-error" },
      ]);
      const { result } = renderHook(() =>
        useShareMentionCandidates({
          scope: SCOPE,
          enabled: true,
          api,
        }),
      );
      await waitFor(() => expect(result.current.displayNames).toEqual(["山田"]));

      await act(async () => {
        result.current.reload();
      });
      await waitFor(() => expect(api.listParticipants).toHaveBeenCalledTimes(2));
      expect(result.current.displayNames).toEqual(["山田"]);
    });

    it("ok でも value が欠落・不正なら TypeError にならず直前の候補を残す", async () => {
      const api = createApi([
        { ok: true, value: { participants: [{ displayName: "山田" }] } },
        { ok: true } as ShareResult<ShareCommentParticipantsValue>,
      ]);
      const { result } = renderHook(() =>
        useShareMentionCandidates({
          scope: SCOPE,
          enabled: true,
          api,
        }),
      );
      await waitFor(() => expect(result.current.displayNames).toEqual(["山田"]));

      await act(async () => {
        result.current.reload();
      });
      await waitFor(() => expect(api.listParticipants).toHaveBeenCalledTimes(2));
      expect(result.current.displayNames).toEqual(["山田"]);
    });

    it("participants 要素の displayName が string でない行は落とす", async () => {
      const api = createApi([
        {
          ok: true,
          value: {
            participants: [
              { displayName: "山田" },
              { displayName: 1 as unknown as string },
              null as unknown as { displayName: string },
              { displayName: "佐藤" },
            ],
          },
        },
      ]);
      const { result } = renderHook(() =>
        useShareMentionCandidates({
          scope: SCOPE,
          enabled: true,
          api,
        }),
      );
      await waitFor(() => expect(result.current.displayNames).toEqual(["山田", "佐藤"]));
    });
  });
});
