import { useCallback, useRef, useState } from "react";
import { wasDocumentReplacementApplied } from "@/domain/history/mapHistory";
import {
  createConflictCopyName,
  type ConflictState,
} from "@/domain/mapLibrary/mapConflict";
import {
  conflictReloadGenerationMovedNotice,
  conflictReloadNotAppliedNotice,
  conflictReloadSuccessNotice,
} from "@/domain/mapLibrary/mapConflictMessages";
import {
  parseMapDocumentJson,
  serializeMapDocument,
} from "@/domain/persistence/mapDocumentCodec";
import {
  nodeMapStateFromDocument,
  omitLearnFromMapDocument,
  omitTourFromMapDocument,
} from "@/domain/persistence/mapDocumentState";
import type { MapLibraryOperationResult } from "@/hooks/useMapLibrary";
import { useStorageConflictMonitor } from "@/hooks/useStorageConflictMonitor";
import type { MapStorageSession } from "@/types/mapStorageSession";
import type { NodeMapState } from "@/types/nodeMapState";
import type { OperationNotice } from "@/types/operationNotice";

export interface UseMapConflictControllerOptions {
  storageSession: MapStorageSession;
  /** 別名保存のときに 1 回だけ呼ぶ。描画中の nodes から組み立てない */
  getDocumentSnapshot: () => string;
  /** 確認を開いた世代と、確定直前の世代を比べる（L-012） */
  getContentRevision: () => number;
  mapName: string;
  getHasPendingEdits: () => boolean;
  replaceMapAndReset: (state: NodeMapState) => void;
  onSaveCurrentAsNewMap?: (name: string, snapshotJson: string) => MapLibraryOperationResult;
  rebaseSnapshot?: (snapshotJson: string) => void;
  /** false のときタブ競合監視を止める（共同編集中・L-061） */
  conflictMonitorEnabled?: boolean;
  /** 後段導出の上書き。指定時はイベント時にこれを読む */
  getConflictMonitorEnabled?: () => boolean;
}

/**
 * 確認を開いたあと世代が進み、まだ未保存なら、このダイアログでは破棄しない。
 * 失敗では openedAtRevision を進めない。キャンセルして開き直したときだけ破棄できる（L-012）。
 */
export function decideExternalReloadConfirm(input: {
  openedAtRevision: number | null;
  revisionNow: number;
  hasPendingEdits: boolean;
}): { reload: boolean; openedAtRevision: number | null } {
  if (
    input.openedAtRevision !== null
    && input.revisionNow !== input.openedAtRevision
    && input.hasPendingEdits
  ) {
    return { reload: false, openedAtRevision: input.openedAtRevision };
  }
  return { reload: true, openedAtRevision: null };
}

export interface UseMapConflictControllerResult {
  conflictState: ConflictState;
  isConfirmOpen: boolean;
  conflictActionNotice: OperationNotice | null;
  handleSaveAsCopy: () => void;
  handleReloadExternal: () => void;
  handleConfirmReload: () => void;
  handleCancelConfirm: () => void;
  onWriteConflict: () => void;
}

export function useMapConflictController({
  storageSession,
  getDocumentSnapshot,
  getContentRevision,
  mapName,
  getHasPendingEdits,
  replaceMapAndReset,
  onSaveCurrentAsNewMap,
  rebaseSnapshot,
  conflictMonitorEnabled = true,
  getConflictMonitorEnabled,
}: UseMapConflictControllerOptions): UseMapConflictControllerResult {
  const [conflictState, setConflictState] = useState<ConflictState>("none");
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [conflictActionNotice, setConflictActionNotice] = useState<OperationNotice | null>(null);
  const confirmOpenedAtRevisionRef = useRef<number | null>(null);

  useStorageConflictMonitor({
    mapId: storageSession.mapId,
    sessionNumber: storageSession.sessionNumber,
    getHasPendingEdits,
    storage: storageSession.storage,
    enabled: conflictMonitorEnabled,
    getEnabled: getConflictMonitorEnabled,
    onExternalChange: (kind) => {
      setConflictState(kind);
    },
  });

  // 外部更新案内中に自タブで編集が発生した場合は即座に競合状態として扱う（純粋派生計算）
  const effectiveConflictState: ConflictState =
    conflictState === "externalUpdate" && getHasPendingEdits()
      ? "conflict"
      : conflictState;

  const handleConfirmReload = useCallback(() => {
    const decision = decideExternalReloadConfirm({
      openedAtRevision: confirmOpenedAtRevisionRef.current,
      revisionNow: getContentRevision(),
      hasPendingEdits: getHasPendingEdits(),
    });
    confirmOpenedAtRevisionRef.current = decision.openedAtRevision;
    if (!decision.reload) {
      setConflictActionNotice(conflictReloadGenerationMovedNotice());
      return;
    }

    const read = storageSession.readBody();
    if (!read.ok) {
      setIsConfirmOpen(false);
      setConflictActionNotice({ kind: "error", message: read.error });
      return;
    }
    if (read.value === null) {
      setIsConfirmOpen(false);
      setConflictState("externallyDeleted");
      return;
    }
    const parsed = parseMapDocumentJson(read.value);
    if (!parsed.ok) {
      setIsConfirmOpen(false);
      setConflictActionNotice({ kind: "error", message: parsed.error });
      return;
    }
    const revisionBefore = getContentRevision();
    replaceMapAndReset(nodeMapStateFromDocument(parsed.value));
    // 世代が同じままなら画面は手元の編集のまま。基準を確定すると未保存が消え、他タブの JSON が楽観ロックの基準になる。
    if (!wasDocumentReplacementApplied(revisionBefore, getContentRevision())) {
      setIsConfirmOpen(false);
      setConflictActionNotice(conflictReloadNotAppliedNotice());
      return;
    }
    rebaseSnapshot?.(read.value);
    setConflictState("none");
    setIsConfirmOpen(false);
    setConflictActionNotice(conflictReloadSuccessNotice());
  }, [storageSession, replaceMapAndReset, rebaseSnapshot, getContentRevision, getHasPendingEdits]);

  const handleReloadExternal = useCallback(() => {
    if (getHasPendingEdits() || effectiveConflictState === "conflict") {
      confirmOpenedAtRevisionRef.current = getContentRevision();
      setIsConfirmOpen(true);
    } else {
      handleConfirmReload();
    }
  }, [getHasPendingEdits, effectiveConflictState, handleConfirmReload, getContentRevision]);

  const handleSaveAsCopy = useCallback(() => {
    if (!onSaveCurrentAsNewMap) return;
    const copyName = createConflictCopyName(mapName);
    const snapshot = getDocumentSnapshot();
    const parsed = parseMapDocumentJson(snapshot);
    if (!parsed.ok) {
      setConflictActionNotice({ kind: "error", message: parsed.error });
      return;
    }
    // 別名は新しいマップ。tour / learn は含めない（§3.2）
    const document = omitLearnFromMapDocument(omitTourFromMapDocument(parsed.value));
    const result = onSaveCurrentAsNewMap(copyName, serializeMapDocument(document));
    if (result.ok) {
      setConflictState("none");
    } else {
      setConflictActionNotice(result.notice);
    }
  }, [mapName, getDocumentSnapshot, onSaveCurrentAsNewMap]);

  const handleCancelConfirm = useCallback(() => {
    confirmOpenedAtRevisionRef.current = null;
    setIsConfirmOpen(false);
  }, []);

  const onWriteConflict = useCallback(() => {
    setConflictState("conflict");
  }, []);

  return {
    conflictState: effectiveConflictState,
    isConfirmOpen,
    conflictActionNotice,
    handleSaveAsCopy,
    handleReloadExternal,
    handleConfirmReload,
    handleCancelConfirm,
    onWriteConflict,
  };
}
