"use client";

import { useSyncExternalStore } from "react";
import {
  EMPTY_PRESENCE_MAPS,
  isSamePresenceMaps,
  type PresenceMaps,
} from "@/domain/collab/collabRemotePresence";
import { createExternalStore } from "@/hooks/createExternalStore";

export type CollabPresenceStore = {
  getSnapshot: () => PresenceMaps;
  subscribe: (listener: () => void) => () => void;
  publish: (maps: PresenceMaps) => void;
  clear: () => void;
};

// 他者の選択と表示位置を React の state 外で保持し、購読者だけを再レンダーさせる。
export function createCollabPresenceStore(): CollabPresenceStore {
  return createExternalStore(EMPTY_PRESENCE_MAPS, isSamePresenceMaps);
}

export function useCollabPresence(store: CollabPresenceStore): PresenceMaps {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, () => EMPTY_PRESENCE_MAPS);
}
