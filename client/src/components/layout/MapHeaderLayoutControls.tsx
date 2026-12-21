"use client";

import { LabelTextStyleControl } from "@/components/layout/LabelTextStyleControl";
import { LayoutSpacingControl } from "@/components/layout/LayoutSpacingControl";
import { LayoutStyleControl } from "@/components/layout/LayoutStyleControl";
import { LockControls } from "@/components/layout/LockControls";
import { SelectionAlignMenu } from "@/components/layout/SelectionAlignMenu";
import { SnapGridControl } from "@/components/layout/SnapGridControl";
import { TreeDirectionControl } from "@/components/layout/TreeDirectionControl";
import type { MapHeaderLayoutControlsProps } from "@/hooks/mapHeaderLayoutControlsProps";

export function MapHeaderLayoutControls({
  layoutMode,
  layoutStyle,
  treeDirection,
  layoutSpacing,
  layoutEditingBlocked,
  layoutStyleDisabled,
  treeDirectionDisabled,
  treeDirectionDisabledReason,
  layoutSpacingDisabled,
  selectionActiveForSpacing,
  selectionLayoutActive,
  selectionLayoutDisabled,
  onLayoutStyleChange,
  onTreeDirectionChange,
  onLayoutSpacingChange,
  onAlign,
  onDistribute,
  snapPrefs,
  onSnapEnabledChange,
  onSnapShowGridChange,
  onSnapGridStepChange,
  lockControlsActive,
  nodeLocked,
  onToggleNodeLock,
  onLockSubtree,
  onUnlockSubtree,
  labelTextStyleVisible,
  labelTextStyleDisabled,
  labelFontSize,
  labelBold,
  labelUnderline,
  onLabelFontSizeChange,
  onToggleLabelBold,
  onToggleLabelUnderline,
}: MapHeaderLayoutControlsProps) {
  return (
    <div className="flex flex-wrap items-center gap-4">
      <LayoutStyleControl
        layoutStyle={layoutStyle}
        disabled={layoutStyleDisabled}
        onChange={onLayoutStyleChange}
      />
      <TreeDirectionControl
        treeDirection={treeDirection}
        disabled={treeDirectionDisabled}
        disabledReason={treeDirectionDisabledReason}
        onChange={onTreeDirectionChange}
      />
      <LayoutSpacingControl
        layoutMode={layoutMode}
        layoutSpacing={layoutSpacing}
        disabled={layoutSpacingDisabled}
        selectionActive={selectionActiveForSpacing}
        onChange={onLayoutSpacingChange}
      />
      <SelectionAlignMenu
        layoutMode={layoutMode}
        selectionActive={selectionLayoutActive}
        disabled={selectionLayoutDisabled}
        onAlign={onAlign}
        onDistribute={onDistribute}
      />
      <SnapGridControl
        layoutMode={layoutMode}
        selectionActive={selectionActiveForSpacing}
        prefs={snapPrefs}
        disabled={layoutEditingBlocked}
        onEnabledChange={onSnapEnabledChange}
        onShowGridChange={onSnapShowGridChange}
        onGridStepChange={onSnapGridStepChange}
      />
      <LockControls
        selectionActive={lockControlsActive}
        nodeLocked={nodeLocked}
        disabled={layoutEditingBlocked}
        onToggleLock={onToggleNodeLock}
        onLockSubtree={onLockSubtree}
        onUnlockSubtree={onUnlockSubtree}
      />
      <LabelTextStyleControl
        visible={labelTextStyleVisible}
        disabled={labelTextStyleDisabled}
        fontSize={labelFontSize}
        bold={labelBold}
        underline={labelUnderline}
        onFontSizeChange={onLabelFontSizeChange}
        onToggleBold={onToggleLabelBold}
        onToggleUnderline={onToggleLabelUnderline}
      />
    </div>
  );
}
