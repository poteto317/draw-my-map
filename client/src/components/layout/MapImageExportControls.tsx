import { labelWithDisabledReason } from "@/components/layout/labelWithDisabledReason";

type MapImageExportControlsProps = {
  onExportPng: () => void;
  onExportSvg: () => void;
  onExportHtml: () => void;
  isExportingPng: boolean;
  pngEnabled?: boolean;
  svgEnabled?: boolean;
  htmlEnabled?: boolean;
  pngDisabledReason?: string;
  svgDisabledReason?: string;
  htmlDisabledReason?: string;
};

const buttonClassName =
  "rounded-md bg-zinc-100 px-3 py-1 text-sm text-zinc-700 transition-colors disabled:cursor-not-allowed disabled:opacity-60 dark:bg-zinc-700 dark:text-zinc-200";

export function MapImageExportControls({
  onExportPng,
  onExportSvg,
  onExportHtml,
  isExportingPng,
  pngEnabled = true,
  svgEnabled = true,
  htmlEnabled = true,
  pngDisabledReason,
  svgDisabledReason,
  htmlDisabledReason,
}: MapImageExportControlsProps) {
  const pngDisabled = !pngEnabled || isExportingPng;
  const pngLabel = labelWithDisabledReason("PNG書き出し", pngEnabled ? undefined : pngDisabledReason);
  const svgLabel = labelWithDisabledReason("SVG書き出し", svgEnabled ? undefined : svgDisabledReason);
  const htmlLabel = labelWithDisabledReason("HTML書き出し", htmlEnabled ? undefined : htmlDisabledReason);

  return (
    <div className="flex shrink-0 gap-2">
      <button
        type="button"
        className={`${buttonClassName}${isExportingPng ? " disabled:cursor-wait" : ""}`}
        onClick={onExportPng}
        disabled={pngDisabled}
        aria-label={pngLabel}
        title={!pngEnabled ? pngDisabledReason : undefined}
      >
        PNG書き出し
      </button>
      <button
        type="button"
        className={buttonClassName}
        onClick={onExportSvg}
        disabled={!svgEnabled}
        aria-label={svgLabel}
        title={!svgEnabled ? svgDisabledReason : undefined}
      >
        SVG書き出し
      </button>
      <button
        type="button"
        className={buttonClassName}
        onClick={onExportHtml}
        disabled={!htmlEnabled}
        aria-label={htmlLabel}
        title={!htmlEnabled ? htmlDisabledReason : undefined}
      >
        HTML書き出し
      </button>
    </div>
  );
}
