import dynamic from "next/dynamic";
import { useLayoutEffect, useRef, type ComponentProps, type RefObject } from "react";
import { DynamicChunkFailure, dynamicChunkLoading } from "../layout/dynamicChunkLoading";
import { retryableDynamic } from "../layout/retryableDynamic";
import { useDialogFocusTrap } from "../layout/useDialogFocusTrap";

type CloseProps = { onClose: () => void } | { onCancel: () => void };

function FailedDialog(props: CloseProps) {
  const close = "onClose" in props ? props.onClose : props.onCancel;
  const overlayRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocusTrap({ dialogRef, overlayRef, onEscape: close });
  return (
    <div ref={overlayRef} className="fixed inset-0 z-50 grid place-items-center bg-black/40">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="読み込みエラー"
        className="rounded-lg bg-white p-4 dark:bg-zinc-900">
        <DynamicChunkFailure />
        <button type="button" autoFocus onClick={close}>閉じる</button>
      </div>
    </div>
  );
}

export const BrokenMapLinksDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/BrokenMapLinksDialog").BrokenMapLinksDialog>
>(
  (fail) => dynamic(
    () => import("../layout/BrokenMapLinksDialog").then((m) => m.BrokenMapLinksDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  FailedDialog,
);

export const RelationPartnerPickerDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/RelationPartnerPickerDialog").RelationPartnerPickerDialog>
>(
  (fail) => dynamic(
    () => import("../layout/RelationPartnerPickerDialog").then((m) => m.RelationPartnerPickerDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  FailedDialog,
);

export const BranchMoveDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/BranchMoveDialog").BranchMoveDialog>
>(
  (fail) => dynamic(
    () => import("../layout/BranchMoveDialog").then((m) => m.BranchMoveDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  FailedDialog,
);

export const BranchExtractDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/BranchExtractDialog").BranchExtractDialog>
>(
  (fail) => dynamic(
    () => import("../layout/BranchExtractDialog").then((m) => m.BranchExtractDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  FailedDialog,
);

export const LabelReplaceDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/LabelReplaceDialog").LabelReplaceDialog>
>(
  (fail) => dynamic(
    () => import("../layout/LabelReplaceDialog").then((m) => m.LabelReplaceDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  FailedDialog,
);

export const NodeMergeDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/NodeMergeDialog").NodeMergeDialog>
>(
  (fail) => dynamic(
    () => import("../layout/NodeMergeDialog").then((m) => m.NodeMergeDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  FailedDialog,
);

export const NodeSplitDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/NodeSplitDialog").NodeSplitDialog>
>(
  (fail) => dynamic(
    () => import("../layout/NodeSplitDialog").then((m) => m.NodeSplitDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  FailedDialog,
);

export const PartsLibraryDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/PartsLibraryDialog").PartsLibraryDialog>
>(
  (fail) => dynamic(
    () => import("../layout/PartsLibraryDialog").then((m) => m.PartsLibraryDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  FailedDialog,
);

const LazyAppSettingsDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/AppSettingsDialog").AppSettingsDialog>
>(
  (fail) => dynamic(
    () => import("../layout/AppSettingsDialog").then((m) => m.AppSettingsDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  FailedDialog,
);

const LazyDockCustomizeDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/DockCustomizeDialog").DockCustomizeDialog>
>(
  (fail) => dynamic(
    () => import("../layout/DockCustomizeDialog").then((m) => m.DockCustomizeDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  FailedDialog,
);

export const OutlineImportDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/OutlineImportDialog").OutlineImportDialog>
>(
  (fail) => dynamic(
    () => import("../layout/OutlineImportDialog").then((m) => m.OutlineImportDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  FailedDialog,
);

export const TourEditorDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/TourEditorDialog").TourEditorDialog>
>(
  (fail) => dynamic(
    () => import("../layout/TourEditorDialog").then((m) => m.TourEditorDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  FailedDialog,
);

// 開いている間だけ本体をマウントするため、閉じたときの復帰は外側で行う。
function useRestoreFocus(open: boolean, target: RefObject<HTMLElement | null>) {
  const wasOpen = useRef(open);
  const skip = useRef(false);
  useLayoutEffect(() => {
    if (wasOpen.current && !open) {
      if (!skip.current) target.current?.focus();
      skip.current = false;
    }
    wasOpen.current = open;
  }, [open, target]);
  return () => { skip.current = true; };
}

export function AppSettingsDialog(props: ComponentProps<typeof LazyAppSettingsDialog>) {
  const skipRestore = useRestoreFocus(props.open, props.initialFocusRef);
  if (!props.open) return null;
  return (
    <LazyAppSettingsDialog
      {...props}
      onOpenDockCustomize={() => {
        skipRestore();
        props.onOpenDockCustomize();
      }}
    />
  );
}

export function DockCustomizeDialog(props: ComponentProps<typeof LazyDockCustomizeDialog>) {
  useRestoreFocus(props.open, props.initialFocusRef);
  return props.open ? <LazyDockCustomizeDialog {...props} /> : null;
}
