import {
  renderEditor,
  addNodeAt,
  selectLastNode,
} from "@/components/map/testing/mapEditorSetup";
import fs from "node:fs";
import path from "node:path";
import { fireEvent, render as renderFragment, screen, within } from "@testing-library/react";
import { MapEditor } from "@/components/map/MapEditor";
import { nextDynamicLoaderCalls, nextDynamicLoaderEntry, resetNextDynamicLoaderCalls } from "@/testing/mockNextDynamicSync";
import { SHARE_COMMENT_MESSAGES } from "@/domain/share/shareCommentMessages";
import { SHARE_MESSAGES } from "@/domain/share/shareMessages";
import { writeShareLocalMetaForMap } from "@/services/persistence/shareLocalMetaStorage";
import { createTestStorageSession } from "@/testing/createTestStorageSession";
import { hasRuntimeImport } from "@/testing/hasRuntimeImport";

const EDITOR_DIALOG_MODULES = [
  "@/components/layout/AiAssistDialog",
  "@/components/layout/ShareDialog",
  "@/components/layout/MapCommentsDialog",
] as const;
const EXCHANGE_IMPORT_DIALOG_MODULE = "@/components/layout/ExchangeImportDialog";

function dismissDialog(dialog: HTMLElement) {
  const cancel = within(dialog).queryByRole("button", { name: "キャンセル" });
  fireEvent.click(cancel ?? within(dialog).getByRole("button", { name: "閉じる" }));
}

function expectDynamicOptions(exportName: string) {
  const entry = nextDynamicLoaderEntry(exportName);
  expect(entry?.options?.ssr).toBe(false);
  expect(entry?.options?.loading?.()).toBeNull();
}

describe("必須 Dialog の dynamic", () => {
  const editorSource = fs.readFileSync(path.join(__dirname, "../MapEditor.tsx"), "utf8");
  const importDialogsPath = path.join(__dirname, "../MapEditorImportDialogs.tsx");
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("値の静的 import は無く、競合・publish・印刷入口と開閉条件は静的のまま", () => {
    expect(hasRuntimeImport(editorSource, "@/components/layout/MapConflictConfirmDialog")).toBe(true);
    expect(hasRuntimeImport(editorSource, "@/components/layout/CollabPublishConfirmDialog")).toBe(true);
    expect(hasRuntimeImport(editorSource, "@/components/layout/MapConflictNotice")).toBe(true);
    expect(hasRuntimeImport(editorSource, "@/components/layout/MapPrintControls")).toBe(true);
    expect(editorSource).toContain("{aiAssist.view !== null &&");
    expect(editorSource).toContain("{shareDialogOpen &&");
    expect(editorSource).toContain("{commentsDialog.open &&");
    const importDialogsSource = fs.readFileSync(importDialogsPath, "utf8");
    expect(importDialogsSource).toContain(
      '{exchangeImport.screen !== "closed" && exchangeImport.entry !== null &&',
    );
    for (const specifier of EDITOR_DIALOG_MODULES) {
      expect(hasRuntimeImport(editorSource, specifier)).toBe(false);
      expect(editorSource).toContain(`import("${specifier}")`);
    }
    for (const source of [editorSource, importDialogsSource]) {
      expect(hasRuntimeImport(source, EXCHANGE_IMPORT_DIALOG_MODULE)).toBe(false);
    }
    expect(importDialogsSource).toContain(`import("${EXCHANGE_IMPORT_DIALOG_MODULE}")`);
    expect(editorSource).toContain(
      'import type { MapCommentsDialogFilter } from "@/components/layout/MapCommentsDialog"',
    );
  });

  it("Dialog のチャンク失敗は失敗文言をその枠に出し、エラーが無ければ何も出さない", () => {
    for (const name of ["AiAssistDialog", "ShareDialog", "MapCommentsDialog", "ExchangeImportDialog"]) {
      const loading = nextDynamicLoaderEntry(name)?.options?.loading;
      expect(loading).toEqual(expect.any(Function));
      expect(loading?.()).toBeNull();
      const view = renderFragment(<>{loading?.({ error: new Error("chunk failed") })}</>);
      expect(view.getByRole("alert")).toHaveTextContent("読み込みに失敗しました。");
      expect(view.getByRole("alert")).toHaveAttribute("class", "text-sm text-red-700 dark:text-red-300");
      view.unmount();
    }
  });

  it("閉じているあいだ各 Dialog の loader は 0 で、開くと実体が出る", async () => {
    globalThis.fetch = jest.fn(async () => ({
      ok: false,
      status: 503,
      json: async () => ({ ok: false }),
      text: async () => "",
    })) as unknown as typeof fetch;
    const storage = createTestStorageSession();
    writeShareLocalMetaForMap(window.localStorage, storage.session.mapId, {
      sharedMapId: "sm-1",
      lastPublishedAt: "2026-11-27T00:00:00.000Z",
      linkActive: true,
    });
    resetNextDynamicLoaderCalls();

    const view = await renderEditor({ storage });
    expect(screen.queryByTestId("map-comments-dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "OPML取り込み" })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "重要度を提案" })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: SHARE_MESSAGES.dialogTitle })).not.toBeInTheDocument();
    expect(nextDynamicLoaderCalls("MapCommentsDialog")).toBe(0);
    expect(nextDynamicLoaderCalls("ExchangeImportDialog")).toBe(0);
    expect(nextDynamicLoaderCalls("AiAssistDialog")).toBe(0);
    expect(nextDynamicLoaderCalls("ShareDialog")).toBe(0);

    fireEvent.click(screen.getByRole("button", { name: "コメント" }));
    const comments = screen.getByTestId("map-comments-dialog");
    expect(within(comments).getByText(SHARE_COMMENT_MESSAGES.loginRequired)).toBeInTheDocument();
    expect(nextDynamicLoaderCalls("MapCommentsDialog")).toBeGreaterThanOrEqual(1);
    expect(nextDynamicLoaderCalls("ExchangeImportDialog")).toBe(0);
    expect(nextDynamicLoaderCalls("AiAssistDialog")).toBe(0);
    expect(nextDynamicLoaderCalls("ShareDialog")).toBe(0);
    expectDynamicOptions("MapCommentsDialog");
    dismissDialog(comments);
    expect(screen.queryByTestId("map-comments-dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "OPML取り込み" }));
    const exchange = screen.getByRole("dialog", { name: "OPML取り込み" });
    expect(within(exchange).getByLabelText("ファイル")).toBeInTheDocument();
    expect(nextDynamicLoaderCalls("ExchangeImportDialog")).toBeGreaterThanOrEqual(1);
    expect(nextDynamicLoaderCalls("AiAssistDialog")).toBe(0);
    expect(nextDynamicLoaderCalls("ShareDialog")).toBe(0);
    expectDynamicOptions("ExchangeImportDialog");
    dismissDialog(exchange);
    expect(screen.queryByRole("dialog", { name: "OPML取り込み" })).not.toBeInTheDocument();

    addNodeAt(300, 200);
    selectLastNode();
    fireEvent.click(screen.getByRole("button", { name: "重要度を提案…" }));
    const ai = screen.getByRole("dialog", { name: "重要度を提案" });
    expect(within(ai).getByRole("button", { name: "キャンセル" })).toBeInTheDocument();
    expect(nextDynamicLoaderCalls("AiAssistDialog")).toBeGreaterThanOrEqual(1);
    expect(nextDynamicLoaderCalls("ShareDialog")).toBe(0);
    expectDynamicOptions("AiAssistDialog");
    dismissDialog(ai);
    expect(screen.queryByRole("dialog", { name: "重要度を提案" })).not.toBeInTheDocument();

    view.rerender(<MapEditor {...view.props} shareDialogOpen />);
    const share = screen.getByRole("dialog", { name: SHARE_MESSAGES.dialogTitle });
    expect(within(share).getByText(SHARE_MESSAGES.loginRequired)).toBeInTheDocument();
    expect(nextDynamicLoaderCalls("ShareDialog")).toBeGreaterThanOrEqual(1);
    expectDynamicOptions("ShareDialog");
  });
});
