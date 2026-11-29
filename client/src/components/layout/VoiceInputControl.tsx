import { useId, type Ref } from "react";
import { preventRepeatedActivationClick } from "@/components/layout/repeatedEnterClick";

export type VoiceInputControlProps = {
  readonly voiceListening: boolean;
  readonly interimTranscript: string;
  readonly onVoiceToggle: () => void;
  readonly disabled: boolean;
  readonly isNarrowViewport: boolean;
  readonly userChoseMapOnNarrow: boolean;
  readonly voiceDestination: "node" | "memo";
  readonly onVoiceDestinationChange: (destination: "node" | "memo") => void;
  readonly buttonRef?: Ref<HTMLButtonElement>;
};

const buttonClassName =
  "shrink-0 rounded-md bg-zinc-100 px-3 py-1 text-sm text-zinc-700 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-zinc-700 dark:text-zinc-200";

export function VoiceInputControl({
  voiceListening,
  interimTranscript,
  onVoiceToggle,
  disabled,
  isNarrowViewport,
  userChoseMapOnNarrow,
  voiceDestination,
  onVoiceDestinationChange,
  buttonRef,
}: VoiceInputControlProps) {
  const destinationSelectId = useId();
  const destinationDisabled = disabled && !voiceListening;

  return (
    <div
      className="flex shrink-0 items-center gap-2"
      data-testid="voice-input-control-host"
      data-narrow-viewport={isNarrowViewport}
      data-user-chose-map-on-narrow={userChoseMapOnNarrow}
    >
      <button
        ref={buttonRef}
        type="button"
        className={buttonClassName}
        disabled={destinationDisabled}
        onClick={onVoiceToggle}
        onKeyDown={preventRepeatedActivationClick}
        aria-pressed={voiceListening}
      >
        {voiceListening ? "音声入力を停止" : "音声入力"}
      </button>
      <div className="flex shrink-0 items-center gap-1">
        <label
          htmlFor={destinationSelectId}
          className="text-sm text-zinc-600 dark:text-zinc-400"
        >
          取り込み先
        </label>
        <select
          id={destinationSelectId}
          aria-label="取り込み先"
          data-testid="voice-destination-select"
          className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-sm text-zinc-700 dark:border-zinc-600 dark:bg-zinc-700 dark:text-zinc-200"
          value={voiceDestination}
          disabled={destinationDisabled}
          onChange={(event) => {
            const value = event.target.value;
            if (value === "node" || value === "memo") {
              onVoiceDestinationChange(value);
            }
          }}
        >
          <option value="node">新しいノード</option>
          <option value="memo">選択ノードのメモ</option>
        </select>
      </div>
      {interimTranscript !== "" && (
        <span
          className="max-w-48 truncate text-sm text-zinc-600 dark:text-zinc-300"
          aria-live="polite"
          data-testid="voice-interim-transcript"
        >
          {interimTranscript}
        </span>
      )}
    </div>
  );
}
