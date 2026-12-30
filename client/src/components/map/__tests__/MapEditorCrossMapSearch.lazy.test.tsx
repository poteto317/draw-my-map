// mapEditorSetup の同期モックより先に App Router の dynamic でダイアログを定義する。
import "../LazyEditorDialogs";
import { addNodeAt, exportedMap, renderEditor } from "../testing/mapEditorSetup";
import { act, fireEvent, screen, within } from "@testing-library/react";

jest.mock("next/dynamic", () => jest.requireActual("next/dist/shared/lib/app-dynamic"));

function expectActivationGuard(button: HTMLElement) {
  expect(button).toHaveFocus();
  for (const key of ["Enter", " "]) {
    expect(fireEvent.keyDown(button, { key, repeat: true })).toBe(false);
    expect(fireEvent.keyDown(button, { key })).toBe(true);
  }
}

function expectGuardedClose(dialog: HTMLElement, mouseClick: { current: number | null }) {
  const close = within(dialog).getByRole("button", { name: "閉じる" });
  expectActivationGuard(close);
  mouseClick.current = null;
  fireEvent.click(close, { detail: 2 });
  expect(mouseClick.current).toEqual(expect.any(Number));
  expect(dialog).toBeInTheDocument();
  mouseClick.current = null;
  fireEvent.click(close, { detail: 1 });
  expect(mouseClick.current).toEqual(expect.any(Number));
  expect(dialog).not.toBeInTheDocument();
}

it("全マップ検索は待機中の操作を保護し、中止後に本体が届いてもフォーカスを奪わない", async () => {
  const dialogMouseClickedAtRef = { current: null };
  await renderEditor({ dialogMouseClickedAtRef });
  addNodeAt(300, 200);
  const trigger = screen.getByRole("button", { name: "全マップ検索" });
  fireEvent.keyDown(window, { key: "f", ctrlKey: true, shiftKey: true });
  const loading = screen.getByRole("dialog", { name: "全マップ検索" });
  expect(within(loading).getByRole("status")).toHaveTextContent("読み込み中");
  const close = within(loading).getByRole("button", { name: "閉じる" });
  expect(close).toHaveFocus();
  // 待機文を押したときのフォーカス先から Tab で閉じるボタンへ戻れる。
  loading.focus();
  expect(loading).toHaveFocus();
  expect(fireEvent.keyDown(loading, { key: "Tab" })).toBe(false);
  expect(close).toHaveFocus();
  expect(fireEvent.keyDown(close, { key: "Tab" })).toBe(false);
  expect(close).toHaveFocus();
  fireEvent.keyDown(close, { key: "z", ctrlKey: true });
  fireEvent.keyDown(close, { key: "Escape" });
  expect(loading).not.toBeInTheDocument();
  expectActivationGuard(trigger);

  // 同じ import が完了する前に開き直して、ボタンでも中止する。
  fireEvent.click(trigger);
  expectGuardedClose(screen.getByRole("dialog"), dialogMouseClickedAtRef);
  await act(async () => { await import("../../layout/CrossMapSearchDialog"); });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
  expect(exportedMap().nodes).toHaveLength(1);

  fireEvent.click(trigger);
  const input = await screen.findByRole("combobox", { name: "全マップを検索" });
  expect(input).toHaveFocus();
  fireEvent.change(input, { target: { value: "前回" } });
  fireEvent.keyDown(input, { key: "Escape" });
  expect(trigger).toHaveFocus();
  fireEvent.click(trigger);
  expect(await screen.findByRole("combobox", { name: "全マップを検索" })).toHaveValue("");
});
