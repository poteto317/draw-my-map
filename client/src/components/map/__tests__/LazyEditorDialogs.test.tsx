import { fireEvent, render, screen } from "@testing-library/react";
import { AppSettingsDialog } from "../LazyEditorDialogs";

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
