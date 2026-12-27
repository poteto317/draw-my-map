import {
  removeTrashEntry,
  sortMapTrashEntriesForDisplay,
  type MapTrashEntry,
  type MapTrashIndexV1,
  type MapTrashState,
} from "@/domain/mapLibrary/mapTrash";
import {
  trashCorruptClearedNotice,
  trashCorruptClearFailedNotice,
  trashCorruptNotice,
  trashEmptiedNotice,
  trashEmptyFailedNotice,
  trashEmptyPartialWarningNotice,
  trashEntryNotFoundNotice,
  trashEntryPermanentlyDeletedBodyWarningNotice,
  trashEntryPermanentlyDeletedNotice,
  trashPermanentDeleteFailedNotice,
} from "@/domain/mapLibrary/mapTrashMessages";
import type { OperationNotice } from "@/types/operationNotice";
import type { MapLibraryStorage } from "./mapLibraryStorage";
import {
  collectTrashBodyKeys,
  forceClearCorruptTrash,
  MAP_TRASH_BODY_KEY_PREFIX,
  purgeExpiredTrash,
  purgeExpiredTrashWithIndex,
  readMapTrashIndex,
  readMapTrashState,
  removeMapTrashIndex,
  removeTrashBody,
  writeMapTrashIndex,
} from "./mapTrashStorage";

import { cleanupTrashedMapViewBookmarks } from "./mapViewBookmarkStorage";
import { hasActiveJournal } from "./pendingJournal";

export type TrashTransactionFailure = {
  ok: false;
  notice: OperationNotice;
  canPermanentDelete?: boolean;
  nextTrash?: MapTrashState;
};

type PermanentlyDeleteTrashEntryInput = {
  storage: MapLibraryStorage;
  trashId: string;
  now: Date;
};

type PermanentlyDeleteTrashEntryResult =
  | {
      ok: true;
      nextTrash: MapTrashState;
      notice: OperationNotice;
    }
  | TrashTransactionFailure;

type EmptyTrashStorageResult =
  | {
      ok: true;
      nextTrash: MapTrashState;
      notice: OperationNotice;
    }
  | TrashTransactionFailure;

type ResolvedTrashActionTarget =
  | {
      ok: true;
      entry: MapTrashEntry;
      trashIndex: MapTrashIndexV1;
      purgedState: MapTrashState;
    }
  | {
      ok: false;
      notice: OperationNotice;
      nextTrash: MapTrashState;
    };

export function persistRemainingTrashIndex(
  storage: MapLibraryStorage,
  nextIndex: MapTrashIndexV1,
): boolean {
  return nextIndex.items.length === 0
    ? removeMapTrashIndex(storage)
    : writeMapTrashIndex(storage, nextIndex).ok;
}

export function resolveTrashEntryForAction(
  storage: MapLibraryStorage,
  trashId: string,
  now: Date,
): ResolvedTrashActionTarget {
  const purged = purgeExpiredTrashWithIndex(storage, now);
  if (purged.status === "corrupt") {
    return {
      ok: false,
      notice: trashCorruptNotice(),
      nextTrash: purged.state,
    };
  }
  const entry = purged.state.entries.find((item) => item.id === trashId) ?? null;
  if (entry === null) {
    return {
      ok: false,
      notice: trashEntryNotFoundNotice(),
      nextTrash: purged.state,
    };
  }
  return {
    ok: true,
    entry,
    trashIndex: purged.index,
    purgedState: purged.state,
  };
}

/** ゴミ箱内の指定エントリを完全削除するトランザクション。 */
export function permanentlyDeleteTrashEntry(
  input: PermanentlyDeleteTrashEntryInput,
): PermanentlyDeleteTrashEntryResult {
  const { storage, trashId, now } = input;
  if (hasActiveJournal(storage)) {
    return { ok: false, notice: trashPermanentDeleteFailedNotice() };
  }
  const resolved = resolveTrashEntryForAction(storage, trashId, now);
  if (!resolved.ok) {
    return resolved;
  }
  const { entry, trashIndex, purgedState } = resolved;

  const nextIndex = removeTrashEntry(trashIndex, trashId);
  const indexUpdated = persistRemainingTrashIndex(storage, nextIndex);
  if (!indexUpdated) {
    return {
      ok: false,
      notice: trashPermanentDeleteFailedNotice(),
      nextTrash: purgedState,
    };
  }

  const bodyRemoved = entry.hasBody ? removeTrashBody(storage, trashId) : true;
  const bookmarksRemoved = cleanupTrashedMapViewBookmarks(storage, [entry], nextIndex.items);
  return {
    ok: true,
    nextTrash: {
      status: "ok",
      entries: sortMapTrashEntriesForDisplay(nextIndex.items),
    },
    notice: bodyRemoved && bookmarksRemoved
      ? trashEntryPermanentlyDeletedNotice(entry.name)
      : trashEntryPermanentlyDeletedBodyWarningNotice(entry.name),
  };
}

function emptyCorruptTrashStorage(
  storage: MapLibraryStorage,
  currentTrashStatus: MapTrashState["status"],
): EmptyTrashStorageResult {
  if (currentTrashStatus !== "corrupt") {
    return {
      ok: false,
      notice: trashCorruptNotice(),
      nextTrash: { status: "corrupt" },
    };
  }
  const cleared = forceClearCorruptTrash(storage);
  return cleared.ok
    ? {
        ok: true,
        notice: trashCorruptClearedNotice(),
        nextTrash: { status: "ok", entries: [] },
      }
    : {
        ok: false,
        notice: trashCorruptClearFailedNotice(),
        nextTrash: readMapTrashState(storage),
      };
}

function emptyNormalTrashStorage(
  storage: MapLibraryStorage,
  items: readonly MapTrashEntry[],
  hasIndexKey: boolean,
): EmptyTrashStorageResult {
  const entryIds = new Set(items.map((item) => item.id));
  const remaining: MapTrashEntry[] = [];
  let removedAnyBody = false;
  let anyBodyFailed = false;

  for (const item of items) {
    if (!item.hasBody) {
      continue;
    }
    if (removeTrashBody(storage, item.id)) {
      removedAnyBody = true;
    } else {
      anyBodyFailed = true;
      remaining.push(item);
    }
  }

  const collectedKeys = collectTrashBodyKeys(storage);
  if (collectedKeys === null) {
    anyBodyFailed = true;
  } else {
    const orphanKeys = collectedKeys.filter(
      (key) => !entryIds.has(key.slice(MAP_TRASH_BODY_KEY_PREFIX.length)),
    );
    for (const key of orphanKeys) {
      const orphanId = key.slice(MAP_TRASH_BODY_KEY_PREFIX.length);
      if (removeTrashBody(storage, orphanId)) {
        removedAnyBody = true;
      } else {
        anyBodyFailed = true;
      }
    }
  }

  const remainingIds = new Set(remaining.map((item) => item.id));
  const deleted = items.filter((item) => !remainingIds.has(item.id));
  if (remaining.length === 0) {
    const indexRemoved = hasIndexKey ? removeMapTrashIndex(storage) : true;
    if (indexRemoved && !cleanupTrashedMapViewBookmarks(storage, deleted, [])) anyBodyFailed = true;
    if (!indexRemoved || collectedKeys === null) {
      return {
        ok: false,
        notice: removedAnyBody ? trashEmptyPartialWarningNotice() : trashEmptyFailedNotice(),
        nextTrash: indexRemoved ? { status: "ok", entries: [] } : readMapTrashState(storage),
      };
    }
    return {
      ok: true,
      notice: anyBodyFailed ? trashEmptyPartialWarningNotice() : trashEmptiedNotice(),
      nextTrash: { status: "ok", entries: [] },
    };
  }

  const indexWritten = writeMapTrashIndex(storage, { version: 1, items: remaining }).ok;
  if (indexWritten) cleanupTrashedMapViewBookmarks(storage, deleted, remaining);
  const deletedPartially =
    removedAnyBody || (indexWritten && remaining.length < items.length);
  return {
    ok: false,
    notice: deletedPartially ? trashEmptyPartialWarningNotice() : trashEmptyFailedNotice(),
    nextTrash: indexWritten
      ? { status: "ok", entries: sortMapTrashEntriesForDisplay(remaining) }
      : readMapTrashState(storage),
  };
}

/** ゴミ箱を空にするトランザクション（破損時の強制初期化を含む）。 */
export function emptyTrashStorage(
  storage: MapLibraryStorage,
  currentTrashStatus: MapTrashState["status"],
): EmptyTrashStorageResult {
  if (hasActiveJournal(storage)) {
    return { ok: false, notice: trashEmptyFailedNotice() };
  }

  const trashRead = readMapTrashIndex(storage);
  if (trashRead.kind === "corrupt" || trashRead.kind === "unavailable") {
    return emptyCorruptTrashStorage(storage, currentTrashStatus);
  }

  const items = trashRead.kind === "ok" ? trashRead.index.items : [];
  return emptyNormalTrashStorage(storage, items, trashRead.kind === "ok");
}

/** 進行中ジャーナルがなければ期限切れを清掃してゴミ箱の最新状態を返す。 */
export function refreshTrashState(
  storage: MapLibraryStorage,
  now: Date,
): MapTrashState {
  if (hasActiveJournal(storage)) {
    return readMapTrashState(storage);
  }
  return purgeExpiredTrash(storage, now);
}
