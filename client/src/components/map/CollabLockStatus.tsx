import { useLayoutEffect, useRef, useState } from "react";
import { preventRepeatedActivationClick } from "@/components/layout/repeatedEnterClick";
import { COLLAB_MESSAGES } from "@/domain/collab/collabMessages";
import type { CollabSessionUi } from "@/domain/collab/collabSessionUi";
import type { ShareResult } from "@/domain/share/shareResult";

type CollabLockStatusProps = {
  status: CollabSessionUi["status"];
  onLeave: () => Promise<ShareResult<void>>;
  /** 退出に成功した後の戻り先へフォーカスを当てる */
  focusEditor: () => void;
};

/**
 * 根が inert になる共同編集の状態の表示と、そこから抜ける退出ボタン。
 * error は編集ロックしないが、退出するまで画面は inert。
 */
export function CollabLockStatus({ status, onLeave, focusEditor }: CollabLockStatusProps) {
  const notice = status === "connecting"
    ? COLLAB_MESSAGES.lockedWhileConnecting
    : status === "reconnecting"
      ? COLLAB_MESSAGES.lockedWhileReconnecting
      : status === "error"
        ? COLLAB_MESSAGES.lockedAfterError
        : null;
  // 退出ボタンは成功すると消えるので、根の inert が外れた描画の後に編集画面へ戻す（L-155）
  const [focusRequest, setFocusRequest] = useState(0);
  const handledFocusRef = useRef(0);
  const leave = async () => {
    const result = await onLeave();
    if (result.ok) setFocusRequest((request) => request + 1);
  };
  useLayoutEffect(() => {
    if (focusRequest === handledFocusRef.current || notice !== null) return;
    handledFocusRef.current = focusRequest;
    // 利用者が別の場所へ移っていたら奪わない
    if (document.activeElement !== document.body) return;
    focusEditor();
  }, [focusRequest, notice, focusEditor]);

  // live region は読み上げのために常に置き、文言だけを差し替える
  return (
    <div
      data-testid="collab-lock-status"
      className={notice
        ? "fixed left-1/2 top-2 z-50 flex -translate-x-1/2 items-center gap-2 rounded border border-neutral-300 bg-white px-3 py-1 text-sm text-neutral-900 shadow"
        : "sr-only"}
    >
      <span role="status">{notice}</span>
      {notice && status !== "connecting" ? (
        <button
          type="button"
          className="rounded-md bg-zinc-100 px-2 py-0.5 text-sm text-zinc-700"
          onClick={() => {
            void leave();
          }}
          onKeyDown={preventRepeatedActivationClick}
        >
          {COLLAB_MESSAGES.leaveWhileLocked}
        </button>
      ) : null}
    </div>
  );
}
