import fs from "node:fs";
import path from "node:path";
import { act, renderHook } from "@testing-library/react";
import type {
  ForestInsertionTarget,
  ForestItem,
} from "@/domain/nodes/nodeForestInsertion";
import { EXCHANGE_MAX_TEXT_LENGTH } from "@/domain/exchange/exchangeLimits";
import { OUTLINE_TOO_LONG_MESSAGE } from "@/domain/outline/outlineMessages";
// フィクスチャの ZIP は fflate を直接使う。アプリの parseExchangeContent → xmindCodec 経路とは分ける。
import { zipSync, strToU8 } from "fflate";
import { defaultDelimiterFromFileName } from "@/domain/exchange/csvTsvDelimiter";
import type { InsertForestResult } from "@/hooks/useNodes";
import {
  parseExchangeContentImporter,
  useExchangeImport,
  type UseExchangeImportOptions,
} from "@/hooks/useExchangeImport";
import { hasRuntimeImport } from "@/testing/hasRuntimeImport";

jest.mock("@/domain/exchange/csvTsvDelimiter", () => {
  const actual = jest.requireActual<typeof import("@/domain/exchange/csvTsvDelimiter")>(
    "@/domain/exchange/csvTsvDelimiter",
  );
  return {
    ...actual,
    defaultDelimiterFromFileName: jest.fn(actual.defaultDelimiterFromFileName),
  };
});

jest.mock("@/domain/exchange/parseExchangeContent", () => {
  // ファクトリはモジュールが最初に評価されたときだけ走る。テスト本体の静的 import では走らせない。
  // キーはファクトリ内に置く（jest.mock は巻き上がり、外側の const はまだ初期化されていない）。
  const evaluationsKey = "__drawMyMapParseExchangeEvaluations";
  const contentKey = "__drawMyMapParseExchangeContent";
  const xmindKey = "__drawMyMapParseExchangeXmind";
  const actual = jest.requireActual<typeof import("@/domain/exchange/parseExchangeContent")>(
    "@/domain/exchange/parseExchangeContent",
  );
  const g = globalThis as typeof globalThis & Record<string, number | jest.Mock | undefined>;
  const previous = g[evaluationsKey];
  g[evaluationsKey] = (typeof previous === "number" ? previous : 0) + 1;
  const parseExchangeContent = jest.fn(actual.parseExchangeContent);
  const parseExchangeXmind = jest.fn(actual.parseExchangeXmind);
  g[contentKey] = parseExchangeContent;
  g[xmindKey] = parseExchangeXmind;
  return {
    ...actual,
    parseExchangeContent,
    parseExchangeXmind,
  };
});

const PARSE_EVALUATIONS_KEY = "__drawMyMapParseExchangeEvaluations";
const PARSE_CONTENT_KEY = "__drawMyMapParseExchangeContent";
const PARSE_XMIND_KEY = "__drawMyMapParseExchangeXmind";

const defaultDelimiterMock = jest.mocked(defaultDelimiterFromFileName);

function globalSlot(key: string): unknown {
  return (globalThis as Record<string, unknown>)[key];
}

function parseExchangeEvaluations(): number {
  const value = globalSlot(PARSE_EVALUATIONS_KEY);
  return typeof value === "number" ? value : 0;
}

function contentMock(): jest.Mock | undefined {
  const value = globalSlot(PARSE_CONTENT_KEY);
  return typeof value === "function" ? (value as jest.Mock) : undefined;
}

function xmindMock(): jest.Mock | undefined {
  const value = globalSlot(PARSE_XMIND_KEY);
  return typeof value === "function" ? (value as jest.Mock) : undefined;
}

function requireContentMock(): jest.Mock {
  const mock = contentMock();
  if (!mock) throw new Error("parseExchangeContent がまだ動的 import されていない");
  return mock;
}

function requireXmindMock(): jest.Mock {
  const mock = xmindMock();
  if (!mock) throw new Error("parseExchangeXmind がまだ動的 import されていない");
  return mock;
}

type ParseExchangeContentImporter = {
  load: () => Promise<unknown>;
};

/** 実装前は export が無い。そのときは dynamic import の失敗を再現できない。 */
function readParseExchangeContentImporter(
  mod: typeof import("@/hooks/useExchangeImport"),
): ParseExchangeContentImporter {
  const importer = (mod as { parseExchangeContentImporter?: ParseExchangeContentImporter })
    .parseExchangeContentImporter;
  if (!importer) {
    throw new Error("parseExchangeContentImporter が export されていない");
  }
  return importer;
}

function zipContentJson(content: unknown): ArrayBuffer {
  const zipped = zipSync({ "content.json": strToU8(JSON.stringify(content)) });
  return zipped.buffer.slice(
    zipped.byteOffset,
    zipped.byteOffset + zipped.byteLength,
  ) as ArrayBuffer;
}

const FREEMIND_TEXT = `<?xml version="1.0" encoding="UTF-8"?>
<map version="1.0.1">
  <node TEXT="親"><node TEXT="子"/></node>
</map>`;

const XMIND_BYTES = zipContentJson([
  {
    rootTopic: {
      title: "親",
      children: { attached: [{ title: "子" }] },
    },
  },
]);

const OPML_TEXT = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0"><body>
  <outline text="親"><outline text="子"/></outline>
</body></opml>`;

const CSV_TEXT = `id,parentId,label,importance,note,tags
1,,親,medium,,
2,1,子,medium,,`;

const OTHER_OPML = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0"><body>
  <outline text="別"><outline text="葉"/></outline>
</body></opml>`;

const PARSER_LOAD_FAILED_MESSAGE =
  "取り込みの準備に失敗しました。もう一度お試しください。";

const SUCCESS: InsertForestResult = { ok: true, rootId: 100, count: 2 };
const SUCCESS_MESSAGE =
  "2件のノードを追加しました。Fキーで選択ノードへ移動できます。見えない場合は表示を『すべて』に切り替えてください。";
const PARENT_MISSING_MESSAGE =
  "選択していたノードが見つからないため、追加できませんでした。「新しいルートとして追加」を選び直してください。";
const INSERT_FAILED_MESSAGE =
  "ノードを追加できませんでした。マップは変わっていません。";
const PARSE_FAIL_MESSAGE = "取り込める内容がありません。ファイルを選び直してください。";

function createInsertForest(result: InsertForestResult = SUCCESS) {
  return jest.fn<InsertForestResult, [readonly ForestItem[], ForestInsertionTarget]>(
    () => result,
  );
}

function createExpandNodes() {
  return jest.fn<void, [readonly number[]]>();
}

function renderExchangeImport(overrides: Partial<UseExchangeImportOptions> = {}) {
  const initialProps: UseExchangeImportOptions = {
    selectedNodeId: null,
    documentRevision: 0,
    insertForest: createInsertForest(),
    expandNodes: createExpandNodes(),
    ...overrides,
  };
  const hook = renderHook(
    (props: UseExchangeImportOptions) => useExchangeImport(props),
    { initialProps },
  );
  return { ...hook, props: initialProps };
}

type Hook = ReturnType<typeof renderExchangeImport>;

function openOpmlInput(hook: Hook) {
  act(() => hook.result.current.open("opml"));
}

function loadFile(hook: Hook, fileName: string, text: string) {
  act(() => hook.result.current.setFile(fileName, text));
}

async function preview(hook: Hook) {
  await act(async () => {
    await hook.result.current.requestPreview();
  });
}

async function openOpmlPreview(hook: Hook) {
  openOpmlInput(hook);
  loadFile(hook, "tree.opml", OPML_TEXT);
  await preview(hook);
}

beforeEach(() => {
  contentMock()?.mockClear();
  xmindMock()?.mockClear();
  defaultDelimiterMock.mockClear();
});

describe("parseExchangeContent の動的 import", () => {
  const testSource = fs.readFileSync(path.join(__dirname, "useExchangeImport.test.tsx"), "utf8");

  it.each([
    "../useExchangeImport.ts",
    "../exchangeImportState.ts",
    "../../domain/exchange/csvTsvDelimiter.ts",
  ])("%s はパーサーとデコーダーの値を静的に読み込まない", (file) => {
    const source = fs.readFileSync(path.join(__dirname, file), "utf8");
    expect(hasRuntimeImport(source, "@/domain/exchange/csvTsvCodec")).toBe(false);
    expect(hasRuntimeImport(source, "@/domain/exchange/parseExchangeContent")).toBe(false);
    expect(hasRuntimeImport(source, "@/domain/exchange/xmindCodec")).toBe(false);
    expect(source).not.toMatch(/from\s+["']fflate["']/);
  });

  it("フックは parseExchangeContent を動的に読み込む", () => {
    const hookSource = fs.readFileSync(path.join(__dirname, "../useExchangeImport.ts"), "utf8");
    expect(hookSource).toMatch(
      /import\s*\(\s*["']@\/domain\/exchange\/parseExchangeContent["']\s*\)/,
    );
  });

  it("フィクスチャの fflate はアプリ経路と分かれ、開くだけ・ファイル設定では dynamic import が 0", () => {
    expect(testSource).toMatch(/from\s+["']fflate["']/);
    expect(testSource).not.toMatch(/from\s+["']@\/domain\/exchange\/parseExchangeContent["']/);
    expect(testSource).not.toMatch(/from\s+["']@\/domain\/exchange\/xmindCodec["']/);
    expect(XMIND_BYTES.byteLength).toBeGreaterThan(0);
    expect(parseExchangeEvaluations()).toBe(0);

    const hook = renderExchangeImport();
    act(() => hook.result.current.open("xmind"));
    act(() => hook.result.current.setFileBytes("tree.xmind", XMIND_BYTES));
    expect(hook.result.current.screen).toBe("input");
    expect(parseExchangeEvaluations()).toBe(0);
    expect(contentMock()).toBeUndefined();
    expect(xmindMock()).toBeUndefined();
  });

  it("解析後は dynamic import が 1 回以上で、結果は既存どおり", async () => {
    expect(parseExchangeEvaluations()).toBe(0);
    const hook = renderExchangeImport();
    openOpmlInput(hook);
    loadFile(hook, "tree.opml", OPML_TEXT);
    expect(parseExchangeEvaluations()).toBe(0);

    await preview(hook);

    expect(parseExchangeEvaluations()).toBeGreaterThanOrEqual(1);
    expect(requireContentMock().mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(hook.result.current.screen).toBe("preview");
    expect(hook.result.current.parsed?.items).toHaveLength(2);
    expect(hook.result.current.preview?.totalCount).toBe(2);
  });

  it("import 完了前に unmount しても解析も setState も進まない", async () => {
    const hook = renderExchangeImport();
    openOpmlInput(hook);
    loadFile(hook, "tree.opml", OPML_TEXT);
    let pending!: Promise<void>;
    act(() => {
      pending = hook.result.current.requestPreview();
      expect(hook.result.current.screen).toBe("input");
      hook.unmount();
    });
    await act(async () => {
      await pending;
    });
    expect(contentMock()?.mock.calls.length ?? 0).toBe(0);
    expect(xmindMock()?.mock.calls.length ?? 0).toBe(0);
  });

  it("解析中の再入はパーサを二重に呼ばない", async () => {
    const hook = renderExchangeImport();
    openOpmlInput(hook);
    loadFile(hook, "tree.opml", OPML_TEXT);
    await act(async () => {
      const first = hook.result.current.requestPreview();
      const second = hook.result.current.requestPreview();
      await first;
      await second;
    });
    expect(requireContentMock()).toHaveBeenCalledTimes(1);
    expect(hook.result.current.screen).toBe("preview");
    expect(hook.result.current.parsed?.items).toHaveLength(2);
  });

  it("import 待ちにファイルを差し替えて requestPreview し直すと、新しい内容を解析する", async () => {
    const hook = renderExchangeImport();
    openOpmlInput(hook);
    loadFile(hook, "tree.opml", OPML_TEXT);

    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => {
      first = hook.result.current.requestPreview();
      hook.result.current.setFile("other.opml", OTHER_OPML);
      second = hook.result.current.requestPreview();
    });

    await act(async () => {
      await first;
      await second;
    });

    expect(requireContentMock()).toHaveBeenCalledWith(OTHER_OPML, "opml", ",");
    expect(hook.result.current.screen).toBe("preview");
    expect(hook.result.current.fileName).toBe("other.opml");
    expect(hook.result.current.fileText).toBe(OTHER_OPML);
    expect(hook.result.current.parsed?.items.map((item) => item.label)).toEqual(["別", "葉"]);
    expect(hook.result.current.inputError.message).toBeNull();
  });

  it("import 待ちに区切りを変えて requestPreview し直すと、新しい区切りで解析する", async () => {
    const hook = renderExchangeImport();
    const tsv = CSV_TEXT.replaceAll(",", "\t");
    act(() => hook.result.current.open("csv-tsv"));
    loadFile(hook, "data.csv", tsv);

    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => {
      first = hook.result.current.requestPreview();
      hook.result.current.setDelimiter("\t");
      second = hook.result.current.requestPreview();
    });

    await act(async () => {
      await first;
      await second;
    });

    expect(requireContentMock()).toHaveBeenCalledWith(tsv, "csv-tsv", "\t");
    expect(hook.result.current.screen).toBe("preview");
    expect(hook.result.current.delimiter).toBe("\t");
    expect(hook.result.current.parsed?.items).toHaveLength(2);
    expect(hook.result.current.inputError.message).toBeNull();
  });

  it("import 待ちにバイト列を差し替えて requestPreview し直すと、新しいバイト列を解析する", async () => {
    const hook = renderExchangeImport();
    const other = XMIND_BYTES.slice(0);
    act(() => hook.result.current.open("xmind"));
    act(() => hook.result.current.setFileBytes("tree.xmind", XMIND_BYTES));

    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => {
      first = hook.result.current.requestPreview();
      hook.result.current.setFileBytes("other.xmind", other);
      second = hook.result.current.requestPreview();
    });

    await act(async () => {
      await first;
      await second;
    });

    expect(requireXmindMock().mock.calls.at(-1)?.[0]).toBe(other);
    expect(hook.result.current.screen).toBe("preview");
    expect(hook.result.current.fileName).toBe("other.xmind");
    expect(hook.result.current.parsed?.items).toHaveLength(2);
    expect(hook.result.current.inputError.message).toBeNull();
  });

  it("close して開き直すと、飛行中のプレビューは新しいセッションへ書き込まない", async () => {
    const hook = renderExchangeImport();
    openOpmlInput(hook);
    loadFile(hook, "tree.opml", OPML_TEXT);

    let pending!: Promise<void>;
    act(() => {
      pending = hook.result.current.requestPreview();
      hook.result.current.close();
      hook.result.current.open("csv-tsv");
      hook.result.current.setFile("data.csv", CSV_TEXT);
    });

    await act(async () => {
      await pending;
    });

    expect(hook.result.current.screen).toBe("input");
    expect(hook.result.current.entry).toBe("csv-tsv");
    expect(hook.result.current.fileName).toBe("data.csv");
    expect(hook.result.current.fileText).toBe(CSV_TEXT);
    expect(hook.result.current.parsed).toBeNull();
    expect(hook.result.current.inputError.message).toBeNull();
    expect(hook.result.current.focusRequest).toBe("input");
  });

  it("close して空のまま開き直すと、飛行中の解析は新しい入力へエラーを書かない", async () => {
    const hook = renderExchangeImport();
    openOpmlInput(hook);
    loadFile(hook, "tree.opml", OPML_TEXT);

    let pending!: Promise<void>;
    act(() => {
      pending = hook.result.current.requestPreview();
      hook.result.current.close();
      hook.result.current.open("freemind");
    });

    await act(async () => {
      await pending;
    });

    expect(hook.result.current.screen).toBe("input");
    expect(hook.result.current.entry).toBe("freemind");
    expect(hook.result.current.fileText).toBe("");
    expect(hook.result.current.parsed).toBeNull();
    expect(hook.result.current.inputError.message).toBeNull();
    expect(hook.result.current.focusRequest).toBe("input");
  });

  it("import 待ちに close して開き直した requestPreview は新しい内容を解析する", async () => {
    const hook = renderExchangeImport();
    openOpmlInput(hook);
    loadFile(hook, "tree.opml", OPML_TEXT);

    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => {
      first = hook.result.current.requestPreview();
      hook.result.current.close();
      hook.result.current.open("csv-tsv");
      hook.result.current.setFile("data.csv", CSV_TEXT);
      second = hook.result.current.requestPreview();
    });

    await act(async () => {
      await first;
      await second;
    });

    expect(requireContentMock()).toHaveBeenCalledTimes(1);
    expect(requireContentMock()).toHaveBeenCalledWith(CSV_TEXT, "csv-tsv", ",");
    expect(hook.result.current.screen).toBe("preview");
    expect(hook.result.current.entry).toBe("csv-tsv");
    expect(hook.result.current.fileName).toBe("data.csv");
    expect(hook.result.current.parsed?.items).toHaveLength(2);
    expect(hook.result.current.inputError.message).toBeNull();
    expect(hook.result.current.focusRequest).toBe("preview");
  });

  it("import() が reject しても Promise は resolve し、世代が生きていれば入力エラーにする", async () => {
    const importer = readParseExchangeContentImporter(await import("@/hooks/useExchangeImport"));
    const spy = jest.spyOn(importer, "load").mockRejectedValueOnce(new Error("chunk failed"));
    try {
      const hook = renderExchangeImport();
      openOpmlInput(hook);
      loadFile(hook, "tree.opml", OPML_TEXT);

      await act(async () => {
        await expect(hook.result.current.requestPreview()).resolves.toBeUndefined();
      });

      expect(hook.result.current.screen).toBe("input");
      expect(hook.result.current.parsed).toBeNull();
      expect(hook.result.current.inputError.message).toBe(PARSER_LOAD_FAILED_MESSAGE);
      expect(contentMock()?.mock.calls.length ?? 0).toBe(0);

      await preview(hook);
      expect(hook.result.current.screen).toBe("preview");
      expect(hook.result.current.parsed?.items).toHaveLength(2);
    } finally {
      spy.mockRestore();
    }
  });

  it("import() が reject しても、世代が変わっていれば入力エラーを書かない", async () => {
    const importer = readParseExchangeContentImporter(await import("@/hooks/useExchangeImport"));
    let rejectLoad!: (reason: unknown) => void;
    const spy = jest.spyOn(importer, "load").mockImplementation(
      () =>
        new Promise((_, reject) => {
          rejectLoad = reject;
        }),
    );
    try {
      const hook = renderExchangeImport();
      openOpmlInput(hook);
      loadFile(hook, "tree.opml", OPML_TEXT);

      let pending!: Promise<void>;
      act(() => {
        pending = hook.result.current.requestPreview();
      });
      act(() => {
        hook.result.current.close();
        hook.result.current.open("freemind");
      });

      await act(async () => {
        rejectLoad(new Error("chunk failed"));
        await pending;
      });

      expect(hook.result.current.screen).toBe("input");
      expect(hook.result.current.entry).toBe("freemind");
      expect(hook.result.current.fileText).toBe("");
      expect(hook.result.current.parsed).toBeNull();
      expect(hook.result.current.inputError.message).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it("差し替えた後に、古い番号の読み込みだけが失敗しても、誤りを出さない", async () => {
    const load = parseExchangeContentImporter.load;
    let rejectFirst!: (reason: unknown) => void;
    let releaseSecond!: () => void;
    const spy = jest
      .spyOn(parseExchangeContentImporter, "load")
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectFirst = reject;
          }),
      )
      .mockImplementationOnce(async () => {
        await new Promise<void>((resolve) => {
          releaseSecond = resolve;
        });
        return load();
      });
    try {
      const hook = renderExchangeImport();
      openOpmlInput(hook);
      loadFile(hook, "tree.opml", OPML_TEXT);

      let first!: Promise<void>;
      let second!: Promise<void>;
      act(() => {
        first = hook.result.current.requestPreview();
        hook.result.current.setFile("other.opml", OTHER_OPML);
        second = hook.result.current.requestPreview();
      });
      await act(async () => {
        rejectFirst(new Error("chunk failed"));
        await first;
      });

      expect(hook.result.current.screen).toBe("input");
      expect(hook.result.current.inputError.message).toBeNull();

      await act(async () => {
        releaseSecond();
        await second;
      });

      expect(hook.result.current.screen).toBe("preview");
      expect(hook.result.current.parsed?.items.map((item) => item.label)).toEqual(["別", "葉"]);
    } finally {
      spy.mockRestore();
    }
  });

  it("await 中の setFile で fileText が解析元と違うときは結果を捨てる", async () => {
    const hook = renderExchangeImport();
    openOpmlInput(hook);
    loadFile(hook, "tree.opml", OPML_TEXT);

    let pending!: Promise<void>;
    act(() => {
      pending = hook.result.current.requestPreview();
      hook.result.current.setFile("other.opml", OTHER_OPML);
    });
    await act(async () => {
      await pending;
    });

    expect(hook.result.current.screen).toBe("input");
    expect(hook.result.current.entry).toBe("opml");
    expect(hook.result.current.fileName).toBe("other.opml");
    expect(hook.result.current.fileText).toBe(OTHER_OPML);
    expect(hook.result.current.parsed).toBeNull();
    expect(hook.result.current.inputError.message).toBeNull();

    await preview(hook);
    expect(hook.result.current.screen).toBe("preview");
    expect(hook.result.current.parsed?.items.map((item) => item.label)).toEqual(["別", "葉"]);
  });

  it("await 中に同じ内容の setFile では解析を適用する", async () => {
    const hook = renderExchangeImport();
    openOpmlInput(hook);
    loadFile(hook, "tree.opml", OPML_TEXT);

    let pending!: Promise<void>;
    act(() => {
      pending = hook.result.current.requestPreview();
      hook.result.current.setFile("tree.opml", OPML_TEXT);
    });
    await act(async () => {
      await pending;
    });

    expect(hook.result.current.screen).toBe("preview");
    expect(hook.result.current.fileText).toBe(OPML_TEXT);
    expect(hook.result.current.parsed?.items).toHaveLength(2);
  });

  it("await 中の setFileBytes で fileBytes が解析元と違うときは結果を捨てる", async () => {
    const hook = renderExchangeImport();
    act(() => hook.result.current.open("xmind"));
    act(() => hook.result.current.setFileBytes("tree.xmind", XMIND_BYTES));
    const other = XMIND_BYTES.slice(0);

    let pending!: Promise<void>;
    act(() => {
      pending = hook.result.current.requestPreview();
      hook.result.current.setFileBytes("other.xmind", other);
    });
    await act(async () => {
      await pending;
    });

    expect(hook.result.current.screen).toBe("input");
    expect(hook.result.current.fileName).toBe("other.xmind");
    expect(hook.result.current.fileText).toBe("");
    expect(hook.result.current.parsed).toBeNull();
    expect(hook.result.current.inputError.message).toBeNull();

    await preview(hook);
    expect(requireXmindMock()).toHaveBeenCalledWith(other);
    expect(hook.result.current.screen).toBe("preview");
    expect(hook.result.current.parsed?.items).toHaveLength(2);
  });

  it("await 中に delimiter が解析元と違うときは結果を捨てる", async () => {
    const hook = renderExchangeImport();
    act(() => hook.result.current.open("csv-tsv"));
    loadFile(hook, "data.csv", CSV_TEXT);

    let pending!: Promise<void>;
    act(() => {
      pending = hook.result.current.requestPreview();
      hook.result.current.setDelimiter("\t");
    });
    await act(async () => {
      await pending;
    });

    expect(hook.result.current.screen).toBe("input");
    expect(hook.result.current.delimiter).toBe("\t");
    expect(hook.result.current.fileText).toBe(CSV_TEXT);
    expect(hook.result.current.parsed).toBeNull();
    expect(hook.result.current.inputError.message).toBeNull();
  });

  it("プレビュー中の setFile は parsed を消して入力画面へ戻す", async () => {
    const hook = renderExchangeImport();
    await openOpmlPreview(hook);
    expect(hook.result.current.screen).toBe("preview");
    expect(hook.result.current.parsed).not.toBeNull();

    act(() => hook.result.current.setFile("other.opml", OTHER_OPML));

    expect(hook.result.current.screen).toBe("input");
    expect(hook.result.current.parsed).toBeNull();
    expect(hook.result.current.entry).toBe("opml");
    expect(hook.result.current.fileName).toBe("other.opml");
    expect(hook.result.current.fileText).toBe(OTHER_OPML);
  });

  it("プレビュー中の setFileBytes は parsed を消して入力画面へ戻す", async () => {
    const hook = renderExchangeImport();
    await openOpmlPreview(hook);

    act(() => hook.result.current.setFileBytes("tree.xmind", XMIND_BYTES));

    expect(hook.result.current.screen).toBe("input");
    expect(hook.result.current.parsed).toBeNull();
    expect(hook.result.current.fileName).toBe("tree.xmind");
    expect(hook.result.current.fileText).toBe("");
  });
});

describe("useExchangeImport の画面遷移", () => {
  it("OPML で開くと入力画面になり、フォーカスをファイル入力へ求める", () => {
    const hook = renderExchangeImport({ selectedNodeId: 3 });
    act(() => hook.result.current.open("opml"));
    expect(hook.result.current.screen).toBe("input");
    expect(hook.result.current.entry).toBe("opml");
    expect(hook.result.current.parentCandidateId).toBe(3);
    expect(hook.result.current.focusRequest).toBe("input");
  });

  it("プレビュー解析が成功するとプレビュー画面へ移る", async () => {
    const hook = renderExchangeImport();
    await openOpmlPreview(hook);
    expect(hook.result.current.screen).toBe("preview");
    expect(hook.result.current.parsed?.items).toHaveLength(2);
    expect(hook.result.current.preview?.totalCount).toBe(2);
    expect(hook.result.current.focusRequest).toBe("preview");
  });

  it("解析失敗は入力画面のままエラーを出す", async () => {
    const hook = renderExchangeImport();
    openOpmlInput(hook);
    loadFile(hook, "empty.opml", " ");
    await preview(hook);
    expect(hook.result.current.screen).toBe("input");
    expect(hook.result.current.inputError.message).toBe(PARSE_FAIL_MESSAGE);
    expect(hook.result.current.parsed).toBeNull();
  });

  it("確定成功で閉じ、通知を出し、ファイル内容をクリアする", async () => {
    const insertForest = createInsertForest();
    const hook = renderExchangeImport({ insertForest });
    await openOpmlPreview(hook);
    act(() => hook.result.current.submit());
    expect(insertForest).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ label: "親" })]),
      { kind: "root" },
    );
    expect(hook.result.current.screen).toBe("closed");
    expect(hook.result.current.fileName).toBeNull();
    expect(hook.result.current.fileText).toBe("");
    expect(hook.result.current.notice).toEqual({ kind: "status", message: SUCCESS_MESSAGE });
  });

  it("確定失敗はプレビューに alert を出す", async () => {
    const hook = renderExchangeImport({
      insertForest: createInsertForest({ ok: false, reason: "placement-failed" }),
    });
    await openOpmlPreview(hook);
    act(() => hook.result.current.submit());
    expect(hook.result.current.screen).toBe("preview");
    expect(hook.result.current.dialogNotices.alert).toBe(INSERT_FAILED_MESSAGE);
  });
});

describe("useExchangeImport の CSV 区切り", () => {
  it.each([
    ["data.tsv", "\t"],
    ["data.TSV", "\t"],
    ["data.csv.TsV", "\t"],
    ["data.tsv.csv", ","],
    ["data.tsv ", ","],
    ["data", ","],
  ])("%s の末尾の拡張子から既定の区切りを決める", (fileName, delimiter) => {
    const hook = renderExchangeImport();
    act(() => hook.result.current.open("csv-tsv"));
    loadFile(hook, fileName, CSV_TEXT);
    expect(defaultDelimiterMock).toHaveBeenCalledWith(fileName);
    expect(hook.result.current.delimiter).toBe(delimiter);
  });

  it("手動で上書きした区切りでプレビューし、ファイルを選び直すと既定値に戻す", async () => {
    const hook = renderExchangeImport();
    act(() => hook.result.current.open("csv-tsv"));
    const tsv = CSV_TEXT.replaceAll(",", "\t");
    loadFile(hook, "data.csv", tsv);
    expect(hook.result.current.delimiter).toBe(",");
    act(() => hook.result.current.setDelimiter("\t"));
    expect(hook.result.current.delimiter).toBe("\t");
    await preview(hook);
    expect(requireContentMock()).toHaveBeenLastCalledWith(tsv, "csv-tsv", "\t");
    expect(hook.result.current.screen).toBe("preview");

    act(() => hook.result.current.back());
    loadFile(hook, "other.csv", CSV_TEXT);
    expect(hook.result.current.delimiter).toBe(",");
  });
});

describe("useExchangeImport の上限", () => {
  it("setFile で文字数超過を入力エラーにする", () => {
    const hook = renderExchangeImport();
    openOpmlInput(hook);
    loadFile(hook, "big.opml", "a".repeat(EXCHANGE_MAX_TEXT_LENGTH + 1));
    expect(hook.result.current.inputError.message).toBe(OUTLINE_TOO_LONG_MESSAGE);
  });

  it("requestPreview は文字数超過で parse せずエラーを出す", async () => {
    const hook = renderExchangeImport();
    openOpmlInput(hook);
    loadFile(hook, "big.opml", "a".repeat(EXCHANGE_MAX_TEXT_LENGTH + 1));
    await preview(hook);
    expect(contentMock()?.mock.calls.length ?? 0).toBe(0);
    expect(hook.result.current.screen).toBe("input");
    expect(hook.result.current.inputError.message).toBe(OUTLINE_TOO_LONG_MESSAGE);
  });
});

describe("useExchangeImport の追加先", () => {
  it("子として追加し、開いた時点の親 ID を使う", async () => {
    const insertForest = createInsertForest();
    const expandNodes = createExpandNodes();
    const hook = renderExchangeImport({ selectedNodeId: 5, insertForest, expandNodes });
    await openOpmlPreview(hook);
    act(() => hook.result.current.setTarget("child"));
    act(() => hook.result.current.submit());
    expect(insertForest.mock.calls[0]![1]).toEqual({ kind: "child", parentId: 5 });
    expect(expandNodes).toHaveBeenCalledWith([5]);
  });

  it("親が無いとき child 確定は insertForest を呼ばない", async () => {
    const insertForest = createInsertForest();
    const hook = renderExchangeImport({ selectedNodeId: null, insertForest });
    await openOpmlPreview(hook);
    act(() => hook.result.current.setTarget("child"));
    act(() => hook.result.current.submit());
    expect(insertForest).not.toHaveBeenCalled();
    expect(hook.result.current.dialogNotices.alert).toBe(PARENT_MISSING_MESSAGE);
  });
});

describe("useExchangeImport のプレビュー情報", () => {
  it("OPML は parsed items を保持する", async () => {
    const hook = renderExchangeImport();
    await openOpmlPreview(hook);
    expect(hook.result.current.parsed?.items).toHaveLength(2);
  });

  it("CSV の warnings を保持する", async () => {
    const hook = renderExchangeImport();
    act(() => hook.result.current.open("csv-tsv"));
    const csv = `id,parentId,label,importance,note,tags
1,,A,foo,,`;
    loadFile(hook, "a.csv", csv);
    await preview(hook);
    expect(hook.result.current.parsed?.warnings.length).toBeGreaterThan(0);
  });
});

describe("useExchangeImport の親候補と revision", () => {
  it("開いている間にマップが置き換わると、同じ ID が残っていても子として追加しない（L-037）", async () => {
    const insertForest = createInsertForest();
    const expandNodes = createExpandNodes();
    const hook = renderExchangeImport({
      selectedNodeId: 5,
      documentRevision: 0,
      insertForest,
      expandNodes,
    });
    await openOpmlPreview(hook);
    act(() => hook.result.current.setTarget("child"));
    expect(hook.result.current.parentCandidateStale).toBe(false);

    hook.rerender({ ...hook.props, documentRevision: 1 });
    expect(hook.result.current.parentCandidateStale).toBe(true);
    const before = hook.result.current.dialogNotices.sequence;

    act(() => hook.result.current.submit());

    expect(insertForest).not.toHaveBeenCalled();
    expect(expandNodes).not.toHaveBeenCalled();
    expect(hook.result.current.screen).toBe("preview");
    expect(hook.result.current.dialogNotices).toEqual({
      sequence: before + 1,
      status: null,
      alert: PARENT_MISSING_MESSAGE,
    });

    act(() => hook.result.current.setTarget("root"));
    act(() => hook.result.current.submit());

    expect(insertForest).toHaveBeenCalledTimes(1);
    expect(insertForest.mock.calls[0]![1]).toEqual({ kind: "root" });
    expect(hook.result.current.screen).toBe("closed");
  });

  it("閉じて開き直すと、親の候補は古くないものに戻る", () => {
    const hook = renderExchangeImport({ selectedNodeId: 5, documentRevision: 0 });
    act(() => hook.result.current.open("opml"));
    hook.rerender({ ...hook.props, documentRevision: 1 });
    expect(hook.result.current.parentCandidateStale).toBe(true);

    act(() => hook.result.current.close());
    expect(hook.result.current.parentCandidateStale).toBe(false);
    act(() => hook.result.current.open("opml"));

    expect(hook.result.current.parentCandidateStale).toBe(false);
  });
});

describe("useExchangeImport の成功の通知", () => {
  it("成功の通知は documentRevision が変わると消える", async () => {
    const hook = renderExchangeImport({ documentRevision: 0 });
    await openOpmlPreview(hook);
    act(() => hook.result.current.submit());
    expect(hook.result.current.notice?.message).toBe(SUCCESS_MESSAGE);

    hook.rerender({ ...hook.props, documentRevision: 1 });

    expect(hook.result.current.notice).toBeNull();
  });

  it("マップの置き換えの後の追加でも、通知は今の documentRevision で出す", async () => {
    const hook = renderExchangeImport({ documentRevision: 0 });
    await openOpmlPreview(hook);
    hook.rerender({ ...hook.props, documentRevision: 1 });

    act(() => hook.result.current.submit());

    expect(hook.result.current.notice?.message).toBe(SUCCESS_MESSAGE);
  });
});

describe("useExchangeImport の XMind / FreeMind", () => {
  it("xmind は setFileBytes 後に parseExchangeXmind でプレビューする", async () => {
    const hook = renderExchangeImport();
    act(() => hook.result.current.open("xmind"));
    act(() => hook.result.current.setFileBytes("tree.xmind", XMIND_BYTES));
    expect(hook.result.current.fileText).toBe("");
    await preview(hook);
    expect(requireXmindMock()).toHaveBeenCalledWith(XMIND_BYTES);
    expect(requireContentMock()).not.toHaveBeenCalled();
    expect(hook.result.current.screen).toBe("preview");
    expect(hook.result.current.parsed?.items).toHaveLength(2);
  });

  it("xmind は fileText が空でも bytes があれば empty に倒さない（L-002）", async () => {
    const hook = renderExchangeImport();
    act(() => hook.result.current.open("xmind"));
    act(() => hook.result.current.setFileBytes("tree.xmind", XMIND_BYTES));
    expect(hook.result.current.fileText.trim()).toBe("");
    await preview(hook);
    expect(hook.result.current.screen).toBe("preview");
    expect(hook.result.current.inputError.message).toBeNull();
  });

  it("freemind は既存の text 経路（parseExchangeContent）を使う", async () => {
    const hook = renderExchangeImport();
    act(() => hook.result.current.open("freemind"));
    loadFile(hook, "tree.mm", FREEMIND_TEXT);
    await preview(hook);
    expect(requireContentMock()).toHaveBeenLastCalledWith(
      FREEMIND_TEXT,
      "freemind",
      ",",
    );
    expect(requireXmindMock()).not.toHaveBeenCalled();
    expect(hook.result.current.screen).toBe("preview");
    expect(hook.result.current.parsed?.items.map((item) => item.label)).toEqual([
      "親",
      "子",
    ]);
  });

  it("xmind decode 失敗時は insert せず入力画面のまま（L-001）", async () => {
    const insertForest = createInsertForest();
    const hook = renderExchangeImport({ insertForest });
    act(() => hook.result.current.open("xmind"));
    const legacy = zipSync({ "content.xml": strToU8("<xmap-content/>") });
    const bytes = legacy.buffer.slice(
      legacy.byteOffset,
      legacy.byteOffset + legacy.byteLength,
    ) as ArrayBuffer;
    act(() => hook.result.current.setFileBytes("old.xmind", bytes));
    await preview(hook);
    expect(hook.result.current.screen).toBe("input");
    expect(hook.result.current.parsed).toBeNull();
    expect(hook.result.current.inputError.message).toMatch(/content\.json|旧形式/);
    act(() => hook.result.current.submit());
    expect(insertForest).not.toHaveBeenCalled();
  });

  it("setFile は fileBytes を消し、setFileBytes は fileText を空にする", () => {
    const hook = renderExchangeImport();
    act(() => hook.result.current.open("xmind"));
    act(() => hook.result.current.setFileBytes("a.xmind", XMIND_BYTES));
    act(() => hook.result.current.setFile("a.opml", OPML_TEXT));
    expect(hook.result.current.fileText).toBe(OPML_TEXT);
    act(() => hook.result.current.setFileBytes("b.xmind", XMIND_BYTES));
    expect(hook.result.current.fileText).toBe("");
    expect(hook.result.current.fileName).toBe("b.xmind");
  });
});

describe("useExchangeImport の入力のエラー", () => {
  const setText = (text: string) => (hook: Hook) => {
    openOpmlInput(hook);
    loadFile(hook, "tree.opml", text);
  };
  const failParserLoad = () => {
    jest.spyOn(parseExchangeContentImporter, "load").mockRejectedValue(new Error("chunk failed"));
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each<[string, string, (hook: Hook) => void, (hook: Hook) => void | Promise<void>]>([
    ["文字列の空の入力", PARSE_FAIL_MESSAGE, setText(" "), preview],
    ["XMind のファイルなし", PARSE_FAIL_MESSAGE, (hook) => act(() => hook.result.current.open("xmind")), preview],
    [
      "上限超過",
      "テキストが長すぎます（1,000,000文字以内）。",
      setText("a".repeat(EXCHANGE_MAX_TEXT_LENGTH + 1)),
      preview,
    ],
    ["解析の失敗", "OPML として読み取れません。XML の形式を確認してください。", setText("<opml"), preview],
    [
      "パーサの読み込みの失敗",
      PARSER_LOAD_FAILED_MESSAGE,
      (hook) => {
        setText(OPML_TEXT)(hook);
        failParserLoad();
      },
      preview,
    ],
    [
      "reportInputError",
      "読み込めませんでした。",
      openOpmlInput,
      (hook) => act(() => hook.result.current.reportInputError("読み込めませんでした。")),
    ],
  ])("同じ誤りが続いても、そのたびに sequence を進める: %s", async (_name, message, arrange, fail) => {
    const hook = renderExchangeImport();
    arrange(hook);
    const start = hook.result.current.inputError.sequence;

    await fail(hook);
    expect(hook.result.current.inputError).toEqual({ sequence: start + 1, message });

    await fail(hook);
    expect(hook.result.current.inputError).toEqual({ sequence: start + 2, message });
  });
});
