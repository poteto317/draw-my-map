import { createTestNode } from "@/testing/createTestNode";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CommandPaletteDialog } from "../CommandPaletteDialog";
import { CrossMapSearchDialog } from "../CrossMapSearchDialog";

// App Router は loading にエラーを渡さず、React.lazy から例外を送出する。
jest.mock("next/dynamic", () => jest.requireActual("next/dist/shared/lib/app-dynamic"));
jest.mock("../CommandPaletteResults", () => {
  throw new Error("chunk unavailable");
});
jest.mock("../CrossMapSearchResults", () => {
  throw new Error("chunk unavailable");
});

it.each(["コマンドパレット", "全マップ検索"])(
  "%s の候補読込失敗後も入力と Escape を維持する",
  async (name) => {
    const close = jest.fn();
    const execute = jest.fn();
    const change = jest.fn();
    const dialog = name === "コマンドパレット" ? (
      <CommandPaletteDialog
        open query="" items={[{
          definition: {
            id: "edit.undo", categoryId: "edit", categoryLabel: "編集", label: "test",
            aliases: [], opensDialog: false, requiredInV1: true,
            requiredViewMode: null, mutatesDocument: false, blockedInCollab: false,
          },
          availability: { enabled: true, modeMismatch: false, disabledReason: null },
          displayLabel: "test",
        }]} overflowCount={0} activeIndex={0}
        rejectMessage={null} rejectSequence={0}
        onQueryChange={change} onMoveHighlight={jest.fn()}
        onExecuteActive={execute} onDismiss={close} onMouseClick={jest.fn()}
      />
    ) : (
      <CrossMapSearchDialog
        corpus={{
          readableMaps: [{
            mapId: "m", mapName: "map", isCurrent: true, isArchived: false,
            nodes: [createTestNode({ id: 1, parentId: null, label: "test" })],
          }],
          unreadableMaps: [],
        }}
        storageMode="persistent" onSelectMatch={execute} onClose={close} onMouseClick={jest.fn()}
      />
    );
    const { unmount } = render(dialog);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "t" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("読み込みに失敗しました。");
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: "te" } });
    if (name === "コマンドパレット") expect(change).toHaveBeenCalledWith("te");
    else expect(input).toHaveValue("te");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(execute).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(close).toHaveBeenCalledTimes(1);
    unmount();

    jest.dontMock(name === "コマンドパレット" ? "../CommandPaletteResults" : "../CrossMapSearchResults");
    render(dialog);
    const reopened = screen.getByRole("combobox");
    fireEvent.change(reopened, { target: { value: "te" } });
    await waitFor(() => expect(reopened).toHaveAttribute("aria-expanded", "true"));
    expect(screen.queryByRole("alert")).toBeNull();
  },
);
