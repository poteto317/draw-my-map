"use client";

import { useRef, type ReactNode } from "react";
import { handleDialogClickCapture } from "@/components/layout/dialogClickCapture";
import { DynamicChunkFailure } from "@/components/layout/dynamicChunkLoading";
import { preventRepeatedActivationClick } from "@/components/layout/repeatedEnterClick";
import { useDialogFocusTrap } from "@/components/layout/useDialogFocusTrap";

export type DynamicFailedDialogProps = {
  id?: string;
  // 他のダイアログから自動で渡される onMouseClick とは分け、明示したときだけ連続操作を防ぐ。
  onDialogMouseClick?: () => void;
} & (
  | { onClose: () => void }
  | { onCancel: () => void }
);

// next/dynamic のチャンク読込失敗時に表示する共通フォールバックダイアログ。
// トリガーの aria-controls が参照先を失わないよう任意の id を受け取る。
export function DynamicFailedDialog(props: DynamicFailedDialogProps) {
  const close = "onClose" in props ? props.onClose : props.onCancel;
  return (
    <DynamicDialogFallback
      id={props.id}
      label="読み込みエラー"
      onClose={close}
      onMouseClick={props.onDialogMouseClick}
    >
      <DynamicChunkFailure />
    </DynamicDialogFallback>
  );
}

export function DynamicDialogFallback({
  id, label, onClose, onMouseClick, children,
}: {
  id?: string;
  label: string;
  onClose: () => void;
  onMouseClick?: () => void;
  children: ReactNode;
}) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocusTrap({ dialogRef, overlayRef, onEscape: onClose });
  return (
    <div
      ref={overlayRef}
      onClickCapture={onMouseClick && ((event) => handleDialogClickCapture(event, onMouseClick))}
      className="fixed inset-0 z-50 grid place-items-center bg-black/40"
    >
      <div
        id={id}
        ref={dialogRef}
        role="dialog"
        tabIndex={onMouseClick ? -1 : undefined}
        aria-modal="true"
        aria-label={label}
        className="rounded-lg bg-white p-4 dark:bg-zinc-900"
      >
        {children}
        <button
          type="button"
          autoFocus
          onClick={onClose}
          onKeyDown={onMouseClick && preventRepeatedActivationClick}
        >
          閉じる
        </button>
      </div>
    </div>
  );
}
