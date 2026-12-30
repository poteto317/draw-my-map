// mapEditorSetup の同期モックより先に App Router の dynamic でダイアログを定義する。
import "../LazyEditorDialogs";
import { editorRoot, renderViewNavigationEditor } from "../testing/mapEditorSetup";
import { fireEvent, screen, within } from "@testing-library/react";
import { LEARN_LABEL_PLACEHOLDER } from "@/domain/map/mapLearnMode";

jest.mock("next/dynamic", () => jest.requireActual("next/dist/shared/lib/app-dynamic"));

it("学習中の全マップ検索は待機・失敗・本体表示中の開示を止め、閉じると Enter で開示できる", async () => {
  jest.doMock("../../layout/CrossMapSearchDialog", () => { throw new Error("chunk unavailable"); });
  const user = await renderViewNavigationEditor();
  await user.click(screen.getByRole("button", { name: "アウトライン" }));
  await user.click(screen.getByRole("button", { name: "学習を開始" }));
  const hiddenLabel = `階層3・${LEARN_LABEL_PLACEHOLDER}`;
  const child = await screen.findByRole("button", { name: hiddenLabel });
  await user.click(child);
  const trigger = screen.getByRole("button", { name: "全マップ検索" });

  function expectLearningBlocked(dialog: HTMLElement) {
    fireEvent.keyDown(window, { key: "Enter" });
    expect(child).toHaveAccessibleName(hiddenLabel);
    expect(editorRoot()).toHaveAttribute("inert");
    expect(dialog.closest("[inert]")).toBeNull();
  }

  fireEvent.click(trigger);
  const loading = screen.getByRole("dialog", { name: "全マップ検索" });
  expect(within(loading).getByRole("status")).toHaveTextContent("読み込み中");
  expectLearningBlocked(loading);
  const failed = await screen.findByRole("dialog", { name: "読み込みエラー" });
  await user.click(within(failed).getByRole("alert"));
  expect(failed).toHaveFocus();
  expectLearningBlocked(failed);
  await user.tab();
  expect(within(failed).getByRole("button", { name: "閉じる" })).toHaveFocus();
  jest.dontMock("../../layout/CrossMapSearchDialog");
  await user.keyboard("{Escape}");
  expect(failed).not.toBeInTheDocument();
  expect(editorRoot()).not.toHaveAttribute("inert");
  expect(trigger).toHaveFocus();

  fireEvent.click(trigger);
  const input = await screen.findByRole("combobox", { name: "全マップを検索" });
  expectLearningBlocked(screen.getByRole("dialog", { name: "全マップ検索" }));
  fireEvent.keyDown(input, { key: "Escape" });
  expect(editorRoot()).not.toHaveAttribute("inert");
  expect(trigger).toHaveFocus();
  fireEvent.keyDown(document.body, { key: "Enter" });
  expect(child).toHaveAccessibleName("階層3・内部ノード");
});
