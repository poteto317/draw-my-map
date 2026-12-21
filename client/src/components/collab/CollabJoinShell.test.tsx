import { render } from "@testing-library/react";
import { MapEditor } from "@/components/map/MapEditor";
import { CollabJoinShell } from "./CollabJoinShell";

jest.mock("@/components/map/MapEditor", () => ({ MapEditor: jest.fn(() => null) }));

describe("CollabJoinShell", () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.mocked(MapEditor).mockClear();
  });

  it("参加者のマップ間移動と切り出しを拒否し、ローカル正本を変更しない", () => {
    const before = { ...localStorage };
    const setItem = jest.spyOn(Storage.prototype, "setItem");
    const removeItem = jest.spyOn(Storage.prototype, "removeItem");
    render(
      <CollabJoinShell
        token="shared-token"
        shareSession={{ userId: "guest", email: "guest@example.com", displayName: null }}
        shareSessionStatus="ready"
        dialogMouseClickedAtRef={{ current: null }}
      />,
    );
    const [editor] = jest.mocked(MapEditor).mock.calls[0];
    expect(editor.onMoveBranchToMap(1, "target")).toEqual({
      ok: false,
      notice: { kind: "error", message: "共同編集中はマップ間移動できません。" },
    });
    expect(editor.onExtractBranchToNewMap(1)).toEqual({
      ok: false,
      notice: { kind: "error", message: "共同編集中は切り出しできません。" },
    });
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
    expect({ ...localStorage }).toEqual(before);
  });
});
