import "@/components/map/testing/mockExchangeTextDownload";
import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps, ReactNode, RefObject } from "react";
import { Text } from "pixi.js";
import { MapEditor } from "@/components/map/MapEditor";
import {
  mockNodePointerHandlers,
  renderedNodeContainers,
  mockStageBounds,
  mockStageHandlers,
  pointer,
  renderReady,
  resetMapStageTestRuntime,
  setViewportCullingEnabled,
} from "@/components/map/testing/mapStageTestRuntime";
import { createTestStorageSession, type TestStorageSession } from "@/testing/createTestStorageSession";
import { createEmptyMapLibraryMeta } from "@/domain/mapLibrary/mapLibraryMeta";
import type { MapLibraryOperationResult } from "@/hooks/useMapLibrary";
import type { MapPrintOptions } from "@/types/mapPrintExport";

// 実物の next/dynamic は import() が非同期で、loading: () => null のあいだダイアログを見つけられない。
// loader 回数だけ数え、描画は実モジュールを同期で出す。
jest.mock("next/dynamic", () => {
  const sync = jest.requireActual<typeof import("@/testing/mockNextDynamicSync")>(
    "@/testing/mockNextDynamicSync",
  );
  return sync.createNextDynamicSyncMock();
});

// ページのテストと同じく、Pixi・画像化・ダウンロードだけを差し替える
jest.mock("pixi.js", () => {
  const runtime = jest.requireActual<typeof import("@/components/map/testing/mapStageTestRuntime")>(
    "@/components/map/testing/mapStageTestRuntime",
  );
  return runtime.createMockPixiModule();
});

// MapEditor が直接描画する memo 無しの子。描画回数で MapEditor の再レンダーを数える。
export const mockZoomControlsRender = jest.fn();
jest.mock("@/components/map/MapViewportZoomControls", () => {
  const actual = jest.requireActual<typeof import("@/components/map/MapViewportZoomControls")>(
    "@/components/map/MapViewportZoomControls",
  );
  return {
    ...actual,
    MapViewportZoomControls: (props: ComponentProps<typeof actual.MapViewportZoomControls>) => {
      mockZoomControlsRender();
      return <actual.MapViewportZoomControls {...props} />;
    },
  };
});

jest.mock("@/services/illustration/illustrationGeneration", () => {
  const actual = jest.requireActual("@/services/illustration/illustrationGeneration");
  return { ...actual, generateIllustrationThumbnail: jest.fn() };
});

export const mockDownloadMapJson = jest.fn();
jest.mock("@/services/persistence/mapJsonDownload", () => {
  const actual = jest.requireActual("@/services/persistence/mapJsonDownload");
  return {
    ...actual,
    downloadMapJson: (json: string, mapName: string) => mockDownloadMapJson(json, mapName),
  };
});

jest.mock("@/services/imageExport/mapTextMeasurement", () => ({
  createMapTextMeasurer: () => (text: string) => text.length * 8,
}));

export const mockDownloadMapImage = jest.fn();
jest.mock("@/services/imageExport/mapImageDownload", () => ({
  downloadMapImage: (blob: Blob, fileName: string) => mockDownloadMapImage(blob, fileName),
}));

export const mockCreateMapSvgExport = jest.fn(
  (nodes: Array<{ id: number }>) => (nodes.length === 0
    ? null
    : { svg: "<svg xmlns=\"http://www.w3.org/2000/svg\" />", width: 10, height: 10 }),
);
jest.mock("@/services/imageExport/createMapSvgExport", () => ({
  createMapSvgExport: (nodes: Array<{ id: number }>) => mockCreateMapSvgExport(nodes),
}));

export const mockDownloadOutlineText = jest.fn();
jest.mock("@/services/outlineExport/outlineTextDownload", () => ({
  downloadOutlineText: (text: string, mapName: string, format: string) =>
    mockDownloadOutlineText(text, mapName, format),
}));

jest.mock("@/services/imageExport/mapPngRasterizer", () => ({
  rasterizeMapSvgToPng: jest.fn(),
}));

export const mockStartMapPrint = jest.fn();
jest.mock("@/services/printExport/printMapSvg", () => ({
  startMapPrint: (options: MapPrintOptions) => mockStartMapPrint(options),
}));

export type ExportedMap = { nodes: Array<{ id: number; label: string; parentId: number | null }> };

export const savedJson = `${JSON.stringify({
  version: 3,
  layoutMode: "manual",
  nodes: [
    { id: 1, parentId: null, label: "保存済みのノード", importance: "medium", x: 250, y: 170, width: 100, height: 60 },
  ],
})}\n`;
export const legacyJson = `${JSON.stringify({
  version: 1,
  layoutMode: "auto",
  nodes: [{ id: 10, parentId: null, label: "旧データ", x: 20, y: 30, width: 160, height: 64 }],
})}\n`;

type RenderEditorOptions = {
  mapName?: string;
  mapCreatedAt?: string;
  storageMode?: "persistent" | "protected";
  shortcutsEnabled?: boolean;
  mapControls?: ReactNode;
  storage?: TestStorageSession;
  dialogMouseClickedAtRef?: RefObject<number | null>;
  onSaveCurrentAsNewMap?: (name: string, snapshotJson: string) => MapLibraryOperationResult;
  collabJoinToken?: string | null;
  shareDialogOpen?: boolean;
};

export async function renderEditor({
  mapName = "テストのマップ",
  mapCreatedAt,
  storageMode = "persistent",
  shortcutsEnabled = true,
  mapControls = null,
  storage = createTestStorageSession(),
  dialogMouseClickedAtRef = { current: null },
  onSaveCurrentAsNewMap,
  collabJoinToken = null,
  shareDialogOpen = false,
}: RenderEditorOptions = {}) {
  const props: ComponentProps<typeof MapEditor> = {
    mapId: storage.session.mapId,
    mapCreatedAt,
    exportButtonRef: { current: null },
    mapMoveTargets: [
      {
        id: storage.session.mapId,
        name: mapName,
        createdAt: "2026-10-31T00:00:00.000Z",
        updatedAt: "2026-10-31T00:00:00.000Z",
      },
    ],
    libraryMeta: createEmptyMapLibraryMeta(),
    onMoveBranchToMap: () => ({ ok: false, notice: { kind: "error", message: "移動先がありません。" } }),
    onExtractBranchToNewMap: () => ({ ok: false, notice: { kind: "error", message: "切り出せません。" } }),
    mapName,
    storageSession: storage.session,
    storageMode,
    mapControls,
    shortcutsEnabled,
    dialogMouseClickedAtRef,
    onSaveCurrentAsNewMap,
    pendingNavigation: null,
    onConsumePendingNavigation: () => {},
    onSwitchToMapTarget: () => {},
    brokenLinksDialogRequest: 0,
    onBrokenLinksDialogClosed: () => {},
    shareSession: null,
    shareSessionStatus: "ready",
    shareDialogOpen,
    onShareDialogOpenChange: () => {},
    onShareRequest: () => {},
    onShareLogin: () => {},
    collabJoinToken,
  };
  const rendered = await renderReady(<MapEditor {...props} />);
  mockStageBounds(stageContainer());
  return { ...rendered, storage, props };
}

export function stageContainer(): HTMLElement {
  return document.querySelector<HTMLElement>(".cursor-crosshair")!;
}

export function editorRoot(): HTMLElement {
  return document.querySelector<HTMLElement>("[data-map-id]")!;
}

export function addNodeAt(x: number, y: number) {
  fireEvent.doubleClick(stageContainer(), { clientX: x, clientY: y });
}

// Pixiのノードpointerdownで選択し、同じpointerで離す
export function selectLastNode() {
  act(() => {
    mockNodePointerHandlers.at(-1)?.pointerdown?.(pointer(300, 200));
    mockStageHandlers.pointerup?.(pointer(300, 200));
  });
}

export function exportedMap(): ExportedMap {
  fireEvent.click(screen.getByRole("button", { name: "JSON書き出し" }));
  return JSON.parse(mockDownloadMapJson.mock.lastCall![0] as string) as ExportedMap;
}

export function outlineImportButton(): HTMLElement {
  return screen.getByRole("button", { name: "箇条書きから追加" });
}

export function outlineDialog(): HTMLElement {
  return screen.getByRole("dialog", { name: "箇条書きから追加" });
}

// ダイアログを開き、テキストを入れてプレビューの画面へ進める
export function openOutlinePreview(text: string) {
  fireEvent.click(outlineImportButton());
  fireEvent.change(within(outlineDialog()).getByLabelText("テキスト"), { target: { value: text } });
  fireEvent.click(within(outlineDialog()).getByRole("button", { name: "プレビュー" }));
}

beforeEach(() => {
  resetMapStageTestRuntime();
  setViewportCullingEnabled(true);
  window.localStorage.clear();
  mockDownloadMapJson.mockReset();
  mockDownloadMapImage.mockReset();
  mockCreateMapSvgExport.mockClear();
  mockDownloadOutlineText.mockReset();
  mockStartMapPrint.mockReset();
});

afterEach(() => {
  jest.restoreAllMocks();
});

export const viewNavigationJson = JSON.stringify({
  version: 3,
  layoutMode: "manual",
  nodes: [
    { id: 1, parentId: null, label: "親ルート", importance: "high" },
    { id: 2, parentId: 1, label: "集中する枝", importance: "low", mapLinks: [{ targetMapId: "test-map", targetNodeId: 5 }] },
    { id: 3, parentId: 2, label: "内部ノード", importance: "low" },
    { id: 4, parentId: 3, label: "末端ノード", importance: "low" },
    { id: 5, parentId: null, label: "別のルート", importance: "high" },
    { id: 6, parentId: 5, label: "別の枝の子", importance: "low" },
  ].map((node, index) => ({ ...node, x: 100 + index * 120, y: 100 + index * 50, width: 100, height: 60 })),
});

export async function renderViewNavigationEditor() {
  const storage = createTestStorageSession({ initialJson: viewNavigationJson });
  await renderEditor({ storage });
  return userEvent.setup();
}

export async function navigateBySearch(user: ReturnType<typeof userEvent.setup>, label: string) {
  const search = screen.getByRole("combobox", { name: "ノードを検索" });
  await user.clear(search);
  await user.type(search, label);
  await user.keyboard("{ArrowDown}{Enter}");
}

export function findInteractiveCanvasNode(label: string) {
  const textMock = jest.mocked(Text);
  return renderedNodeContainers().find((container) => container.eventMode === "static"
    && container.addChild.mock.calls.some(([child]) => textMock.mock.calls.some(
      ([options], index) => typeof options === "object" && "text" in options
        && options.text === label && child === textMock.mock.results[index].value,
    )));
}

export function isCanvasNodeInteractive(label: string) {
  return findInteractiveCanvasNode(label) !== undefined;
}

export function selectCanvasNodeByLabel(label: string, ctrlKey = false) {
  const container = findInteractiveCanvasNode(label);
  expect(container).toBeDefined();
  const handler = container!.on.mock.lastCall![1];
  act(() => {
    handler(pointer(300, 200, { ctrlKey }));
    mockStageHandlers.pointerup?.(pointer(300, 200, { ctrlKey }));
  });
}
