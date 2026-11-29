"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { useLatestRef } from "@/hooks/useLatestRef";
import { planVoiceNoteAppend } from "@/domain/nodes/nodeNote";
import type { Node } from "@/types/node";
import { isNodeTargetOperationBlocked } from "@/domain/map/mapCanvasSelectionGuards";
import {
  MAP_VOICE_MESSAGES,
  resolveVoiceStartBlocked,
  voiceStartBlockedMessage,
  type VoiceStartGuardInput,
} from "@/domain/map/mapVoiceGuards";
import { formatOutlineInsertFailure } from "@/domain/outline/outlineMessages";
import type { InsertForestResult } from "@/hooks/useNodes";
import { useVoiceInput, type VoiceInsertForest } from "@/hooks/useVoiceInput";
import { useRevisionScopedNotice } from "@/hooks/useRevisionScopedNotice";
import type { CreateSpeechRecognitionAdapterOptions } from "@/domain/voice/speechRecognitionAdapter";

export type UseMapEditorVoiceOptions = {
  readonly documentRevision: number;
  readonly mapId: string;
  readonly insertForest: VoiceInsertForest;
  readonly selectNode: (id: number | null) => void;
  readonly selectedNodeId: number | null;
  readonly selectedNodeIds: readonly number[];
  readonly onInsertSuccessInMap?: (rootId: number) => void;
  readonly startGuard: Omit<VoiceStartGuardInput, "listening" | "speechSupported">;
  readonly exclusiveStopRequested: boolean;
  readonly adapterOptions?: CreateSpeechRecognitionAdapterOptions;
  readonly onListeningChange?: (listening: boolean) => void;
  readonly fetchImpl?: typeof fetch;
  readonly previewNodeNote?: (id: number, note: string) => boolean;
  readonly getCurrentState?: () => { nodes: readonly Node[] };
  readonly noteEditorFocused?: boolean;
};

export type UseMapEditorVoiceReturn = {
  readonly listening: boolean;
  readonly interimTranscript: string;
  readonly voiceNotice: ReturnType<typeof useRevisionScopedNotice>["notice"];
  readonly voiceStartDisabledReason: string | null;
  readonly canVoiceInputStart: boolean;
  readonly canVoiceInputStop: boolean;
  readonly handleVoiceToggle: () => void;
  readonly startVoiceFromPalette: () => Promise<boolean>;
  readonly stopVoiceFromPalette: () => boolean;
  readonly voiceDestination: "node" | "memo";
  readonly setVoiceDestination: (destination: "node" | "memo") => void;
};

export function useMapEditorVoice({
  documentRevision,
  mapId,
  insertForest,
  selectNode,
  selectedNodeId,
  selectedNodeIds,
  onInsertSuccessInMap,
  startGuard,
  exclusiveStopRequested,
  adapterOptions,
  onListeningChange,
  fetchImpl,
  previewNodeNote,
  getCurrentState,
  noteEditorFocused = false,
}: UseMapEditorVoiceOptions): UseMapEditorVoiceReturn {
  const [voiceDestination, setVoiceDestination] = useState<"node" | "memo">("node");
  const { notice: voiceNotice, publishNotice, clearNotice } = useRevisionScopedNotice(documentRevision);

  const selectedNodeIdRef = useLatestRef(selectedNodeId);
  const selectedNodeIdsRef = useLatestRef(selectedNodeIds);
  const noteEditorFocusedRef = useLatestRef(noteEditorFocused);
  const getCurrentStateRef = useLatestRef(getCurrentState);
  const previewNodeNoteRef = useLatestRef(previewNodeNote);
  const startGuardRef = useLatestRef(startGuard);

  const insertWithNotice = useCallback<VoiceInsertForest>((items, target) => {
    const result: InsertForestResult = insertForest(items, target);
    if (!result.ok) {
      publishNotice({ kind: "error", message: formatOutlineInsertFailure(result.reason) });
    } else {
      clearNotice();
    }
    return result;
  }, [clearNotice, insertForest, publishNotice]);

  const appendMemoTranscript = useCallback((text: string) => {
    const { canvasSelection, relationPartnerOpen } = startGuardRef.current;
    if (relationPartnerOpen || isNodeTargetOperationBlocked(canvasSelection)) {
      publishNotice({ kind: "status", message: MAP_VOICE_MESSAGES.memoNeedsSingleSelection });
      return;
    }
    const nodeId = selectedNodeIdRef.current;
    const nodeIds = selectedNodeIdsRef.current;
    if (nodeIds.length !== 1 || nodeId === null) {
      publishNotice({ kind: "status", message: MAP_VOICE_MESSAGES.memoNeedsSingleSelection });
      return;
    }
    if (noteEditorFocusedRef.current) {
      publishNotice({ kind: "status", message: MAP_VOICE_MESSAGES.memoEditorFocused });
      return;
    }
    const nodes = getCurrentStateRef.current?.().nodes;
    if (nodes === undefined) {
      publishNotice({ kind: "error", message: MAP_VOICE_MESSAGES.memoAppendFailed });
      return;
    }
    const target = nodes.find((node) => node.id === nodeId);
    if (target === undefined) {
      publishNotice({ kind: "error", message: MAP_VOICE_MESSAGES.memoAppendFailed });
      return;
    }
    const plan = planVoiceNoteAppend(target.note, text);
    if (!plan.ok) {
      if (plan.reason === "unchanged") return;
      if (plan.reason === "note-too-long") {
        publishNotice({ kind: "error", message: MAP_VOICE_MESSAGES.memoTooLong });
      }
      return;
    }
    const preview = previewNodeNoteRef.current;
    if (preview === undefined) {
      publishNotice({ kind: "error", message: MAP_VOICE_MESSAGES.memoAppendFailed });
      return;
    }
    if (!preview(nodeId, plan.note)) {
      publishNotice({ kind: "error", message: MAP_VOICE_MESSAGES.memoAppendFailed });
      return;
    }
    clearNotice();
  }, [
    clearNotice,
    getCurrentStateRef,
    noteEditorFocusedRef,
    previewNodeNoteRef,
    publishNotice,
    selectedNodeIdRef,
    selectedNodeIdsRef,
    startGuardRef,
  ]);

  const {
    listening,
    interimTranscript,
    speechSupported,
    refreshVoiceAvailability,
    start,
    stop,
    stopForExclusive,
  } = useVoiceInput({
    selectedNodeId,
    selectedNodeIds,
    insertForest: insertWithNotice,
    selectNode,
    onInsertSuccess: onInsertSuccessInMap,
    adapterOptions,
    onRecognitionError: () => {
      publishNotice({ kind: "error", message: MAP_VOICE_MESSAGES.recognitionError });
    },
    onStoppedExclusive: () => {
      publishNotice({ kind: "status", message: MAP_VOICE_MESSAGES.stoppedExclusive });
    },
    voiceDestination,
    onAppendMemoTranscript: appendMemoTranscript,
    fetchImpl,
  });
  const stopRef = useLatestRef(stop);
  const stopForExclusiveRef = useLatestRef(stopForExclusive);

  const voiceStartBlocked = useMemo(() => {
    return resolveVoiceStartBlocked({
      ...startGuard,
      listening,
      speechSupported,
    });
  }, [listening, speechSupported, startGuard]);

  const voiceStartDisabledReason = useMemo(() => {
    if (voiceStartBlocked === null) return null;
    return voiceStartBlockedMessage(voiceStartBlocked);
  }, [voiceStartBlocked]);

  const canVoiceInputStart = voiceStartBlocked === null && !listening;
  const canVoiceInputStop = listening;

  const startWithGuard = useCallback(async (): Promise<boolean> => {
    if (listening) return false;
    const available = await refreshVoiceAvailability();
    const blocked = resolveVoiceStartBlocked({
      ...startGuard,
      listening: false,
      speechSupported: available,
    });
    if (blocked !== null) {
      publishNotice({ kind: "status", message: voiceStartBlockedMessage(blocked) });
      return false;
    }
    if (!(await start({ voiceInputAvailable: available }))) {
      if (!available) {
        publishNotice({ kind: "status", message: MAP_VOICE_MESSAGES.unsupported });
      }
      return false;
    }
    clearNotice();
    return true;
  }, [clearNotice, listening, publishNotice, refreshVoiceAvailability, start, startGuard]);

  const stopWithClear = useCallback((): boolean => {
    if (!listening) return false;
    stop();
    clearNotice();
    return true;
  }, [clearNotice, listening, stop]);

  const handleVoiceToggle = useCallback(() => {
    if (listening) {
      stopWithClear();
      return;
    }
    startWithGuard();
  }, [listening, startWithGuard, stopWithClear]);

  useLayoutEffect(() => {
    onListeningChange?.(listening);
  }, [listening, onListeningChange]);

  useEffect(() => {
    if (listening && exclusiveStopRequested) {
      stopForExclusiveRef.current();
    }
  }, [exclusiveStopRequested, listening, stopForExclusiveRef]);

  /* eslint-disable react-hooks/set-state-in-effect -- mapId 変更時の listening 停止・destination リセット（#61・inventory V5） */
  useEffect(() => {
    clearNotice();
    stopRef.current();
    setVoiceDestination("node");
  }, [mapId, clearNotice, stopRef]);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => () => {
    stopRef.current();
    clearNotice();
  }, [clearNotice, stopRef]);

  return {
    listening,
    interimTranscript,
    voiceNotice,
    voiceStartDisabledReason,
    canVoiceInputStart,
    canVoiceInputStop,
    handleVoiceToggle,
    startVoiceFromPalette: startWithGuard,
    stopVoiceFromPalette: stopWithClear,
    voiceDestination,
    setVoiceDestination,
  };
}