import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as loaders from "@/components/layout/preloadDialogs";
import { NodeContextMenu } from "@/components/map/NodeContextMenu";
import { isInsideNodeContextMenu } from "@/hooks/nodeContextMenuDom";
import {
  measureNodeContextMenuHeight,
  NODE_CONTEXT_MENU_SIZE,
  NODE_CONTEXT_MENU_WIDTH,
} from "@/components/map/nodeContextMenuLayout";

jest.mock("@/components/layout/preloadDialogs", () => ({
  preloadBranchExtract: jest.fn(),
  preloadRelationPartnerPicker: jest.fn(),
}));

type MenuProps = Parameters<typeof NodeContextMenu>[0];

const position = { x: 0, y: 0 };
const allItemProps: MenuProps = {
  position,
  onGenerateIllustration: jest.fn(),
  extractVisible: true,
  onBeginBranchExtract: jest.fn(),
  relationAddVisible: true,
  onBeginRelationAdd: jest.fn(),
  relationConnectVisible: true,
  onConnectRelation: jest.fn(),
  groupCreateVisible: true,
  onCreateGroup: jest.fn(),
  branchGroupVisible: true,
  onCreateBranchGroup: jest.fn(),
  layoutPinnedVisible: true,
  onToggleLayoutPinned: jest.fn(),
  branchLayoutVisible: true,
  onSetBranchLayout: jest.fn(),
};

describe("NodeContextMenu", () => {
  it("指定位置にメニューと項目を表示する", () => {
    render(<NodeContextMenu hasIllustration={false} position={{ x: 10, y: 20 }} onGenerateIllustration={jest.fn()} />);

    expect(screen.getByRole("menu")).toHaveStyle({ left: "10px", top: "20px" });
    expect(screen.getByRole("menuitem", { name: "イラストを生成" })).toBeInTheDocument();
  });

  it("項目クリックでコールバックを呼ぶ", async () => {
    const onGenerateIllustration = jest.fn();
    render(<NodeContextMenu hasIllustration={false} position={{ x: 0, y: 0 }} onGenerateIllustration={onGenerateIllustration} />);

    await userEvent.click(screen.getByRole("menuitem", { name: "イラストを生成" }));

    expect(onGenerateIllustration).toHaveBeenCalledTimes(1);
  });

  it("メニュー上のdouble-clickを親へ伝播しない", async () => {
    const onDoubleClick = jest.fn();
    render(
      <div onDoubleClick={onDoubleClick}>
        <NodeContextMenu hasIllustration={false} position={{ x: 0, y: 0 }} onGenerateIllustration={jest.fn()} />
      </div>,
    );

    await userEvent.dblClick(screen.getByRole("menuitem"));

    expect(onDoubleClick).not.toHaveBeenCalled();
  });

  it("外形サイズをレイアウト定数どおりに指定する", () => {
    render(<NodeContextMenu hasIllustration={false} position={{ x: 0, y: 0 }} onGenerateIllustration={jest.fn()} />);

    expect(screen.getByRole("menu")).toHaveStyle({
      width: `${NODE_CONTEXT_MENU_WIDTH}px`,
      height: `${measureNodeContextMenuHeight(1)}px`,
    });
  });

  it("メニューとその項目はメニュー内判定でtrueになる", () => {
    render(<NodeContextMenu hasIllustration={false} position={{ x: 0, y: 0 }} onGenerateIllustration={jest.fn()} />);

    expect(isInsideNodeContextMenu(screen.getByRole("menu"))).toBe(true);
    expect(isInsideNodeContextMenu(screen.getByRole("menuitem"))).toBe(true);
  });

  it("項目のmousedownは既定動作を抑止してフォーカス移動を防ぐ", () => {
    render(<NodeContextMenu hasIllustration={false} position={{ x: 0, y: 0 }} onGenerateIllustration={jest.fn()} />);

    expect(fireEvent.mouseDown(screen.getByRole("menuitem"))).toBe(false);
  });

  it.each([
    ["menuitemradio", "下へ（tb）", "tb"],
    ["menuitemradio", "上へ（bt）", "bt"],
    ["menuitem", "文書の既定に戻す", null],
  ] as const)("枝の配置で %s「%s」の押下時は既定動作を止め、クリックで選んだ値だけを渡す", (role, name, value) => {
    const onSetBranchLayout = jest.fn();
    render(
      <NodeContextMenu
        position={position}
        branchLayoutVisible
        branchLayoutCurrent="rl"
        branchLayoutHasExplicit
        onSetBranchLayout={onSetBranchLayout}
      />,
    );
    expect(screen.getByRole("menuitemradio", { checked: true })).toHaveAccessibleName("左へ（rl）");
    const item = screen.getByRole(role, { name });
    expect(fireEvent.mouseDown(item)).toBe(false);
    expect(onSetBranchLayout).not.toHaveBeenCalled();
    fireEvent.click(item);
    expect(onSetBranchLayout.mock.calls).toStrictEqual([[value]]);
  });

  it("イラストがあるノードでは、項目が「イラストを再生成」になり、クリックで同じコールバックを呼ぶ", async () => {
    const onGenerateIllustration = jest.fn();
    render(<NodeContextMenu position={{ x: 0, y: 0 }} hasIllustration onGenerateIllustration={onGenerateIllustration} />);
    expect(screen.queryByRole("menuitem", { name: "イラストを生成" })).toBeNull();
    await userEvent.click(screen.getByRole("menuitem", { name: "イラストを再生成" }));
    expect(onGenerateIllustration).toHaveBeenCalledTimes(1);
  });

  it("イラスト未配線でもグループ化／枝グループ化を出せる（N6/N7）", async () => {
    const onCreateGroup = jest.fn();
    const onCreateBranchGroup = jest.fn();
    render(
      <NodeContextMenu
        position={{ x: 0, y: 0 }}
        hasIllustration={false}
        groupCreateVisible
        onCreateGroup={onCreateGroup}
        branchGroupVisible
        onCreateBranchGroup={onCreateBranchGroup}
      />,
    );

    expect(screen.queryByRole("menuitem", { name: "イラストを生成" })).not.toBeInTheDocument();
    expect(screen.getByRole("menu")).toHaveStyle({
      height: `${measureNodeContextMenuHeight(2)}px`,
    });
    await userEvent.click(screen.getByRole("menuitem", { name: "グループ化" }));
    expect(onCreateGroup).toHaveBeenCalledTimes(1);
  });

  it("すべての項目を出すと、決まった順に並び、高さが最大の高さと同じになる", () => {
    render(<NodeContextMenu {...allItemProps} />);

    const menu = screen.getByRole("menu");
    expect(Array.from(menu.querySelectorAll("button"), (button) => button.textContent)).toEqual([
      "イラストを生成",
      "枝を別マップに切り出す",
      "関連線を追加",
      "関連線で結ぶ",
      "グループ化",
      "この枝をグループ化",
      "位置を固定",
      "右へ（lr）",
      "左へ（rl）",
      "下へ（tb）",
      "上へ（bt）",
      "文書の既定に戻す",
    ]);
    expect(menu).toHaveStyle({ height: `${NODE_CONTEXT_MENU_SIZE.height}px` });
  });

  it.each<[string, string, MenuProps]>([
    ["切り出しと固定", "枝を別マップに切り出す", {
      position,
      extractVisible: true,
      onBeginBranchExtract: jest.fn(),
      layoutPinnedVisible: true,
      onToggleLayoutPinned: jest.fn(),
    }],
    ["固定だけ", "位置を固定", {
      position,
      layoutPinnedVisible: true,
      onToggleLayoutPinned: jest.fn(),
    }],
    ["枝の方向だけ", "右へ（lr）", {
      position,
      branchLayoutVisible: true,
      onSetBranchLayout: jest.fn(),
    }],
  ])("最初に表示した項目へフォーカスする（%s → %s）", (_shown, focusedLabel, props) => {
    render(<NodeContextMenu {...props} />);

    expect(screen.getByText(focusedLabel)).toHaveFocus();
  });

  it.each([
    ["枝を別マップに切り出す", "onBeginBranchExtract", "extractDisabled"],
    ["関連線を追加", "onBeginRelationAdd", "relationAddDisabled"],
    ["関連線で結ぶ", "onConnectRelation", "relationConnectDisabled"],
    ["グループ化", "onCreateGroup", "groupCreateDisabled"],
    ["この枝をグループ化", "onCreateBranchGroup", "branchGroupDisabled"],
    ["位置を固定", "onToggleLayoutPinned", "layoutPinnedDisabled"],
  ] as const)("「%s」は、自分の操作だけを呼び、自分の無効の指定だけで無効になる", (label, handlerName, disabledName) => {
    const handler = jest.fn();
    const { rerender } = render(<NodeContextMenu {...allItemProps} {...{ [handlerName]: handler }} />);
    const button = screen.getByRole("menuitem", { name: label });

    for (const other of screen.getAllByRole("menuitem")) {
      if (other !== button) fireEvent.click(other);
    }
    expect(handler).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(handler).toHaveBeenCalledTimes(1);

    expect(button).toBeEnabled();
    rerender(<NodeContextMenu {...allItemProps} {...{ [disabledName]: true }} />);
    // 枝の方向を指定していないので、「文書の既定に戻す」は常に無効
    expect(screen.getAllByRole("menuitem").filter((item) => item.matches(":disabled"))).toEqual([
      button,
      screen.getByRole("menuitem", { name: "文書の既定に戻す" }),
    ]);
  });

  it("切り出しと関連線の追加だけが、ポインターが入ったときとフォーカスで先読みする", () => {
    render(<NodeContextMenu {...allItemProps} />);
    const preloadCounts = () => ({
      extract: jest.mocked(loaders.preloadBranchExtract).mock.calls.length,
      relation: jest.mocked(loaders.preloadRelationPartnerPicker).mock.calls.length,
    });

    for (const button of screen.getByRole("menu").querySelectorAll("button")) {
      const expected = {
        extract: button.textContent === "枝を別マップに切り出す" ? 1 : 0,
        relation: button.textContent === "関連線を追加" ? 1 : 0,
      };
      // 最初の項目は表示したときにフォーカスされるので、イベントごとに回数を消してから確かめる
      jest.clearAllMocks();
      fireEvent.pointerEnter(button);
      expect(preloadCounts()).toEqual(expected);
      jest.clearAllMocks();
      fireEvent.focus(button);
      expect(preloadCounts()).toEqual(expected);
    }
  });
});
