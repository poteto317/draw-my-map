import type { Ref } from "react";
import { ForestImportPreviewScreen } from "@/components/layout/ForestImportPreviewScreen";
import type { OutlineParentCandidate } from "@/components/layout/outlineParentCandidate";
import {
  formatOutlinePreviewSummary,
  formatOutlineWarning,
} from "@/domain/outline/outlineMessages";
import type { ParsedOutline } from "@/domain/outline/outlineParser";
import type { OutlinePreview } from "@/domain/outline/outlinePreview";
import type { OutlineImportTarget } from "@/hooks/useOutlineImport";

type OutlineImportPreviewScreenProps = {
  headingId: string; // 見出し「変換結果の確認」の id
  summaryId: string; // 要約の要素の id
  warningsId: string; // 警告の <ul> の id（警告が無くても空の要素を置く）
  outline: ParsedOutline;
  preview: OutlinePreview;
  parentCandidate: OutlineParentCandidate;
  target: OutlineImportTarget;
  onTargetChange: (target: OutlineImportTarget) => void;
  onSubmit: () => void;
  onBack: () => void;
  regionRef: Ref<HTMLDivElement>; // プレビューの領域（最初のフォーカス先）
};

export function OutlineImportPreviewScreen({ outline, ...rest }: OutlineImportPreviewScreenProps) {
  return (
    <ForestImportPreviewScreen
      {...rest}
      summary={formatOutlinePreviewSummary(outline)}
      warnings={outline.warnings.map(formatOutlineWarning)}
    />
  );
}
