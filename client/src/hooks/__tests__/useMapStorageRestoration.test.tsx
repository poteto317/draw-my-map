import { renderHook } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import {
  shouldAlignConfirmedBaseline,
  useMapStorageRestoration,
} from "@/hooks/useMapStorageRestoration";
import { createTestStorageSession } from "@/testing/createTestStorageSession";
import type { NodeMapState } from "@/types/nodeMapState";

const legacyMapJson = `{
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

describe("shouldAlignConfirmedBaseline", () => {
  const decoded: NodeMapState = { layoutMode: "manual", nodes: [] };

  it("V1 は内容が同じでも揃えない", () => {
    expect(shouldAlignConfirmedBaseline(1, decoded, decoded)).toBe(false);
  });

  it("present 未指定の V2/V3 は揃える", () => {
    expect(shouldAlignConfirmedBaseline(2, decoded, undefined)).toBe(true);
    expect(shouldAlignConfirmedBaseline(3, decoded, undefined)).toBe(true);
  });

  it("復元後の present がディスクと違うときは揃えない", () => {
    const grown: NodeMapState = { layoutMode: "manual", nodes: [], treeDirection: "tb" };
    expect(shouldAlignConfirmedBaseline(3, decoded, grown)).toBe(false);
  });

  it("復元後の present がディスクと同じときは揃える", () => {
    expect(shouldAlignConfirmedBaseline(3, decoded, { layoutMode: "manual", nodes: [] })).toBe(true);
  });
});

describe("useMapStorageRestoration", () => {
  it("effect前の初期状態は未復元で由来がない", () => {
    function Probe() {
      const restoration = useMapStorageRestoration({
        getContentRevision: () => 1,
        replaceMap: jest.fn(),
        publishNotice: jest.fn(),
        readBody: createTestStorageSession({ initialJson: null }).session.readBody,
      });
      return <div
        data-hydrated={String(restoration.hydrated)}
        data-revision={String(restoration.initialPersistedContentRevision)}
        data-origin={String(restoration.restoreOrigin)}
        data-align={String(restoration.alignConfirmedBaseline)}
      />;
    }
    const markup = renderToString(<Probe />);
    expect(markup).toContain('data-hydrated="false"');
    expect(markup).toContain('data-revision="null"');
    expect(markup).toContain('data-origin="null"');
    expect(markup).toContain('data-align="false"');
  });

  it("V1保存値は置換後の世代を基準にし、confirmed には揃えない", () => {
    let revision = 4;
    const replaceMap = jest.fn(() => {
      revision += 1;
    });
    const { result } = renderHook(() => useMapStorageRestoration({
      getContentRevision: () => revision,
      replaceMap,
      publishNotice: jest.fn(),
      readBody: createTestStorageSession({ initialJson: legacyMapJson }).session.readBody,
    }));

    expect(result.current).toEqual({
      hydrated: true,
      initialPersistedContentRevision: 5,
      restoreOrigin: "restored",
      alignConfirmedBaseline: false,
    });
    expect(replaceMap).toHaveBeenCalledWith({
      layoutMode: "auto",
      nodes: [expect.objectContaining({ id: 10, importance: "medium" })],
    });
  });

  it("V3 の relations/groups を replaceMap に渡す", () => {
    const storedJson = JSON.stringify({
      version: 3,
      layoutMode: "manual",
      nodes: [
        { id: 1, parentId: null, x: 0, y: 0, width: 100, height: 40, label: "a", importance: "medium" },
        { id: 2, parentId: 1, x: 120, y: 0, width: 80, height: 30, label: "b", importance: "medium" },
      ],
      relations: [{ id: 10, fromId: 1, toId: 2, kind: "related", directed: false }],
      groups: [{ id: 20, nodeIds: [1, 2], label: "g" }],
    });
    const replaceMap = jest.fn();
    renderHook(() => useMapStorageRestoration({
      getContentRevision: () => 1,
      replaceMap,
      publishNotice: jest.fn(),
      readBody: createTestStorageSession({ initialJson: storedJson }).session.readBody,
    }));

    expect(replaceMap).toHaveBeenCalledWith({
      layoutMode: "manual",
      nodes: [
        expect.objectContaining({ id: 1 }),
        expect.objectContaining({ id: 2 }),
      ],
      relations: [{ id: 10, fromId: 1, toId: 2, kind: "related", directed: false }],
      groups: [{ id: 20, nodeIds: [1, 2], label: "g" }],
    });
  });

  it.each([2, 3])("V%i保存値は置換後の世代を confirmed に揃える", (version) => {
    let revision = 2;
    const replaceMap = jest.fn(() => {
      revision += 1;
    });
    const storedJson = JSON.stringify({ version, layoutMode: "manual", nodes: [] });
    const publishNotice = jest.fn();
    const { result } = renderHook(() => useMapStorageRestoration({
      getContentRevision: () => revision,
      replaceMap,
      publishNotice,
      readBody: createTestStorageSession({ initialJson: storedJson }).session.readBody,
    }));

    expect(result.current).toEqual({
      hydrated: true,
      initialPersistedContentRevision: 3,
      restoreOrigin: "restored",
      alignConfirmedBaseline: true,
    });
    expect(replaceMap).toHaveBeenCalledWith({ layoutMode: "manual", nodes: [] });
    expect(publishNotice).not.toHaveBeenCalled();
  });

  it("V3 で復元後の present がディスクと違うときは確認済みに揃えない", () => {
    let revision = 2;
    const replaceMap = jest.fn(() => {
      revision += 1;
    });
    const storedJson = JSON.stringify({ version: 3, layoutMode: "manual", nodes: [] });
    const grown: NodeMapState = {
      layoutMode: "manual",
      nodes: [],
      treeDirection: "tb",
    };
    const { result } = renderHook(() => useMapStorageRestoration({
      getContentRevision: () => revision,
      getPresent: () => grown,
      replaceMap,
      publishNotice: jest.fn(),
      readBody: createTestStorageSession({ initialJson: storedJson }).session.readBody,
    }));

    expect(result.current.alignConfirmedBaseline).toBe(false);
    expect(result.current.restoreOrigin).toBe("restored");
    expect(result.current.initialPersistedContentRevision).toBe(3);
  });

  it("V3 で復元後の present がディスクと同じときは確認済みに揃える", () => {
    let revision = 2;
    let applied: NodeMapState = { layoutMode: "manual", nodes: [] };
    const replaceMap = jest.fn((state: NodeMapState) => {
      revision += 1;
      applied = state;
    });
    const storedJson = JSON.stringify({ version: 3, layoutMode: "manual", nodes: [] });
    const { result } = renderHook(() => useMapStorageRestoration({
      getContentRevision: () => revision,
      getPresent: () => applied,
      replaceMap,
      publishNotice: jest.fn(),
      readBody: createTestStorageSession({ initialJson: storedJson }).session.readBody,
    }));

    expect(result.current.alignConfirmedBaseline).toBe(true);
  });

  it("不正な保存値では現在の世代を仮基準にして警告する", () => {
    const publishNotice = jest.fn();
    const replaceMap = jest.fn();
    const { result } = renderHook(() => useMapStorageRestoration({
      getContentRevision: () => 7,
      replaceMap,
      publishNotice,
      readBody: createTestStorageSession({ initialJson: "{broken" }).session.readBody,
    }));

    expect(result.current).toEqual({
      hydrated: true,
      initialPersistedContentRevision: 7,
      restoreOrigin: "failed",
      alignConfirmedBaseline: false,
    });
    expect(replaceMap).not.toHaveBeenCalled();
    expect(publishNotice).toHaveBeenCalledWith({
      kind: "warning",
      message: "保存データを復元できませんでした。空のマップで開始します。",
    });
  });

  it("保存データを読み取れないときは現在の世代を仮基準にして警告する", () => {
    const publishNotice = jest.fn();
    const replaceMap = jest.fn();
    const { result } = renderHook(() => useMapStorageRestoration({
      getContentRevision: () => 8,
      replaceMap,
      publishNotice,
      readBody: createTestStorageSession({
        readError: "ブラウザの保存データを読み取れませんでした。",
      }).session.readBody,
    }));

    expect(result.current).toEqual({
      hydrated: true,
      initialPersistedContentRevision: 8,
      restoreOrigin: "failed",
      alignConfirmedBaseline: false,
    });
    expect(replaceMap).not.toHaveBeenCalled();
    expect(publishNotice).toHaveBeenCalledTimes(1);
    expect(publishNotice).toHaveBeenCalledWith({
      kind: "warning",
      message: "保存データを復元できませんでした。空のマップで開始します。",
    });
  });

  it("保存データが無いときは通知せず現在の世代を仮基準にする", () => {
    const publishNotice = jest.fn();
    const replaceMap = jest.fn();
    const { result } = renderHook(() => useMapStorageRestoration({
      getContentRevision: () => 3,
      replaceMap,
      publishNotice,
      readBody: createTestStorageSession({ initialJson: null }).session.readBody,
    }));

    expect(result.current).toEqual({
      hydrated: true,
      initialPersistedContentRevision: 3,
      restoreOrigin: "empty",
      alignConfirmedBaseline: false,
    });
    expect(replaceMap).not.toHaveBeenCalled();
    expect(publishNotice).not.toHaveBeenCalled();
  });
});
