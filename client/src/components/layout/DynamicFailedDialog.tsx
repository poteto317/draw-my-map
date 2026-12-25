"use client";

import { useRef } from "react";
import { DynamicChunkFailure } from "@/components/layout/dynamicChunkLoading";
import { useDialogFocusTrap } from "@/components/layout/useDialogFocusTrap";

export type DynamicFailedDialogProps = { id?: string } & (
  | { onClose: () => void }
  | { onCancel: () => void }
);

// next/dynamic のチャンク読込失敗時に表示する共通フォールバックダイアログ。
// トリガーの aria-controls が参照先を失わないよう任意の id を受け取る。
export function DynamicFailedDialog(props: DynamicFailedDialogProps) {
  const close = "onClose" in props ? props.onClose : props.onCancel;
  const overlayRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocusTrap({ dialogRef, overlayRef, onEscape: close });
  return (
    <div ref={overlayRef} className="fixed inset-0 z-50 grid place-items-center bg-black/40">
      <div
        id={props.id}
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="読み込みエラー"
        className="rounded-lg bg-white p-4 dark:bg-zinc-900"
      >
        <DynamicChunkFailure />
        <button type="button" autoFocus onClick={close}>閉じる</button>
      </div>
    </div>
  );
}
