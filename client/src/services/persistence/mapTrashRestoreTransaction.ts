import {
  findMapEntry,
  type MapIndexEntry,
  type MapIndexV1,
} from "@/domain/mapLibrary/mapIndex";
import {
  removeTrashEntry,
  sortMapTrashEntriesForDisplay,
  type MapTrashEntry,
  type MapTrashIndexV1,
  type MapTrashState,
} from "@/domain/mapLibrary/mapTrash";
import {
  trashRestoreBodyCorruptNotice,
  trashRestoreBodyMissingNotice,
  trashRestoreBodyReadFailedNotice,
  trashRestoredCleanupFailedNotice,
  trashRestoredBookmarkMigrationFailedNotice,
  trashRestoredNotice,
  trashRestoreIndexChangedNotice,
  trashRestoreRollbackFailedNotice,
  trashRestoreWriteFailedNotice,
} from "@/domain/mapLibrary/mapTrashMessages";
import { parseMapDocumentJsonWithVersion } from "@/domain/persistence/mapDocumentDecoder";
import type { OperationNotice } from "@/types/operationNotice";
import {
  hasMapBody,
  pickNewMapId,
  readMatchingIndexRaw,
  removeMapBody,
  writeMapBody,
  writeMapIndex,
  type MapLibraryStorage,
} from "./mapLibraryStorage";
import { readMapTrashState, readTrashBody, removeTrashBody } from "./mapTrashStorage";
import {
  persistRemainingTrashIndex,
  resolveTrashEntryForAction,
  type TrashTransactionFailure,
} from "./mapTrashTransaction";
import { hasStoredMapViewBookmarks, migrateMapViewBookmarks } from "./mapViewBookmarkStorage";
import { hasActiveJournal } from "./pendingJournal";

type RestoreMapFromTrashInput = {
  storage: MapLibraryStorage;
  index: MapIndexV1;
  trashId: string;
  now: Date;
  generateId: () => string;
};

type RestoreMapFromTrashResult =
  | {
      ok: true;
      nextIndex: MapIndexV1;
      nextTrash: MapTrashState;
      notice: OperationNotice;
    }
  | TrashTransactionFailure;

type PlannedTrashRestore = {
  entry: MapTrashEntry;
  trashIndex: MapTrashIndexV1;
  purgedState: MapTrashState;
  restoredId: string;
  bodyJson: string | null;
  activeIndexNext: MapIndexV1;
};

function readValidatedTrashRestoreBody(
  storage: MapLibraryStorage,
  entry: MapTrashEntry,
  purgedState: MapTrashState,
): { ok: true; bodyJson: string | null } | TrashTransactionFailure {
  if (!entry.hasBody) {
    return { ok: true, bodyJson: null };
  }
  const body = readTrashBody(storage, entry.id);
  if (!body.ok) {
    return {
      ok: false,
      notice: trashRestoreBodyReadFailedNotice(),
      nextTrash: purgedState,
    };
  }
  if (body.value === null) {
    return {
      ok: false,
      notice: trashRestoreBodyMissingNotice(),
      nextTrash: purgedState,
    };
  }
  if (!parseMapDocumentJsonWithVersion(body.value).ok) {
    return {
      ok: false,
      notice: trashRestoreBodyCorruptNotice(),
      nextTrash: purgedState,
    };
  }
  return { ok: true, bodyJson: body.value };
}

function planTrashRestore(
  input: RestoreMapFromTrashInput,
): { ok: true; plan: PlannedTrashRestore } | TrashTransactionFailure {
  const { storage, index, trashId, now, generateId } = input;
  if (hasActiveJournal(storage)) {
    return { ok: false, notice: trashRestoreWriteFailedNotice() };
  }
  const resolved = resolveTrashEntryForAction(storage, trashId, now);
  if (!resolved.ok) {
    return resolved;
  }
  const { entry, trashIndex, purgedState } = resolved;

  const bodyResult = readValidatedTrashRestoreBody(storage, entry, purgedState);
  if (!bodyResult.ok) {
    return bodyResult;
  }

  if (readMatchingIndexRaw(storage, index) === null) {
    return {
      ok: false,
      notice: trashRestoreIndexChangedNotice(),
      nextTrash: purgedState,
    };
  }

  const canReuseOriginalId =
    findMapEntry(index, entry.originalMapId) === null &&
    !hasMapBody(storage, entry.originalMapId);
  const restoredId = canReuseOriginalId
    ? entry.originalMapId
    : pickNewMapId(storage, index, generateId, (candidate) =>
      hasStoredMapViewBookmarks(storage, { id: candidate, createdAt: entry.createdAt }));
  if (restoredId === null) {
    return {
      ok: false,
      notice: trashRestoreWriteFailedNotice(),
      nextTrash: purgedState,
    };
  }

  const restoredEntry: MapIndexEntry = {
    id: restoredId,
    name: entry.name,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
  };
  const activeIndexNext: MapIndexV1 = {
    ...index,
    maps: [...index.maps, restoredEntry],
  };

  return {
    ok: true,
    plan: {
      entry,
      trashIndex,
      purgedState,
      restoredId,
      bodyJson: bodyResult.bodyJson,
      activeIndexNext,
    },
  };
}

function commitTrashRestore(
  storage: MapLibraryStorage,
  plan: PlannedTrashRestore,
): RestoreMapFromTrashResult {
  const { entry, trashIndex, purgedState, restoredId, bodyJson, activeIndexNext } = plan;

  if (entry.hasBody && bodyJson !== null) {
    if (!writeMapBody(storage, restoredId, bodyJson).ok) {
      return {
        ok: false,
        notice: trashRestoreWriteFailedNotice(),
        nextTrash: purgedState,
      };
    }
  }

  if (!writeMapIndex(storage, activeIndexNext).ok) {
    if (entry.hasBody && !removeMapBody(storage, restoredId).ok) {
      return {
        ok: false,
        notice: trashRestoreRollbackFailedNotice(),
        nextTrash: purgedState,
      };
    }
    return {
      ok: false,
      notice: trashRestoreWriteFailedNotice(),
      nextTrash: purgedState,
    };
  }

  const remainingTrash = removeTrashEntry(trashIndex, entry.id);
  const trashIndexCleaned = persistRemainingTrashIndex(storage, remainingTrash);
  const trashBodyCleaned = entry.hasBody ? removeTrashBody(storage, entry.id) : true;

  const sourceOwnedByActiveMap = activeIndexNext.maps.some((map) =>
    map.id !== restoredId && map.id === entry.originalMapId && map.createdAt === entry.createdAt);
  const bookmarksMigrated = sourceOwnedByActiveMap
    ? !hasStoredMapViewBookmarks(storage, { id: entry.originalMapId, createdAt: entry.createdAt })
    : migrateMapViewBookmarks(storage, entry, restoredId);

  if (trashIndexCleaned && trashBodyCleaned) {
    return {
      ok: true,
      nextIndex: activeIndexNext,
      nextTrash: {
        status: "ok",
        entries: sortMapTrashEntriesForDisplay(remainingTrash.items),
      },
      notice: bookmarksMigrated ? trashRestoredNotice(entry.name) : trashRestoredBookmarkMigrationFailedNotice(entry.name),
    };
  }

  return {
    ok: true,
    nextIndex: activeIndexNext,
    nextTrash: readMapTrashState(storage),
    notice: trashRestoredCleanupFailedNotice(entry.name),
  };
}

/** ゴミ箱からマップを復元するトランザクション。 */
export function restoreMapFromTrash(
  input: RestoreMapFromTrashInput,
): RestoreMapFromTrashResult {
  const planned = planTrashRestore(input);
  if (!planned.ok) {
    return planned;
  }
  return commitTrashRestore(input.storage, planned.plan);
}
