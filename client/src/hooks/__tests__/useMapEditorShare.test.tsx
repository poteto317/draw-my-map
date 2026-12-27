import { act, renderHook, waitFor } from "@testing-library/react";
import { encodeShareLocalMetaStore } from "@/domain/share/shareLocalMeta";
import { SHARE_MESSAGES } from "@/domain/share/shareMessages";
import { useMapEditorShare, type UseMapEditorShareOptions } from "@/hooks/useMapEditorShare";
import {
  SHARE_LOCAL_META_STORAGE_KEY,
  readShareLocalMeta,
} from "@/services/persistence/shareLocalMetaStorage";
import type { ShareApiClient, ShareListItemClient } from "@/services/share/shareApiClient";
import { createRecordingStorage } from "@/testing/mapLibraryTestStorage";

const EXISTING_META = {
  sharedMapId: "sm-1",
  lastPublishedAt: "2026-11-01T00:00:00.000Z",
  linkActive: true,
};

function createApi(overrides: Partial<ShareApiClient> = {}): ShareApiClient {
  const base: ShareApiClient = {
    listMaps: async () => ({ ok: true, value: [] as ShareListItemClient[] }),
    createShare: async () => ({
      ok: true,
      value: {
        sharedMapId: "sm-new",
        link: { linkId: "l1", url: "https://example.com/share/t", token: "t", permission: "view" },
      },
    }),
    publish: async () => ({ ok: true, value: { revisionId: "r1" } }),
    createLink: async (_sharedMapId, permission) => ({
      ok: true,
      value: { linkId: "l2", url: "https://example.com/share/t2", token: "t2", permission },
    }),
    revokeLink: async () => ({ ok: true, value: undefined }),
    reissueLink: async () => ({
      ok: true,
      value: { linkId: "l3", url: "https://example.com/share/t3", token: "t3", permission: "view" },
    }),
    deleteShare: async () => ({ ok: true, value: undefined }),
    viewByToken: async () => ({
      ok: true,
      value: { documentJson: "{\"version\":3,\"layoutMode\":\"manual\",\"nodes\":[]}", permission: "view" },
    }),
  };
  return {
    listMaps: jest.fn(base.listMaps),
    createShare: jest.fn(base.createShare),
    publish: jest.fn(base.publish),
    createLink: jest.fn(base.createLink),
    revokeLink: jest.fn(base.revokeLink),
    reissueLink: jest.fn(base.reissueLink),
    deleteShare: jest.fn(base.deleteShare),
    viewByToken: jest.fn(base.viewByToken),
    ...overrides,
  };
}

describe("useMapEditorShare", () => {
  it("listState=error のときローカルメタを未共有へ書き換えない（L-002）", async () => {
    const { storage } = createRecordingStorage({
      initial: {
        [SHARE_LOCAL_META_STORAGE_KEY]: encodeShareLocalMetaStore({
          version: 1,
          byMapId: { "map-1": EXISTING_META },
        }),
      },
    });
    const api = createApi({
      listMaps: jest.fn(async (): Promise<{ ok: false; reason: string }> => ({
        ok: false,
        reason: "storage-error",
      })),
    });
    const getStorage = () => storage;

    const { result } = renderHook(() =>
      useMapEditorShare({
        mapId: "map-1",
        mapTitle: "タイトル",
        shareSession: { userId: "u1", email: "a@example.com", displayName: null },
        documentRevision: 1,
        shareDialogOpen: true,
        getDocumentJson: () => "{}",
        api,
        getStorage,
      }),
    );

    await waitFor(() => expect(result.current.listState).toBe("error"));
    expect(result.current.localMeta).toEqual({
      status: "present",
      value: EXISTING_META,
    });
    expect(readShareLocalMeta(storage, "map-1")).toEqual({
      status: "present",
      value: EXISTING_META,
    });
  });

  it("onCreateLink は view 権限でリンクを発行する", async () => {
    const { storage } = createRecordingStorage({
      initial: {
        [SHARE_LOCAL_META_STORAGE_KEY]: encodeShareLocalMetaStore({
          version: 1,
          byMapId: { "map-1": EXISTING_META },
        }),
      },
    });
    const api = createApi();
    const { result } = renderHook(() =>
      useMapEditorShare({
        mapId: "map-1",
        mapTitle: "タイトル",
        shareSession: { userId: "u1", email: "a@example.com", displayName: null },
        documentRevision: 1,
        shareDialogOpen: true,
        getDocumentJson: () => "{}",
        api,
        getStorage: () => storage,
      }),
    );

    await act(async () => {
      await result.current.onCreateLink();
    });
    expect(api.createLink).toHaveBeenCalledTimes(1);
    expect(api.createLink).toHaveBeenCalledWith("sm-1", "view");
    expect(result.current.lastIssuedLink?.permission).toBe("view");
  });

  it("onCreateCommentLink は comment 権限でリンクを発行し、成功文言と発行リンクを出す", async () => {
    const { storage } = createRecordingStorage({
      initial: {
        [SHARE_LOCAL_META_STORAGE_KEY]: encodeShareLocalMetaStore({
          version: 1,
          byMapId: { "map-1": EXISTING_META },
        }),
      },
    });
    const api = createApi();
    const { result } = renderHook(() =>
      useMapEditorShare({
        mapId: "map-1",
        mapTitle: "タイトル",
        shareSession: { userId: "u1", email: "a@example.com", displayName: null },
        documentRevision: 1,
        shareDialogOpen: true,
        getDocumentJson: () => "{}",
        api,
        getStorage: () => storage,
      }),
    );

    let returned: Awaited<ReturnType<typeof result.current.onCreateCommentLink>> | undefined;
    await act(async () => {
      returned = await result.current.onCreateCommentLink();
    });
    expect(api.createLink).toHaveBeenCalledTimes(1);
    expect(api.createLink).toHaveBeenCalledWith("sm-1", "comment");
    expect(returned?.ok).toBe(true);
    expect(result.current.lastIssuedLink?.permission).toBe("comment");
    expect(result.current.notice).toEqual({
      kind: "status",
      message: SHARE_MESSAGES.createCommentLinkSuccess,
    });
    expect(readShareLocalMeta(storage, "map-1")).toEqual({
      status: "present",
      value: expect.objectContaining({ linkActive: true }),
    });
  });

  it("onCreateEditLink は edit 権限でリンクを発行し、成功文言と発行リンクを出す", async () => {
    const { storage } = createRecordingStorage({
      initial: {
        [SHARE_LOCAL_META_STORAGE_KEY]: encodeShareLocalMetaStore({
          version: 1,
          byMapId: { "map-1": EXISTING_META },
        }),
      },
    });
    const api = createApi({
      createLink: jest.fn(async (_sharedMapId, permission) => ({
        ok: true as const,
        value: {
          linkId: "l-edit",
          url: "https://example.com/collab/te",
          token: "te",
          permission,
        },
      })),
    });
    const { result } = renderHook(() =>
      useMapEditorShare({
        mapId: "map-1",
        mapTitle: "タイトル",
        shareSession: { userId: "u1", email: "a@example.com", displayName: null },
        documentRevision: 1,
        shareDialogOpen: true,
        getDocumentJson: () => "{}",
        api,
        getStorage: () => storage,
      }),
    );

    let returned: Awaited<ReturnType<typeof result.current.onCreateEditLink>> | undefined;
    await act(async () => {
      returned = await result.current.onCreateEditLink();
    });
    expect(api.createLink).toHaveBeenCalledTimes(1);
    expect(api.createLink).toHaveBeenCalledWith("sm-1", "edit");
    expect(returned?.ok).toBe(true);
    expect(result.current.lastIssuedLink).toEqual({
      linkId: "l-edit",
      url: "https://example.com/collab/te",
      token: "te",
      permission: "edit",
    });
    expect(result.current.notice).toEqual({
      kind: "status",
      message: SHARE_MESSAGES.createEditLinkSuccess,
    });
    expect(SHARE_MESSAGES.createEditLinkSuccess).toBe("編集リンクを発行しました。");
  });

  it("onCreateCommentLink の失敗では発行リンクを出さず失敗文言を出す（L-001）", async () => {
    const { storage } = createRecordingStorage({
      initial: {
        [SHARE_LOCAL_META_STORAGE_KEY]: encodeShareLocalMetaStore({
          version: 1,
          byMapId: { "map-1": EXISTING_META },
        }),
      },
    });
    const api = createApi({
      createLink: jest.fn(async () => ({ ok: false as const, reason: "network-error" })),
    });
    const { result } = renderHook(() =>
      useMapEditorShare({
        mapId: "map-1",
        mapTitle: "タイトル",
        shareSession: { userId: "u1", email: "a@example.com", displayName: null },
        documentRevision: 1,
        shareDialogOpen: true,
        getDocumentJson: () => "{}",
        api,
        getStorage: () => storage,
      }),
    );

    await act(async () => {
      await result.current.onCreateCommentLink();
    });
    expect(result.current.lastIssuedLink).toBeNull();
    expect(result.current.notice?.kind).toBe("error");
  });

  it("再発行の成功後、一覧の新リンクの permission は成功値（サーバー確定値）を使う", async () => {
    const { storage } = createRecordingStorage({
      initial: {
        [SHARE_LOCAL_META_STORAGE_KEY]: encodeShareLocalMetaStore({
          version: 1,
          byMapId: { "map-1": EXISTING_META },
        }),
      },
    });
    const listItem: ShareListItemClient = {
      id: "sm-1",
      localMapId: "map-1",
      title: "タイトル",
      currentRevisionId: "r1",
      createdAt: "2026-11-01T00:00:00.000Z",
      updatedAt: "2026-11-01T00:00:00.000Z",
      links: [
        {
          id: "l-c",
          permission: "comment",
          createdAt: "2026-11-01T00:00:00.000Z",
          revokedAt: null,
          expiresAt: null,
        },
      ],
    };
    const api = createApi({
      listMaps: jest.fn(async () => ({ ok: true as const, value: [listItem] })),
      reissueLink: jest.fn(async () => ({
        ok: true as const,
        value: {
          linkId: "l-new",
          url: "https://example.com/share/t9",
          token: "t9",
          permission: "comment" as const,
        },
      })),
    });
    const { result } = renderHook(() =>
      useMapEditorShare({
        mapId: "map-1",
        mapTitle: "タイトル",
        shareSession: { userId: "u1", email: "a@example.com", displayName: null },
        documentRevision: 1,
        shareDialogOpen: true,
        getDocumentJson: () => "{}",
        api,
        getStorage: () => storage,
      }),
    );

    await waitFor(() => expect(result.current.listState).toBe("ready"));
    await act(async () => {
      await result.current.onReissueLink("l-c");
    });

    const links = result.current.shareList[0]?.links ?? [];
    expect(links.find((link) => link.id === "l-c")?.revokedAt).not.toBeNull();
    expect(links.find((link) => link.id === "l-new")).toEqual(
      expect.objectContaining({ permission: "comment", revokedAt: null }),
    );
    expect(result.current.lastIssuedLink?.permission).toBe("comment");
    // 権限を問わない文言（コメントリンクの再発行でも「閲覧」と出さない）
    expect(result.current.notice).toEqual({ kind: "status", message: "リンクを再発行しました。" });
  });

  it("未ログインの createShare は成功扱いにせず notice を出す", async () => {
    const { storage } = createRecordingStorage();
    const api = createApi();
    const getStorage = () => storage;
    const { result } = renderHook(() =>
      useMapEditorShare({
        mapId: "map-1",
        mapTitle: "タイトル",
        shareSession: null,
        documentRevision: 1,
        shareDialogOpen: true,
        getDocumentJson: () => "{}",
        api,
        getStorage,
      }),
    );

    let outcome: Awaited<ReturnType<typeof result.current.onCreateShare>> | undefined;
    await act(async () => {
      outcome = await result.current.onCreateShare();
    });
    expect(outcome).toEqual({ ok: false, reason: "unauthenticated" });
    expect(api.createShare).not.toHaveBeenCalled();
    expect(result.current.notice).toEqual({
      kind: "error",
      message: SHARE_MESSAGES.unauthenticated,
    });
    expect(readShareLocalMeta(storage, "map-1")).toEqual({ status: "missing" });
  });

  it("L-166: 再試行開始でクリアし成功が error を置換する", async () => {
    const { storage } = createRecordingStorage();
    const createShare = jest.fn()
      .mockResolvedValueOnce({ ok: false as const, reason: "storage-error" })
      .mockResolvedValueOnce({
        ok: true as const,
        value: {
          sharedMapId: "sm-new",
          link: { linkId: "l1", url: "https://example.com/share/t", token: "t", permission: "view" },
        },
      });
    const api = createApi({
      listMaps: jest.fn(async () => ({ ok: true as const, value: [] })),
      createShare,
    });
    const getStorage = () => storage;

    const { result } = renderHook(() =>
      useMapEditorShare({
        mapId: "map-1",
        mapTitle: "タイトル",
        shareSession: { userId: "u1", email: "a@example.com", displayName: null },
        documentRevision: 1,
        shareDialogOpen: false,
        getDocumentJson: () => "{}",
        api,
        getStorage,
      }),
    );

    await act(async () => {
      await result.current.onCreateShare();
    });
    expect(result.current.notice?.kind).toBe("error");
    const errorSequence = result.current.noticeSequence;

    await act(async () => {
      await result.current.onCreateShare();
    });
    expect(result.current.notice).toEqual({
      kind: "status",
      message: SHARE_MESSAGES.createShareSuccess,
    });
    expect(result.current.noticeSequence).toBeGreaterThan(errorSequence);
  });

  it("L-166: documentRevision 変化で成功 status を消す", async () => {
    const { storage } = createRecordingStorage();
    const api = createApi();
    const getStorage = () => storage;

    const { result, rerender } = renderHook(
      (props: { revision: number }) =>
        useMapEditorShare({
          mapId: "map-1",
          mapTitle: "タイトル",
          shareSession: { userId: "u1", email: "a@example.com", displayName: null },
          documentRevision: props.revision,
          shareDialogOpen: false,
          getDocumentJson: () => "{}",
          api,
          getStorage,
        }),
      { initialProps: { revision: 1 } },
    );

    await act(async () => {
      await result.current.onCreateShare();
    });
    expect(result.current.notice?.kind).toBe("status");

    rerender({ revision: 2 });
    expect(result.current.notice).toBeNull();
  });

  it("L-166: ダイアログ閉鎖で通知をクリアする", async () => {
    const { storage } = createRecordingStorage();
    const api = createApi();
    const getStorage = () => storage;

    const { result, rerender } = renderHook(
      (props: { open: boolean }) =>
        useMapEditorShare({
          mapId: "map-1",
          mapTitle: "タイトル",
          shareSession: { userId: "u1", email: "a@example.com", displayName: null },
          documentRevision: 1,
          shareDialogOpen: props.open,
          getDocumentJson: () => "{}",
          api,
          getStorage,
        }),
      { initialProps: { open: false } },
    );

    await act(async () => {
      await result.current.onCreateShare();
    });
    expect(result.current.notice?.kind).toBe("status");

    rerender({ open: true });
    rerender({ open: false });
    expect(result.current.notice).toBeNull();
  });

  it("L-166: mapId 変更で通知をクリアする", async () => {
    const { storage } = createRecordingStorage();
    const api = createApi();
    const getStorage = () => storage;

    const { result, rerender } = renderHook(
      (props: { mapId: string }) =>
        useMapEditorShare({
          mapId: props.mapId,
          mapTitle: "タイトル",
          shareSession: { userId: "u1", email: "a@example.com", displayName: null },
          documentRevision: 1,
          shareDialogOpen: false,
          getDocumentJson: () => "{}",
          api,
          getStorage,
        }),
      { initialProps: { mapId: "map-1" } },
    );

    await act(async () => {
      await result.current.onCreateShare();
    });
    expect(result.current.notice?.kind).toBe("status");

    rerender({ mapId: "map-2" });
    expect(result.current.notice).toBeNull();
  });

  it("createShare 成功後も localStorage に平文 token / issued URL を残さない", async () => {
    const { storage } = createRecordingStorage();
    const issuedUrl = "https://example.com/share/secret-token-plain";
    const issuedToken = "secret-token-plain";
    const api = createApi({
      createShare: jest.fn(async () => ({
        ok: true as const,
        value: {
          sharedMapId: "sm-new",
          link: { linkId: "l1", url: issuedUrl, token: issuedToken, permission: "view" as const },
        },
      })),
    });
    const getStorage = () => storage;

    const { result } = renderHook(() =>
      useMapEditorShare({
        mapId: "map-1",
        mapTitle: "タイトル",
        shareSession: { userId: "u1", email: "a@example.com", displayName: null },
        documentRevision: 1,
        shareDialogOpen: false,
        getDocumentJson: () => "{}",
        api,
        getStorage,
      }),
    );

    await act(async () => {
      await result.current.onCreateShare();
    });
    expect(result.current.lastIssuedLink?.token).toBe(issuedToken);
    expect(result.current.localMeta).toEqual({
      status: "present",
      value: {
        sharedMapId: "sm-new",
        lastPublishedAt: expect.any(String),
        linkActive: true,
      },
    });

    const raw = storage.getItem(SHARE_LOCAL_META_STORAGE_KEY);
    expect(raw).not.toBeNull();
    expect(raw).not.toContain(issuedToken);
    expect(raw).not.toContain(issuedUrl);
    expect(raw).not.toContain("\"token\"");
    expect(raw).not.toContain("\"url\"");
  });

  it("writeMeta が skipped-read-error のとき present に偽倒しせず read-error を維持する", async () => {
    const { storage } = createRecordingStorage({
      initial: { [SHARE_LOCAL_META_STORAGE_KEY]: "{broken" },
    });
    const api = createApi();
    const getStorage = () => storage;

    const { result } = renderHook(() =>
      useMapEditorShare({
        mapId: "map-1",
        mapTitle: "タイトル",
        shareSession: { userId: "u1", email: "a@example.com", displayName: null },
        documentRevision: 1,
        shareDialogOpen: false,
        getDocumentJson: () => "{}",
        api,
        getStorage,
      }),
    );

    expect(result.current.localMeta.status).toBe("read-error");

    await act(async () => {
      await result.current.onCreateShare();
    });

    expect(result.current.localMeta).toEqual({
      status: "read-error",
      error: "corrupt",
    });
    expect(result.current.notice).toEqual({
      kind: "error",
      message: SHARE_MESSAGES.localMetaWriteFailed,
    });
    expect(storage.getItem(SHARE_LOCAL_META_STORAGE_KEY)).toBe("{broken");
  });

  it("revoke 1 本では残リンクがあれば linkActive を true のままにする", async () => {
    const { storage } = createRecordingStorage({
      initial: {
        [SHARE_LOCAL_META_STORAGE_KEY]: encodeShareLocalMetaStore({
          version: 1,
          byMapId: { "map-1": EXISTING_META },
        }),
      },
    });
    const getStorage = () => storage;
    const listItem: ShareListItemClient = {
      id: "sm-1",
      localMapId: "map-1",
      title: "タイトル",
      currentRevisionId: "r1",
      createdAt: "2026-11-01T00:00:00.000Z",
      updatedAt: "2026-11-01T00:00:00.000Z",
      links: [
        {
          id: "l-a",
          permission: "view",
          createdAt: "2026-11-01T00:00:00.000Z",
          revokedAt: null,
          expiresAt: null,
        },
        {
          id: "l-b",
          permission: "view",
          createdAt: "2026-11-02T00:00:00.000Z",
          revokedAt: null,
          expiresAt: null,
        },
      ],
    };
    const api = createApi({
      listMaps: jest.fn(async () => ({ ok: true as const, value: [listItem] })),
    });

    const { result } = renderHook(() =>
      useMapEditorShare({
        mapId: "map-1",
        mapTitle: "タイトル",
        shareSession: { userId: "u1", email: "a@example.com", displayName: null },
        documentRevision: 1,
        shareDialogOpen: true,
        getDocumentJson: () => "{}",
        api,
        getStorage,
      }),
    );

    await waitFor(() => expect(result.current.listState).toBe("ready"));
    expect(result.current.shareList[0]?.links).toHaveLength(2);

    await act(async () => {
      await result.current.onRevokeLink("l-a");
    });

    expect(result.current.localMeta).toEqual({
      status: "present",
      value: {
        sharedMapId: "sm-1",
        lastPublishedAt: expect.any(String),
        linkActive: true,
      },
    });
    expect(readShareLocalMeta(storage, "map-1")).toEqual({
      status: "present",
      value: expect.objectContaining({ linkActive: true }),
    });
  });

  it("revoke で有効リンクが 0 になると linkActive は false", async () => {
    const { storage } = createRecordingStorage({
      initial: {
        [SHARE_LOCAL_META_STORAGE_KEY]: encodeShareLocalMetaStore({
          version: 1,
          byMapId: { "map-1": EXISTING_META },
        }),
      },
    });
    const getStorage = () => storage;
    const listItem: ShareListItemClient = {
      id: "sm-1",
      localMapId: "map-1",
      title: "タイトル",
      currentRevisionId: "r1",
      createdAt: "2026-11-01T00:00:00.000Z",
      updatedAt: "2026-11-01T00:00:00.000Z",
      links: [
        {
          id: "l-only",
          permission: "view",
          createdAt: "2026-11-01T00:00:00.000Z",
          revokedAt: null,
          expiresAt: null,
        },
      ],
    };
    const api = createApi({
      listMaps: jest.fn(async () => ({ ok: true as const, value: [listItem] })),
    });

    const { result } = renderHook(() =>
      useMapEditorShare({
        mapId: "map-1",
        mapTitle: "タイトル",
        shareSession: { userId: "u1", email: "a@example.com", displayName: null },
        documentRevision: 1,
        shareDialogOpen: true,
        getDocumentJson: () => "{}",
        api,
        getStorage,
      }),
    );

    await waitFor(() => expect(result.current.listState).toBe("ready"));

    await act(async () => {
      await result.current.onRevokeLink("l-only");
    });
    expect(result.current.notice).toEqual({ kind: "status", message: "リンクを失効しました。" });

    expect(result.current.localMeta).toEqual({
      status: "present",
      value: expect.objectContaining({ linkActive: false }),
    });
  });
});

const timestamp = "2026-12-03T13:00:00.000Z";
const OTHER_META = { ...EXISTING_META, sharedMapId: "sm-2" };

function storedMeta(byMapId: Record<string, typeof EXISTING_META>) {
  return { [SHARE_LOCAL_META_STORAGE_KEY]: encodeShareLocalMetaStore({ version: 1, byMapId }) };
}

const initial = storedMeta({ "map-1": EXISTING_META });

const listItem: ShareListItemClient = {
  id: "sm-1",
  localMapId: "map-1",
  title: "タイトル",
  currentRevisionId: "r1",
  createdAt: EXISTING_META.lastPublishedAt,
  updatedAt: EXISTING_META.lastPublishedAt,
  links: [{
    id: "link", permission: "view", createdAt: EXISTING_META.lastPublishedAt,
    revokedAt: null, expiresAt: null,
  }],
};

function setup(overrides: Partial<UseMapEditorShareOptions> = {}) {
  const { storage } = createRecordingStorage({ initial });
  const api = overrides.api ?? createApi();
  const config: UseMapEditorShareOptions = {
    mapId: "map-1",
    mapTitle: "タイトル",
    shareSession: { userId: "u1", email: "a@example.com", displayName: null },
    documentRevision: 1,
    shareDialogOpen: false,
    getDocumentJson: () => '{"version":3}',
    api,
    getStorage: () => storage,
    ...overrides,
  };
  const hook = renderHook((props: Partial<UseMapEditorShareOptions>) => useMapEditorShare({
    ...config,
    ...props,
  }), { initialProps: {} });
  return { ...hook, api, storage };
}

type Share = ReturnType<typeof useMapEditorShare>;

/** 操作の応答を待つ間に props を差し替え、その後に応答を返す */
async function runWhile<T>(
  { withResponse, run, value, overrides, during }: {
    withResponse: (respond: () => Promise<T>) => ShareApiClient;
    run: (share: Share) => Promise<unknown>;
    value: T;
    overrides: Partial<UseMapEditorShareOptions>;
    during: Partial<UseMapEditorShareOptions>;
  },
) {
  let finish!: (response: T) => void;
  const api = withResponse(jest.fn(() => new Promise<T>((resolve) => { finish = resolve; })));
  const { result, rerender } = setup({ ...overrides, api });
  expect(result.current.localMeta).toEqual({ status: "present", value: EXISTING_META });
  let pending!: Promise<unknown>;
  act(() => { pending = run(result.current); });
  rerender(during);
  await act(async () => {
    finish(value);
    expect(await pending).toEqual(value);
  });
  return { result, api };
}

describe("useMapEditorShare の公開・共有解除", () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it("公開が完了するまで busy を表示し、完了時に時刻と現在の文書を反映する", async () => {
    jest.useFakeTimers().setSystemTime(new Date(timestamp));
    type PublishResult = Awaited<ReturnType<ShareApiClient["publish"]>>;
    let finish!: (value: PublishResult) => void;
    const publish = jest.fn(() => new Promise<PublishResult>((resolve) => { finish = resolve; }));
    const { result, rerender, storage } = setup({ api: createApi({ publish }) });
    rerender({ getDocumentJson: () => '{"version":3,"name":"最新版"}' });
    let pending!: Promise<PublishResult>;
    act(() => { pending = result.current.onPublish(); });
    expect(result.current.busy).toBe(true);
    expect(result.current.localMeta).toEqual({ status: "present", value: EXISTING_META });
    expect(publish).toHaveBeenCalledWith("sm-1", { documentJson: '{"version":3,"name":"最新版"}' });

    const value = { ok: true as const, value: { revisionId: "r2" } };
    await act(async () => {
      finish(value);
      expect(await pending).toEqual(value);
    });
    expect(result.current.busy).toBe(false);
    expect(result.current.notice).toEqual({ kind: "status", message: SHARE_MESSAGES.publishSuccess });
    const expected = { status: "present", value: { ...EXISTING_META, lastPublishedAt: timestamp } };
    expect(result.current.localMeta).toEqual(expected);
    expect(readShareLocalMeta(storage, "map-1")).toEqual(expected);
    act(() => result.current.clearNotice());
    expect(result.current.notice).toBeNull();
  });

  it("共有解除で除外件数を表示する", async () => {
    const { result } = setup({
      api: createApi({ deleteShare: async () => ({ ok: true, value: { omittedNodeCount: 5 } }) }),
    });
    await act(async () => result.current.onDeleteShare());
    expect(result.current.notice?.message).toContain("5件");
  });

  it("共有解除の失敗時は保留と再試行を案内し、共有情報を残す", async () => {
    const { result } = setup({
      api: createApi({ deleteShare: async () => ({ ok: false, reason: "store-error" }) }),
    });
    await act(async () => result.current.onDeleteShare());
    expect(result.current.localMeta.status).toBe("present");
    expect(result.current.notice?.message).toMatch(/保留.*再試行/);
  });

  it("共有解除は対象マップのメタと発行リンクを消し、別マップの一覧を残す", async () => {
    const other = { ...listItem, id: "sm-other", localMapId: "map-2" };
    const { result, api, storage } = setup({
      shareDialogOpen: true,
      api: createApi({ listMaps: jest.fn(async () => ({ ok: true as const, value: [listItem, other] })) }),
    });
    await waitFor(() => expect(result.current.listState).toBe("ready"));
    await act(async () => result.current.onCreateLink());
    expect(result.current.lastIssuedLink?.linkId).toBe("l2");
    const outcome = await act(async () => result.current.onDeleteShare());

    expect(outcome).toEqual({ ok: true, value: undefined });
    expect(api.deleteShare).toHaveBeenCalledWith("sm-1");
    expect(result.current).toMatchObject({
      localMeta: { status: "missing" }, lastIssuedLink: null, shareList: [other], busy: false,
      notice: { kind: "status", message: SHARE_MESSAGES.deleteSuccess },
    });
    expect(readShareLocalMeta(storage, "map-1")).toEqual({ status: "missing" });
  });

  it("共有解除に成功してもローカルの消去に失敗すれば共有メタを保持して警告する", async () => {
    const { storage } = createRecordingStorage({ initial, failRemoveItem: () => true });
    const { result } = setup({ getStorage: () => storage });
    const outcome = await act(async () => result.current.onDeleteShare());
    expect(outcome).toEqual({ ok: true, value: undefined });
    const expected = { status: "present", value: EXISTING_META };
    expect(result.current).toMatchObject({
      localMeta: expected,
      notice: { kind: "error", message: SHARE_MESSAGES.localMetaWriteFailed },
    });
    expect(readShareLocalMeta(storage, "map-1")).toEqual(expected);
  });

  it("共有解除後のローカルの消去に失敗すれば、発行リンクと一覧を残し、除外件数も伝える", async () => {
    const { storage } = createRecordingStorage({ initial, failRemoveItem: () => true });
    const { result } = setup({
      shareDialogOpen: true,
      getStorage: () => storage,
      api: createApi({
        listMaps: async () => ({ ok: true, value: [listItem] }),
        deleteShare: async () => ({ ok: true, value: { omittedNodeCount: 5 } }),
      }),
    });
    await waitFor(() => expect(result.current.listState).toBe("ready"));
    await act(async () => result.current.onCreateLink());
    await act(async () => result.current.onDeleteShare());
    expect(result.current.lastIssuedLink?.linkId).toBe("l2");
    expect(result.current.shareList).toEqual([listItem]);
    expect(result.current.notice?.kind).toBe("error");
    expect(result.current.notice?.message).toMatch(/^共有のローカル情報を保存できませんでした。.*5件/);
  });

  function deleteWhile(storage: Storage, during: Partial<UseMapEditorShareOptions>) {
    return runWhile({
      withResponse: (deleteShare) => createApi({ deleteShare }),
      run: (share) => share.onDeleteShare(),
      value: { ok: true as const, value: undefined },
      overrides: { getStorage: () => storage },
      during,
    });
  }

  it("共有解除を待つ間にストレージが使えなくなると、localMeta が present から read-error に変わる", async () => {
    const { storage, entries } = createRecordingStorage({ initial });
    const { result } = await deleteWhile(storage, { getStorage: () => null });
    expect(result.current.localMeta).toEqual({ status: "read-error", error: "storage-unavailable" });
    expect(entries()).toEqual(initial);
  });

  it("共有解除を待つ間にマップを切り替えても、始めたマップの記録だけを消す", async () => {
    const { storage } = createRecordingStorage({
      initial: storedMeta({ "map-1": EXISTING_META, "map-2": OTHER_META }),
    });
    await deleteWhile(storage, { mapId: "map-2" });
    expect(readShareLocalMeta(storage, "map-1")).toEqual({ status: "missing" });
    expect(readShareLocalMeta(storage, "map-2")).toEqual({ status: "present", value: OTHER_META });
  });

  it.each(["QuotaExceededError", "SecurityError"])("公開後の保存が %s なら既存メタを保持して警告する", async (error) => {
    const { storage } = createRecordingStorage({
      initial, failSetItem: () => true, failSetItemError: error,
    });
    const { result } = setup({ getStorage: () => storage });
    const outcome = await act(async () => result.current.onPublish());

    expect(outcome).toEqual({ ok: true, value: { revisionId: "r1" } });
    expect(result.current.notice).toEqual({ kind: "error", message: SHARE_MESSAGES.localMetaWriteFailed });
    expect(result.current.localMeta).toEqual({ status: "present", value: EXISTING_META });
    expect(result.current.busy).toBe(false);
  });

  it("ストレージを利用できなければ read-error を示し、発行リンクはメモリ上で返す", async () => {
    const { result } = setup({ getStorage: () => null });
    expect(result.current.localMeta).toEqual({ status: "read-error", error: "storage-unavailable" });
    const outcome = await act(async () => result.current.onCreateShare());

    expect(outcome).toMatchObject({ ok: true, value: { sharedMapId: "sm-new" } });
    expect(result.current.localMeta).toEqual({ status: "read-error", error: "storage-unavailable" });
    expect(result.current.lastIssuedLink?.linkId).toBe("l1");
    expect(result.current.notice).toEqual({ kind: "error", message: SHARE_MESSAGES.localMetaWriteFailed });
  });

  it("未共有では公開・発行・共有解除を拒否し、一覧からのリンク再発行は許可する", async () => {
    const { storage } = createRecordingStorage();
    const { result, api } = setup({ getStorage: () => storage });
    for (const getOperation of [
      () => result.current.onPublish,
      () => result.current.onCreateLink,
      () => result.current.onDeleteShare,
    ]) {
      const outcome = await act(async () => getOperation()());
      expect(outcome).toEqual({ ok: false, reason: "not-shared" });
      expect(result.current.notice).toEqual({ kind: "error", message: SHARE_MESSAGES.notShared });
    }
    expect(api.publish).not.toHaveBeenCalled();
    expect(api.createLink).not.toHaveBeenCalled();
    expect(api.deleteShare).not.toHaveBeenCalled();
    await act(async () => result.current.onRevokeLink("any-link"));
    expect(result.current.notice?.message).toBe(SHARE_MESSAGES.revokeSuccess);
    await act(async () => result.current.onReissueLink("any-link"));
    expect(result.current.lastIssuedLink?.linkId).toBe("l3");
    expect(result.current.notice?.message).toBe(SHARE_MESSAGES.reissueSuccess);
    expect(result.current.localMeta).toEqual({ status: "missing" });
  });

  it("ダイアログ閉鎖前に始めた一覧取得結果を破棄する", async () => {
    type ListResult = Awaited<ReturnType<ShareApiClient["listMaps"]>>;
    let finish!: (value: ListResult) => void;
    const listMaps = jest.fn(() => new Promise<ListResult>((resolve) => { finish = resolve; }));
    const { result, rerender } = setup({ shareDialogOpen: true, api: createApi({ listMaps }) });
    expect(listMaps).toHaveBeenCalledTimes(1);
    rerender({ shareDialogOpen: false });
    await act(async () => finish({
      ok: true, value: [{ ...listItem, updatedAt: timestamp }],
    }));
    expect(result.current.shareList).toEqual([]);
    expect(result.current.localMeta).toEqual({ status: "present", value: EXISTING_META });
  });
});

describe("useMapEditorShare のローカルの記録と未共有の拒否", () => {
  async function publishWhile(
    overrides: Partial<UseMapEditorShareOptions>,
    during: Partial<UseMapEditorShareOptions>,
  ) {
    jest.useFakeTimers().setSystemTime(new Date(timestamp));
    const { result, api } = await runWhile({
      withResponse: (publish) => createApi({ publish }),
      run: (share) => share.onPublish(),
      value: { ok: true as const, value: { revisionId: "r2" } },
      overrides,
      during,
    });
    expect(api.publish).toHaveBeenCalledWith("sm-1", { documentJson: '{"version":3}' });
    return result;
  }

  afterEach(() => {
    jest.useRealTimers();
  });

  // linkActive は、保存に成功していれば変わる側の値にする
  it.each([
    { name: "共有の開始", run: (share: Share) => share.onCreateShare(), linkActive: false, issued: "l1" },
    { name: "リンクの発行", run: (share: Share) => share.onCreateLink(), linkActive: false, issued: "l2" },
    { name: "リンクの失効", run: (share: Share) => share.onRevokeLink("link"), linkActive: true, issued: undefined },
    { name: "リンクの再発行", run: (share: Share) => share.onReissueLink("link"), linkActive: false, issued: "l3" },
  ])("$name の保存が容量超過なら、既存の記録を保持して警告する", async ({ run, linkActive, issued }) => {
    const meta = { ...EXISTING_META, linkActive };
    const { storage } = createRecordingStorage({
      initial: storedMeta({ "map-1": meta }),
      failSetItem: () => true,
    });
    const { result } = setup({ getStorage: () => storage });
    const outcome = await act(async () => run(result.current));

    expect(outcome.ok).toBe(true);
    expect(result.current.notice).toEqual({
      kind: "error", message: "共有のローカル情報を保存できませんでした。",
    });
    expect(result.current.localMeta).toEqual({ status: "present", value: meta });
    expect(readShareLocalMeta(storage, "map-1")).toEqual({ status: "present", value: meta });
    expect(result.current.lastIssuedLink?.linkId).toBe(issued);
  });

  it("公開を待つ間にストレージが使えなくなると、localMeta が present から read-error に変わる", async () => {
    const result = await publishWhile({}, { getStorage: () => null });
    expect(result.current.localMeta).toEqual({ status: "read-error", error: "storage-unavailable" });
    expect(result.current.notice).toEqual({
      kind: "error", message: "共有のローカル情報を保存できませんでした。",
    });
  });

  it("公開を待つ間に渡すストレージを替えると、新しいストレージに書く", async () => {
    const before = createRecordingStorage({ initial });
    const after = createRecordingStorage();
    await publishWhile({ getStorage: () => before.storage }, { getStorage: () => after.storage });
    expect(readShareLocalMeta(after.storage, "map-1")).toEqual({
      status: "present", value: { ...EXISTING_META, lastPublishedAt: timestamp },
    });
    expect(before.entries()).toEqual(initial);
  });

  it("公開を待つ間にマップを切り替えても、始めたマップの記録だけを書く", async () => {
    const { storage } = createRecordingStorage({
      initial: storedMeta({ "map-1": EXISTING_META, "map-2": OTHER_META }),
    });
    await publishWhile({ getStorage: () => storage }, { mapId: "map-2" });
    expect(readShareLocalMeta(storage, "map-1")).toEqual({
      status: "present", value: { ...EXISTING_META, lastPublishedAt: timestamp },
    });
    expect(readShareLocalMeta(storage, "map-2")).toEqual({ status: "present", value: OTHER_META });
  });

  it.each([
    { name: "公開", run: (share: Share) => share.onPublish() },
    { name: "リンクの発行", run: (share: Share) => share.onCreateLink() },
    { name: "共有の解除", run: (share: Share) => share.onDeleteShare() },
  ])("未共有で未ログインなら not-shared を返す（$name）", async ({ run }) => {
    const { storage } = createRecordingStorage();
    const { result } = setup({ shareSession: null, getStorage: () => storage });
    const outcome = await act(async () => run(result.current));
    expect(outcome).toEqual({ ok: false, reason: "not-shared" });
    expect(result.current.notice).toEqual({
      kind: "error", message: "このマップはまだ共有されていません。",
    });
    expect(result.current.busy).toBe(false);
  });
});

describe("useMapEditorShare の共有の一覧", () => {
  const updatedItem = { ...listItem, updatedAt: timestamp };
  const listMaps: ShareApiClient["listMaps"] = async () => ({ ok: true, value: [updatedItem] });

  it("一覧を取得すると、サーバーの値を localMeta とストレージに反映する", async () => {
    const { result, storage } = setup({ shareDialogOpen: true, api: createApi({ listMaps }) });
    await waitFor(() => expect(result.current.listState).toBe("ready"));
    const expected = { status: "present", value: { ...EXISTING_META, lastPublishedAt: timestamp } };
    expect(result.current.localMeta).toEqual(expected);
    expect(readShareLocalMeta(storage, "map-1")).toEqual(expected);
  });

  it("一覧の取得後の保存が容量超過なら、localMeta を変えず通知もしない", async () => {
    const { storage } = createRecordingStorage({ initial, failSetItem: () => true });
    const { result } = setup({
      shareDialogOpen: true, api: createApi({ listMaps }), getStorage: () => storage,
    });
    await waitFor(() => expect(result.current.listState).toBe("ready"));
    expect(result.current.shareList).toEqual([updatedItem]);
    expect(result.current.localMeta).toEqual({ status: "present", value: EXISTING_META });
    expect(result.current.notice).toBeNull();
  });

  it("一覧の取得を待つ間にストレージが使えなくなると、localMeta を read-error にし、通知はしない", async () => {
    type ListResult = Awaited<ReturnType<ShareApiClient["listMaps"]>>;
    let finish!: (value: ListResult) => void;
    const { result, rerender } = setup({
      shareDialogOpen: true,
      api: createApi({ listMaps: () => new Promise<ListResult>((resolve) => { finish = resolve; }) }),
    });
    expect(result.current.localMeta).toEqual({ status: "present", value: EXISTING_META });
    rerender({ getStorage: () => null });
    await act(async () => finish({ ok: true, value: [updatedItem] }));
    expect(result.current.listState).toBe("ready");
    expect(result.current.localMeta).toEqual({ status: "read-error", error: "storage-unavailable" });
    expect(result.current.notice).toBeNull();
  });

  it("リンクを失効すると、一覧のそのリンクを失効済みにする", async () => {
    const { result } = setup({ shareDialogOpen: true, api: createApi({ listMaps }) });
    await waitFor(() => expect(result.current.listState).toBe("ready"));
    expect(result.current.shareList[0]?.links[0]?.revokedAt).toBeNull();
    await act(async () => result.current.onRevokeLink("link"));
    expect(result.current.shareList[0]?.links[0]?.revokedAt).toEqual(expect.any(String));
  });
});
