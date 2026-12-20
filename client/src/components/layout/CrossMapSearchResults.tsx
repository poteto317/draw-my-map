import { useLayoutEffect } from "react";
import { preventRepeatedActivationClick } from "./repeatedEnterClick";
import type { CrossMapSearchMatch, CrossMapSearchMatchField } from "@/domain/search/crossMapSearch";
import type { CrossMapSearchDialogProps } from "./CrossMapSearchDialog";

function matchFieldBadgeLabel(field: CrossMapSearchMatchField): string {
  switch (field) {
    case "label":
      return "ラベル";
    case "note":
      return "メモ";
    case "tag":
      return "タグ";
    case "link":
      return "リンク";
    case "source":
      return "出典";
    default: {
      const unreachable: never = field;
      return unreachable;
    }
  }
}

export function CrossMapSearchResults({
  matches,
  isSearching,
  onSelectMatch,
  setActiveIndex,
  effectiveActiveIndex,
  optionId,
  onReady,
}: {
  matches: readonly CrossMapSearchMatch[];
  isSearching: boolean;
  onSelectMatch: CrossMapSearchDialogProps["onSelectMatch"];
  setActiveIndex: (index: number) => void;
  effectiveActiveIndex: number;
  optionId: (index: number) => string;
  onReady: (ready: boolean) => void;
}) {
  useLayoutEffect(() => {
    onReady(true);
  }, [onReady]);

  return (
    <>
      {matches.map((match, index) => {
        const isActive = index === effectiveActiveIndex;
        return (
          <button
            key={`${match.mapId}:${match.nodeId}`}
            id={optionId(index)}
            type="button"
            role="option"
            disabled={isSearching}
            aria-selected={isSearching ? undefined : isActive}
            tabIndex={-1}
            onClick={() => onSelectMatch(match.mapId, match.nodeId)}
            onMouseEnter={isSearching ? undefined : () => setActiveIndex(index)}
            onKeyDown={preventRepeatedActivationClick}
            className={`flex w-full flex-col gap-1 rounded-md border px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
              isActive
                ? "border-blue-500 bg-blue-50 dark:border-blue-400 dark:bg-blue-950/60"
                : "border-zinc-200 bg-zinc-50 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900/50 dark:hover:bg-zinc-700/60"
            }`}
          >
            <span className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="font-medium text-zinc-600 dark:text-zinc-300">
                {match.mapName}
              </span>
              {match.isCurrentMap && (
                <span className="rounded bg-blue-100 px-1.5 py-0.5 font-medium text-blue-800 dark:bg-blue-900/70 dark:text-blue-200">
                  現在
                </span>
              )}
              {match.isMapArchived && (
                <span className="rounded bg-zinc-200 px-1.5 py-0.5 font-medium text-zinc-700 dark:bg-zinc-700 dark:text-zinc-200">
                  アーカイブ
                </span>
              )}
              <span className="rounded bg-zinc-200 px-1.5 py-0.5 font-medium text-zinc-700 dark:bg-zinc-700 dark:text-zinc-200">
                {matchFieldBadgeLabel(match.matchedBy)}
              </span>
            </span>
            <span className="break-words [overflow-wrap:anywhere] text-sm font-medium text-zinc-900 dark:text-zinc-100">
              {match.label}
            </span>
            {match.parentLabel !== null && (
              <span className="break-words [overflow-wrap:anywhere] text-xs text-zinc-500 dark:text-zinc-400">
                {`親: ${match.parentLabel}`}
              </span>
            )}
            {match.snippet !== undefined && (
              <span className="break-words [overflow-wrap:anywhere] text-xs text-zinc-600 dark:text-zinc-300">
                {match.snippet}
              </span>
            )}
          </button>
        );
      })}
    </>
  );
}
