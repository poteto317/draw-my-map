import { fireEvent, render, screen } from "@testing-library/react";
import { AppSettingsDialog, CrossMapSearchDialog } from "../LazyEditorDialogs";

import { preloadAppSettings } from "../../layout/preloadDialogs";

jest.mock("next/dynamic", () => jest.requireActual("next/dist/shared/lib/app-dynamic"));
const mockLoad = jest.fn();
jest.mock("../../layout/AppSettingsDialog", () => {
  mockLoad();
  throw new Error("chunk unavailable");
});

it("設定は閉じている間は読み込まず、先読み失敗後も閉じてフォーカスを戻せる", async () => {
  const trigger = document.createElement("button");
  document.body.append(trigger);
  const props = {
    showMinimap: true, onShowMinimapChange: jest.fn(),
    wheelZoomSensitivity: 1, onWheelZoomSensitivityChange: jest.fn(),
    onOpenDockCustomize: jest.fn(), onClose: jest.fn(),
    dialogMouseClickedAtRef: { current: null }, initialFocusRef: { current: trigger },
  };
  const { rerender } = render(<AppSettingsDialog {...props} open={false} />);
  expect(mockLoad).not.toHaveBeenCalled();
  await preloadAppSettings();
  expect(mockLoad).toHaveBeenCalledTimes(1);
  rerender(<AppSettingsDialog {...props} open />);
  expect(await screen.findByRole("alert")).toHaveTextContent("読み込みに失敗しました");
  fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
  expect(props.onClose).toHaveBeenCalled();
  rerender(<AppSettingsDialog {...props} open={false} />);
  expect(trigger).toHaveFocus();
  trigger.remove();
});

it("全マップ検索の読込失敗時もクリックと長押しを保護し、閉じて再マウントすると本体を読み直す", async () => {
  const load = jest.fn(() => { throw new Error("chunk unavailable"); });
  jest.doMock("../../layout/CrossMapSearchDialog", load);
  const props = {
    corpus: { readableMaps: [], unreadableMaps: [] },
    storageMode: "persistent" as const,
    onClose: jest.fn(), onMouseClick: jest.fn(), onSelectMatch: jest.fn(),
  };
  const view = render(<CrossMapSearchDialog {...props} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("読み込みに失敗しました。");
  const close = screen.getByRole("button", { name: "閉じる" });
  expect(close).toHaveFocus();
  for (const key of ["Enter", " "]) {
    expect(fireEvent.keyDown(close, { key, repeat: true })).toBe(false);
  }
  fireEvent.click(close, { detail: 2 });
  expect(props.onMouseClick).toHaveBeenCalledTimes(1);
  expect(props.onClose).not.toHaveBeenCalled();
  view.rerender(<CrossMapSearchDialog {...props} />);
  expect(load).toHaveBeenCalledTimes(1);
  fireEvent.click(close, { detail: 1 });
  expect(props.onMouseClick).toHaveBeenCalledTimes(2);
  expect(props.onClose).toHaveBeenCalledTimes(1);
  view.unmount();

  jest.dontMock("../../layout/CrossMapSearchDialog");
  render(<CrossMapSearchDialog {...props} />);
  expect(await screen.findByRole("combobox", { name: "全マップを検索" })).toHaveFocus();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
