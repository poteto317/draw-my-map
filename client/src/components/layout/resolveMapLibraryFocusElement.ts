import {
  ANY_MAP_OPEN_BUTTON_SELECTOR,
  ANY_TRASH_RESTORE_BUTTON_SELECTOR,
  mapLibraryActionSelector,
  mapLibraryFolderTargetSelector,
  mapLibraryListButtonSelector,
  mapLibraryTrashRowSelector,
  type MapLibraryActionId,
} from "@/components/layout/mapLibraryFocusTargets";
import type {
  MapLibraryDialogFocusTarget,
  OpenMapLibraryDialogScreen,
} from "@/types/mapLibraryDialog";

const LIBRARY_ACTION_BY_TARGET = {
  backupButton: "backup",
  restoreButton: "restore",
  trashButton: "trash",
  emptyTrashButton: "emptyTrash",
  backToListButton: "backToList",
} as const satisfies Partial<Record<MapLibraryDialogFocusTarget["kind"], MapLibraryActionId>>;

function queryLibraryAction(dialog: HTMLElement, action: MapLibraryActionId): HTMLElement | null {
  return dialog.querySelector<HTMLElement>(mapLibraryActionSelector(action));
}

function isEnabledFocusTarget(element: HTMLElement | null): element is HTMLElement {
  if (element === null) return false;
  if ("disabled" in element && Boolean((element as HTMLButtonElement).disabled)) {
    return false;
  }
  return true;
}

function queryEnabled(dialog: HTMLElement, selector: string): HTMLElement | null {
  const found = dialog.querySelector<HTMLElement>(selector);
  return isEnabledFocusTarget(found) ? found : null;
}

export function resolveMapLibraryFocusElement(
  dialog: HTMLElement,
  focusTarget: MapLibraryDialogFocusTarget,
  screenKind: OpenMapLibraryDialogScreen["kind"],
  currentMapId: string,
  refs: { cancelButton: HTMLButtonElement | null; nameInput: HTMLInputElement | null },
): HTMLElement | null {
  if (focusTarget.kind === "screenDefault") {
    switch (screenKind) {
      case "list":
        return (
          queryEnabled(
            dialog,
            mapLibraryListButtonSelector({ kind: "row", mapId: currentMapId, action: "open" }),
          )
          ?? queryEnabled(dialog, ANY_MAP_OPEN_BUTTON_SELECTOR)
          ?? queryEnabled(dialog, mapLibraryListButtonSelector({ kind: "listCreateButton" }))
        );
      case "trash":
        return (
          dialog.querySelector<HTMLElement>(ANY_TRASH_RESTORE_BUTTON_SELECTOR)
          ?? queryLibraryAction(dialog, "backToList")
        );
      case "folders":
        return (
          queryEnabled(
            dialog,
            mapLibraryFolderTargetSelector({ kind: "folderCreateInput" }),
          )
          ?? queryLibraryAction(dialog, "backToList")
        );
      case "delete":
      case "backupConfirm":
      case "restoreConfirm":
      case "restoreReading":
      case "trashPermanentDelete":
      case "trashEmptyConfirm":
      case "folderDeleteConfirm":
        // 取り消せない操作または中断操作なので、既定を安全側にする
        return refs.cancelButton;
      case "create":
      case "rename":
      case "folderRename":
        return refs.nameInput;
    }
  }
  if (focusTarget.kind === "trashRow") {
    return (
      dialog.querySelector<HTMLElement>(mapLibraryTrashRowSelector(focusTarget)) ?? queryLibraryAction(dialog, "backToList")
    );
  }
  if (focusTarget.kind === "folderCreateInput" || focusTarget.kind === "folderRow") {
    return (
      queryEnabled(dialog, mapLibraryFolderTargetSelector(focusTarget))
      ?? queryEnabled(dialog, mapLibraryFolderTargetSelector({ kind: "folderCreateInput" }))
      ?? queryLibraryAction(dialog, "backToList")
    );
  }
  if (
    focusTarget.kind === "listCreateButton"
    || focusTarget.kind === "folderButton"
    || focusTarget.kind === "row"
  ) {
    return queryEnabled(dialog, mapLibraryListButtonSelector(focusTarget));
  }
  const action = LIBRARY_ACTION_BY_TARGET[focusTarget.kind];
  return queryLibraryAction(dialog, action) ?? queryLibraryAction(dialog, "backToList");
}
