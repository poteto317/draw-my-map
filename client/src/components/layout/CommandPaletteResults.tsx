import { useLayoutEffect } from "react";
import type { FilteredCommand } from "@/domain/commands/commandTypes";

export function CommandPaletteResults({
  items,
  effectiveActiveIndex,
  optionId,
  onReady,
}: {
  items: readonly FilteredCommand[];
  effectiveActiveIndex: number;
  optionId: (index: number) => string;
  onReady: (ready: boolean) => void;
}) {
  useLayoutEffect(() => {
    onReady(true);
  }, [onReady]);

  return (
    <>
      {items.map((item, index) => {
        const isActive = index === effectiveActiveIndex;
        const disabled = !item.availability.enabled;
        return (
          <div
            key={item.definition.id}
            id={optionId(index)}
            role="option"
            aria-selected={isActive}
            aria-disabled={disabled || undefined}
            className={`rounded-md border px-3 py-2 text-left text-sm ${
              isActive
                ? "border-blue-500 bg-blue-50 dark:border-blue-400 dark:bg-blue-950/60"
                : "border-zinc-200 bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900/50"
            } ${disabled ? "opacity-70" : ""}`}
          >
            <span className="block font-medium text-zinc-900 dark:text-zinc-100">
              {item.displayLabel}
            </span>
            <span className="block text-xs text-zinc-500 dark:text-zinc-400">
              {item.definition.categoryLabel}
            </span>
            {disabled && item.availability.disabledReason !== null && (
              <span className="mt-0.5 block text-xs text-red-700 dark:text-red-300">
                {item.availability.disabledReason}
              </span>
            )}
          </div>
        );
      })}
    </>
  );
}
