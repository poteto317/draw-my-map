const inactiveLearnDisplay = { learningActive: false, revealedNodeIds: new Set<number>() };
import { LEARN_LABEL_PLACEHOLDER } from "@/domain/map/mapLearnMode";
import { useState } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { OutlineEditor, type OutlineEditorProps } from "../OutlineEditor";
import { buildOutlineRows } from "@/domain/outline/outlineRows";
import { useOutlineEditorActions, type OutlineEditorUiActions } from "@/hooks/useOutlineEditorActions";
import { createTestNode } from "@/testing/createTestNode";
import type { Node } from "@/types/node";

const initial = [createTestNode({ id: 1, label: "根" }), createTestNode({ id: 3, label: "末尾" }), createTestNode({ id: 2, parentId: 1, label: "子" })];
const scroll = jest.fn();
beforeAll(() => { Element.prototype.scrollIntoView = scroll; });
beforeEach(() => { jest.clearAllMocks(); });
function actionsStub(): OutlineEditorUiActions {
  return { draft: null, focusRequest: null, canAddRoot: true, canAddRelated: true, canEdit: true, canMoveUp: true, canMoveDown: true, canIndent: true, canOutdent: true, canDelete: true,
    select: jest.fn(), beginEdit: jest.fn(), setDraftText: jest.fn(), finishEdit: jest.fn(), cancelEdit: jest.fn(), invalidateDraft: jest.fn(), addRoot: jest.fn(), addChild: jest.fn(), addSibling: jest.fn(), move: jest.fn(), changeIndent: jest.fn(), deleteSelected: jest.fn() };
}
function props(overrides: Partial<OutlineEditorProps> = {}): OutlineEditorProps {
  return {
    learnDisplay: inactiveLearnDisplay,
    nodes: initial,
    model: buildOutlineRows(initial),
    selectedNodeId: 2,
    documentRevision: 0,
    enabled: true,
    actions: actionsStub(),
    taskProgress: new Map(),
    ...overrides,
  };
}
const row = (name: string) => screen.getByRole("button", { name });

it("行の表示が変わらなくても再描画後は最新の操作を呼ぶ", () => {
  const p = props();
  const { rerender } = render(<OutlineEditor {...p} />);
  const latest = actionsStub();
  rerender(<OutlineEditor {...p} actions={latest} />);

  const root = row("階層1・根");
  fireEvent.click(root);
  fireEvent.doubleClick(root);
  fireEvent.keyDown(root, { key: "ArrowDown" });
  expect(latest.select).toHaveBeenNthCalledWith(1, 1);
  expect(latest.select).toHaveBeenNthCalledWith(2, 2);
  expect(latest.beginEdit).toHaveBeenCalledWith(1);
  expect(p.actions.select).not.toHaveBeenCalled();
  expect(p.actions.beginEdit).not.toHaveBeenCalled();
});

it("rendersAllRowsAndRovingEntry", () => {
  const long = "長文".repeat(150);
  const nodes = [...initial, createTestNode({ id: 4, label: "" }), createTestNode({ id: 5, label: long })];
  const p = props({ nodes, model: buildOutlineRows(nodes) });
  const view = render(<OutlineEditor {...p} />);
  const rows = within(screen.getByRole("list")).getAllByRole("button");
  expect(rows.map(button => button.getAttribute("aria-label"))).toEqual(["階層1・根", "階層2・子", "階層1・末尾", "階層1・新しいノード", `階層1・${long}`]);
  expect(rows.filter(button => button.tabIndex === 0)).toEqual([rows[1]]);
  expect(rows[1]).toHaveAttribute("aria-pressed", "true");
  expect(rows[4]).toHaveTextContent(long);
  expect(document.activeElement).toBe(document.body);
  expect(scroll).toHaveBeenCalledTimes(1);
  view.rerender(<OutlineEditor {...p} />);
  expect(scroll).toHaveBeenCalledTimes(1);
  view.rerender(<OutlineEditor {...p} selectedNodeId={null} />);
  expect(rows[0]).toHaveAttribute("tabindex", "0");
  view.rerender(<OutlineEditor {...p} selectedNodeId={3} />);
  expect(scroll).toHaveBeenCalledTimes(2);
});

it("ラベル行に fontSize / weight / underline を反映し、空ラベルのフォールバックにも書式を付ける", () => {
  const nodes = [
    createTestNode({
      id: 1,
      label: "装飾",
      labelFontSize: 18,
      labelBold: true,
      labelUnderline: true,
    }),
    createTestNode({
      id: 2,
      label: "",
      labelFontSize: 24,
      labelBold: true,
      labelUnderline: true,
    }),
  ];
  render(<OutlineEditor {...props({ nodes, model: buildOutlineRows(nodes), selectedNodeId: 1 })} />);

  const decorated = within(row("階層1・装飾")).getByText("装飾");
  expect(decorated).toHaveStyle({
    fontSize: "18px",
    fontWeight: "bold",
    textDecoration: "underline",
  });

  const fallback = within(row("階層1・新しいノード")).getByText("新しいノード");
  expect(fallback).toHaveStyle({
    fontSize: "24px",
    fontWeight: "bold",
    textDecoration: "underline",
  });
});

it("taskProgress を行末文言と aria-label に含め、折り返し用 block 文言も出す", () => {
  const nodes = [
    createTestNode({ id: 1, label: "親", task: { completed: false } }),
    createTestNode({ id: 2, parentId: 1, label: "子" }),
  ];
  const taskProgress = new Map([[1, { percent: 33, remaining: 2 }]]);
  render(
    <OutlineEditor       {...props({ nodes, model: buildOutlineRows(nodes), selectedNodeId: 1, taskProgress })}
    />,
  );

  const parent = screen.getByRole("button", { name: /階層1・親.*完了率33%.*残り2件/ });
  expect(within(parent).getByText("33%・残り2件")).toBeInTheDocument();
  expect(within(parent).getByText("33%・残り2件")).toHaveClass("block");
});

it("行に icon と kind 色バーを表示する", () => {
  const nodes = [
    createTestNode({
      id: 1,
      label: "疑問ノード",
      icon: "❓",
      kind: "question",
    }),
  ];
  render(<OutlineEditor {...props({ nodes, model: buildOutlineRows(nodes), selectedNodeId: 1 })} />);

  const button = row("階層1・疑問ノード");
  expect(within(button).getByText("❓")).toHaveStyle({ fontSize: "16px" });
  const bar = within(button).getByTestId("node-kind-bar");
  expect(bar).toHaveStyle({
    width: "4px",
    backgroundColor: "var(--node-kind-question)",
  });
});

function Harness({ nodes: supplied = initial, enabled = true, revision = 0, update = jest.fn() }: { nodes?: Node[]; enabled?: boolean; revision?: number; update?: (id: number, text: string) => void }) {
  const [nodes, setNodes] = useState(supplied);
  const [selected, selectNode] = useState<number | null>(1);
  const model = buildOutlineRows(nodes);
  const actions = useOutlineEditorActions({ nodes, selectedNodeId: selected, model, enabled, documentRevision: revision, expandNodes: () => {}, publishNotice: () => {},
    api: { selectNode, updateNodeLabel(id, label) { update(id, label); setNodes(current => current.map(node => node.id === id ? { ...node, label } : node)); return true; }, insertForest: () => ({ ok: false, reason: "placement-failed" }), addChildNode: () => null, addSiblingNode: () => null, reorderSibling: () => ({ ok: false, reason: "placement-failed" }), changeNodeIndent: () => ({ ok: false, reason: "placement-failed" }), deleteNodeOnly(id) { setNodes(current => current.filter(node => node.id !== id).map(node => node.parentId === id ? { ...node, parentId: null } : node)); return { ok: true, deletedId: id }; } } });
  return <OutlineEditor learnDisplay={inactiveLearnDisplay} taskProgress={new Map()} nodes={nodes} model={model} selectedNodeId={selected} documentRevision={revision} enabled={enabled} actions={actions} />;
}

it("行の矢印とHome/Endはfocusと共通選択を変える", () => {
  render(<Harness />);
  for (const [from, key, to] of [["階層1・根", "ArrowDown", "階層2・子"], ["階層2・子", "End", "階層1・末尾"], ["階層1・末尾", "Home", "階層1・根"], ["階層2・子", "ArrowUp", "階層1・根"]]) {
    fireEvent.keyDown(row(from), { key });
    expect(row(to)).toHaveFocus(); expect(row(to)).toHaveAttribute("aria-pressed", "true");
  }
});
it.each(["Enter", "F2", "double", "toolbar"])("%sで編集を開始しEnterで一度だけ確定して行へ戻る", method => {
  const update = jest.fn(); render(<Harness update={update} />);
  if (method === "double") fireEvent.doubleClick(row("階層1・根"));
  else if (method === "toolbar") fireEvent.click(row("ラベル編集"));
  else fireEvent.keyDown(row("階層1・根"), { key: method });
  const input = screen.getByRole("textbox", { name: "ラベル編集" });
  expect(input).toHaveFocus(); fireEvent.change(input, { target: { value: " 新\n文 " } });
  fireEvent.keyDown(input, { key: "Enter" }); fireEvent.blur(input);
  expect(update).toHaveBeenCalledTimes(1); expect(update).toHaveBeenCalledWith(1, " 新\n文 ");
  expect(screen.getByRole("button", { name: /階層1・ 新/ })).toHaveFocus();
  expect(document.activeElement).toHaveAttribute("aria-label", "階層1・ 新\n文 ");
});
it("Escape破棄後のblurは保存せず、再編集できる", () => {
  const update = jest.fn(); render(<Harness update={update} />);
  fireEvent.keyDown(row("階層1・根"), { key: "Enter" });
  const input = screen.getByRole("textbox"); fireEvent.change(input, { target: { value: "破棄" } });
  fireEvent.keyDown(input, { key: "Escape" }); fireEvent.blur(input);
  expect(update).not.toHaveBeenCalled(); expect(row("階層1・根")).toHaveFocus();
  fireEvent.keyDown(row("階層1・根"), { key: "F2" }); expect(screen.getByRole("textbox")).toHaveValue("根");
});
it.each(["Enter", "Escape"])("IME %sはisComposingと229の各条件で未処理", key => {
  render(<Harness />); fireEvent.keyDown(row("階層1・根"), { key: "F2" });
  const input = screen.getByRole("textbox");
  expect(fireEvent.keyDown(input, { key, isComposing: true })).toBe(true);
  expect(fireEvent.keyDown(input, { key, keyCode: 229 })).toBe(true);
  expect(screen.getByRole("textbox")).toBe(input);
});
it("textareaのネイティブ入力キーとrepeatは横取りしない", () => {
  render(<Harness />); fireEvent.keyDown(row("階層1・根"), { key: "F2" });
  const input = screen.getByRole("textbox");
  for (const event of [{ key: "Enter", shiftKey: true }, { key: "z", ctrlKey: true }, { key: "z", metaKey: true }, { key: "Tab" }, { key: "Tab", shiftKey: true }, { key: "Delete" }, { key: "Backspace" }, { key: "Enter", repeat: true }, { key: "Escape", repeat: true }]) expect(fireEvent.keyDown(input, event)).toBe(true);
  expect(screen.getByRole("textbox")).toBe(input);
});
it("blur→別行clickは確定後に選択し、focusを奪わない", async () => {
  const user = userEvent.setup(); const update = jest.fn(); render(<Harness update={update} />);
  await user.dblClick(row("階層1・根")); await user.type(screen.getByRole("textbox"), "変更");
  await user.click(row("階層2・子"));
  expect(update).toHaveBeenCalledTimes(1); expect(row("階層2・子")).toHaveFocus(); expect(row("階層2・子")).toHaveAttribute("aria-pressed", "true");
});
it("通常Spaceは選択だけ、Enterのネイティブclickを二重実行しない", async () => {
  const user = userEvent.setup(); const p = props(); render(<OutlineEditor {...p} />);
  row("階層1・根").focus(); await user.keyboard(" "); expect(p.actions.select).toHaveBeenCalledTimes(1); expect(p.actions.beginEdit).not.toHaveBeenCalled();
  await user.keyboard("{Enter}"); expect(p.actions.beginEdit).toHaveBeenCalledTimes(1); expect(p.actions.select).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(row("階層1・根"), { key: "Enter", repeat: true }); expect(p.actions.beginEdit).toHaveBeenCalledTimes(1);
});
it("toolbarは既定clickだけで操作し矢印を横取りしない", async () => {
  const p = props(); const user = userEvent.setup(); render(<OutlineEditor {...p} />);
  const add = row("ルート追加"); add.focus(); expect(fireEvent.keyDown(add, { key: "ArrowDown" })).toBe(true);
  await user.keyboard("{Enter}"); expect(p.actions.addRoot).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(add, { key: "Enter", repeat: true }); expect(p.actions.addRoot).toHaveBeenCalledTimes(1);
});
it("focus要求の連番を消費し古いrevisionや再renderでは奪わない", () => {
  const p = props(); const view = render(<OutlineEditor {...p} />);
  const request = { target: { kind: "row" as const, nodeId: 2 }, documentRevision: 0, sequence: 1 };
  view.rerender(<OutlineEditor {...p} actions={{ ...p.actions, focusRequest: request }} />); expect(row("階層2・子")).toHaveFocus();
  row("ルート追加").focus(); view.rerender(<OutlineEditor {...p} actions={{ ...p.actions, focusRequest: { ...request } }} />); expect(row("ルート追加")).toHaveFocus();
  view.rerender(<OutlineEditor {...p} actions={{ ...p.actions, focusRequest: { ...request, sequence: 2 } }} />); expect(row("階層2・子")).toHaveFocus();
  row("ルート追加").focus(); view.rerender(<OutlineEditor {...p} documentRevision={1} actions={{ ...p.actions, focusRequest: { ...request, sequence: 3 } }} />); expect(row("ルート追加")).toHaveFocus();
});
it("削除後は先頭、空になればルート追加へfocus", () => {
  render(<Harness nodes={[initial[0]]} />); fireEvent.click(row("ノードだけ削除")); expect(screen.getByText("ノードがありません")).toBeVisible(); expect(row("ルート追加")).toHaveFocus();
});
it("disabledと重複IDは選択と編集を防ぎ、不正構造を通知する", () => {
  const p = props({ enabled: false }); const view = render(<OutlineEditor {...p} />);
  fireEvent.click(row("階層1・根")); fireEvent.keyDown(row("階層1・根"), { key: "F2" }); expect(p.actions.select).not.toHaveBeenCalled(); expect(p.actions.beginEdit).not.toHaveBeenCalled(); expect(row("ルート追加")).toBeDisabled();
  const nodes = [initial[0], initial[0]]; view.rerender(<OutlineEditor {...p} enabled nodes={nodes} model={buildOutlineRows(nodes)} />);
  expect(screen.getByRole("alert")).toBeVisible(); expect(row("階層1・根")).toBeDisabled();
});

it("選択がなければtoolbar編集できない", () => {
  const p = props({ selectedNodeId: null }); render(<OutlineEditor {...p} />);
  expect(row("ラベル編集")).toBeDisabled(); fireEvent.click(row("ラベル編集")); expect(p.actions.beginEdit).not.toHaveBeenCalled();
});
it("孤立ノードはラベル編集可能で構造操作だけが無効", () => {
  render(<Harness nodes={[createTestNode({ id: 1, parentId: 999, label: "孤立" })]} />);
  expect(row("ルート追加")).toBeDisabled(); expect(row("ノードだけ削除")).toBeDisabled();
  expect(row("ラベル編集")).toBeEnabled(); fireEvent.click(row("ラベル編集")); expect(screen.getByRole("textbox")).toHaveValue("孤立");
});
it("削除後の先頭へfocusし、通常toolbarクリックはblur確定を先に行う", async () => {
  const user = userEvent.setup(); const update = jest.fn(); render(<Harness update={update} />);
  await user.dblClick(row("階層1・根")); await user.type(screen.getByRole("textbox"), "更新");
  await user.click(row("ノードだけ削除"));
  expect(update).toHaveBeenCalledTimes(1); expect(row("階層1・子")).toHaveFocus();
});
it("revision変更とdisabledで古いtextareaを消し後着blurで保存しない", () => {
  const update = jest.fn(); const view = render(<Harness update={update} />);
  fireEvent.keyDown(row("階層1・根"), { key: "F2" }); const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: "古い" } }); view.rerender(<Harness revision={1} update={update} />);
  fireEvent.blur(input); expect(screen.queryByRole("textbox")).not.toBeInTheDocument(); expect(update).not.toHaveBeenCalled();
  fireEvent.keyDown(row("階層1・根"), { key: "F2" }); const next = screen.getByRole("textbox");
  view.rerender(<Harness revision={1} enabled={false} update={update} />); fireEvent.blur(next); expect(update).not.toHaveBeenCalled();
});
it("深さ表示は実値、字下げだけが一定以上で止まる", () => {
  const nodes = Array.from({ length: 16 }, (_, index) => createTestNode({ id: index + 1, parentId: index === 0 ? null : index, label: String(index + 1) }));
  render(<OutlineEditor {...props({ nodes, model: buildOutlineRows(nodes) })} />);
  expect(row("階層16・16")).toBeVisible();
  expect(row("階層16・16").parentElement?.style.paddingInlineStart).toBe(row("階層14・14").parentElement?.style.paddingInlineStart);
});
it("初回に残っていたfocus要求ではモードボタンから奪わない", () => {
  const p = props();
  const view = render(<button type="button">アウトラインに切替</button>);
  row("アウトラインに切替").focus();
  view.rerender(<><button type="button">アウトラインに切替</button><OutlineEditor {...p} actions={{ ...p.actions, focusRequest: { target: { kind: "row", nodeId: 2 }, documentRevision: 0, sequence: 5 } }} /></>);
  expect(row("アウトラインに切替")).toHaveFocus();
  const focus = jest.spyOn(row("階層2・子"), "focus");
  const content = <><button type="button">アウトラインに切替</button><OutlineEditor {...p} actions={{ ...p.actions, focusRequest: { target: { kind: "row", nodeId: 2 }, documentRevision: 0, sequence: 6 } }} /></>;
  view.rerender(content); expect(row("階層2・子")).toHaveFocus(); expect(focus).toHaveBeenCalledTimes(1);
  row("アウトラインに切替").focus(); view.rerender(content); expect(row("アウトラインに切替")).toHaveFocus(); expect(focus).toHaveBeenCalledTimes(1);
});
it("同じ選択で再有効化してもscrollせず、無効中の選択変更は復帰時にscrollする", () => {
  const p = props(); const view = render(<OutlineEditor {...p} />);
  expect(scroll).toHaveBeenCalledTimes(1);
  view.rerender(<OutlineEditor {...p} enabled={false} />);
  view.rerender(<OutlineEditor {...p} />);
  expect(scroll).toHaveBeenCalledTimes(1);
  view.rerender(<OutlineEditor {...p} enabled={false} />);
  view.rerender(<OutlineEditor {...p} selectedNodeId={3} enabled={false} />);
  expect(scroll).toHaveBeenCalledTimes(1);
  view.rerender(<OutlineEditor {...p} selectedNodeId={3} />);
  expect(scroll).toHaveBeenCalledTimes(2);
});

function selectionStatus() {
  return screen.getByRole("status");
}

it("キーボードまたはクリックで選択が変わると live が更新され、同じ ID 再選択では文言が変わらない", () => {
  render(<Harness />);
  const status = selectionStatus();
  expect(status).toHaveAttribute("aria-live", "polite");
  expect(status).toHaveClass("sr-only");
  expect(status).toHaveTextContent("全3件中1件目、階層1、根");

  fireEvent.keyDown(row("階層1・根"), { key: "ArrowDown" });
  expect(status).toHaveTextContent("全3件中2件目、階層2、子");
  expect(selectionStatus()).toBe(status);

  const afterArrow = status.textContent;
  fireEvent.click(row("階層2・子"));
  expect(status.textContent).toBe(afterArrow);

  fireEvent.keyDown(row("階層2・子"), { key: "End" });
  expect(status).toHaveTextContent("全3件中3件目、階層1、末尾");
  fireEvent.keyDown(row("階層1・末尾"), { key: "Home" });
  expect(status).toHaveTextContent("全3件中1件目、階層1、根");
});

it("空ラベルは getNodeDisplayLabel の表示名を live に使い、空マップでは live を更新しない", () => {
  render(<Harness nodes={[createTestNode({ id: 1, label: "" })]} />);
  const status = selectionStatus();
  expect(status).toHaveTextContent("全1件中1件目、階層1、新しいノード");

  fireEvent.click(row("ノードだけ削除"));
  expect(screen.getByText("ノードがありません")).toBeVisible();
  expect(status).toHaveTextContent("全1件中1件目、階層1、新しいノード");
  expect(selectionStatus()).toBe(status);

  const empty = render(<OutlineEditor {...props({ nodes: [], model: buildOutlineRows([]), selectedNodeId: null })} />);
  expect(within(empty.container).getByRole("status")).toBeEmptyDOMElement();
});

it("行フォーカスから Shift+Tab でアウトライン操作ツールバーへ到達できる", async () => {
  const user = userEvent.setup();
  render(<Harness />);
  row("階層1・根").focus();
  await user.tab({ shift: true });
  expect(document.activeElement?.closest('[aria-label="アウトライン操作"]')).not.toBeNull();
  expect(within(screen.getByRole("group", { name: "アウトライン操作" })).getAllByRole("button"))
    .toContain(document.activeElement);
});

it("学習中の未開示ラベルだけプレースホルダを出す", () => {
  const learnDisplay = { learningActive: true, revealedNodeIds: new Set([2]) };
  render(<OutlineEditor {...props({ learnDisplay, selectedNodeId: 2 })} />);
  expect(screen.getAllByRole("button", { name: `階層1・${LEARN_LABEL_PLACEHOLDER}` }).length).toBeGreaterThan(0);
  expect(row("階層2・子")).toBeInTheDocument();
});

it("学習中に選択中の行で Enter は開示、ラベル編集を開始しない", () => {
  const onLearnRevealNode = jest.fn();
  const learnDisplay = { learningActive: true, revealedNodeIds: new Set<number>() };
  const actions = actionsStub();
  render(
    <OutlineEditor
      {...props({
        learnDisplay,
        selectedNodeId: 2,
        onLearnRevealNode,
        actions,
      })}
    />,
  );
  fireEvent.keyDown(row(`階層2・${LEARN_LABEL_PLACEHOLDER}`), { key: "Enter" });
  expect(onLearnRevealNode).toHaveBeenCalledWith(2);
  expect(actions.beginEdit).not.toHaveBeenCalled();
});

it("学習中のダブルクリックでラベル編集を開始しない", () => {
  const learnDisplay = { learningActive: true, revealedNodeIds: new Set<number>() };
  const actions = actionsStub();
  render(
    <OutlineEditor
      {...props({
        learnDisplay,
        selectedNodeId: 2,
        actions,
      })}
    />,
  );
  fireEvent.doubleClick(row(`階層2・${LEARN_LABEL_PLACEHOLDER}`));
  expect(actions.beginEdit).not.toHaveBeenCalled();
  expect(screen.queryByRole("textbox", { name: "ラベル編集" })).not.toBeInTheDocument();
});

it("5000行を仮想化して画面外への移動、再入、編集中のスクロールを保つ", async () => {
  const nodes = Array.from({ length: 5000 }, (_, i) => createTestNode({ id: i+1, label: String(i+1) }));
  render(<Harness nodes={nodes} />);
  const list = screen.getByRole("list");
  const viewport = list.parentElement!;
  expect(list.childElementCount).toBeLessThan(40);
  fireEvent.keyDown(row("階層1・1"), { key: "End" });
  expect(row("階層1・5000")).toHaveFocus();
  expect(list.childElementCount).toBeLessThan(40);
  fireEvent.scroll(viewport, { target: { scrollTop: parseFloat(list.style.height)/2 } });
  expect(row("階層1・2501")).toBeInTheDocument();
  expect(list.childElementCount).toBeLessThan(40);
  fireEvent.pointerDown(list);
  fireEvent.focus(viewport);
  fireEvent.pointerUp(list);
  expect(row("階層1・2501")).toBeInTheDocument();
  const entry = screen.getByRole("button", { name: "選択行に戻る" });
  expect(entry.tabIndex).toBe(0);
  await userEvent.tab({ shift: true });
  expect(row("階層1・5000")).toHaveFocus();
  fireEvent.doubleClick(row("階層1・5000"));
  const input = screen.getByRole("textbox");
  fireEvent.change(input, {target:{value:"未確定"}});
  fireEvent.scroll(viewport, { target: { scrollTop: 0 } });
  expect(row("階層1・1")).toBeInTheDocument();
  expect(list.childElementCount).toBeLessThan(40);
  expect(input).toHaveFocus();
  expect(input).toHaveValue("未確定");
});

it("1文字の入力を反映し、ラベルの読み取りは編集行の最大1回に抑える", () => {
  const read = jest.fn();
  const nodes = initial.map(node => ({ ...node, get label(){ read(node.id); return node.label; } }));
  render(<Harness nodes={nodes} />);
  fireEvent.doubleClick(row("階層1・根"));
  read.mockClear();
  fireEvent.change(screen.getByRole("textbox"), {target:{value:"根a"}});
  expect(screen.getByRole("textbox")).toHaveValue("根a");
  // React Compiler が編集行のラベルも再利用する場合は読み取りが発生しない。
  expect(read.mock.calls.length).toBeLessThanOrEqual(1);
  for (const [nodeId] of read.mock.calls) expect(nodeId).toBe(1);
});

it("複数行の高さが変わると次の行の位置も変わる", () => {
  const original = global.ResizeObserver;
  let measure: ResizeObserverCallback;
  global.ResizeObserver = class {
    constructor(callback: ResizeObserverCallback) { measure = callback; }
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  try {
    render(<Harness nodes={[createTestNode({ id: 1, label: "根\n行" }), initial[1]]} />);
    const [first, second] = screen.getAllByRole("listitem");
    for (const height of [120, 240]) {
      jest.spyOn(first, "getBoundingClientRect").mockReturnValue({ height } as DOMRect);
      act(() => measure([{ target: first, contentRect: first.getBoundingClientRect(), borderBoxSize: [], contentBoxSize: [], devicePixelContentBoxSize: [] }], {} as ResizeObserver));
      expect(second.style.top).toBe(`${height + 4}px`);
    }
  } finally {
    global.ResizeObserver = original;
  }
});

it("End 後に複数行の実測値が届いても末尾のフォーカスを保持し、手動スクロールで補正を解除する", () => {
  const original = global.ResizeObserver;
  let measure: ResizeObserverCallback;
  global.ResizeObserver = class {
    constructor(callback: ResizeObserverCallback) { measure = callback; }
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  try {
    const nodes = Array.from({ length: 200 }, (_, i) => createTestNode({ id: i+1, label: String(i+1) }));
    render(<Harness nodes={nodes} />);
    const list = screen.getByRole("list");
    const viewport = list.parentElement!;
    fireEvent.keyDown(row("階層1・1"), { key: "End" });
    const last = row("階層1・200");
    fireEvent.scroll(viewport);
    const entries = screen.getAllByRole("listitem").map(target => {
      const contentRect = { height: 200 } as DOMRect;
      jest.spyOn(target, "getBoundingClientRect").mockReturnValue(contentRect);
      return { target, contentRect, borderBoxSize: [], contentBoxSize: [], devicePixelContentBoxSize: [] };
    });
    act(() => measure(entries, {} as ResizeObserver));
    expect(last).toHaveFocus();
    expect(viewport.scrollTop + 640).toBe(parseFloat(list.style.height));
    fireEvent.scroll(viewport, { target: { scrollTop: 0 } });
    expect(last).not.toBeInTheDocument();
    expect(row("階層1・1")).toBeInTheDocument();
  } finally {
    global.ResizeObserver = original;
  }
});

it("低い表示領域で長いラベルを編集すると行末の入力欄を表示し、手動スクロール後は追従しない", () => {
  const original = global.ResizeObserver;
  let measure: ResizeObserverCallback;
  global.ResizeObserver = class {
    constructor(callback: ResizeObserverCallback) { measure = callback; }
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  try {
    render(<Harness nodes={[createTestNode({ id: 1, label: "長文\n".repeat(20) })]} />);
    const item = screen.getByRole("listitem");
    const viewport = screen.getByRole("list").parentElement!;
    Object.defineProperty(viewport, "clientHeight", { value: 120 });
    fireEvent.doubleClick(within(item).getByRole("button"));
    const input = screen.getByRole("textbox");
    function resize(height: number) {
      jest.spyOn(item, "getBoundingClientRect").mockReturnValue({ height } as DOMRect);
      const entries = [viewport, item].map(target => ({
        target, contentRect: target.getBoundingClientRect(), borderBoxSize: [], contentBoxSize: [], devicePixelContentBoxSize: [],
      }));
      act(() => measure(entries, {} as ResizeObserver));
    }
    resize(600);
    expect(input).toHaveFocus();
    expect(viewport.scrollTop + viewport.clientHeight).toBeGreaterThanOrEqual(600);
    fireEvent.scroll(viewport, { target: { scrollTop: 40 } });
    resize(700);
    expect(viewport.scrollTop).toBe(40);
    expect(input).toHaveFocus();
  } finally {
    global.ResizeObserver = original;
  }
});
it.each(["Enter", " "])("toolbarは押し続けの%pの既定動作だけを止める", key => {
  render(<OutlineEditor {...props()} />);
  const add = row("ルート追加");
  expect(fireEvent.keyDown(add, { key, repeat: true })).toBe(false);
  expect(fireEvent.keyDown(add, { key })).toBe(true);
});
