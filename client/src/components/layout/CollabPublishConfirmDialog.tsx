"use client";

import { useId, useLayoutEffect, useRef, type RefObject } from "react";
import { COLLAB_MESSAGES } from "@/domain/collab/collabMessages";
import { handleDialogClickCapture } from "@/components/layout/dialogClickCapture";
import { preventRepeatedActivationClick } from "@/components/layout/repeatedEnterClick";
import { useDialogFocusTrap } from "@/components/layout/useDialogFocusTrap";
import { useDialogReturnFocus } from "@/components/layout/useDialogReturnFocus";

export type CollabPublishConfirmDialogProps = {
  open: boolean;
  onConfirm: () => void;
  onDismiss: () => void;
  dialogMouseClickedAtRef: RefObject<number | null>;
  returnFocusFallbackRef: RefObject<HTMLElement | null>;
};

type CollabPublishConfirmDialogModalProps = Omit<
  CollabPublishConfirmDialogProps,
  "open" | "returnFocusFallbackRef"
> & {
  captureReturnFocus: () => void;
};

function CollabPublishConfirmDialogModal({
  onConfirm,
  onDismiss,
  dialogMouseClickedAtRef,
  captureReturnFocus,
}: CollabPublishConfirmDialogModalProps) {
  const descriptionId = useId();
  const overlayRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const dismissRef = useRef<HTMLButtonElement>(null);

  useDialogFocusTrap({ dialogRef, overlayRef, onEscape: onDismiss });

  useLayoutEffect(() => {
    captureReturnFocus();
    dismissRef.current?.focus();
  }, [captureReturnFocus]);

  return (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClickCapture={(event) =>
        handleDialogClickCapture(event, () => {
          dialogMouseClickedAtRef.current = Date.now();
        })
      }
      onKeyDown={preventRepeatedActivationClick}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="collab-publish-confirm-title"
        aria-describedby={descriptionId}
        data-testid="collab-publish-confirm"
        tabIndex={-1}
        className="max-w-md rounded-lg bg-white p-5 shadow-lg dark:bg-zinc-800"
      >
        <h2
          id="collab-publish-confirm-title"
          className="text-lg font-semibold text-zinc-900 dark:text-zinc-100"
        >
          {COLLAB_MESSAGES.publishConfirmTitle}
        </h2>
        <p id={descriptionId} className="mt-2 text-sm text-zinc-600 dark:text-zinc-300">
          {COLLAB_MESSAGES.publishConfirmBody}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            ref={dismissRef}
            type="button"
            className="rounded-md bg-zinc-100 px-3 py-1.5 text-sm dark:bg-zinc-700"
            onClick={onDismiss}
          >
            {COLLAB_MESSAGES.publishConfirmNo}
          </button>
          <button
            type="button"
            className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm text-white dark:bg-zinc-100 dark:text-zinc-900"
            onClick={onConfirm}
          >
            {COLLAB_MESSAGES.publishConfirmYes}
          </button>
        </div>
      </div>
    </div>
  );
}

/** end 成功後の任意「公開を更新しますか？」（自動 publish しない） */
export function CollabPublishConfirmDialog({
  open,
  onConfirm,
  returnFocusFallbackRef,
  ...modalProps
}: CollabPublishConfirmDialogProps) {
  const { captureReturnFocus, skipReturnFocus } = useDialogReturnFocus({
    open,
    fallbackRef: returnFocusFallbackRef,
  });

  if (!open) return null;

  return (
    <CollabPublishConfirmDialogModal
      {...modalProps}
      // 続けて開く共有ダイアログの初期フォーカスを奪わない
      onConfirm={() => {
        skipReturnFocus();
        onConfirm();
      }}
      captureReturnFocus={captureReturnFocus}
    />
  );
}
