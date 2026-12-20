import { preloadCommandPaletteResults } from "./CommandPaletteDialog";
import { preventRepeatedActivationClick } from "@/components/layout/repeatedEnterClick";

export type TouchFloatingToolbarProps = {
  readonly onAddChild: () => void;
  readonly onDelete: () => void;
  readonly onDetail: () => void;
  readonly onVoice: () => void;
  readonly onMore: () => void;
  /** エディタショートカット無効時は true */
  readonly structureDisabled: boolean;
  /** 構造操作無効時、またはノード単体削除不可時は true */
  readonly deleteDisabled: boolean;
  /** Voice 同型合成済み disabled */
  readonly voiceDisabled: boolean;
  readonly listening?: boolean;
};

const buttonClassName =
  "inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-md bg-zinc-100 px-3 py-2 text-sm text-zinc-700 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-zinc-700 dark:text-zinc-200";

export function TouchFloatingToolbar({
  onAddChild,
  onDelete,
  onDetail,
  onVoice,
  onMore,
  structureDisabled,
  deleteDisabled,
  voiceDisabled,
  listening = false,
}: TouchFloatingToolbarProps) {
  const voiceLabel = listening ? "停止" : "音声";

  return (
    <div
      role="toolbar"
      aria-label="タッチ簡易ツールバー"
      data-testid="touch-floating-toolbar"
      className="pointer-events-auto flex h-14 w-full items-center justify-center gap-1 border-t border-zinc-300 bg-zinc-50 dark:border-zinc-600 dark:bg-zinc-900"
    >
      <button
        type="button"
        className={buttonClassName}
        disabled={structureDisabled}
        onClick={onAddChild}
        onKeyDown={preventRepeatedActivationClick}
      >
        子を追加
      </button>
      <button
        type="button"
        className={buttonClassName}
        disabled={deleteDisabled}
        onClick={onDelete}
        onKeyDown={preventRepeatedActivationClick}
      >
        削除
      </button>
      <button
        type="button"
        className={buttonClassName}
        onClick={onDetail}
        onKeyDown={preventRepeatedActivationClick}
      >
        詳細
      </button>
      <button
        type="button"
        className={buttonClassName}
        disabled={voiceDisabled}
        aria-pressed={listening}
        onClick={onVoice}
        onKeyDown={preventRepeatedActivationClick}
      >
        {voiceLabel}
      </button>
      <button
        type="button"
        className={buttonClassName}
        disabled={structureDisabled}
        onPointerEnter={preloadCommandPaletteResults}
        onFocus={preloadCommandPaletteResults}
        onClick={onMore}
        onKeyDown={preventRepeatedActivationClick}
      >
        その他
      </button>
    </div>
  );
}