import { type ComponentProps } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TouchFloatingToolbar } from "@/components/layout/TouchFloatingToolbar";

const TOUCH_BUTTON_CLASS_FRAGMENT = "min-h-[44px]";

function renderToolbar(
  overrides: Partial<ComponentProps<typeof TouchFloatingToolbar>> = {},
) {
  const handlers = {
    onAddChild: jest.fn(),
    onDelete: jest.fn(),
    onDetail: jest.fn(),
    onVoice: jest.fn(),
    onMore: jest.fn(),
  };
  const props: ComponentProps<typeof TouchFloatingToolbar> = {
    structureDisabled: false,
    deleteDisabled: false,
    voiceDisabled: false,
    listening: false,
    ...handlers,
    ...overrides,
  };
  render(<TouchFloatingToolbar {...props} />);
  return { ...handlers, props };
}

describe("TouchFloatingToolbar", () => {
  it("data-testid と5つの日本語短ラベルを表示する", () => {
    renderToolbar();
    const toolbar = screen.getByTestId("touch-floating-toolbar");
    expect(toolbar).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "子を追加" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "削除" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "詳細" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "音声" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "その他" })).toBeInTheDocument();
  });

  it("listening のとき音声ボタンのラベルを停止にする", () => {
    renderToolbar({ listening: true });
    expect(screen.getByRole("button", { name: "停止" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "音声" })).not.toBeInTheDocument();
  });

  it("各ボタンに最小タップ面積用クラスを付ける", () => {
    renderToolbar();
    for (const name of ["子を追加", "削除", "詳細", "音声", "その他"] as const) {
      const button = screen.getByRole("button", { name });
      expect(button.className).toContain(TOUCH_BUTTON_CLASS_FRAGMENT);
      expect(button.className).toMatch(/min-w-\[44px\]/);
    }
  });

  it("有効時のクリックで各ハンドラを呼ぶ", async () => {
    const user = userEvent.setup();
    const { onAddChild, onDelete, onDetail, onVoice, onMore } = renderToolbar();

    await user.click(screen.getByRole("button", { name: "子を追加" }));
    await user.click(screen.getByRole("button", { name: "削除" }));
    await user.click(screen.getByRole("button", { name: "詳細" }));
    await user.click(screen.getByRole("button", { name: "音声" }));
    await user.click(screen.getByRole("button", { name: "その他" }));

    expect(onAddChild).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onDetail).toHaveBeenCalledTimes(1);
    expect(onVoice).toHaveBeenCalledTimes(1);
    expect(onMore).toHaveBeenCalledTimes(1);
  });

  it("structureDisabled で子を追加とその他を無効にし詳細は有効のまま", async () => {
    const user = userEvent.setup();
    const { onAddChild, onDelete, onDetail, onMore } = renderToolbar({
      structureDisabled: true,
      deleteDisabled: true,
      voiceDisabled: false,
    });

    expect(screen.getByRole("button", { name: "子を追加" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "その他" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "詳細" })).not.toBeDisabled();
    expect(screen.getByRole("button", { name: "音声" })).not.toBeDisabled();
    expect(screen.getByRole("button", { name: "削除" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "子を追加" }));
    await user.click(screen.getByRole("button", { name: "その他" }));
    await user.click(screen.getByRole("button", { name: "削除" }));
    await user.click(screen.getByRole("button", { name: "詳細" }));

    expect(onAddChild).not.toHaveBeenCalled();
    expect(onMore).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
    expect(onDetail).toHaveBeenCalledTimes(1);
  });

  it("deleteDisabled で削除を無効にする", async () => {
    const user = userEvent.setup();
    const { onDelete } = renderToolbar({ deleteDisabled: true });

    const deleteButton = screen.getByRole("button", { name: "削除" });
    expect(deleteButton).toBeDisabled();
    await user.click(deleteButton);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("voiceDisabled で音声操作を無効にする", async () => {
    const user = userEvent.setup();
    const { onVoice } = renderToolbar({ voiceDisabled: true });

    const voiceButton = screen.getByRole("button", { name: "音声" });
    expect(voiceButton).toBeDisabled();
    await user.click(voiceButton);
    expect(onVoice).not.toHaveBeenCalled();
  });

  it("listening 中も voiceDisabled なら停止ボタンを無効にする", async () => {
    const user = userEvent.setup();
    const { onVoice } = renderToolbar({ listening: true, voiceDisabled: true });

    const stopButton = screen.getByRole("button", { name: "停止" });
    expect(stopButton).toBeDisabled();
    await user.click(stopButton);
    expect(onVoice).not.toHaveBeenCalled();
  });
});