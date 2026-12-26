import { StrictMode, useCallback, useRef, useState, type ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { RELOAD_NOT_APPLIED_MESSAGE } from "@/domain/mapLibrary/mapConflictMessages";
import { AUTO_SAVE_FAILURE_MESSAGE } from "@/domain/mapLibrary/mapLibraryMessages";
import { MAP_AUTOSAVE_DEBOUNCE_MS } from "@/hooks/useMapStorageAutoSave";
import {
  useMapPersistence as useMapPersistenceImpl,
  type UseMapPersistenceOptions,
} from "@/hooks/useMapPersistence";
import type { Node } from "@/types/node";
import type { NodeLayoutMode } from "@/types/nodeLayout";
import type { NodeMapState } from "@/types/nodeMapState";
import { createTestNode } from "@/testing/createTestNode";
import { createTestStorageSession } from "@/testing/createTestStorageSession";
import { encodeMapDocumentJson } from "@/domain/persistence/mapDocumentCodec";

jest.mock("@/domain/persistence/mapDocumentCodec", () => {
  const actual = jest.requireActual("@/domain/persistence/mapDocumentCodec");
  return {
    ...actual,
    encodeMapDocumentJson: jest.fn((...args: unknown[]) => actual.encodeMapDocumentJson(...args)),
  };
});

type PersistenceHarnessProps = Omit<UseMapPersistenceOptions, "getPresent" | "getContentRevision"> & {
  nodes: readonly Node[];
  layoutMode: NodeLayoutMode;
  /** 内容を変えずに世代だけ進める（undo 相当） */
  contentNonce?: number;
  /** false のとき replace は世代を進めない（リサイズ中の no-op） */
  acceptReplaceRef?: { current: boolean };
};

function presentFrom(props: PersistenceHarnessProps): NodeMapState {
  return {
    nodes: [...props.nodes],
    layoutMode: props.layoutMode,
  };
}

function useMapPersistence(props: PersistenceHarnessProps) {
  const { replaceMap: onReplaceMap, contentNonce, acceptReplaceRef } = props;
  const presentRef = useRef<NodeMapState>(presentFrom(props));
  const revisionRef = useRef(1);
  const seenPropsRef = useRef<string | null>(null);
  const fingerprint = JSON.stringify({
    nodes: props.nodes,
    layoutMode: props.layoutMode,
    contentNonce: contentNonce ?? 0,
  });
  // 被テストの hook は同じ描画で getPresent / getContentRevision を読む。親の effect は子より遅く、値が古くなる。
  /* eslint-disable react-hooks/refs -- テストハーネスが同じ描画の最新値を ref に写す */
  if (seenPropsRef.current === null) {
    seenPropsRef.current = fingerprint;
  } else if (seenPropsRef.current !== fingerprint) {
    seenPropsRef.current = fingerprint;
    revisionRef.current += 1;
  }
  presentRef.current = presentFrom(props);
  /* eslint-enable react-hooks/refs */
  const replaceMap = useCallback((state: NodeMapState) => {
    if (acceptReplaceRef && !acceptReplaceRef.current) {
      onReplaceMap(state);
      return;
    }
    revisionRef.current += 1;
    presentRef.current = state;
    seenPropsRef.current = JSON.stringify({
      nodes: state.nodes,
      layoutMode: state.layoutMode,
      contentNonce: contentNonce ?? 0,
    });
    onReplaceMap(state);
  }, [onReplaceMap, contentNonce, acceptReplaceRef]);
  const getPresent = useCallback(() => presentRef.current, []);
  const getContentRevision = useCallback(() => revisionRef.current, []);
  return useMapPersistenceImpl({
    ...props,
    getPresent,
    getContentRevision,
    replaceMap,
  });
}

const storedMapJson = `{
  "version": 1,
  "layoutMode": "auto",
  "nodes": [
    {
      "id": 10,
      "parentId": null,
      "x": 20,
      "y": 30,
      "width": 160,
      "height": 64,
      "label": "保存済み"
    }
  ]
}\n`;

const mapBJson = `{
  "version": 3,
  "layoutMode": "manual",
  "nodes": [
    {
      "id": 1,
      "parentId": null,
      "x": 10,
      "y": 20,
      "width": 160,
      "height": 64,
      "label": "B",
      "importance": "medium"
    }
  ]
}\n`;

const mapCJson = `{
  "version": 3,
  "layoutMode": "manual",
  "nodes": [
    {
      "id": 1,
      "parentId": null,
      "x": 10,
      "y": 20,
      "width": 160,
      "height": 64,
      "label": "C",
      "importance": "medium"
    }
  ]
}\n`;

const mapAJson = `{
  "version": 3,
  "layoutMode": "manual",
  "nodes": [
    {
      "id": 1,
      "parentId": null,
      "x": 10,
      "y": 20,
      "width": 160,
      "height": 64,
      "label": "A",
      "importance": "medium"
    }
  ]
}\n`;

function node(label: string): Node {
  return createTestNode({
    x: 10,
    y: 20,
    width: 160,
    height: 64,
    label,
  });
}

describe("useMapPersistence", () => {
  it("最新 editor JSON と初回失敗後の保存実績を session に登録する", () => {
    const storage = createTestStorageSession({ initialJson: "{" });
    const { rerender, unmount } = renderHook(
      ({ nodes }) => useMapPersistence({
        nodes,
        layoutMode: "manual",
        replaceMap: jest.fn(),
        storageSession: storage.session,
        storageMode: "persistent",
        mapName: "旅行",
      }),
      { initialProps: { nodes: [] as Node[] } },
    );
    expect(storage.registeredFlushCount()).toBe(1);
    expect(storage.session.readBackupSnapshot()).toMatchObject({
      hydrated: true, restoreOrigin: "failed", hasSavedBodyThisMount: false,
    });
    expect(storage.session.readBackupSnapshot()?.json).toContain('"nodes": []');
    expect(storage.session.readBody()).toEqual({ ok: true, value: "{" });
    expect(storage.callRegisteredFlush()).toEqual({ status: "unchanged" });
    expect(storage.session.readBackupSnapshot()?.hasSavedBodyThisMount).toBe(false);

    storage.setWriteOutcome("failed");
    rerender({ nodes: [node("A")] });
    act(() => { expect(storage.callRegisteredFlush().status).toBe("failed"); });
    expect(storage.session.readBackupSnapshot()?.hasSavedBodyThisMount).toBe(false);
    storage.setWriteOutcome("saved");
    act(() => { expect(storage.callRegisteredFlush()).toEqual({ status: "saved" }); });
    expect(storage.session.readBackupSnapshot()?.hasSavedBodyThisMount).toBe(true);

    rerender({ nodes: [node("B")] });
    expect(JSON.parse(storage.session.readBackupSnapshot()!.json).nodes[0].label).toBe("B");
    expect(storage.session.readBackupSnapshot()?.hasSavedBodyThisMount).toBe(true);
    storage.setWriteOutcome("failed");
    act(() => { expect(storage.callRegisteredFlush().status).toBe("failed"); });
    expect(storage.session.readBackupSnapshot()?.hasSavedBodyThisMount).toBe(true);
    unmount();
    expect(storage.registeredFlushCount()).toBe(0);
    expect(storage.callRegisteredFlush()).toEqual({ status: "unchanged" });
    expect(storage.session.readBackupSnapshot()).toBeNull();
  });

  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe("初期復元", () => {
    it("保存値がない場合は現在の空マップを維持して自動保存しない", () => {
      const storage = createTestStorageSession({ initialJson: null });
      const replaceMap = jest.fn();

      renderHook(() => useMapPersistence({
        nodes: [],
        layoutMode: "manual",
        replaceMap,
        storageSession: storage.session,
        storageMode: "persistent",
        mapName: "旅行",
      }));
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));

      expect(replaceMap).not.toHaveBeenCalled();
      expect(storage.writes).toEqual([]);
    });

    it.each([
      ["persistent", "beforeSave"],
      ["protected", "protected"],
    ] as const)("本体なしで %s の保存状態を返す", (storageMode, expected) => {
      const storage = createTestStorageSession({ initialJson: null });
      const { result } = renderHook(() => useMapPersistence({
        nodes: [],
        layoutMode: "manual",
        replaceMap: jest.fn(),
        storageSession: storage.session,
        storageMode,
        mapName: "旅行",
      }));
      expect(result.current.saveStatus).toBe(expected);
    });

    it("V2保存値の表記差だけでは書き戻さない", () => {
      const storage = createTestStorageSession({
        initialJson: '{"nodes":[],"layoutMode":"manual","version":2}',
      });
      const { result } = renderHook(() => useMapPersistence({
        nodes: [],
        layoutMode: "manual",
        replaceMap: jest.fn(),
        storageSession: storage.session,
        storageMode: "persistent",
        mapName: "旅行",
      }));

      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
      expect(storage.writes).toEqual([]);
      expect(result.current.saveStatus).toBe("saved");
    });

    it("検証済みの保存値を一度だけ復元する", () => {
      const storage = createTestStorageSession({ initialJson: storedMapJson });
      const replaceMap = jest.fn();
      const wrapper = ({ children }: { children: ReactNode }) => (
        <StrictMode>{children}</StrictMode>
      );

      renderHook(() => useMapPersistence({
        nodes: [],
        layoutMode: "manual",
        replaceMap,
        storageSession: storage.session,
        storageMode: "persistent",
        mapName: "旅行",
      }), { wrapper });

      expect(replaceMap).toHaveBeenCalledTimes(1);
      expect(replaceMap).toHaveBeenCalledWith({
        layoutMode: "auto",
        nodes: [{
          id: 10,
          parentId: null,
          x: 20,
          y: 30,
          width: 160,
          height: 64,
          label: "保存済み",
          importance: "medium" as const,
        }],
      });
    });

    it("壊れた保存値を空マップで上書きしない", () => {
      const storage = createTestStorageSession({ initialJson: "{broken" });
      const replaceMap = jest.fn();
      const { result } = renderHook(() => useMapPersistence({
        nodes: [],
        layoutMode: "manual",
        replaceMap,
        storageSession: storage.session,
        storageMode: "persistent",
        mapName: "旅行",
      }));
      expect(result.current.hydrated).toBe(true);
      expect(result.current.saveStatus).toBe("restoreFailed");
      expect(replaceMap).not.toHaveBeenCalled();
      expect(storage.callRegisteredFlush()).toEqual({ status: "unchanged" });
      expect(storage.writes).toEqual([]);
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));

      expect(storage.writes).toEqual([]);
      expect(result.current.notice).toEqual({
        kind: "warning",
        message: "保存データを復元できませんでした。空のマップで開始します。",
      });
    });

    it("Storage読み取り例外を警告へ変換して現在状態を維持する", () => {
      const storage = createTestStorageSession({
        readError: "ブラウザの保存データを読み取れませんでした。",
      });
      const replaceMap = jest.fn();
      const { result } = renderHook(() => useMapPersistence({
        nodes: [node("現在")],
        layoutMode: "manual",
        replaceMap,
        storageSession: storage.session,
        storageMode: "persistent",
        mapName: "旅行",
      }));

      expect(replaceMap).not.toHaveBeenCalled();
      expect(result.current.notice?.kind).toBe("warning");
      expect(storage.writes).toEqual([]);
    });

    it("storageSessionのreadBodyの内容を復元する", () => {
      const storage = createTestStorageSession({ initialJson: mapBJson });
      const replaceMap = jest.fn();

      renderHook(() => useMapPersistence({
        nodes: [],
        layoutMode: "manual",
        replaceMap,
        storageSession: storage.session,
        storageMode: "persistent",
        mapName: "旅行",
      }));

      expect(replaceMap).toHaveBeenCalledTimes(1);
      expect(replaceMap).toHaveBeenCalledWith({
        layoutMode: "manual",
        nodes: [node("B")],
      });
    });

    it("V1復元済みスナップショットを300ms後にV3で書き戻す", () => {
      const storage = createTestStorageSession({ initialJson: storedMapJson });

      const { rerender } = renderHook(
        ({ nodes }) => useMapPersistence({
          nodes,
          layoutMode: nodes.length === 0 ? "manual" : "auto",
          replaceMap: jest.fn(),
          storageSession: storage.session,
          storageMode: "persistent",
          mapName: "旅行",
        }),
        { initialProps: { nodes: [] as Node[] } },
      );
      rerender({ nodes: [{
        id: 10,
        parentId: null,
        x: 20,
        y: 30,
        width: 160,
        height: 64,
        label: "保存済み",
        importance: "medium" as const,
      }] });
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS - 1));
      expect(storage.writes).toEqual([]);
      act(() => jest.advanceTimersByTime(1));

      expect(storage.writes).toEqual([`{
  "version": 3,
  "layoutMode": "auto",
  "nodes": [
    {
      "id": 10,
      "parentId": null,
      "x": 20,
      "y": 30,
      "width": 160,
      "height": 64,
      "label": "保存済み",
      "importance": "medium"
    }
  ]
}\n`]);
    });
  });

  describe("自動保存", () => {
    it("連続変更から300ms後に最新スナップショットだけを保存する", () => {
      const storage = createTestStorageSession({ initialJson: null });
      const { rerender } = renderHook(
        ({ label }) => useMapPersistence({
          nodes: [node(label)],
          layoutMode: "manual",
          replaceMap: jest.fn(),
          storageSession: storage.session,
        storageMode: "persistent",
          mapName: "旅行",
        }),
        { initialProps: { label: "A" } },
      );

      rerender({ label: "B" });
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS - 100));
      rerender({ label: "C" });
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS - 1));
      expect(storage.writes).toEqual([]);

      act(() => jest.advanceTimersByTime(1));
      expect(storage.writes).toEqual([mapCJson]);
    });

    it("unmount時に保留中の保存を破棄する", () => {
      const storage = createTestStorageSession({ initialJson: null });
      const { rerender, unmount } = renderHook(
        ({ label }) => useMapPersistence({
          nodes: [node(label)],
          layoutMode: "manual",
          replaceMap: jest.fn(),
          storageSession: storage.session,
        storageMode: "persistent",
          mapName: "旅行",
        }),
        { initialProps: { label: "A" } },
      );

      rerender({ label: "B" });
      unmount();
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));

      expect(storage.writes).toEqual([]);
    });

    it("AからBを保存後にAへ戻した変更も保存する", () => {
      const storage = createTestStorageSession({ initialJson: null });
      const { rerender } = renderHook(
        ({ label }) => useMapPersistence({
          nodes: [node(label)],
          layoutMode: "manual",
          replaceMap: jest.fn(),
          storageSession: storage.session,
        storageMode: "persistent",
          mapName: "旅行",
        }),
        { initialProps: { label: "A" } },
      );

      rerender({ label: "B" });
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
      rerender({ label: "A" });
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));

      expect(storage.writes).toEqual([mapBJson, mapAJson]);
    });

    it("保存失敗を通知し同じ内容への再変更で再試行する", () => {
      const storage = createTestStorageSession({ initialJson: null });
      storage.setWriteOutcome("failed");
      const { result, rerender } = renderHook(
        ({ label }) => useMapPersistence({
          nodes: [node(label)],
          layoutMode: "manual",
          replaceMap: jest.fn(),
          storageSession: storage.session,
        storageMode: "persistent",
          mapName: "旅行",
        }),
        { initialProps: { label: "A" } },
      );

      rerender({ label: "B" });
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
      expect(result.current.notice).toEqual({
        kind: "error",
        message: AUTO_SAVE_FAILURE_MESSAGE,
      });
      expect(storage.writes).toEqual([]);

      storage.setWriteOutcome("saved");
      rerender({ label: "A" });
      rerender({ label: "B" });
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));

      expect(storage.writes).toEqual([mapBJson]);
    });
  });

  describe("保存待ちの flush", () => {
    it("登録した flush は保存待ちを同期保存し、再実行やタイマーで重複保存しない", () => {
      const storage = createTestStorageSession();
      const { rerender } = renderHook(
        ({ label }) => useMapPersistence({
          nodes: [node(label)],
          layoutMode: "manual",
          replaceMap: jest.fn(),
          storageSession: storage.session,
          storageMode: "persistent",
          mapName: "旅行",
        }),
        { initialProps: { label: "A" } },
      );

      rerender({ label: "B" });
      act(() => { expect(storage.callRegisteredFlush()).toEqual({ status: "saved" }); });
      expect(storage.writes).toEqual([mapBJson]);
      expect(storage.callRegisteredFlush()).toEqual({ status: "unchanged" });
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
      expect(storage.writes).toEqual([mapBJson]);
    });

    it("flush の保存に成功したら自動保存の失敗の通知を消す", () => {
      const storage = createTestStorageSession({ initialJson: null });
      storage.setWriteOutcome("failed");
      const { result, rerender } = renderHook(
        ({ label }) => useMapPersistence({
          nodes: [node(label)],
          layoutMode: "manual",
          replaceMap: jest.fn(),
          storageSession: storage.session,
        storageMode: "persistent",
          mapName: "旅行",
        }),
        { initialProps: { label: "A" } },
      );

      rerender({ label: "B" });
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
      expect(result.current.notice).toEqual({
        kind: "error",
        message: AUTO_SAVE_FAILURE_MESSAGE,
      });

      storage.setWriteOutcome("saved");
      let flushed: unknown;
      act(() => {
        flushed = storage.callRegisteredFlush();
      });

      expect(flushed).toEqual({ status: "saved" });
      expect(storage.writes).toEqual([mapBJson]);
      expect(result.current.notice).toBeNull();
    });

    it("flush の保存に成功しても JSON 読み込みの通知は残す", async () => {
      const storage = createTestStorageSession({ initialJson: null });
      const readFile = jest.fn().mockResolvedValue({
        ok: true,
        value: mapAJson,
      });
      const { result } = renderHook(() => useMapPersistence({
        nodes: [node("A")],
        layoutMode: "manual",
        replaceMap: jest.fn(),
        storageSession: storage.session,
        storageMode: "persistent",
        mapName: "旅行",
        readFile,
      }));

      await act(async () => result.current.importJsonFile(new File([], "map.json")));
      expect(result.current.notice).toEqual({
        kind: "status",
        message: "マップを読み込みました。",
      });

      let flushed: unknown;
      act(() => {
        flushed = storage.callRegisteredFlush();
      });

      expect(flushed).toEqual({ status: "saved" });
      expect(storage.writes).toEqual([mapAJson]);
      expect(result.current.notice).toEqual({
        kind: "status",
        message: "マップを読み込みました。",
      });
    });
  });

  describe("JSON入出力", () => {
    it("現在のスナップショットを書き出して成功を通知する", () => {
      const downloadJson = jest.fn();
      const { result } = renderHook(() => useMapPersistence({
        nodes: [node("A")],
        layoutMode: "manual",
        replaceMap: jest.fn(),
        storageSession: createTestStorageSession().session,
        storageMode: "persistent",
        mapName: "旅行",
        downloadJson,
      }));

      act(() => result.current.exportJson());

      expect(downloadJson).toHaveBeenCalledWith(mapAJson, "旅行");
      expect(result.current.notice).toEqual({
        kind: "status",
        message: "JSONファイルを書き出しました。",
      });
    });

    it("書き出し例外をエラー通知へ変換する", () => {
      const downloadJson = jest.fn(() => {
        throw new Error("download failed");
      });
      const { result } = renderHook(() => useMapPersistence({
        nodes: [],
        layoutMode: "manual",
        replaceMap: jest.fn(),
        storageSession: createTestStorageSession().session,
        storageMode: "persistent",
        mapName: "旅行",
        downloadJson,
      }));

      act(() => result.current.exportJson());

      expect(result.current.notice).toEqual({
        kind: "error",
        message: "JSONファイルを書き出せませんでした。",
      });
    });

    it("検証済みファイルだけでマップ全体を置き換える", async () => {
      const file = new File([], "map.json", { type: "application/json" });
      const replaceMap = jest.fn();
      const readFile = jest.fn().mockResolvedValue({
        ok: true,
        value: storedMapJson,
      });
      const { result } = renderHook(() => useMapPersistence({
        nodes: [node("現在")],
        layoutMode: "manual",
        replaceMap,
        storageSession: createTestStorageSession().session,
        storageMode: "persistent",
        mapName: "旅行",
        readFile,
      }));

      await act(async () => result.current.importJsonFile(file));

      expect(replaceMap).toHaveBeenCalledTimes(1);
      expect(replaceMap).toHaveBeenCalledWith({
        layoutMode: "auto",
        nodes: [{
          id: 10,
          parentId: null,
          x: 20,
          y: 30,
          width: 160,
          height: 64,
          label: "保存済み",
          importance: "medium" as const,
        }],
      });
      expect(result.current.notice).toEqual({
        kind: "status",
        message: "マップを読み込みました。",
      });
    });

    it("現在と同じ内容のインポートもブラウザ保存へ反映する", async () => {
      const storage = createTestStorageSession({ initialJson: null });
      const readFile = jest.fn().mockResolvedValue({
        ok: true,
        value: mapAJson,
      });
      const { result } = renderHook(() => useMapPersistence({
        nodes: [node("A")],
        layoutMode: "manual",
        replaceMap: jest.fn(),
        storageSession: storage.session,
        storageMode: "persistent",
        mapName: "旅行",
        readFile,
      }));

      await act(async () => result.current.importJsonFile(new File([], "map.json")));
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));

      expect(storage.writes).toEqual([mapAJson]);
    });

    it("ファイル読み取り失敗では現在のマップを変更しない", async () => {
      const replaceMap = jest.fn();
      const readFile = jest.fn().mockResolvedValue({
        ok: false,
        error: "JSONファイルを読み取れませんでした。",
      });
      const { result } = renderHook(() => useMapPersistence({
        nodes: [node("現在")],
        layoutMode: "manual",
        replaceMap,
        storageSession: createTestStorageSession().session,
        storageMode: "persistent",
        mapName: "旅行",
        readFile,
      }));

      await act(async () => result.current.importJsonFile(new File([], "map.json")));

      expect(replaceMap).not.toHaveBeenCalled();
      expect(result.current.notice).toEqual({
        kind: "error",
        message: "JSONファイルを読み取れませんでした。現在のマップは変更されていません。",
      });
    });

    it("ファイル読み取り例外でも現在のマップを変更しない", async () => {
      const replaceMap = jest.fn();
      const readFile = jest.fn().mockRejectedValue(new Error("read failed"));
      const { result } = renderHook(() => useMapPersistence({
        nodes: [node("現在")],
        layoutMode: "manual",
        replaceMap,
        storageSession: createTestStorageSession().session,
        storageMode: "persistent",
        mapName: "旅行",
        readFile,
      }));

      await act(async () => result.current.importJsonFile(new File([], "map.json")));

      expect(replaceMap).not.toHaveBeenCalled();
      expect(result.current.notice).toEqual({
        kind: "error",
        message: "JSONファイルを読み取れませんでした。現在のマップは変更されていません。",
      });
    });

    it("不正JSONでは現在のマップを変更しない", async () => {
      const replaceMap = jest.fn();
      const readFile = jest.fn().mockResolvedValue({
        ok: true,
        value: "{broken",
      });
      const { result } = renderHook(() => useMapPersistence({
        nodes: [node("現在")],
        layoutMode: "manual",
        replaceMap,
        storageSession: createTestStorageSession().session,
        storageMode: "persistent",
        mapName: "旅行",
        readFile,
      }));

      await act(async () => result.current.importJsonFile(new File([], "map.json")));

      expect(replaceMap).not.toHaveBeenCalled();
      expect(result.current.notice).toEqual({
        kind: "error",
        message: "JSONを解析できませんでした。現在のマップは変更されていません。",
      });
    });

    it("hasPendingEdits を公開し未保存編集の有無を反映する", () => {
      const storage = createTestStorageSession();
      const { result, rerender } = renderHook(
        ({ nodes }) =>
          useMapPersistence({
            nodes,
            layoutMode: "manual",
            replaceMap: jest.fn(),
            storageSession: storage.session,
            storageMode: "persistent",
            mapName: "旅行",
          }),
        { initialProps: { nodes: [] as Node[] } },
      );

      expect(result.current.hasPendingEdits).toBe(false);

      rerender({ nodes: [node("新ノード")] });
      expect(result.current.hasPendingEdits).toBe(true);
    });

    it("保存済みマップでマウント後に nodes を空配列に変更した際にも hasPendingEdits が true を維持すること", () => {
      const savedV3 = `{
  "version": 3,
  "layoutMode": "auto",
  "nodes": [
    {
      "id": 10,
      "parentId": null,
      "x": 20,
      "y": 30,
      "width": 160,
      "height": 64,
      "label": "保存済み",
      "importance": "medium"
    }
  ]
}\n`;
      const storage = createTestStorageSession({ initialJson: savedV3 });
      let currentSetNodes: ((nodes: readonly Node[]) => void) | null = null;
      const { result } = renderHook(() => {
        const [nodes, setNodes] = useState<readonly Node[]>([]);
        currentSetNodes = setNodes;
        return useMapPersistence({
          nodes,
          layoutMode: "auto",
          replaceMap: (state) => setNodes(state.nodes),
          storageSession: storage.session,
          storageMode: "persistent",
          mapName: "旅行",
        });
      });

      // 復元が反映されて保存済みスナップショットと一致するため hasPendingEdits は false
      expect(result.current.hasPendingEdits).toBe(false);

      // ノードが全削除された場合、isPendingRestoration に戻らず hasPendingEdits が true になる
      act(() => {
        currentSetNodes?.([]);
      });
      expect(result.current.hasPendingEdits).toBe(true);
    });

    it("空マップ（ノード0件）で復元後にレイアウトモードのみを変更した際にも hasPendingEdits が true になること", () => {
      const emptyMapJson = `{
  "version": 3,
  "layoutMode": "manual",
  "nodes": []
}\n`;
      const storage = createTestStorageSession({ initialJson: emptyMapJson });
      const replaceMap = jest.fn();
      const { result, rerender } = renderHook(
        ({ layoutMode }) =>
          useMapPersistence({
            nodes: [],
            layoutMode,
            replaceMap,
            storageSession: storage.session,
            storageMode: "persistent",
            mapName: "旅行",
          }),
        { initialProps: { layoutMode: "manual" as NodeLayoutMode } },
      );

      // 復元完了後は保存済みスナップショットと一致するため hasPendingEdits は false
      expect(result.current.hasPendingEdits).toBe(false);
      expect(replaceMap).toHaveBeenCalledTimes(1);
      expect(replaceMap).toHaveBeenCalledWith({
        layoutMode: "manual",
        nodes: [],
      });

      // ノードが0件のままレイアウトモードのみを変更した場合でも hasPendingEdits が true になる
      rerender({ layoutMode: "auto" });
      expect(result.current.hasPendingEdits).toBe(true);
    });

    it("conflictState と onWriteConflict を正しく中継する", () => {
      const storage = createTestStorageSession();
      const onWriteConflict = jest.fn();
      const { result } = renderHook(() =>
        useMapPersistence({
          nodes: [],
          layoutMode: "manual",
          replaceMap: jest.fn(),
          storageSession: storage.session,
          storageMode: "persistent",
          mapName: "旅行",
          conflictState: "conflict",
          onWriteConflict,
        }),
      );

      expect(result.current.saveStatus).toBe("conflict");
    });

    it("rebaseSnapshot を呼ぶと storageSession.rebaseSnapshot と autoSave の基準値が更新される", () => {
      const storage = createTestStorageSession();
      const { result, rerender } = renderHook(
        ({ label }) =>
          useMapPersistence({
            nodes: [node(label)],
            layoutMode: "manual",
            replaceMap: jest.fn(),
            storageSession: storage.session,
            storageMode: "persistent",
            mapName: "旅行",
          }),
        { initialProps: { label: "A" } },
      );

      rerender({ label: "B" });
      expect(result.current.hasPendingEdits).toBe(true);

      act(() => {
        result.current.rebaseSnapshot(mapBJson);
      });

      expect(storage.session.rebaseSnapshot).toHaveBeenCalledWith(mapBJson);
      expect(result.current.hasPendingEdits).toBe(false);
    });

    it("競合制御の状態とハンドラ群を公開し外部イベントと再読込を処理する", () => {
      const storage = createTestStorageSession({ initialJson: mapAJson });
      const replaceMap = jest.fn();
      const { result, rerender } = renderHook(
        ({ label }) =>
          useMapPersistence({
            nodes: [node(label)],
            layoutMode: "manual",
            replaceMap,
            storageSession: storage.session,
            storageMode: "persistent",
            mapName: "旅行",
          }),
        { initialProps: { label: "A" } },
      );

      // 初期状態
      expect(result.current.conflictState).toBe("none");
      expect(result.current.isConfirmOpen).toBe(false);
      expect(result.current.conflictActionNotice).toBeNull();

      // 編集発生
      rerender({ label: "B" });
      expect(result.current.hasPendingEdits).toBe(true);

      // 未保存編集がある状態で最新読込を押すと確認モーダルが開く
      act(() => {
        result.current.handleReloadExternal();
      });
      expect(result.current.isConfirmOpen).toBe(true);

      act(() => {
        result.current.handleCancelConfirm();
      });
      expect(result.current.isConfirmOpen).toBe(false);
    });

    it("置換が反映されない再読込は、一度採用したあとでも基準と未保存を動かさない", () => {
      const acceptReplaceRef = { current: true };
      const storage = createTestStorageSession({ initialJson: mapAJson });
      const replaceMap = jest.fn();
      const { result, rerender } = renderHook(
        ({ label }) =>
          useMapPersistence({
            nodes: [node(label)],
            layoutMode: "manual",
            replaceMap,
            acceptReplaceRef,
            storageSession: storage.session,
            storageMode: "persistent",
            mapName: "旅行",
          }),
        { initialProps: { label: "A" } },
      );

      rerender({ label: "B" });
      expect(result.current.hasPendingEdits).toBe(true);

      act(() => {
        result.current.handleReloadExternal();
      });
      act(() => {
        result.current.handleConfirmReload();
      });
      expect(storage.session.rebaseSnapshot).toHaveBeenCalledTimes(1);

      rerender({ label: "C" });
      expect(result.current.hasPendingEdits).toBe(true);
      acceptReplaceRef.current = false;
      act(() => {
        result.current.handleReloadExternal();
      });
      act(() => {
        result.current.handleConfirmReload();
      });

      expect(storage.session.rebaseSnapshot).toHaveBeenCalledTimes(1);
      expect(result.current.hasPendingEdits).toBe(true);
      expect(result.current.isConfirmOpen).toBe(false);
      expect(result.current.conflictActionNotice).toEqual({
        kind: "error",
        message: RELOAD_NOT_APPLIED_MESSAGE,
      });
    });

    it("hydrated を公開し、初回復元前は false・復元完了後は true を返す", () => {
      const storage = createTestStorageSession({ initialJson: mapAJson });
      const hydratedHistory: boolean[] = [];

      const { result } = renderHook(() => {
        const persistence = useMapPersistence({
          nodes: [],
          layoutMode: "manual",
          replaceMap: jest.fn(),
          storageSession: storage.session,
          storageMode: "persistent",
          mapName: "旅行",
        });
        hydratedHistory.push(persistence.hydrated);
        return persistence;
      });

      expect(hydratedHistory[0]).toBe(false);
      expect(result.current.hydrated).toBe(true);
    });
  });

  describe("遅延シリアライズ", () => {
    it("プレビュー相当では serialize せず、デバウンス後に 1 回以上走る", () => {
      const storage = createTestStorageSession({ initialJson: null });
      const { rerender } = renderHook(
        ({ label }: { label: string }) => useMapPersistence({
          nodes: [node(label)],
          layoutMode: "manual",
          replaceMap: jest.fn(),
          storageSession: storage.session,
          storageMode: "persistent",
          mapName: "旅行",
        }),
        { initialProps: { label: "A" } },
      );
      (encodeMapDocumentJson as jest.Mock).mockClear();

      rerender({ label: "B" });
      rerender({ label: "C" });
      rerender({ label: "D" });
      expect(encodeMapDocumentJson).not.toHaveBeenCalled();

      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
      expect(encodeMapDocumentJson).toHaveBeenCalled();
      expect(storage.writes).toHaveLength(1);
      expect(storage.writes[0]).toContain('"label": "D"');
    });

    it("バックアップは登録時ではなく読んだ時点の present をシリアライズする", () => {
      const storage = createTestStorageSession({ initialJson: null });
      const { rerender } = renderHook(
        ({ label }: { label: string }) => useMapPersistence({
          nodes: [node(label)],
          layoutMode: "manual",
          replaceMap: jest.fn(),
          storageSession: storage.session,
          storageMode: "persistent",
          mapName: "旅行",
        }),
        { initialProps: { label: "A" } },
      );
      rerender({ label: "B" });
      (encodeMapDocumentJson as jest.Mock).mockClear();
      expect(JSON.parse(storage.session.readBackupSnapshot()!.json).nodes[0].label).toBe("B");
      expect(encodeMapDocumentJson).toHaveBeenCalledTimes(1);
    });

    it("保存後に内容が同じでも世代が進むと pending のまま", () => {
      const storage = createTestStorageSession({ initialJson: null });
      const { result, rerender } = renderHook(
        ({ label, contentNonce }: { label: string; contentNonce: number }) => useMapPersistence({
          nodes: [node(label)],
          layoutMode: "manual",
          contentNonce,
          replaceMap: jest.fn(),
          storageSession: storage.session,
          storageMode: "persistent",
          mapName: "旅行",
        }),
        { initialProps: { label: "A", contentNonce: 0 } },
      );
      rerender({ label: "B", contentNonce: 0 });
      act(() => jest.advanceTimersByTime(MAP_AUTOSAVE_DEBOUNCE_MS));
      expect(result.current.hasPendingEdits).toBe(false);

      rerender({ label: "B", contentNonce: 1 });
      expect(result.current.hasPendingEdits).toBe(true);
      expect(result.current.saveStatus).toBe("pending");
    });

  });
});
