import dynamic from "next/dynamic";
import { createContext, useContext, useLayoutEffect, useRef, type ComponentProps, type RefObject } from "react";
import type { CrossMapSearchDialogProps } from "../layout/CrossMapSearchDialog";
import { DynamicDialogFallback, DynamicFailedDialog } from "../layout/DynamicFailedDialog";
import { dynamicChunkLoading } from "../layout/dynamicChunkLoading";
import { loadCrossMapSearchDialog } from "../layout/preloadDialogs";
import { retryableDynamic } from "../layout/retryableDynamic";

// next/dynamic の loading には本体の props が渡らないため、待機中も閉じられるようにする。
type SearchActions = Pick<CrossMapSearchDialogProps, "onClose" | "onMouseClick">;
const CrossMapSearchActions = createContext<SearchActions | null>(null);

function CrossMapSearchLoading() {
  const actions = useContext(CrossMapSearchActions);
  if (!actions) return null;
  return (
    <DynamicDialogFallback label="全マップ検索" {...actions}>
      <p role="status">全マップ検索を読み込み中…</p>
    </DynamicDialogFallback>
  );
}

const LazyCrossMapSearchDialog = retryableDynamic<CrossMapSearchDialogProps>(
  (fail) => dynamic(
    () => loadCrossMapSearchDialog().then((m) => m.CrossMapSearchDialog).catch(fail),
    { ssr: false, loading: CrossMapSearchLoading },
  ),
  ({ onClose, onMouseClick }) => (
    <DynamicFailedDialog onClose={onClose} onDialogMouseClick={onMouseClick} />
  ),
);

export function CrossMapSearchDialog(props: CrossMapSearchDialogProps) {
  const { onClose, onMouseClick } = props;
  return (
    <CrossMapSearchActions value={{ onClose, onMouseClick }}>
      <LazyCrossMapSearchDialog {...props} />
    </CrossMapSearchActions>
  );
}

export const BrokenMapLinksDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/BrokenMapLinksDialog").BrokenMapLinksDialog>
>(
  (fail) => dynamic(
    () => import("../layout/BrokenMapLinksDialog").then((m) => m.BrokenMapLinksDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  DynamicFailedDialog,
);

export const RelationPartnerPickerDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/RelationPartnerPickerDialog").RelationPartnerPickerDialog>
>(
  (fail) => dynamic(
    () => import("../layout/RelationPartnerPickerDialog").then((m) => m.RelationPartnerPickerDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  DynamicFailedDialog,
);

export const BranchMoveDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/BranchMoveDialog").BranchMoveDialog>
>(
  (fail) => dynamic(
    () => import("../layout/BranchMoveDialog").then((m) => m.BranchMoveDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  DynamicFailedDialog,
);

export const BranchExtractDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/BranchExtractDialog").BranchExtractDialog>
>(
  (fail) => dynamic(
    () => import("../layout/BranchExtractDialog").then((m) => m.BranchExtractDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  DynamicFailedDialog,
);

export const LabelReplaceDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/LabelReplaceDialog").LabelReplaceDialog>
>(
  (fail) => dynamic(
    () => import("../layout/LabelReplaceDialog").then((m) => m.LabelReplaceDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  DynamicFailedDialog,
);

export const NodeMergeDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/NodeMergeDialog").NodeMergeDialog>
>(
  (fail) => dynamic(
    () => import("../layout/NodeMergeDialog").then((m) => m.NodeMergeDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  DynamicFailedDialog,
);

export const NodeSplitDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/NodeSplitDialog").NodeSplitDialog>
>(
  (fail) => dynamic(
    () => import("../layout/NodeSplitDialog").then((m) => m.NodeSplitDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  DynamicFailedDialog,
);

export const PartsLibraryDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/PartsLibraryDialog").PartsLibraryDialog>
>(
  (fail) => dynamic(
    () => import("../layout/PartsLibraryDialog").then((m) => m.PartsLibraryDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  DynamicFailedDialog,
);

const LazyAppSettingsDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/AppSettingsDialog").AppSettingsDialog>
>(
  (fail) => dynamic(
    () => import("../layout/AppSettingsDialog").then((m) => m.AppSettingsDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  DynamicFailedDialog,
);

const LazyDockCustomizeDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/DockCustomizeDialog").DockCustomizeDialog>
>(
  (fail) => dynamic(
    () => import("../layout/DockCustomizeDialog").then((m) => m.DockCustomizeDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  DynamicFailedDialog,
);

export const OutlineImportDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/OutlineImportDialog").OutlineImportDialog>
>(
  (fail) => dynamic(
    () => import("../layout/OutlineImportDialog").then((m) => m.OutlineImportDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  DynamicFailedDialog,
);

export const TourEditorDialog = retryableDynamic<
  ComponentProps<typeof import("../layout/TourEditorDialog").TourEditorDialog>
>(
  (fail) => dynamic(
    () => import("../layout/TourEditorDialog").then((m) => m.TourEditorDialog).catch(fail),
    { ssr: false, loading: dynamicChunkLoading },
  ),
  DynamicFailedDialog,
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

type RestoreFocusProps = {
  open: boolean;
  // 閉じた後にフォーカスを戻す要素
  initialFocusRef: RefObject<HTMLElement | null>;
};

export function AppSettingsDialog({
  open,
  initialFocusRef,
  ...dialogProps
}: ComponentProps<typeof LazyAppSettingsDialog> & RestoreFocusProps) {
  const skipRestore = useRestoreFocus(open, initialFocusRef);
  if (!open) return null;
  return (
    <LazyAppSettingsDialog
      {...dialogProps}
      onOpenDockCustomize={() => {
        // 設定→Dock は親が close→open する。トリガーへ戻す二段 focus を避ける
        skipRestore();
        dialogProps.onOpenDockCustomize();
      }}
    />
  );
}

export function DockCustomizeDialog({
  open,
  initialFocusRef,
  ...dialogProps
}: ComponentProps<typeof LazyDockCustomizeDialog> & RestoreFocusProps) {
  useRestoreFocus(open, initialFocusRef);
  // 閉じたら unmount して Escape リスナを外す
  return open ? <LazyDockCustomizeDialog {...dialogProps} /> : null;
}
