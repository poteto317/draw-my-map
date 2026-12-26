import { useOutlineWindow } from "./useOutlineWindow";
import type { TaskProgress } from "@/domain/nodes/nodeTaskProgress";
import { memo, useCallback, useLayoutEffect, useEffect, useEffectEvent, useRef, useState, type KeyboardEvent } from "react";
import { isImeKeyEvent } from "@/components/layout/imeKeyboard";
import type { Node } from "@/types/node";
import type { OutlineRows } from "@/domain/outline/outlineRows";
import { resolveLabelTextPresentation } from "@/domain/nodes/labelTextStyle";
import {
  resolveLearnLabelDisplay,
  type LearnLabelDisplayContext,
} from "@/domain/map/mapLearnMode";
import type { OutlineEditorUiActions } from "@/hooks/useOutlineEditorActions";
import { OutlineRowAppearance } from "./OutlineRowAppearance";
import { OutlineToolbar } from "./OutlineToolbar";

function getOutlineLabelTextStyle(node: Node): {
  fontSize: string;
  fontWeight: "bold" | "normal";
  textDecoration: "underline" | "none";
} {
  const presentation = resolveLabelTextPresentation(node);
  return {
    fontSize: `${presentation.fontSize}px`,
    fontWeight: presentation.fontWeight,
    textDecoration: presentation.textDecoration,
  };
}

export type OutlineEditorProps = {
  learnDisplay: LearnLabelDisplayContext;
  taskProgress: ReadonlyMap<number, TaskProgress>;
  nodes: readonly Node[];
  model: OutlineRows;
  selectedNodeId: number | null;
  documentRevision: number;
  enabled: boolean;
  actions: OutlineEditorUiActions;
  onLearnRevealNode?: (nodeId: number) => void;
};

function formatSelectionStatus(
  model: OutlineRows,
  nodeId: number,
  learnDisplay: LearnLabelDisplayContext,
): string | null {
  const index = model.rows.findIndex(row => row.nodeId === nodeId);
  if (index < 0) return null;
  const row = model.rows[index];
  const node = model.nodesById.get(nodeId);
  if (!node) return null;
  const { text } = resolveLearnLabelDisplay(node, learnDisplay);
  return `全${model.rows.length}件中${index + 1}件目、階層${row.depth}、${text}`;
}

export function OutlineEditor({
  model,
  learnDisplay,
  taskProgress,
  selectedNodeId,
  documentRevision,
  enabled,
  actions,
  onLearnRevealNode,
}: OutlineEditorProps) {
  const rowButtons = useRef(new Map<number, HTMLButtonElement>());
  const rootAddButtonRef = useRef<HTMLButtonElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const lastScrolledSelection = useRef<number | null | undefined>(undefined);
  // 再表示時に残っている要求では表示切替ボタンからfocusを奪わない。
  const consumedSequence = useRef(actions.focusRequest?.sequence ?? 0);
  const [selectionStatus, setSelectionStatus] = useState<{ id: number | null; text: string }>({
    id: null,
    text: "",
  });
  const interactive = enabled && !model.duplicateIds;
  const draft = interactive && actions.draft?.documentRevision === documentRevision ? actions.draft : null;
  const draftNodeId = draft?.nodeId;
  const entryId = selectedNodeId !== null && model.allNodeIds.has(selectedNodeId) ? selectedNodeId : model.rows[0]?.nodeId;

  const { viewport, visible, offsets, total, reveal, onScroll } = useOutlineWindow(model.rows, draftNodeId);
  const pendingFocus = useRef<number | null>(null);
  function focusRow(id: number) {
    const button = rowButtons.current.get(id);
    if (button) {
      reveal(id);
      button.focus();
      button.scrollIntoView?.({ block: "nearest" });
    } else if (model.allNodeIds.has(id)) {
      pendingFocus.current = id;
      reveal(id);
    }
  }

  useLayoutEffect(() => {
    const id = pendingFocus.current;
    if (id === null) return;
    pendingFocus.current = null;
    if (interactive) focusRow(id);
  });

  // 選択 ID 変化のみ live 文言を更新（同一 ID 再選択・空マップは据え置き）
  if (selectedNodeId !== null && selectedNodeId !== selectionStatus.id) {
    const next = formatSelectionStatus(model, selectedNodeId, learnDisplay);
    if (next !== null) {
      setSelectionStatus({ id: selectedNodeId, text: next });
    }
  }

  useEffect(() => {
    if (!enabled || lastScrolledSelection.current === selectedNodeId) return;
    lastScrolledSelection.current = selectedNodeId;
    if (selectedNodeId !== null) {
      const button = rowButtons.current.get(selectedNodeId);
      if (button) button.scrollIntoView?.({ block: "nearest" });
      reveal(selectedNodeId);
    }
  });

  const focusDraft = useEffectEvent((id: number) => {
    reveal(id);
    textareaRef.current?.focus();
  });
  useEffect(() => {
    if (draftNodeId !== undefined) focusDraft(draftNodeId);
  }, [draftNodeId, documentRevision]);

  useEffect(() => {
    const request = actions.focusRequest;
    if (!request || request.sequence <= consumedSequence.current) return;
    consumedSequence.current = request.sequence;
    if (!interactive || request.documentRevision !== documentRevision) return;
    if (request.target.kind === "row") return focusRow(request.target.nodeId);
    const target = rootAddButtonRef.current;
    target?.focus();
    target?.scrollIntoView?.({ block: "nearest" });
  });

  function handleRowKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!interactive || isImeKeyEvent(event) || event.ctrlKey || event.metaKey || event.altKey) return;
    const nodeId = model.rows[index].nodeId;
    if (event.key === "Enter") {
      event.preventDefault();
      if (event.repeat) return;
      if (
        learnDisplay.learningActive
        && selectedNodeId === nodeId
        && onLearnRevealNode
      ) {
        onLearnRevealNode(nodeId);
        return;
      }
      if (!learnDisplay.learningActive) actions.beginEdit(nodeId);
      return;
    }
    if (event.key === "F2") {
      event.preventDefault();
      if (!event.repeat && !learnDisplay.learningActive) actions.beginEdit(nodeId);
      return;
    }
    if (event.repeat && event.key === " ") { event.preventDefault(); return; }
    let next: number;
    switch (event.key) {
      case "ArrowUp": next = Math.max(0, index - 1); break;
      case "ArrowDown": next = Math.min(model.rows.length - 1, index + 1); break;
      case "Home": next = 0; break;
      case "End": next = model.rows.length - 1; break;
      default: return;
    }
    event.preventDefault();
    const id = model.rows[next].nodeId;
    actions.select(id);
    focusRow(id);
  }

  function handleDraftKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!interactive || isImeKeyEvent(event) || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); actions.finishEdit(true); }
    else if (event.key === "Escape") { event.preventDefault(); actions.cancelEdit(); }
  }

  const events = useRef<RowEvents | null>(null);
  useLayoutEffect(() => {
    events.current = { actions, handleRowKey, handleDraftKey };
  });
  // React Compiler が行の描画中に ref の中身を先読みしないよう、操作時に取得する。
  const getEvents = useCallback(() => events.current, []);

  return <section aria-label="アウトライン" data-outline-root className="flex h-full min-h-0 min-w-0 flex-col gap-3 p-4">
    <OutlineToolbar actions={actions} enabled={interactive} selectedNodeId={selectedNodeId} rootAddButtonRef={rootAddButtonRef} />
    <p role="status" aria-live="polite" className="sr-only">{selectionStatus.text}</p>
    <p className="text-sm text-slate-600">折りたたみや表示の細かさに関係なく、すべてのノードを表示します。兄弟追加は末尾に追加します。</p>
    <p id="outline-delete-description" className="text-sm text-slate-600">「ノードだけ削除」は子孫を残します。</p>
    {model.invalidStructure && <p role="alert" className="text-sm text-red-700">{model.duplicateIds ? "IDが重複しているため、選択と編集はできません。" : "親子関係に不正があるため、構造の変更はできません。ラベルは編集できます。"}</p>}
    {interactive && entryId !== undefined && !visible.some(i => model.rows[i].nodeId === entryId) &&
      <button type="button" className="pointer-events-none sr-only" onFocus={() => focusRow(entryId)}>
        {entryId === selectedNodeId ? "選択行に戻る" : "先頭行に戻る"}
      </button>}
    <div ref={viewport} className="min-h-0 min-w-0 flex-1 overflow-y-auto"
      onScroll={event => onScroll(event.currentTarget.scrollTop)} tabIndex={-1}>
      {model.rows.length === 0 ? <p>ノードがありません</p> : <ol className="relative min-w-0" style={{ height: total }}>
        {visible.map(index => {
          const { nodeId, depth } = model.rows[index];
          return <EditorRow key={nodeId} node={model.nodesById.get(nodeId)!} depth={depth}
            index={index} count={model.rows.length} top={offsets[index]}
            learningActive={learnDisplay.learningActive} revealed={learnDisplay.revealedNodeIds.has(nodeId)}
            progress={taskProgress.get(nodeId)} selected={selectedNodeId === nodeId}
            entry={entryId === nodeId} interactive={interactive} getEvents={getEvents}
            rowButtons={rowButtons} textareaRef={textareaRef} text={draft?.nodeId === nodeId ? draft.text : undefined} />;
        })}
      </ol>}
    </div>
  </section>;
}

type RowEvents = {
  actions: OutlineEditorUiActions;
  handleRowKey(event: KeyboardEvent<HTMLButtonElement>, index: number): void;
  handleDraftKey(event: KeyboardEvent<HTMLTextAreaElement>): void;
};

const emptyReveals = new Set<number>();
const EditorRow = memo(function EditorRow({
  node, depth, index, count, top, learningActive, revealed, progress, selected, entry,
  interactive, getEvents, rowButtons, textareaRef, text,
}: {
  node: Node;
  depth: number;
  index: number;
  count: number;
  top: number;
  learningActive: boolean;
  revealed: boolean;
  progress?: TaskProgress;
  selected: boolean;
  entry: boolean;
  interactive: boolean;
  getEvents: () => RowEvents | null;
  rowButtons: React.RefObject<Map<number, HTMLButtonElement>>;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  text?: string;
}) {
  const { text: displayLabel, realLabelForWidth } = resolveLearnLabelDisplay(node, { learningActive, revealedNodeIds: revealed ? new Set([node.id]) : emptyReveals });

  const progressLabel = progress ? `・完了率${progress.percent}%、残り${progress.remaining}件` : "";
  return <li data-row-id={node.id} aria-posinset={index+1} aria-setsize={count} className="absolute inset-x-0 min-w-0" style={{ top, paddingInlineStart: `${(Math.min(depth, 12) - 1) * 1.25}rem` }}>
    <button type="button" aria-label={`階層${depth}・${displayLabel}${progressLabel}`} aria-pressed={selected}
      tabIndex={interactive && entry ? 0 : -1} disabled={!interactive}
      ref={element => { if (element) rowButtons.current.set(node.id, element); else rowButtons.current.delete(node.id); }}
      className="flex w-full min-w-0 items-stretch gap-2 whitespace-pre-wrap break-words rounded border border-slate-200 px-3 py-2 text-left aria-pressed:bg-blue-50"
      onClick={() => { if (interactive) getEvents()?.actions.select(node.id); }}
      onDoubleClick={() => { if (interactive && !learningActive) getEvents()?.actions.beginEdit(node.id); }}
      onKeyDown={event => getEvents()?.handleRowKey(event, index)}>
      <OutlineRowAppearance node={node} />
      <span className="mr-2 shrink-0 self-center text-xs text-slate-500">階層{depth}</span>
      <span
        className="min-w-0 self-center"
        style={{
          ...getOutlineLabelTextStyle(node),
          ...(displayLabel !== realLabelForWidth
            ? { display: "inline-block", minWidth: `${Array.from(realLabelForWidth).length}ch` }
            : {}),
        }}
      >
        {displayLabel}
        {progress && <span className="block text-xs text-slate-600">{progress.percent}%・残り{progress.remaining}件</span>}
      </span>
    </button>
    {text !== undefined && <textarea aria-label="ラベル編集" ref={textareaRef} value={text}
      className="mt-1 block min-h-24 w-full min-w-0 rounded border border-blue-500 p-2"
      onChange={event => { if (interactive) getEvents()?.actions.setDraftText(event.target.value); }}
      onKeyDown={event => getEvents()?.handleDraftKey(event)} onBlur={() => { if (interactive) getEvents()?.actions.finishEdit(false); }} />}
  </li>;
});
