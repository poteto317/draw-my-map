import type { ComponentType, ReactNode } from "react";

export type NextDynamicSyncOptions = {
  ssr?: boolean;
  loading?: (props?: { error?: Error | null }) => ReactNode;
};

export type NextDynamicLoaderEntry = {
  modulePath: string;
  exportName: string | null;
  calls: number;
  options: NextDynamicSyncOptions | null;
  source: string;
};

type DialogModule = {
  modulePath: string;
  exportName: string;
};

// MapEditor が next/dynamic する Dialog と、同じモックを通る既存のプレビュー
const KNOWN_MODULES: readonly DialogModule[] = [
  { modulePath: "@/components/layout/BrokenMapLinksDialog", exportName: "BrokenMapLinksDialog" },
  { modulePath: "@/components/layout/RelationPartnerPickerDialog", exportName: "RelationPartnerPickerDialog" },
  { modulePath: "@/components/layout/BranchMoveDialog", exportName: "BranchMoveDialog" },
  { modulePath: "@/components/layout/BranchExtractDialog", exportName: "BranchExtractDialog" },
  { modulePath: "@/components/layout/LabelReplaceDialog", exportName: "LabelReplaceDialog" },
  { modulePath: "@/components/layout/NodeMergeDialog", exportName: "NodeMergeDialog" },
  { modulePath: "@/components/layout/NodeSplitDialog", exportName: "NodeSplitDialog" },
  { modulePath: "@/components/layout/PartsLibraryDialog", exportName: "PartsLibraryDialog" },
  { modulePath: "@/components/layout/AppSettingsDialog", exportName: "AppSettingsDialog" },
  { modulePath: "@/components/layout/DockCustomizeDialog", exportName: "DockCustomizeDialog" },
  { modulePath: "@/components/layout/OutlineImportDialog", exportName: "OutlineImportDialog" },
  { modulePath: "@/components/layout/TourEditorDialog", exportName: "TourEditorDialog" },
  { modulePath: "@/components/layout/AiAssistDialog", exportName: "AiAssistDialog" },
  { modulePath: "@/components/layout/ShareDialog", exportName: "ShareDialog" },
  { modulePath: "@/components/layout/MapCommentsDialog", exportName: "MapCommentsDialog" },
  { modulePath: "@/components/layout/ExchangeImportDialog", exportName: "ExchangeImportDialog" },
  { modulePath: "@/components/layout/CommandPaletteResults", exportName: "CommandPaletteResults" },
  { modulePath: "@/components/layout/CrossMapSearchDialog", exportName: "CrossMapSearchDialog" },
  { modulePath: "@/components/layout/CrossMapSearchResults", exportName: "CrossMapSearchResults" },
  { modulePath: "@/components/layout/NodeNoteMarkdown", exportName: "NodeNoteMarkdown" },
  { modulePath: "@/components/layout/MapLibraryDialog", exportName: "MapLibraryDialog" },
  { modulePath: "@/components/outline/OutlineEditor", exportName: "OutlineEditor" },
  { modulePath: "@/components/layout/MapPrintDialog", exportName: "MapPrintDialog" },
];

const entries: NextDynamicLoaderEntry[] = [];

export function resetNextDynamicLoaderCalls(): void {
  for (const entry of entries) {
    entry.calls = 0;
  }
}

export function nextDynamicLoaderCalls(exportName: string): number {
  return entries
    .filter((entry) => entry.exportName === exportName)
    .reduce((sum, entry) => sum + entry.calls, 0);
}

export function nextDynamicLoaderEntry(exportName: string): NextDynamicLoaderEntry | null {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    if (entry?.exportName === exportName) return entry;
  }
  return null;
}

function identifyLoader(source: string): DialogModule | null {
  const byPath = KNOWN_MODULES.find((module) => source.includes(module.modulePath));
  if (byPath) return byPath;
  const byName = KNOWN_MODULES.find((module) => source.includes(module.exportName));
  return byName ?? null;
}

function loadComponent(module: DialogModule): ComponentType<Record<string, unknown>> {
  const actual = jest.requireActual(module.modulePath) as Record<string, ComponentType<Record<string, unknown>>>;
  const component = actual[module.exportName];
  if (!component) {
    throw new Error(`${module.modulePath} に ${module.exportName} が無い`);
  }
  return component;
}

// loader の回数だけ数え、描画は実モジュールを同期で出す。
// 実物の next/dynamic は import() が非同期なので、loading: () => null のあいだ既存の断言が落ちる。
export function createNextDynamicSyncMock(): { __esModule: true; default: typeof dynamicMock } {
  const React = jest.requireActual("react") as typeof import("react");

  function dynamicMock(
    loader: () => Promise<unknown>,
    options?: NextDynamicSyncOptions,
  ) {
    const source = Function.prototype.toString.call(loader);
    const identified = identifyLoader(source);
    const entry: NextDynamicLoaderEntry = {
      modulePath: identified?.modulePath ?? "",
      exportName: identified?.exportName ?? null,
      calls: 0,
      options: options ?? null,
      source,
    };
    entries.push(entry);
    let Component: ComponentType<Record<string, unknown>> | null = null;

    function Loaded(props: Record<string, unknown>) {
      entry.calls += 1;
      void loader().catch(() => undefined);
      if (!Component) {
        const resolved = identified ?? identifyLoader(source);
        if (!resolved) {
          throw new Error(`next/dynamic の loader を特定できない: ${source}`);
        }
        entry.modulePath = resolved.modulePath;
        entry.exportName = resolved.exportName;
        Component = loadComponent(resolved);
      }
      return React.createElement(Component, props);
    }

    Loaded.displayName = `DynamicMock(${identified?.exportName ?? "unknown"})`;
    return Loaded;
  }

  return { __esModule: true, default: dynamicMock };
}
