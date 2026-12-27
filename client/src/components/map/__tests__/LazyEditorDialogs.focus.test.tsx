import { useRef, useState, type ComponentProps } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { AppSettingsDialog, DockCustomizeDialog } from "@/components/map/LazyEditorDialogs";

jest.mock("next/dynamic", () => jest.requireActual("next/dist/shared/lib/app-dynamic"));

type Opened = "settings" | "dock" | null;

const settingsProps = {
  showMinimap: true,
  onShowMinimapChange: jest.fn(),
  wheelZoomSensitivity: 1,
  onWheelZoomSensitivityChange: jest.fn(),
  dialogMouseClickedAtRef: { current: null },
};
const dockProps = {
  draftVisibleSlotIds: [],
  onDraftChange: jest.fn(),
  onApply: jest.fn(),
  onResetDefault: jest.fn(),
  dialogMouseClickedAtRef: { current: null },
};

// MapEditor と同じく、2 つの外側の部品を常に描画する。戻り先は、どちらも設定のボタンにする
function Harness() {
  const [opened, setOpened] = useState<Opened>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={triggerRef} type="button" onClick={() => setOpened("settings")}>設定を開く</button>
      <button type="button" onClick={() => setOpened("dock")}>Dock を開く</button>
      <AppSettingsDialog
        {...settingsProps}
        open={opened === "settings"}
        initialFocusRef={triggerRef}
        onOpenDockCustomize={() => setOpened("dock")}
        onClose={() => setOpened(null)}
      />
      <DockCustomizeDialog
        {...dockProps}
        open={opened === "dock"}
        initialFocusRef={triggerRef}
        onCancel={() => setOpened(null)}
      />
    </>
  );
}

const trigger = () => screen.getByRole("button", { name: "設定を開く" });
const dialogs = [
  ["設定", "設定を開く", "閉じる"],
  ["Dock のカスタマイズ", "Dock を開く", "キャンセル"],
] as const;

describe("LazyEditorDialogs のフォーカス", () => {
  it.each(dialogs)("%s を閉じると、initialFocusRef の要素へフォーカスを戻す", async (name, openLabel, closeLabel) => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: openLabel }));
    await screen.findByRole("dialog", { name });
    expect(trigger()).not.toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: closeLabel }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
  });

  it("設定からドックの設定へ移るときは戻さず、次に普通に閉じたときは戻す", async () => {
    render(<Harness />);
    const focus = jest.spyOn(trigger(), "focus");
    fireEvent.click(trigger());
    await screen.findByRole("dialog", { name: "設定" });

    fireEvent.click(screen.getByRole("button", { name: "Dock の表示をカスタマイズ…" }));
    await screen.findByRole("dialog", { name: "Dock のカスタマイズ" });
    expect(focus).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
    expect(focus).toHaveBeenCalledTimes(1);

    fireEvent.click(trigger());
    await screen.findByRole("dialog", { name: "設定" });
    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    expect(focus).toHaveBeenCalledTimes(2);
  });

  it.each(dialogs)("%s は、閉じている間は描画しない", async (name, openLabel, closeLabel) => {
    render(<Harness />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: openLabel }));
    await screen.findByRole("dialog", { name });
    fireEvent.click(screen.getByRole("button", { name: closeLabel }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("L-060: open と initialFocusRef は型の上で必須", () => {
    type Settings = ComponentProps<typeof AppSettingsDialog>;
    type Dock = ComponentProps<typeof DockCustomizeDialog>;
    const settings = { ...settingsProps, onOpenDockCustomize: jest.fn(), onClose: jest.fn() };
    const dock = { ...dockProps, onCancel: jest.fn() };
    const initialFocusRef = { current: null };
    // @ts-expect-error L-060: open は必須
    const settingsWithoutOpen: Settings = { ...settings, initialFocusRef };
    // @ts-expect-error L-060: initialFocusRef は必須
    const settingsWithoutFocus: Settings = { ...settings, open: false };
    // @ts-expect-error L-060: open は必須
    const dockWithoutOpen: Dock = { ...dock, initialFocusRef };
    // @ts-expect-error L-060: initialFocusRef は必須
    const dockWithoutFocus: Dock = { ...dock, open: false };
    const complete: [Settings, Dock] = [
      { ...settings, open: false, initialFocusRef },
      { ...dock, open: false, initialFocusRef },
    ];

    expect([settingsWithoutOpen, settingsWithoutFocus, dockWithoutOpen, dockWithoutFocus]).toHaveLength(4);
    expect(complete).toHaveLength(2);
  });
});
