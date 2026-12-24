import type { MapIndexEntry } from "@/domain/mapLibrary/mapIndex";
import type { useBranchExtractDialog } from "@/hooks/useBranchExtractDialog";
import type { useBranchMoveDialog } from "@/hooks/useBranchMoveDialog";
import type { useLabelReplaceDialog } from "@/hooks/useLabelReplaceDialog";
import type { useNodeMergeDialog } from "@/hooks/useNodeMergeDialog";
import type { useNodeSplitDialog } from "@/hooks/useNodeSplitDialog";
import type { Node } from "@/types/node";
import {
  BranchExtractDialog,
  BranchMoveDialog,
  LabelReplaceDialog,
  NodeMergeDialog,
  NodeSplitDialog,
} from "./LazyEditorDialogs";

type MapEditorNodeDialogsProps = {
  branchExtract: ReturnType<typeof useBranchExtractDialog>;
  branchMove: ReturnType<typeof useBranchMoveDialog>;
  labelReplace: ReturnType<typeof useLabelReplaceDialog>;
  nodeSplit: ReturnType<typeof useNodeSplitDialog>;
  nodeMerge: ReturnType<typeof useNodeMergeDialog>;
  mapId: string;
  mapMoveTargets: readonly MapIndexEntry[];
  nodes: readonly Node[];
  onMouseClick: () => void;
};

export function MapEditorNodeDialogs({
  branchExtract,
  branchMove,
  labelReplace,
  nodeSplit,
  nodeMerge,
  mapId,
  mapMoveTargets,
  nodes,
  onMouseClick,
}: MapEditorNodeDialogsProps) {
  return (
    <>
      {branchExtract.screen === "open" && (
        <BranchExtractDialog
          displayLabel={branchExtract.displayLabel}
          canSubmit={branchExtract.canSubmit}
          error={branchExtract.error}
          focusRequest={branchExtract.focusRequest}
          onFocusRequestApplied={branchExtract.consumeFocusRequest}
          onCancel={branchExtract.close}
          onSubmit={branchExtract.submit}
          onMouseClick={onMouseClick}
        />
      )}
      {branchMove.screen === "open" && (
        <BranchMoveDialog
          mapMoveTargets={mapMoveTargets}
          targetMapId={branchMove.targetMapId}
          currentMapId={mapId}
          sameMap={branchMove.sameMap}
          parentCandidates={branchMove.parentCandidates}
          nodes={nodes}
          allowRoot={branchMove.allowRoot}
          parentTarget={branchMove.parentTarget}
          canSubmit={branchMove.canSubmit}
          error={branchMove.error}
          focusRequest={branchMove.focusRequest}
          onFocusRequestApplied={branchMove.consumeFocusRequest}
          onTargetMapChange={branchMove.setTargetMapId}
          onParentTargetChange={branchMove.setParentTarget}
          onCancel={branchMove.close}
          onSubmit={branchMove.submit}
          onMouseClick={onMouseClick}
        />
      )}
      {labelReplace.screen === "open" && (
        <LabelReplaceDialog
          query={labelReplace.query}
          replacement={labelReplace.replacement}
          scopeSelectedOnly={labelReplace.scopeSelectedOnly}
          scopeCount={labelReplace.scopeCount}
          previewRows={labelReplace.previewRows}
          hiddenReplaceCount={labelReplace.hiddenReplaceCount}
          previewLimit={labelReplace.previewLimit}
          statusText={labelReplace.statusText}
          submitLabel={labelReplace.submitLabel}
          error={labelReplace.error}
          canSubmit={labelReplace.canSubmit}
          focusRequest={labelReplace.focusRequest}
          onFocusRequestApplied={labelReplace.consumeFocusRequest}
          onQueryChange={labelReplace.setQuery}
          onReplacementChange={labelReplace.setReplacement}
          onScopeSelectedOnlyChange={labelReplace.setScopeSelectedOnly}
          onCancel={labelReplace.close}
          onSubmit={labelReplace.submit}
          onMouseClick={onMouseClick}
        />
      )}
      {nodeSplit.screen === "open" && (
        <NodeSplitDialog
          targetLabel={nodeSplit.targetLabel}
          separatorPreset={nodeSplit.separatorPreset}
          customSeparator={nodeSplit.customSeparator}
          fragments={nodeSplit.fragments}
          statusText={nodeSplit.statusText}
          error={nodeSplit.error}
          canSubmit={nodeSplit.canSubmit}
          focusRequest={nodeSplit.focusRequest}
          onFocusRequestApplied={nodeSplit.consumeFocusRequest}
          onSeparatorPresetChange={nodeSplit.setSeparatorPreset}
          onCustomSeparatorChange={nodeSplit.setCustomSeparator}
          onCancel={nodeSplit.close}
          onSubmit={nodeSplit.submit}
          onMouseClick={onMouseClick}
        />
      )}
      {nodeMerge.screen === "open" && (
        <NodeMergeDialog
          preview={nodeMerge.preview}
          separatorPreset={nodeMerge.separatorPreset}
          customSeparator={nodeMerge.customSeparator}
          statusText={nodeMerge.statusText}
          error={nodeMerge.error}
          canSubmit={nodeMerge.canSubmit}
          focusRequest={nodeMerge.focusRequest}
          onFocusRequestApplied={nodeMerge.consumeFocusRequest}
          onSeparatorPresetChange={nodeMerge.setSeparatorPreset}
          onCustomSeparatorChange={nodeMerge.setCustomSeparator}
          onCancel={nodeMerge.close}
          onSubmit={nodeMerge.submit}
          onMouseClick={onMouseClick}
        />
      )}
    </>
  );
}
