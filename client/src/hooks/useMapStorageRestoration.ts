"use client";

import { useEffect, useRef, useState } from "react";
import { areMapStatesEqual } from "@/domain/history/mapHistory";
import { parseMapDocumentJsonWithVersion } from "@/domain/persistence/mapDocumentCodec";
import { nodeMapStateFromDocument } from "@/domain/persistence/mapDocumentState";
import type { MapRestoreOrigin } from "@/domain/persistence/mapSaveStatus";
import type { MapDocumentResult } from "@/types/mapDocument";
import type { NodeMapState } from "@/types/nodeMapState";
import type { OperationNotice } from "@/types/operationNotice";

type UseMapStorageRestorationOptions = {
  getContentRevision: () => number;
  /** 置換の直後に読む。ディスクと違うとき（高さの増高など）は確認済みに揃えない */
  getPresent?: () => NodeMapState;
  replaceMap: (state: NodeMapState) => void;
  publishNotice: (notice: OperationNotice) => void;
  readBody: () => MapDocumentResult<string | null>;
};

type MapStorageRestoration = {
  hydrated: boolean;
  initialPersistedContentRevision: number | null;
  restoreOrigin: MapRestoreOrigin | null;
  /** V2/V3 の復元だけ true。V1 は書き戻しまで confirmed に揃えない */
  alignConfirmedBaseline: boolean;
};

const RESTORE_WARNING = "保存データを復元できませんでした。空のマップで開始します。";

/**
 * V1 は書き戻すまで confirmed に揃えない。
 * V2/V3 は present がディスクと違うとき（高さの増高など）だけ揃えない。present 未指定は一致扱い。
 */
export function shouldAlignConfirmedBaseline(
  sourceVersion: number,
  decoded: NodeMapState,
  present: NodeMapState | undefined,
): boolean {
  if (sourceVersion === 1) return false;
  if (present === undefined) return true;
  return areMapStatesEqual(decoded, present);
}

export function useMapStorageRestoration({
  getContentRevision,
  getPresent,
  replaceMap,
  publishNotice,
  readBody,
}: UseMapStorageRestorationOptions): MapStorageRestoration {
  const [restoration, setRestoration] = useState<MapStorageRestoration>({
    hydrated: false,
    initialPersistedContentRevision: null,
    restoreOrigin: null,
    alignConfirmedBaseline: false,
  });
  const restoredRef = useRef(false);

  // Mount-time restoration intentionally synchronizes React state with the
  // browser's persisted map before auto-save is enabled.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;

    const stored = readBody();
    if (!stored.ok || stored.value === null) {
      if (!stored.ok) {
        publishNotice({ kind: "warning", message: RESTORE_WARNING });
      }
      setRestoration({
        hydrated: true,
        initialPersistedContentRevision: getContentRevision(),
        restoreOrigin: stored.ok ? "empty" : "failed",
        alignConfirmedBaseline: false,
      });
      return;
    }

    const parsed = parseMapDocumentJsonWithVersion(stored.value);
    if (!parsed.ok) {
      publishNotice({ kind: "warning", message: RESTORE_WARNING });
      setRestoration({
        hydrated: true,
        initialPersistedContentRevision: getContentRevision(),
        restoreOrigin: "failed",
        alignConfirmedBaseline: false,
      });
      return;
    }

    const { document, sourceVersion } = parsed.value;
    const decoded = nodeMapStateFromDocument(document);
    replaceMap(decoded);
    setRestoration({
      hydrated: true,
      // replace 後の世代。V1 も番号は進むが、confirmed には揃えない
      initialPersistedContentRevision: getContentRevision(),
      restoreOrigin: "restored",
      alignConfirmedBaseline: shouldAlignConfirmedBaseline(
        sourceVersion,
        decoded,
        getPresent === undefined ? undefined : getPresent(),
      ),
    });
  }, [getContentRevision, getPresent, publishNotice, readBody, replaceMap]);
  /* eslint-enable react-hooks/set-state-in-effect */

  return restoration;
}
