import { useCallback, useEffect, useRef } from "react";
import type { ViewportFrameStore } from "@/components/map/viewportFrameStore";
import {
  createCollabAwarenessPublishThrottle,
  type CollabAwarenessPublishThrottle,
} from "@/services/collab/collabAwarenessPublishThrottle";

export type UseCollabAwarenessThrottleArgs = {
  /** true の間だけ送信を間引く部品を持つ */
  active: boolean;
  /**
   * 送信関数を返す。active になった（または関数の同一性が変わった）時点で 1 回だけ呼ぶ。
   * 送信できる文書がなければ null を返す（部品は作らない）。
   */
  resolvePublish: () => (() => void) | null;
  /** 変わると選択の変化として送信を要求する */
  awarenessRevision: string | number;
  viewportFrameStore: Pick<ViewportFrameStore, "subscribe">;
};

/**
 * ローカルの awareness の送信（間引き）の寿命を持つ。
 * - active の間だけ部品を作る。作った直後の request() が初回の送信になる。
 * - 離脱・アンマウントでは dispose のみ（flush しない）。
 * - ビューポートのフレーム変化と awarenessRevision の変化で request() する。
 * 返す flush は、タブを閉じる直前など、間引き待ちを即送りたいときに使う。
 */
export function useCollabAwarenessThrottle(args: UseCollabAwarenessThrottleArgs): {
  flush: () => void;
} {
  const { active, resolvePublish, awarenessRevision, viewportFrameStore } = args;
  const throttleRef = useRef<CollabAwarenessPublishThrottle | null>(null);
  // 最後に反映した revision。部品の作成時にも同期して更新するので、effect の宣言順に依存せず、
  // active 化と revision 変更が同じコミットでも初回の request() を二重にしない
  const lastRevisionRef = useRef(awarenessRevision);

  useEffect(() => {
    if (!active) return;
    const publish = resolvePublish();
    // null のときは部品を作らず、依存が安定しているので再試行もしない。
    // 呼び出し側（useMapEditorCollab）が runtimeRef.current を status=active より先に代入するため、
    // active のとき null になることは通常ない。この順序を崩すと送信が止まる。
    if (!publish) return;
    const throttle = createCollabAwarenessPublishThrottle({ publish });
    throttleRef.current = throttle;
    lastRevisionRef.current = awarenessRevision;
    throttle.request();
    return () => {
      throttle.dispose();
      throttleRef.current = null;
    };
    // awarenessRevision は作成時の同期にだけ使う。変化で部品を作り直さない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, resolvePublish]);

  useEffect(() => {
    if (!active) return;
    return viewportFrameStore.subscribe(() => {
      throttleRef.current?.request();
    });
  }, [active, viewportFrameStore]);

  useEffect(() => {
    if (lastRevisionRef.current === awarenessRevision) return;
    lastRevisionRef.current = awarenessRevision;
    throttleRef.current?.request();
  }, [awarenessRevision]);

  const flush = useCallback(() => {
    throttleRef.current?.flush();
  }, []);

  return { flush };
}
