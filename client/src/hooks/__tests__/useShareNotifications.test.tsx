import { act, renderHook, waitFor } from "@testing-library/react";
import type { ShareCommentsScope } from "@/domain/share/shareComment";
import type {
  ShareNotificationView,
  ShareNotificationsListValue,
  ShareNotificationsReadValue,
} from "@/domain/share/shareNotification";
import {
  DEFAULT_SHARE_NOTIFICATION_PREFS,
  type ShareNotificationPrefs,
} from "@/domain/share/shareNotificationPrefs";
import { SHARE_NOTIFICATION_MESSAGES } from "@/domain/share/shareNotificationMessages";
import {
  createEmptyShareNotice,
  publishShareError,
} from "@/domain/share/shareNotice";
import type { ShareResult } from "@/domain/share/shareResult";
import {
  useShareNotifications,
  type UseShareNotificationsOptions,
} from "@/hooks/useShareNotifications";
import type { ShareNotificationsApiClient } from "@/services/share/shareNotificationsApiClient";

const OWNER_SCOPE: ShareCommentsScope = { kind: "owner", sharedMapId: "shared-1" };

function notification(overrides: Partial<ShareNotificationView> = {}): ShareNotificationView {
  return {
    id: "n1",
    kind: "reply",
    actorName: "山田",
    summary: "山田さんが返信しました",
    threadId: "th-1",
    commentId: "c-1",
    createdAt: "2026-11-30T00:00:00.000Z",
    readAt: null,
    ...overrides,
  };
}

function listValue(
  overrides: Partial<ShareNotificationsListValue> = {},
): ShareNotificationsListValue {
  return {
    notifications: [notification()],
    unreadCount: 1,
    ...overrides,
  };
}

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void };

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function createApi(
  overrides: Partial<ShareNotificationsApiClient> = {},
): jest.Mocked<ShareNotificationsApiClient> {
  return {
    list: jest.fn(
      async () =>
        ({ ok: true, value: listValue() }) as ShareResult<ShareNotificationsListValue>,
    ),
    markRead: jest.fn(
      async () =>
        ({
          ok: true,
          value: { readIds: ["n1"], unreadCount: 0 },
        }) as ShareResult<ShareNotificationsReadValue>,
    ),
    listParticipants: jest.fn(
      async () => ({ ok: true, value: { participants: [] } }),
    ),
    getNotificationPrefs: jest.fn(
      async () =>
        ({
          ok: true,
          value: DEFAULT_SHARE_NOTIFICATION_PREFS,
        }) as ShareResult<ShareNotificationPrefs>,
    ),
    patchNotificationPrefs: jest.fn(
      async (_scope, patch) =>
        ({
          ok: true,
          value: { ...DEFAULT_SHARE_NOTIFICATION_PREFS, ...patch },
        }) as ShareResult<ShareNotificationPrefs>,
    ),
    ...overrides,
  } as jest.Mocked<ShareNotificationsApiClient>;
}

function renderNotifications(
  initial: Partial<UseShareNotificationsOptions> & { api: ShareNotificationsApiClient },
) {
  const initialProps: UseShareNotificationsOptions = {
    generationKey: "map-1|shared-1|user-1",
    scope: OWNER_SCOPE,
    enabled: true,
    ...initial,
  };
  const hook = renderHook(
    (props: UseShareNotificationsOptions) => useShareNotifications(props),
    { initialProps },
  );
  let props = initialProps;
  const update = (patch: Partial<UseShareNotificationsOptions>) => {
    props = { ...props, ...patch };
    hook.rerender(props);
  };
  return { ...hook, update };
}

describe("useShareNotifications", () => {
  describe("idle / enabled", () => {
    it("scope が null または enabled が false では取得せず idle", async () => {
      const api = createApi();
      const { result, update } = renderNotifications({ api, scope: null });
      await act(async () => {
        await Promise.resolve();
      });
      expect(api.list).not.toHaveBeenCalled();
      expect(result.current.listState).toBe("idle");
      expect(result.current.notifications).toEqual([]);
      expect(result.current.unreadCount).toBe(0);

      update({ scope: OWNER_SCOPE, enabled: false });
      await act(async () => {
        await Promise.resolve();
      });
      expect(api.list).not.toHaveBeenCalled();
      expect(result.current.listState).toBe("idle");
    });

    it("api 省略でも idle の間は既定クライアントを作らない", async () => {
      const originalFetch = globalThis.fetch;
      delete (globalThis as { fetch?: typeof fetch }).fetch;
      try {
        const { result } = renderHook(() =>
          useShareNotifications({
            generationKey: "g",
            scope: null,
            enabled: false,
          }),
        );
        await act(async () => {
          await Promise.resolve();
        });
        expect(result.current.listState).toBe("idle");
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  });

  describe("取得の契機（決めたこと 9）", () => {
    it("enabled と scope が揃うと 1 回取得する", async () => {
      const api = createApi();
      const { result } = renderNotifications({ api });
      await waitFor(() => expect(result.current.listState).toBe("ready"));
      expect(api.list).toHaveBeenCalledTimes(1);
      expect(api.list).toHaveBeenCalledWith(OWNER_SCOPE);
      expect(result.current.notifications.map((n) => n.id)).toEqual(["n1"]);
      expect(result.current.unreadCount).toBe(1);
    });

    it("enabled が false → true で取り直す（パネル／ダイアログを開いたとき）", async () => {
      const api = createApi();
      const { result, update } = renderNotifications({ api, enabled: false });
      await act(async () => {
        await Promise.resolve();
      });
      expect(api.list).not.toHaveBeenCalled();

      update({ enabled: true });
      await waitFor(() => expect(result.current.listState).toBe("ready"));
      expect(api.list).toHaveBeenCalledTimes(1);
    });

    it("reload で取り直す", async () => {
      const api = createApi();
      const { result } = renderNotifications({ api });
      await waitFor(() => expect(result.current.listState).toBe("ready"));
      await act(async () => {
        await result.current.reload();
      });
      expect(api.list).toHaveBeenCalledTimes(2);
    });
  });

  describe("ok 時だけ state 差し替え（L-001）", () => {
    it("取得失敗では直前の一覧・未読を残し ShareNoticeState error を出す", async () => {
      const api = createApi();
      const { result } = renderNotifications({ api });
      await waitFor(() => expect(result.current.listState).toBe("ready"));
      const previous = result.current.notifications;
      const previousUnread = result.current.unreadCount;

      api.list.mockResolvedValueOnce({ ok: false, reason: "storage-error" });
      await act(async () => {
        await result.current.reload();
      });
      expect(result.current.notifications).toBe(previous);
      expect(result.current.unreadCount).toBe(previousUnread);
      expect(result.current.listState).toBe("ready");
      expect(result.current.notice).toEqual({
        kind: "error",
        message: SHARE_NOTIFICATION_MESSAGES.loadFailed,
      });
    });

    it("初回取得失敗は error で一覧は空のまま", async () => {
      const api = createApi({
        list: jest.fn(
          async () =>
            ({ ok: false, reason: "unauthenticated" }) as ShareResult<ShareNotificationsListValue>,
        ),
      });
      const { result } = renderNotifications({ api });
      await waitFor(() => expect(result.current.listState).toBe("error"));
      expect(result.current.notifications).toEqual([]);
      expect(result.current.unreadCount).toBe(0);
      expect(result.current.notice?.kind).toBe("error");
      expect(result.current.notice?.message).toBe(
        SHARE_NOTIFICATION_MESSAGES.failureUnauthenticated,
      );
    });

    it("成功でも形が不正な応答は state を変えず error notice", async () => {
      const api = createApi();
      const { result } = renderNotifications({ api });
      await waitFor(() => expect(result.current.listState).toBe("ready"));
      const previous = result.current.notifications;

      api.list.mockResolvedValueOnce({ ok: true } as ShareResult<ShareNotificationsListValue>);
      await act(async () => {
        await result.current.reload();
      });
      expect(result.current.notifications).toBe(previous);
      expect(result.current.notice?.kind).toBe("error");
    });

    it("要素の View 形が欠けた一覧は invalid-response 扱いで差し替えない", async () => {
      const api = createApi();
      const { result } = renderNotifications({ api });
      await waitFor(() => expect(result.current.listState).toBe("ready"));
      const previous = result.current.notifications;

      api.list.mockResolvedValueOnce({
        ok: true,
        value: {
          notifications: [{ id: "broken", kind: "reply" }],
          unreadCount: 1,
        },
      } as unknown as ShareResult<ShareNotificationsListValue>);
      await act(async () => {
        await result.current.reload();
      });
      expect(result.current.notifications).toBe(previous);
      expect(result.current.notice?.kind).toBe("error");
      expect(result.current.notice?.message).toBe(
        SHARE_NOTIFICATION_MESSAGES.loadFailed,
      );
    });

    it("既読失敗では一覧・未読を変えず error notice", async () => {
      const api = createApi({
        markRead: jest.fn(
          async () =>
            ({ ok: false, reason: "storage-error" }) as ShareResult<ShareNotificationsReadValue>,
        ),
      });
      const { result } = renderNotifications({ api });
      await waitFor(() => expect(result.current.listState).toBe("ready"));

      let markResult!: ShareResult<ShareNotificationsReadValue>;
      await act(async () => {
        markResult = await result.current.markRead(["n1"]);
      });
      expect(markResult).toEqual({ ok: false, reason: "storage-error" });
      expect(result.current.notifications[0]?.readAt).toBeNull();
      expect(result.current.unreadCount).toBe(1);
      expect(result.current.notice).toEqual({
        kind: "error",
        message: SHARE_NOTIFICATION_MESSAGES.markReadFailed,
      });
    });

    it("既読成功時だけ readAt と unreadCount を差し替える", async () => {
      const api = createApi({
        markRead: jest.fn(
          async () =>
            ({
              ok: true,
              value: { readIds: ["n1"], unreadCount: 0 },
            }) as ShareResult<ShareNotificationsReadValue>,
        ),
      });
      const { result } = renderNotifications({ api });
      await waitFor(() => expect(result.current.listState).toBe("ready"));

      await act(async () => {
        await result.current.markRead(["n1"]);
      });
      expect(result.current.notifications[0]?.readAt).not.toBeNull();
      expect(result.current.unreadCount).toBe(0);
      expect(result.current.notice).toBeNull();
    });

    it("markAllRead は ids 無しで markRead し成功時だけ差し替える", async () => {
      const api = createApi({
        list: jest.fn(
          async () =>
            ({
              ok: true,
              value: listValue({
                notifications: [
                  notification({ id: "n1" }),
                  notification({ id: "n2", summary: "他" }),
                ],
                unreadCount: 2,
              }),
            }) as ShareResult<ShareNotificationsListValue>,
        ),
        markRead: jest.fn(
          async () =>
            ({
              ok: true,
              value: { readIds: ["n1", "n2"], unreadCount: 0 },
            }) as ShareResult<ShareNotificationsReadValue>,
        ),
      });
      const { result } = renderNotifications({ api });
      await waitFor(() => expect(result.current.listState).toBe("ready"));

      await act(async () => {
        await result.current.markAllRead();
      });
      expect(api.markRead).toHaveBeenCalledWith(OWNER_SCOPE, {});
      expect(result.current.notifications.every((n) => n.readAt !== null)).toBe(true);
      expect(result.current.unreadCount).toBe(0);
    });
  });

  describe("世代と要求番号（L-037 / L-040）", () => {
    it("再読み込み中に既読が成功し、後から届いた古い一覧は捨てる", async () => {
      const api = createApi();
      const { result } = renderNotifications({ api });
      await waitFor(() => expect(result.current.listState).toBe("ready"));

      const stale = deferred<ShareResult<ShareNotificationsListValue>>();
      api.list.mockImplementationOnce(() => stale.promise);
      let reloadPromise!: Promise<void>;
      act(() => {
        reloadPromise = result.current.reload();
      });
      await act(async () => {
        await result.current.markRead(["n1"]);
      });
      expect(result.current.notifications[0]?.readAt).not.toBeNull();
      expect(result.current.unreadCount).toBe(0);

      await act(async () => {
        stale.resolve({
          ok: true,
          value: listValue({
            notifications: [notification({ id: "n1", readAt: null })],
            unreadCount: 9,
          }),
        });
        await reloadPromise;
      });
      expect(result.current.notifications[0]?.readAt).not.toBeNull();
      expect(result.current.unreadCount).toBe(0);
    });

    it("同じ世代の並行 markRead は 2 回目を busy で拒否する", async () => {
      const pending = deferred<ShareResult<ShareNotificationsReadValue>>();
      const api = createApi({
        markRead: jest.fn(() => pending.promise),
      });
      const { result } = renderNotifications({ api });
      await waitFor(() => expect(result.current.listState).toBe("ready"));

      let firstPromise!: Promise<ShareResult<ShareNotificationsReadValue>>;
      act(() => {
        firstPromise = result.current.markRead(["n1"]);
      });
      let secondResult!: ShareResult<ShareNotificationsReadValue>;
      await act(async () => {
        secondResult = await result.current.markRead(["n1"]);
      });
      expect(secondResult).toEqual({ ok: false, reason: "busy" });
      expect(api.markRead).toHaveBeenCalledTimes(1);

      await act(async () => {
        pending.resolve({
          ok: true,
          value: { readIds: ["n1"], unreadCount: 0 },
        });
        await firstPromise;
      });
      expect(result.current.notifications[0]?.readAt).not.toBeNull();
      expect(result.current.unreadCount).toBe(0);
    });

    it("並行した 2 回の取得で古い方が後から届いても新しい方が残る", async () => {
      const api = createApi();
      const { result } = renderNotifications({ api });
      await waitFor(() => expect(result.current.listState).toBe("ready"));

      const first = deferred<ShareResult<ShareNotificationsListValue>>();
      const second = deferred<ShareResult<ShareNotificationsListValue>>();
      api.list.mockImplementationOnce(() => first.promise).mockImplementationOnce(() => second.promise);
      let firstPromise!: Promise<void>;
      let secondPromise!: Promise<void>;
      act(() => {
        firstPromise = result.current.reload();
      });
      act(() => {
        secondPromise = result.current.reload();
      });
      await act(async () => {
        second.resolve({
          ok: true,
          value: listValue({
            notifications: [notification({ id: "n-new" })],
            unreadCount: 3,
          }),
        });
        await secondPromise;
      });
      await act(async () => {
        first.resolve({
          ok: true,
          value: listValue({
            notifications: [notification({ id: "n-old" })],
            unreadCount: 9,
          }),
        });
        await firstPromise;
      });
      expect(result.current.notifications.map((n) => n.id)).toEqual(["n-new"]);
      expect(result.current.unreadCount).toBe(3);
    });

    it("generationKey 切替中に届いた前の応答は捨てる", async () => {
      const pending = deferred<ShareResult<ShareNotificationsListValue>>();
      const api = createApi({ list: jest.fn(() => pending.promise) });
      const { result, update } = renderNotifications({ api });
      await waitFor(() => expect(api.list).toHaveBeenCalledTimes(1));

      const next = deferred<ShareResult<ShareNotificationsListValue>>();
      api.list.mockImplementationOnce(() => next.promise);
      update({ generationKey: "map-2|shared-2|user-1", scope: { kind: "owner", sharedMapId: "shared-2" } });
      expect(result.current.notifications).toEqual([]);
      await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));

      await act(async () => {
        pending.resolve({
          ok: true,
          value: listValue({ notifications: [notification({ id: "n-old" })] }),
        });
      });
      expect(result.current.notifications).toEqual([]);

      await act(async () => {
        next.resolve({
          ok: true,
          value: listValue({ notifications: [notification({ id: "n-new" })] }),
        });
      });
      expect(result.current.notifications.map((n) => n.id)).toEqual(["n-new"]);
    });
  });

  describe("ShareNoticeState（L-166）", () => {
    it("API 呼び出し直前に操作 notice をクリアする", async () => {
      const api = createApi();
      const { result } = renderNotifications({ api });
      await waitFor(() => expect(result.current.listState).toBe("ready"));

      api.list.mockResolvedValueOnce({ ok: false, reason: "storage-error" });
      await act(async () => {
        await result.current.reload();
      });
      expect(result.current.notice?.kind).toBe("error");
      const sequence = result.current.noticeSequence;

      api.list.mockResolvedValueOnce({ ok: true, value: listValue({ unreadCount: 0 }) });
      await act(async () => {
        await result.current.reload();
      });
      expect(result.current.notice).toBeNull();
      expect(result.current.noticeSequence).toBeGreaterThan(sequence);
    });

    it("scope が無い既読は API を呼ばず前の notice を消さない", async () => {
      const api = createApi();
      const { result, update } = renderNotifications({ api });
      await waitFor(() => expect(result.current.listState).toBe("ready"));

      api.list.mockResolvedValueOnce({ ok: false, reason: "storage-error" });
      await act(async () => {
        await result.current.reload();
      });
      const previousNotice = result.current.notice;
      const previousSequence = result.current.noticeSequence;

      update({ scope: null, enabled: false });
      let markResult!: ShareResult<ShareNotificationsReadValue>;
      await act(async () => {
        markResult = await result.current.markRead(["n1"]);
      });
      expect(markResult.ok).toBe(false);
      expect(api.markRead).not.toHaveBeenCalled();
      expect(result.current.notice).toBe(previousNotice);
      expect(result.current.noticeSequence).toBe(previousSequence);
    });
  });

  describe("notification prefs", () => {
    it("enabled と scope が揃うと prefs を取得する", async () => {
      const prefs: ShareNotificationPrefs = {
        ...DEFAULT_SHARE_NOTIFICATION_PREFS,
        mutedAll: true,
      };
      const api = createApi({
        getNotificationPrefs: jest.fn(
          async () => ({ ok: true, value: prefs }) as ShareResult<ShareNotificationPrefs>,
        ),
      });
      const { result } = renderNotifications({ api });
      await waitFor(() => expect(result.current.prefs).toEqual(prefs));
      expect(api.getNotificationPrefs).toHaveBeenCalledWith(OWNER_SCOPE);
      expect(result.current.prefsLoading).toBe(false);
    });

    it("prefs 取得中は prefsLoading で prefs は null", async () => {
      const pending = deferred<ShareResult<ShareNotificationPrefs>>();
      const api = createApi({
        getNotificationPrefs: jest.fn(() => pending.promise),
      });
      const { result } = renderNotifications({ api });
      await waitFor(() => expect(result.current.prefsLoading).toBe(true));
      expect(result.current.prefs).toBeNull();

      await act(async () => {
        pending.resolve({ ok: true, value: DEFAULT_SHARE_NOTIFICATION_PREFS });
      });
      await waitFor(() => expect(result.current.prefsLoading).toBe(false));
      expect(result.current.prefs).toEqual(DEFAULT_SHARE_NOTIFICATION_PREFS);
    });

    it("初回 prefs 取得失敗は notice（sequence）を進め prefs は null のまま", async () => {
      const api = createApi({
        getNotificationPrefs: jest.fn(
          async () =>
            ({ ok: false, reason: "storage-error" }) as ShareResult<ShareNotificationPrefs>,
        ),
      });
      const { result } = renderNotifications({ api });
      await waitFor(() => expect(result.current.listState).toBe("ready"));
      await waitFor(() => expect(result.current.prefsLoading).toBe(false));
      expect(result.current.prefs).toBeNull();
      expect(result.current.notice).toEqual({
        kind: "error",
        message: SHARE_NOTIFICATION_MESSAGES.prefsLoadFailed,
      });
      expect(result.current.noticeSequence).toBeGreaterThan(0);
    });

    it("読み込み済み後の prefs 取得失敗は直前の prefs を残し notice のみ（L-001）", async () => {
      const api = createApi();
      const { result } = renderNotifications({ api });
      await waitFor(() => expect(result.current.prefs).toEqual(DEFAULT_SHARE_NOTIFICATION_PREFS));
      const previous = result.current.prefs;

      api.getNotificationPrefs.mockResolvedValueOnce({
        ok: false,
        reason: "storage-error",
      });
      await act(async () => {
        await result.current.reload();
      });
      expect(result.current.prefs).toBe(previous);
      expect(result.current.prefsLoading).toBe(false);
      expect(result.current.notice).toEqual({
        kind: "error",
        message: SHARE_NOTIFICATION_MESSAGES.prefsLoadFailed,
      });
    });

    it("await reload() は prefs 取得完了まで待ち prefsLoading / notice を落ち着かせる", async () => {
      const api = createApi();
      const { result } = renderNotifications({ api });
      await waitFor(() => expect(result.current.prefs).toEqual(DEFAULT_SHARE_NOTIFICATION_PREFS));

      const pendingPrefs = deferred<ShareResult<ShareNotificationPrefs>>();
      const pendingList = deferred<ShareResult<ShareNotificationsListValue>>();
      api.getNotificationPrefs.mockImplementationOnce(() => pendingPrefs.promise);
      api.list.mockImplementationOnce(() => pendingList.promise);

      let reloadPromise!: Promise<void>;
      act(() => {
        reloadPromise = result.current.reload();
      });
      await waitFor(() => expect(result.current.prefsLoading).toBe(true));

      let reloadSettled = false;
      const tracked = reloadPromise.then(() => {
        reloadSettled = true;
      });

      await act(async () => {
        pendingList.resolve({ ok: true, value: listValue() });
      });
      // list だけ終わっても reload は prefs 待ちのまま
      await Promise.resolve();
      expect(reloadSettled).toBe(false);
      expect(result.current.prefsLoading).toBe(true);

      await act(async () => {
        pendingPrefs.resolve({
          ok: false,
          reason: "storage-error",
        });
        await tracked;
      });
      expect(result.current.prefsLoading).toBe(false);
      expect(result.current.prefs).toEqual(DEFAULT_SHARE_NOTIFICATION_PREFS);
      expect(result.current.notice).toEqual({
        kind: "error",
        message: SHARE_NOTIFICATION_MESSAGES.prefsLoadFailed,
      });
    });

    it("prefs 取得失敗後の reload は prefs も取り直し成功で復帰する", async () => {
      const api = createApi({
        getNotificationPrefs: jest
          .fn()
          .mockResolvedValueOnce({
            ok: false,
            reason: "storage-error",
          } as ShareResult<ShareNotificationPrefs>)
          .mockResolvedValue({
            ok: true,
            value: DEFAULT_SHARE_NOTIFICATION_PREFS,
          } as ShareResult<ShareNotificationPrefs>),
      });
      const { result } = renderNotifications({ api });
      await waitFor(() => expect(result.current.prefsLoading).toBe(false));
      expect(result.current.prefs).toBeNull();
      expect(result.current.notice?.message).toBe(
        SHARE_NOTIFICATION_MESSAGES.prefsLoadFailed,
      );

      await act(async () => {
        await result.current.reload();
      });
      expect(result.current.prefs).toEqual(DEFAULT_SHARE_NOTIFICATION_PREFS);
      expect(result.current.prefsLoading).toBe(false);
      expect(api.getNotificationPrefs).toHaveBeenCalledTimes(2);
      expect(result.current.notice).toBeNull();
    });

    it("savePrefs 成功で prefs を差し替え、失敗は notice のみで prefs を残す", async () => {
      const api = createApi();
      const { result } = renderNotifications({ api });
      await waitFor(() => expect(result.current.prefs).toEqual(DEFAULT_SHARE_NOTIFICATION_PREFS));

      await act(async () => {
        await result.current.savePrefs({ mutedAll: true });
      });
      expect(api.patchNotificationPrefs).toHaveBeenCalledWith(OWNER_SCOPE, { mutedAll: true });
      expect(result.current.prefs?.mutedAll).toBe(true);
      expect(result.current.notice).toBeNull();

      api.patchNotificationPrefs.mockResolvedValueOnce({
        ok: false,
        reason: "storage-error",
      });
      const previous = result.current.prefs;
      const sequence = result.current.noticeSequence;
      await act(async () => {
        await result.current.savePrefs({ emailEnabled: false });
      });
      expect(result.current.prefs).toBe(previous);
      expect(result.current.notice).toEqual({
        kind: "error",
        message: SHARE_NOTIFICATION_MESSAGES.prefsSaveFailed,
      });
      expect(result.current.noticeSequence).toBeGreaterThan(sequence);
    });

    it("再読み込み中に savePrefs が成功し、後から届いた古い prefs GET は捨てる（L-040）", async () => {
      const api = createApi();
      const { result } = renderNotifications({ api });
      await waitFor(() => expect(result.current.prefs).toEqual(DEFAULT_SHARE_NOTIFICATION_PREFS));

      const stale = deferred<ShareResult<ShareNotificationPrefs>>();
      api.getNotificationPrefs.mockImplementationOnce(() => stale.promise);
      let reloadPromise!: Promise<void>;
      act(() => {
        reloadPromise = result.current.reload();
      });
      await act(async () => {
        await result.current.savePrefs({ mutedAll: true });
      });
      expect(result.current.prefs?.mutedAll).toBe(true);

      await act(async () => {
        stale.resolve({
          ok: true,
          value: { ...DEFAULT_SHARE_NOTIFICATION_PREFS, mutedAll: false },
        });
        await reloadPromise;
      });
      expect(result.current.prefs?.mutedAll).toBe(true);
    });

    it("同じ世代の並行 savePrefs は 2 回目を拒否し busy notice を出す", async () => {
      const pending = deferred<ShareResult<ShareNotificationPrefs>>();
      const api = createApi({
        patchNotificationPrefs: jest.fn(() => pending.promise),
      });
      const { result } = renderNotifications({ api });
      await waitFor(() => expect(result.current.prefs).toEqual(DEFAULT_SHARE_NOTIFICATION_PREFS));

      let firstPromise!: Promise<void>;
      act(() => {
        firstPromise = result.current.savePrefs({ mutedAll: true });
      });
      await act(async () => {
        await result.current.savePrefs({ emailEnabled: false });
      });
      expect(api.patchNotificationPrefs).toHaveBeenCalledTimes(1);
      expect(result.current.notice).toEqual({
        kind: "error",
        message: SHARE_NOTIFICATION_MESSAGES.prefsSaveBusy,
      });

      await act(async () => {
        pending.resolve({
          ok: true,
          value: { ...DEFAULT_SHARE_NOTIFICATION_PREFS, mutedAll: true },
        });
        await firstPromise;
      });
      expect(result.current.prefs?.mutedAll).toBe(true);
      expect(result.current.prefs?.emailEnabled).toBe(true);
    });

    /**
     * L-166: prefs / 通知の ShareNoticeState は hook 内の独立 state。
     * コメント操作の ShareNoticeState は別コントローラ（useShareCommentsController 等）が持つため、
     * 通知側の clear／publish はコメント notice オブジェクトを共有・書き換えない。
     * Panel 側は share-notifications-notice 枠のみ（ShareNotificationsPanel.test でも確認）。
     */
    it("prefs の notice は通知用 state に閉じ、外部コメント ShareNotice を消さない（L-166）", async () => {
      const commentNotice = publishShareError(
        createEmptyShareNotice(),
        "コメントの操作に失敗しました。",
      );
      const api = createApi({
        getNotificationPrefs: jest
          .fn()
          .mockResolvedValueOnce({
            ok: false,
            reason: "storage-error",
          } as ShareResult<ShareNotificationPrefs>)
          .mockResolvedValue({
            ok: true,
            value: DEFAULT_SHARE_NOTIFICATION_PREFS,
          } as ShareResult<ShareNotificationPrefs>),
      });
      const { result } = renderNotifications({ api });
      await waitFor(() =>
        expect(result.current.notice?.message).toBe(
          SHARE_NOTIFICATION_MESSAGES.prefsLoadFailed,
        ),
      );
      expect(commentNotice.notice?.message).toBe("コメントの操作に失敗しました。");
      expect(commentNotice.sequence).toBe(1);

      // 通知側の再取得で notice をクリアしてもコメント側は触らない
      await act(async () => {
        await result.current.reload();
      });
      await waitFor(() => expect(result.current.notice).toBeNull());
      expect(commentNotice.notice?.message).toBe("コメントの操作に失敗しました。");
      expect(commentNotice.sequence).toBe(1);
    });
  });
});
