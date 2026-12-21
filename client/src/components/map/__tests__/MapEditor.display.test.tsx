import {
  mockZoomControlsRender,
  renderEditor,
  stageContainer,
  editorRoot,
  addNodeAt,
  selectLastNode,
  exportedMap,
  renderViewNavigationEditor,
  navigateBySearch,
  findInteractiveCanvasNode,
  isCanvasNodeInteractive,
} from "@/components/map/testing/mapEditorSetup";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { RefObject } from "react";
import { lastWorldContainer, mockStage, mockStageHandlers, pointer } from "@/components/map/testing/mapStageTestRuntime";

describe("MapEditor のズームコントロール", () => {
  it("修飾キーなしのホイールでパンし倍率は変えない", async () => {
    await renderEditor();
    addNodeAt(300, 200);
    const world = lastWorldContainer()!;
    const scaleBefore = world.scale.set.mock.lastCall;
    const positionBefore = world.position.set.mock.lastCall;

    act(() => {
      stageContainer().querySelector("canvas")!.dispatchEvent(new WheelEvent("wheel", {
        deltaY: 100,
        deltaMode: WheelEvent.DOM_DELTA_PIXEL,
        cancelable: true,
      }));
    });

    expect(world.scale.set.mock.lastCall).toEqual(scaleBefore);
    expect(world.position.set.mock.lastCall).not.toEqual(positionBefore);
  });

  it("マップ表示のとき右下の±で中央基準×1.25ズームし閲覧履歴に積まない", async () => {
    const user = userEvent.setup();
    await renderEditor();
    addNodeAt(300, 200);

    const zoom = screen.getByRole("group", { name: "ズーム" });
    expect(zoom).toHaveClass("absolute", "bottom-3", "right-3");
    expect(screen.getByRole("button", { name: "閲覧を戻る" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "拡大" }));

    expect(lastWorldContainer()?.scale.set).toHaveBeenLastCalledWith(1.25);
    expect(lastWorldContainer()?.position.set).toHaveBeenLastCalledWith(-100, -75);
    expect(screen.getByRole("button", { name: "閲覧を戻る" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "縮小" }));

    expect(lastWorldContainer()?.scale.set).toHaveBeenLastCalledWith(1);
    const position = lastWorldContainer()?.position.set.mock.lastCall;
    expect(position?.[0]).toBeCloseTo(0);
    expect(position?.[1]).toBeCloseTo(0);
    expect(screen.getByRole("button", { name: "閲覧を戻る" })).toBeDisabled();
  });

  it("アウトライン表示ではズームコントロールを出さない", async () => {
    const user = userEvent.setup();
    await renderEditor();
    addNodeAt(300, 200);

    expect(screen.getByRole("group", { name: "ズーム" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "アウトライン" }));

    expect(screen.queryByRole("group", { name: "ズーム" })).not.toBeInTheDocument();
  });

  it("マップ表示ではズーム感度スライダーがあり、アウトラインでは出さない", async () => {
    const user = userEvent.setup();
    await renderEditor();

    expect(screen.getByLabelText("ズーム感度")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "アウトライン" }));

    expect(screen.queryByLabelText("ズーム感度")).not.toBeInTheDocument();
  });

  it("ズーム感度スライダーを変えるとCtrl+ホイールの倍率が変わる", async () => {
    const user = userEvent.setup();
    await renderEditor();
    addNodeAt(300, 200);

    const slider = screen.getByLabelText("ズーム感度");
    await user.click(slider);
    fireEvent.change(slider, { target: { value: "0.005" } });

    const canvas = stageContainer().querySelector("canvas")!;
    act(() => {
      canvas.dispatchEvent(new WheelEvent("wheel", {
        clientX: 120,
        clientY: 130,
        deltaY: -100,
        deltaMode: WheelEvent.DOM_DELTA_PIXEL,
        ctrlKey: true,
        cancelable: true,
      }));
    });

    expect(lastWorldContainer()?.scale.set).toHaveBeenLastCalledWith(Math.exp(0.5));
  });
});

function canvasNodeContentAlpha(label: string): number | undefined {
  const container = findInteractiveCanvasNode(label);
  if (!container) return undefined;
  const shape = container.addChild.mock.calls[0]?.[0] as { alpha?: number } | undefined;
  return shape?.alpha ?? 1;
}

describe("一時強調表示", () => {
  it("検索ヒットモードで非ヒットの論理可視ノードが薄くなる（ヒットテストは維持）", async () => {
    const user = await renderViewNavigationEditor();
    await user.selectOptions(screen.getByRole("combobox", { name: "一時強調" }), "検索ヒット");
    const search = screen.getByRole("combobox", { name: "ノードを検索" });
    await user.clear(search);
    await user.type(search, "末端");

    expect(canvasNodeContentAlpha("末端ノード")).toBe(1);
    expect(canvasNodeContentAlpha("親ルート")).toBe(0.25);
    expect(isCanvasNodeInteractive("親ルート")).toBe(true);
  });

  it("選択枝モードで選択部分木以外が薄くなり、オフに戻すと通常 alpha", async () => {
    const user = await renderViewNavigationEditor();
    await navigateBySearch(user, "集中する枝");
    await user.selectOptions(screen.getByRole("combobox", { name: "一時強調" }), "選択枝");

    expect(canvasNodeContentAlpha("集中する枝")).toBe(1);
    expect(canvasNodeContentAlpha("末端ノード")).toBe(1);
    expect(canvasNodeContentAlpha("別のルート")).toBe(0.25);

    await user.selectOptions(screen.getByRole("combobox", { name: "一時強調" }), "オフ");
    expect(canvasNodeContentAlpha("別のルート")).toBe(1);
  });
});

describe("深さによる表示制限", () => {
  it("深さを変えると検索候補の表示／非表示が変わる", async () => {
    const user = await renderViewNavigationEditor();
    const depth = screen.getByRole("combobox", { name: "深さ" });
    const search = screen.getByRole("combobox", { name: "ノードを検索" });

    await user.selectOptions(depth, "0（ルート）");
    await user.clear(search);
    await user.type(search, "末端");
    expect(screen.getByRole("option", { name: /末端ノード.*非表示/ })).toBeInTheDocument();
    expect(isCanvasNodeInteractive("末端ノード")).toBe(false);
    expect(isCanvasNodeInteractive("親ルート")).toBe(true);

    await user.selectOptions(depth, "無制限");
    await user.clear(search);
    await user.type(search, "末端");
    expect(screen.getByRole("option", { name: "末端ノード（親: 内部ノード）" })).toBeInTheDocument();
    expect(isCanvasNodeInteractive("末端ノード")).toBe(true);
  });

  it("深さ制限で表示0件なら無制限へ戻せる", async () => {
    const user = await renderViewNavigationEditor();
    await navigateBySearch(user, "集中する枝");
    await user.click(screen.getByRole("button", { name: "枝に集中" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "深さ" }), "0（ルート）");

    expect(screen.getByRole("status", { name: "深さ制限の表示案内" })).toHaveTextContent(
      "深さ制限により表示できるノードがありません。",
    );
    await user.click(screen.getByRole("button", { name: "深さを無制限に戻す" }));

    expect(screen.queryByRole("button", { name: "深さを無制限に戻す" })).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "深さ" })).toHaveValue("unlimited");
    expect(isCanvasNodeInteractive("集中する枝")).toBe(true);
  });
});

describe("ミニマップの配線", () => {
  beforeEach(() => {
    // getContext は引数ごとのオーバーロードがあり、spyOn の型は最後のもの（webgpu）になる
    jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      fillRect: jest.fn(),
      strokeRect: jest.fn(),
      clearRect: jest.fn(),
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      globalAlpha: 1,
    } as never);
  });

  it("マップ表示でミニマップを出し、ビューポート矩形がズームに追従する", async () => {
    const user = userEvent.setup();
    await renderEditor();
    addNodeAt(300, 200);

    const minimap = screen.getByRole("group", { name: "ミニマップ" });
    expect(minimap).toHaveClass("absolute", "bottom-3", "left-3");
    const rectBefore = screen.getByTestId("minimap-viewport-rect");
    const styleBefore = {
      left: rectBefore.style.left,
      top: rectBefore.style.top,
      width: rectBefore.style.width,
      height: rectBefore.style.height,
    };

    await user.click(screen.getByRole("button", { name: "拡大" }));

    const rectAfter = screen.getByTestId("minimap-viewport-rect");
    expect({
      left: rectAfter.style.left,
      top: rectAfter.style.top,
      width: rectAfter.style.width,
      height: rectAfter.style.height,
    }).not.toEqual(styleBefore);
  });

  it("パン中は MapEditor を再レンダーせず、ミニマップの矩形だけがパンに追従する", async () => {
    await renderEditor();
    addNodeAt(300, 200);
    const rectStyle = () => {
      const rect = screen.getByTestId("minimap-viewport-rect");
      return { left: rect.style.left, top: rect.style.top };
    };
    const styleBefore = rectStyle();
    mockZoomControlsRender.mockClear();

    act(() => {
      mockStageHandlers.pointerdown?.(pointer(0, 0, { target: mockStage }));
      mockStageHandlers.pointermove?.(pointer(40, 30));
      mockStageHandlers.pointermove?.(pointer(80, 60));
      mockStageHandlers.pointermove?.(pointer(120, 90));
      mockStageHandlers.pointerup?.(pointer(120, 90));
    });

    expect(mockZoomControlsRender).not.toHaveBeenCalled();
    expect(rectStyle()).not.toEqual(styleBefore);
  });

  it("ミニマップのクリックでキャンバスがパンする", async () => {
    await renderEditor();
    addNodeAt(300, 200);

    const canvas = screen.getByRole("group", { name: "ミニマップ" }).querySelector("canvas")!;
    jest.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 160,
      bottom: 120,
      width: 160,
      height: 120,
      toJSON: () => ({}),
    });
    const positionBefore = lastWorldContainer()?.position.set.mock.lastCall;

    fireEvent.mouseDown(canvas, { clientX: 120, clientY: 90, button: 0 });

    const positionAfter = lastWorldContainer()?.position.set.mock.lastCall;
    expect(positionAfter).not.toEqual(positionBefore);
  });

  it("アウトライン表示ではミニマップを出さない", async () => {
    const user = userEvent.setup();
    await renderEditor();
    addNodeAt(300, 200);
    expect(screen.getByRole("group", { name: "ミニマップ" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "アウトライン" }));

    expect(screen.queryByRole("group", { name: "ミニマップ" })).not.toBeInTheDocument();
  });

  it("ヘッダー「設定」でダイアログを開き、aria-expanded が開閉に連動する", async () => {
    const user = userEvent.setup();
    await renderEditor();

    const settings = screen.getByRole("button", { name: "設定" });
    expect(settings).toHaveAttribute("type", "button");
    expect(settings).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("dialog", { name: "設定" })).not.toBeInTheDocument();

    await user.click(settings);
    expect(settings).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("dialog", { name: "設定" })).toBeInTheDocument();

    await user.click(within(screen.getByRole("dialog", { name: "設定" })).getByRole("button", { name: "閉じる" }));
    expect(settings).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("dialog", { name: "設定" })).not.toBeInTheDocument();
  });

  it("設定 open 中は根を inert にして Ctrl+Z・Delete がマップを変えない", async () => {
    const user = userEvent.setup();
    await renderEditor({ shortcutsEnabled: true });
    addNodeAt(300, 200);
    expect(exportedMap().nodes).toHaveLength(1);
    selectLastNode();
    expect(screen.getByRole("button", { name: "元に戻す" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "設定" }));
    const dialog = screen.getByTestId("app-settings-dialog");
    const root = editorRoot();
    // jsdom は inert でイベントを止めないため、属性とショートカット停止を分けて確かめる
    expect(root).toHaveAttribute("inert");
    expect(root.contains(dialog)).toBe(false);

    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    fireEvent.keyDown(window, { key: "z", metaKey: true });
    fireEvent.keyDown(window, { key: "Delete" });

    expect(screen.getByTestId("app-settings-dialog")).toBeInTheDocument();
    expect(exportedMap().nodes).toHaveLength(1);

    await user.click(within(dialog).getByRole("button", { name: "閉じる" }));
    expect(root).not.toHaveAttribute("inert");
    // open 中の Undo／Delete が効いていない（ノードも履歴も消費されていない）
    expect(exportedMap().nodes).toHaveLength(1);
    expect(screen.getByRole("button", { name: "元に戻す" })).toBeEnabled();
  });

  it("設定でミニマップ OFF すると消え、ON で復帰する", async () => {
    const user = userEvent.setup();
    await renderEditor();
    addNodeAt(300, 200);
    expect(screen.getByRole("group", { name: "ミニマップ" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "設定" }));
    await user.click(screen.getByRole("checkbox", { name: "ミニマップを表示" }));
    await user.click(within(screen.getByRole("dialog", { name: "設定" })).getByRole("button", { name: "閉じる" }));

    expect(screen.queryByRole("group", { name: "ミニマップ" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "設定" }));
    await user.click(screen.getByRole("checkbox", { name: "ミニマップを表示" }));
    await user.click(within(screen.getByRole("dialog", { name: "設定" })).getByRole("button", { name: "閉じる" }));

    expect(screen.getByRole("group", { name: "ミニマップ" })).toBeInTheDocument();
  });

  it("アウトラインでは showMinimap が ON でもミニマップを出さない", async () => {
    const user = userEvent.setup();
    await renderEditor();
    addNodeAt(300, 200);

    await user.click(screen.getByRole("button", { name: "アウトライン" }));
    expect(screen.queryByRole("group", { name: "ミニマップ" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "設定" }));
    expect(screen.getByRole("checkbox", { name: "ミニマップを表示" })).toBeChecked();
    await user.click(within(screen.getByRole("dialog", { name: "設定" })).getByRole("button", { name: "閉じる" }));

    expect(screen.queryByRole("group", { name: "ミニマップ" })).not.toBeInTheDocument();
  });

  it("collabJoinToken 付きでは設定ボタンを出さない", async () => {
    await renderEditor({ collabJoinToken: "join-token" });
    expect(screen.queryByRole("button", { name: "設定" })).not.toBeInTheDocument();
  });

  it("設定を通常閉じするとフォーカスが設定トリガーへ戻る", async () => {
    const user = userEvent.setup();
    await renderEditor();

    const settings = screen.getByRole("button", { name: "設定" });
    await user.click(settings);
    await user.click(within(screen.getByRole("dialog", { name: "設定" })).getByRole("button", { name: "閉じる" }));

    await waitFor(() => {
      expect(settings).toHaveFocus();
    });
  });

  it("設定→Dock 経由で閉じたあとも設定トリガーへ戻り、設定は自動再開しない", async () => {
    const user = userEvent.setup();
    await renderEditor();

    const settings = screen.getByRole("button", { name: "設定" });
    await user.click(settings);
    await user.click(
      within(screen.getByRole("dialog", { name: "設定" })).getByRole("button", {
        name: "Dock の表示をカスタマイズ…",
      }),
    );

    expect(screen.queryByRole("dialog", { name: "設定" })).not.toBeInTheDocument();
    const dockDialog = screen.getByRole("dialog", { name: "Dock のカスタマイズ" });
    await user.click(within(dockDialog).getByRole("button", { name: "キャンセル" }));

    await waitFor(() => {
      expect(settings).toHaveFocus();
    });
    expect(screen.queryByRole("dialog", { name: "設定" })).not.toBeInTheDocument();
  });

  it("AppSettingsDialog に dialogMouseClickedAtRef を配線する", async () => {
    const dialogMouseClickedAtRef: RefObject<number | null> = { current: null };
    const user = userEvent.setup();
    await renderEditor({ dialogMouseClickedAtRef });

    await user.click(screen.getByRole("button", { name: "設定" }));
    expect(dialogMouseClickedAtRef.current).toBeNull();
    fireEvent.click(screen.getByTestId("app-settings-dialog"), { detail: 1 });
    expect(dialogMouseClickedAtRef.current).not.toBeNull();
  });
});
