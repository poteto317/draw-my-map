"use client";

import { useState } from "react";
import {
  NodeNoteSection,
  type NodeNoteViewMode,
} from "@/components/layout/NodeNoteSection";
import type { MapHistoryGroupLease } from "@/domain/history/mapHistory";
import { useNodeNoteEditing } from "@/hooks/useNodeNoteEditing";
import type { Node } from "@/types/node";

type NodeNoteEditorProps = {
  node: Pick<Node, "id" | "label" | "note">;
  selectionCount: number;
  onPreviewNote: (id: number, note: string) => boolean;
  onBeginNoteEdit: () => MapHistoryGroupLease;
  editDisabled?: boolean;
  onNoteEditorFocusChange?: (focused: boolean) => void;
  noteFocusRequestToken?: number;
};

// 選択中のノードの詳細メモの編集。NodeDetailPanel が対象の ID と documentRevision を key にして作り直す
// （古い下書きを別のノード・新しい文書へ引き継がない。L-588）
export function NodeNoteEditor({
  node,
  selectionCount,
  onPreviewNote,
  onBeginNoteEdit,
  editDisabled = false,
  onNoteEditorFocusChange,
  noteFocusRequestToken,
}: NodeNoteEditorProps) {
  const [mode, setMode] = useState<NodeNoteViewMode>("edit");
  const editing = useNodeNoteEditing({
    nodeId: node.id,
    note: node.note,
    previewNote: onPreviewNote,
    beginGroup: onBeginNoteEdit,
    onNoteEditorFocusChange,
  });

  return (
    <NodeNoteSection
      targetLabel={node.label}
      selectionCount={selectionCount}
      editing={editDisabled ? null : editing}
      mode={mode}
      onModeChange={setMode}
      noteFocusRequestToken={noteFocusRequestToken}
    />
  );
}
