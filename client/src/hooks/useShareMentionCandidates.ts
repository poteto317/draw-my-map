"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ShareCommentsScope } from "@/domain/share/shareComment";
import {
  createShareNotificationsApiClient,
  type ShareNotificationsApiClient,
} from "@/services/share/shareNotificationsApiClient";

export type UseShareMentionCandidatesOptions = {
  scope: ShareCommentsScope | null;
  /** 投稿可能なときだけ取る */
  enabled: boolean;
  api?: ShareNotificationsApiClient;
};

export type ShareMentionCandidates = {
  displayNames: readonly string[];
  /** コメント再読込・書込み成功後に参加者を取り直す */
  reload: () => void;
};

/**
 * メンション候補の表示名一覧（displayName のみ。userId / sub は持たない・L-1032）。
 */
export function useShareMentionCandidates({
  scope,
  enabled,
  api,
}: UseShareMentionCandidatesOptions): ShareMentionCandidates {
  const [names, setNames] = useState<readonly string[]>([]);
  const [reloadNonce, setReloadNonce] = useState(0);
  const defaultClientRef = useRef<ShareNotificationsApiClient | null>(null);

  const reload = useCallback(() => {
    setReloadNonce((value) => value + 1);
  }, []);

  useEffect(() => {
    if (!enabled || scope === null) {
      return;
    }
    let cancelled = false;
    const client = api ?? (defaultClientRef.current ??= createShareNotificationsApiClient());
    void client.listParticipants(scope).then((result) => {
      if (cancelled) return;
      // parseShareResult は value 欠落の { ok: true } を通しうる。失敗時は直前の names を残す（L-001）
      if (
        !result.ok ||
        result.value == null ||
        typeof result.value !== "object" ||
        !Array.isArray(result.value.participants)
      ) {
        return;
      }
      setNames(
        result.value.participants.flatMap((row) =>
          row != null &&
          typeof row === "object" &&
          typeof row.displayName === "string"
            ? [row.displayName]
            : [],
        ),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [scope, enabled, api, reloadNonce]);

  const displayNames = !enabled || scope === null ? [] : names;
  return { displayNames, reload };
}
