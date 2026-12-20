"use client";

import { preloadDockCustomize } from "@/components/layout/preloadDialogs";
import {
  useId,
  useLayoutEffect,
  useRef,
  type MouseEvent,
  type RefObject,
} from "react";
import { handleDialogClickCapture } from "@/components/layout/dialogClickCapture";
import { guardSingleClick } from "@/components/layout/mapFolderScreenControls";
import { preventRepeatedActivationClick } from "@/components/layout/repeatedEnterClick";
import {
  listFocusableElements,
  useDialogFocusTrap,
} from "@/components/layout/useDialogFocusTrap";
import { WheelZoomSensitivityControl } from "@/components/layout/WheelZoomSensitivityControl";

export type AppSettingsDialogProps = {
  open: boolean;
  showMinimap: boolean;
  onShowMinimapChange: (value: boolean) => void;
  wheelZoomSensitivity: number;
  onWheelZoomSensitivityChange: (value: number) => void;
  onOpenDockCustomize: () => void;
  onClose: () => void;
  dialogMouseClickedAtRef: RefObject<number | null>;
  initialFocusRef: RefObject<HTMLElement | null>;
};

type AppSettingsDialogModalProps = Omit<
  AppSettingsDialogProps,
  "open" | "initialFocusRef"
> & {
  skipRestoreFocusRef: RefObject<boolean>;
};

function AppSettingsDialogModal({
  showMinimap,
  onShowMinimapChange,
  wheelZoomSensitivity,
  onWheelZoomSensitivityChange,
  onOpenDockCustomize,
  onClose,
  dialogMouseClickedAtRef,
  skipRestoreFocusRef,
}: AppSettingsDialogModalProps) {
  const headingId = useId();
  const overlayRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useDialogFocusTrap({
    dialogRef,
    overlayRef,
    onEscape: onClose,
  });

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (dialog === null) return;
    const focusable = listFocusableElements(dialog);
    const closeButton = closeButtonRef.current;
    (closeButton ?? focusable[0] ?? dialog).focus();
  }, []);

  const handleOverlayClick = (event: MouseEvent<HTMLDivElement>) => {
    handleDialogClickCapture(event, () => {
      dialogMouseClickedAtRef.current = Date.now();
    });
    if (event.target === overlayRef.current && event.detail === 1) {
      onClose();
    }
  };

  return (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClickCapture={handleOverlayClick}
      onKeyDown={(event) => {
        if (event.repeat && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        tabIndex={-1}
        className="app-settings-dialog max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-lg bg-white p-4 shadow-lg dark:bg-zinc-800"
        data-testid="app-settings-dialog"
      >
        <h2
          id={headingId}
          className="text-lg font-semibold text-zinc-900 dark:text-zinc-100"
        >
          設定
        </h2>

        <section className="mt-4 flex flex-col gap-4" aria-label="表示">
          <label className="flex items-center gap-2 text-sm text-zinc-800 dark:text-zinc-100">
            <input
              type="checkbox"
              checked={showMinimap}
              onChange={(event) => {
                onShowMinimapChange(event.target.checked);
              }}
            />
            <span>ミニマップを表示</span>
          </label>
        </section>

        <section className="mt-4 flex flex-col gap-2" aria-label="操作">
          <WheelZoomSensitivityControl
            id="app-settings-wheel-zoom-sensitivity"
            value={wheelZoomSensitivity}
            onChange={onWheelZoomSensitivityChange}
          />
        </section>

        <section className="mt-4 flex flex-col gap-2" aria-label="Dock">
          <button
            type="button"
            className="rounded-md bg-zinc-100 px-3 py-2 text-left text-sm text-zinc-800 dark:bg-zinc-700 dark:text-zinc-100"
            onKeyDown={preventRepeatedActivationClick}
            onPointerEnter={preloadDockCustomize}
            onFocus={preloadDockCustomize}
            onClick={(event) => {
              // detail>1 は無視（guardSingleClick と同型）。ref 更新はイベント内のみ（render 時に通さない）
              if (event.detail > 1) return;
              // 設定→Dock は親が close→open する。トリガーへ戻す二段 focus を避ける
              skipRestoreFocusRef.current = true;
              onOpenDockCustomize();
            }}
          >
            Dock の表示をカスタマイズ…
          </button>
        </section>

        <div className="mt-4 flex justify-end">
          <button
            ref={closeButtonRef}
            type="button"
            className="rounded-md bg-zinc-100 px-3 py-2 text-sm text-zinc-800 dark:bg-zinc-700 dark:text-zinc-100"
            onKeyDown={preventRepeatedActivationClick}
            onClick={guardSingleClick(onClose)}
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}

export function AppSettingsDialog({
  open,
  showMinimap,
  onShowMinimapChange,
  wheelZoomSensitivity,
  onWheelZoomSensitivityChange,
  onOpenDockCustomize,
  onClose,
  dialogMouseClickedAtRef,
  initialFocusRef,
}: AppSettingsDialogProps) {
  const wasOpenRef = useRef(open);
  const skipRestoreFocusRef = useRef(false);

  useLayoutEffect(() => {
    if (wasOpenRef.current && !open) {
      if (!skipRestoreFocusRef.current) {
        initialFocusRef.current?.focus();
      }
      skipRestoreFocusRef.current = false;
    }
    wasOpenRef.current = open;
  }, [open, initialFocusRef]);

  if (!open) return null;

  return (
    <AppSettingsDialogModal
      showMinimap={showMinimap}
      onShowMinimapChange={onShowMinimapChange}
      wheelZoomSensitivity={wheelZoomSensitivity}
      onWheelZoomSensitivityChange={onWheelZoomSensitivityChange}
      onOpenDockCustomize={onOpenDockCustomize}
      onClose={onClose}
      dialogMouseClickedAtRef={dialogMouseClickedAtRef}
      skipRestoreFocusRef={skipRestoreFocusRef}
    />
  );
}
