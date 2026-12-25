import { createRef } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  AppSettingsDialog,
  type AppSettingsDialogProps,
} from "@/components/layout/AppSettingsDialog";
import { DEFAULT_WHEEL_ZOOM_SENSITIVITY } from "@/domain/uiPrefs/uiPrefs";

/** L-060: 必須 props が型上省略不可であることをコンパイル時に担保する参照 */
const REQUIRED_APP_SETTINGS_DIALOG_PROP_KEYS = [
  "open",
  "showMinimap",
  "onShowMinimapChange",
  "wheelZoomSensitivity",
  "onWheelZoomSensitivityChange",
  "onOpenDockCustomize",
  "onClose",
  "dialogMouseClickedAtRef",
  "initialFocusRef",
] as const satisfies ReadonlyArray<keyof AppSettingsDialogProps>;

function createProps(
  overrides: Partial<AppSettingsDialogProps> = {},
): AppSettingsDialogProps {
  return {
    open: true,
    showMinimap: true,
    onShowMinimapChange: jest.fn(),
    wheelZoomSensitivity: DEFAULT_WHEEL_ZOOM_SENSITIVITY,
    onWheelZoomSensitivityChange: jest.fn(),
    onOpenDockCustomize: jest.fn(),
    onClose: jest.fn(),
    dialogMouseClickedAtRef: { current: null },
    initialFocusRef: createRef<HTMLElement>(),
    ...overrides,
  };
}

describe("AppSettingsDialog", () => {
  it("L-060: 必須 props キーが揃っている（未配線 RED 用の正本）", () => {
    const props = createProps();
    for (const key of REQUIRED_APP_SETTINGS_DIALOG_PROP_KEYS) {
      expect(props[key]).toBeDefined();
    }
    render(<AppSettingsDialog {...props} />);
    expect(screen.getByTestId("app-settings-dialog")).toBeInTheDocument();
  });

  it("L-060 外し変異: 必須 props を欠落させると型エラー（コンパイル時）", () => {
    const full = createProps();
    // @ts-expect-error L-060: dialogMouseClickedAtRef は必須
    const missingMouse: AppSettingsDialogProps = {
      open: full.open,
      showMinimap: full.showMinimap,
      onShowMinimapChange: full.onShowMinimapChange,
      wheelZoomSensitivity: full.wheelZoomSensitivity,
      onWheelZoomSensitivityChange: full.onWheelZoomSensitivityChange,
      onOpenDockCustomize: full.onOpenDockCustomize,
      onClose: full.onClose,
      initialFocusRef: full.initialFocusRef,
    };
    // @ts-expect-error L-060: initialFocusRef は必須
    const missingFocus: AppSettingsDialogProps = {
      open: full.open,
      showMinimap: full.showMinimap,
      onShowMinimapChange: full.onShowMinimapChange,
      wheelZoomSensitivity: full.wheelZoomSensitivity,
      onWheelZoomSensitivityChange: full.onWheelZoomSensitivityChange,
      onOpenDockCustomize: full.onOpenDockCustomize,
      onClose: full.onClose,
      dialogMouseClickedAtRef: full.dialogMouseClickedAtRef,
    };
    void missingMouse;
    void missingFocus;
    expect(REQUIRED_APP_SETTINGS_DIALOG_PROP_KEYS).toContain(
      "dialogMouseClickedAtRef",
    );
    expect(REQUIRED_APP_SETTINGS_DIALOG_PROP_KEYS).toContain("initialFocusRef");
  });

  it("open=false では描画しない", () => {
    render(<AppSettingsDialog {...createProps({ open: false })} />);
    expect(screen.queryByRole("dialog", { name: "設定" })).not.toBeInTheDocument();
  });

  it("開くと見出し「設定」と閉じるボタンがあり、初期フォーカスが閉じるボタンにある", async () => {
    render(<AppSettingsDialog {...createProps()} />);
    const dialog = screen.getByRole("dialog", { name: "設定" });
    expect(within(dialog).getByRole("heading", { name: "設定" })).toBeInTheDocument();
    await waitFor(() => {
      expect(within(dialog).getByRole("button", { name: "閉じる" })).toHaveFocus();
    });
  });

  it("Tab でフォーカスが循環する（最後の次は最初）", async () => {
    const user = userEvent.setup();
    render(<AppSettingsDialog {...createProps()} />);
    const dialog = screen.getByRole("dialog", { name: "設定" });
    const close = within(dialog).getByRole("button", { name: "閉じる" });
    await waitFor(() => {
      expect(close).toHaveFocus();
    });

    await user.tab({ shift: true });
    const dock = within(dialog).getByRole("button", {
      name: "Dock の表示をカスタマイズ…",
    });
    expect(dock).toHaveFocus();

    await user.tab();
    expect(close).toHaveFocus();
  });

  it("Escape・閉じるボタン・オーバーレイ click で onClose を呼ぶ", async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(<AppSettingsDialog {...createProps({ onClose })} />);
    const dialog = screen.getByRole("dialog", { name: "設定" });
    const overlay = dialog.parentElement as HTMLElement;

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);

    onClose.mockClear();
    await user.click(within(dialog).getByRole("button", { name: "閉じる" }));
    expect(onClose).toHaveBeenCalledTimes(1);

    onClose.mockClear();
    fireEvent.click(overlay, { detail: 1 });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("ミニマップ checkbox は showMinimap の極性に合い、変更で onShowMinimapChange を呼ぶ", async () => {
    const user = userEvent.setup();
    const onShowMinimapChange = jest.fn();
    const { rerender } = render(
      <AppSettingsDialog
        {...createProps({ showMinimap: true, onShowMinimapChange })}
      />,
    );
    const checkbox = screen.getByRole("checkbox", { name: "ミニマップを表示" });
    expect(checkbox).toBeChecked();

    await user.click(checkbox);
    expect(onShowMinimapChange).toHaveBeenCalledWith(false);

    rerender(
      <AppSettingsDialog
        {...createProps({ showMinimap: false, onShowMinimapChange })}
      />,
    );
    expect(screen.getByRole("checkbox", { name: "ミニマップを表示" })).not.toBeChecked();

    onShowMinimapChange.mockClear();
    await user.click(screen.getByRole("checkbox", { name: "ミニマップを表示" }));
    expect(onShowMinimapChange).toHaveBeenCalledWith(true);
  });

  it("ズーム感度スライダー変更で onWheelZoomSensitivityChange を呼ぶ", () => {
    const onWheelZoomSensitivityChange = jest.fn();
    render(
      <AppSettingsDialog
        {...createProps({ onWheelZoomSensitivityChange })}
      />,
    );
    fireEvent.change(screen.getByLabelText("ズーム感度"), {
      target: { value: "0.004" },
    });
    expect(onWheelZoomSensitivityChange).toHaveBeenCalledWith(0.004);
  });

  it("Dock ボタンは onOpenDockCustomize だけを呼ぶ（close は親の責務）", async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();
    const onOpenDockCustomize = jest.fn();
    render(
      <AppSettingsDialog
        {...createProps({ onClose, onOpenDockCustomize })}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Dock の表示をカスタマイズ…" }),
    );
    expect(onOpenDockCustomize).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("閉じた後フォーカスが initialFocusRef へ戻る", async () => {
    const user = userEvent.setup();
    const triggerRef = createRef<HTMLButtonElement>();
    const onClose = jest.fn();

    function Harness({ open }: { open: boolean }) {
      return (
        <>
          <button ref={triggerRef} type="button">
            設定
          </button>
          <AppSettingsDialog
            {...createProps({
              open,
              onClose,
              initialFocusRef: triggerRef,
            })}
          />
        </>
      );
    }

    const { rerender } = render(<Harness open />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "閉じる" })).toHaveFocus();
    });

    await user.click(screen.getByRole("button", { name: "閉じる" }));
    expect(onClose).toHaveBeenCalled();

    rerender(<Harness open={false} />);
    await waitFor(() => {
      expect(triggerRef.current).toHaveFocus();
    });
  });

  it("設定→Dock 遷移では initialFocusRef へフォーカスを戻さない", async () => {
    const user = userEvent.setup();
    const triggerRef = createRef<HTMLButtonElement>();
    const onOpenDockCustomize = jest.fn();

    function Harness({ open }: { open: boolean }) {
      return (
        <>
          <button ref={triggerRef} type="button">
            設定
          </button>
          <AppSettingsDialog
            {...createProps({
              open,
              onOpenDockCustomize,
              initialFocusRef: triggerRef,
            })}
          />
        </>
      );
    }

    const { rerender } = render(<Harness open />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "閉じる" })).toHaveFocus();
    });

    await user.click(
      screen.getByRole("button", { name: "Dock の表示をカスタマイズ…" }),
    );
    expect(onOpenDockCustomize).toHaveBeenCalledTimes(1);

    rerender(<Harness open={false} />);
    await waitFor(() => {
      expect(triggerRef.current).not.toHaveFocus();
    });
  });

  it("ダイアログ内のマウスのクリックを dialogMouseClickedAtRef に記録する（L-408）", () => {
    const dialogMouseClickedAtRef = { current: null as number | null };
    render(
      <AppSettingsDialog
        {...createProps({ dialogMouseClickedAtRef })}
      />,
    );
    expect(dialogMouseClickedAtRef.current).toBeNull();
    fireEvent.click(screen.getByTestId("app-settings-dialog"), { detail: 1 });
    expect(dialogMouseClickedAtRef.current).not.toBeNull();
  });

  it.each(["Enter", " "])("ダイアログの中の押し続けの %p の既定動作だけを止める（L-408）", (key) => {
    render(<AppSettingsDialog {...createProps()} />);
    const checkbox = screen.getByRole("checkbox", { name: "ミニマップを表示" });

    expect(fireEvent.keyDown(checkbox, { key, repeat: true })).toBe(false);
    expect(fireEvent.keyDown(checkbox, { key })).toBe(true);
  });
});
