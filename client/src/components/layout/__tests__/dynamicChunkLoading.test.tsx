import fs from "node:fs";
import path from "node:path";
import dynamic from "next/dynamic";
import { render, screen } from "@testing-library/react";
import {
  DYNAMIC_CHUNK_LOAD_FAILED_MESSAGE,
  dynamicChunkLoading,
} from "@/components/layout/dynamicChunkLoading";

const CHUNK_LOAD_FAILED_CLASS = "text-sm text-red-700 dark:text-red-300";
const clientRoot = path.resolve(__dirname, "../../../..");

const BrokenDialog = dynamic(
  () => Promise.reject(new Error("chunk failed")),
  { ssr: false, loading: dynamicChunkLoading },
);

function EditorFrame() {
  return (
    <div>
      <p>マップ本文</p>
      <BrokenDialog />
    </div>
  );
}

describe("dynamicChunkLoading", () => {
  it("エラーが無ければ何も出さない", () => {
    expect(dynamicChunkLoading()).toBeNull();
    expect(dynamicChunkLoading({ error: null })).toBeNull();
  });

  it("loader が reject しても本文が残り、失敗文言が出る", async () => {
    render(<EditorFrame />);
    expect(screen.getByText("マップ本文")).toBeInTheDocument();
    expect(await screen.findByRole("alert")).toHaveTextContent(DYNAMIC_CHUNK_LOAD_FAILED_MESSAGE);
    expect(screen.getByRole("alert")).toHaveAttribute("class", CHUNK_LOAD_FAILED_CLASS);
    expect(screen.getByText("マップ本文")).toBeInTheDocument();
    expect(DYNAMIC_CHUNK_LOAD_FAILED_MESSAGE).toBe("読み込みに失敗しました。");
  });

  it("dynamicChunkLoading は layout にあり、map と layout はそこを import する", () => {
    expect(fs.existsSync(path.join(clientRoot, "src/components/layout/dynamicChunkLoading.tsx"))).toBe(true);
    expect(fs.existsSync(path.join(clientRoot, "src/components/map/dynamicChunkLoading.tsx"))).toBe(false);
    const self = fs.readFileSync(__filename, "utf8");
    const selfPreamble = self.slice(0, self.indexOf("describe("));
    expect(selfPreamble).toContain('from "@/components/layout/dynamicChunkLoading"');
    expect(selfPreamble).not.toContain("components/map/dynamicChunkLoading");
    for (const file of [
      "src/components/layout/NodeNoteSection.tsx",
      "src/components/map/MapEditor.tsx",
    ]) {
      const source = fs.readFileSync(path.join(clientRoot, file), "utf8");
      expect(source).toContain('from "@/components/layout/dynamicChunkLoading"');
      expect(source).not.toContain('from "@/components/map/dynamicChunkLoading"');
    }
  });

  it("next/dynamic の同期モックは src/testing にあり、layout と map のテストはそこを読む", () => {
    expect(fs.existsSync(path.join(clientRoot, "src/testing/mockNextDynamicSync.ts"))).toBe(true);
    expect(fs.existsSync(path.join(clientRoot, "src/components/map/testing/mockNextDynamicSync.ts"))).toBe(false);
    for (const file of [
      "src/components/layout/__tests__/NodeNoteSection.test.tsx",
      "src/components/map/__tests__/MapEditor.test.tsx",
      "src/components/map/__tests__/MapEditorAiAssist.test.tsx",
      "src/components/map/__tests__/MapEditorCommandPalette.test.tsx",
      "src/components/map/__tests__/MapEditorComments.test.tsx",
      "src/components/map/__tests__/MapEditorExchange.test.tsx",
      "src/components/map/__tests__/MapEditorShare.test.tsx",
    ]) {
      const source = fs.readFileSync(path.join(clientRoot, file), "utf8");
      expect(source).toContain('"@/testing/mockNextDynamicSync"');
      expect(source).not.toContain("@/components/map/testing/mockNextDynamicSync");
    }
  });
});
