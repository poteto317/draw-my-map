import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import { transformSync } from "@babel/core";
import { renderHook } from "@testing-library/react";
import reactCompiler, { type Logger } from "babel-plugin-react-compiler";
import ts from "typescript";
import { createEmptyMapLibraryMeta } from "@/domain/mapLibrary/mapLibraryMetaModel";
import { useCrossMapCorpus, type UseCrossMapCorpusOptions } from "@/hooks/useCrossMapCorpus";
import { mapBodyKey } from "@/services/persistence/mapLibraryStorage";
import { createTestNode } from "@/testing/createTestNode";
import { createRecordingStorage, seedMapLibrary } from "@/testing/mapLibraryTestStorage";

// 通常の Jest では React Compiler が動かない。対象のフックだけを変換し、
// コンパイラが生成したメモ化処理も含めて Jest と同じ React で実行する。
function compileCorpusHook(): typeof useCrossMapCorpus {
  const filename = require.resolve("@/hooks/useCrossMapCorpus");
  let memoSlots = 0;
  const logger: Logger = {
    logEvent(_, event) {
      if (event.kind === "CompileSuccess" && event.fnName === "useCrossMapCorpus") {
        memoSlots = event.memoSlots;
      }
    },
  };
  const compiled = transformSync(readFileSync(filename, "utf8"), {
    filename,
    babelrc: false,
    configFile: false,
    parserOpts: { plugins: ["typescript"] },
    plugins: [[reactCompiler, { logger }]],
  });
  if (!compiled?.code || memoSlots === 0) {
    throw new Error("React Compiler が useCrossMapCorpus のメモ化を生成しませんでした。");
  }

  const { outputText } = ts.transpileModule(compiled.code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ESNext },
  });
  const exports = {} as typeof import("@/hooks/useCrossMapCorpus");
  compileFunction(outputText, ["exports", "require"], { filename })(exports, require);
  return exports.useCrossMapCorpus;
}

function mapBody(label: string): string {
  return JSON.stringify({ version: 3, layoutMode: "manual", nodes: [createTestNode({ label })] });
}

describe.each([
  { mode: "通常の Jest", useCorpus: useCrossMapCorpus },
  { mode: "React Compiler 変換後", useCorpus: compileCorpusHook() },
])("useCrossMapCorpus ($mode)", ({ useCorpus }) => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each(["再有効化", "再取得要求"] as const)("%s で一覧が同じでも本文を読み直す", (trigger) => {
    const { storage } = createRecordingStorage();
    const { maps } = seedMapLibrary(storage, [
      { id: "map-a", json: null },
      { id: "map-b", json: mapBody("変更前") },
    ]);
    const getItem = jest.spyOn(storage, "getItem");
    const initialProps: UseCrossMapCorpusOptions = {
      enabled: true,
      corpusRefreshKey: 0,
      maps,
      currentMapId: "map-a",
      currentMapName: maps[0].name,
      currentNodes: [],
      storage,
      storageMode: "persistent",
      libraryMeta: createEmptyMapLibraryMeta(),
    };
    const { result, rerender } = renderHook(useCorpus, { initialProps });
    const otherLabel = () => result.current.corpus.readableMaps[1].nodes[0].label;
    expect(otherLabel()).toBe("変更前");
    getItem.mockClear();

    if (trigger === "再有効化") rerender({ ...initialProps, enabled: false });
    storage.setItem(mapBodyKey("map-b"), mapBody("変更後"));
    expect(getItem).not.toHaveBeenCalled();
    const next = trigger === "再有効化" ? initialProps : { ...initialProps, corpusRefreshKey: 1 };
    rerender(next);
    expect(otherLabel()).toBe("変更後");
    rerender({ ...next });
    expect(getItem.mock.calls).toEqual([[mapBodyKey("map-b")]]);
  });
});
