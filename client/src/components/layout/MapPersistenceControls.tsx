"use client";

import { useRef, type ChangeEvent, type Ref } from "react";
import { labelWithDisabledReason } from "@/components/layout/labelWithDisabledReason";
import { preventRepeatedActivationClick } from "@/components/layout/repeatedEnterClick";

type MapPersistenceControlsProps = {
  onExport: () => void;
  onImport: (file: File) => Promise<void>;
  exportButtonRef?: Ref<HTMLButtonElement>;
  jsonExportEnabled?: boolean;
  jsonExportDisabledReason?: string;
  jsonImportEnabled?: boolean;
};

export function MapPersistenceControls({
  onExport,
  onImport,
  exportButtonRef,
  jsonExportEnabled = true,
  jsonExportDisabledReason,
  jsonImportEnabled = true,
}: MapPersistenceControlsProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    try {
      await onImport(file);
    } catch {
      // The import command owns user-facing error reporting.
    } finally {
      input.value = "";
    }
  };

  const jsonLabel = labelWithDisabledReason(
    "JSON書き出し",
    jsonExportEnabled ? undefined : jsonExportDisabledReason,
  );

  return (
    <div className="flex shrink-0 gap-2">
      <button
        ref={exportButtonRef}
        type="button"
        className="rounded-md bg-zinc-100 px-3 py-1 text-sm text-zinc-700 transition-colors disabled:cursor-not-allowed disabled:opacity-60 dark:bg-zinc-700 dark:text-zinc-200"
        onClick={onExport}
        disabled={!jsonExportEnabled}
        aria-label={jsonLabel}
        title={!jsonExportEnabled ? jsonExportDisabledReason : undefined}
        // 保護モードへ移るとフォーカスがこのボタンへ来る。押し続けたEnter・Spaceのclick合成で書き出さない
        onKeyDown={preventRepeatedActivationClick}
      >
        JSON書き出し
      </button>
      <button
        type="button"
        className="rounded-md bg-zinc-100 px-3 py-1 text-sm text-zinc-700 transition-colors disabled:cursor-not-allowed disabled:opacity-60 dark:bg-zinc-700 dark:text-zinc-200"
        disabled={!jsonImportEnabled}
        onClick={() => fileInputRef.current?.click()}
      >
        JSON読み込み
      </button>
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={handleFileChange}
      />
    </div>
  );
}
