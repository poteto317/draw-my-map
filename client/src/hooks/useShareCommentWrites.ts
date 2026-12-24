"use client";

import { useCallback, useMemo } from "react";
import type { ShareCommentWrites } from "@/domain/share/shareComment";
import { wrapShareWriteOnSuccess } from "@/domain/share/wrapShareWriteOnSuccess";

export type UseShareCommentWritesInput = {
  comments: ShareCommentWrites;
  /** どの操作でも、成功したときだけ呼ぶ。useCallback で同じ参照を保つ */
  onWritten: () => void;
  /** 新規投稿に成功したときだけ、onWritten の後に呼ぶ。useCallback で同じ参照を保つ */
  clearThreadDraft: (nodeId: number) => void;
};

/**
 * コメントの 5 つの操作に、成功後の更新と新規投稿の下書きの消去をつなぐ（閲覧パネル・所有者ダイアログ共用）。
 * 引数と結果は元の操作のまま。例外は捕まえずに呼び出し元へ伝える
 */
export function useShareCommentWrites({
  comments,
  onWritten,
  clearThreadDraft,
}: UseShareCommentWritesInput): ShareCommentWrites {
  // comments は毎回新しいオブジェクトなので、操作ごとに取り出して依存にする
  const { createThread, reply, resolve, reopen, deleteComment } = comments;

  const createThreadAndNotify = useMemo(
    () => wrapShareWriteOnSuccess(createThread, onWritten),
    [createThread, onWritten],
  );
  const createThreadAndClearDraft = useCallback<ShareCommentWrites["createThread"]>(
    async (nodeId, body) => {
      const result = await createThreadAndNotify(nodeId, body);
      if (result.ok) clearThreadDraft(nodeId);
      return result;
    },
    [createThreadAndNotify, clearThreadDraft],
  );

  return {
    createThread: createThreadAndClearDraft,
    reply: useMemo(() => wrapShareWriteOnSuccess(reply, onWritten), [reply, onWritten]),
    resolve: useMemo(() => wrapShareWriteOnSuccess(resolve, onWritten), [resolve, onWritten]),
    reopen: useMemo(() => wrapShareWriteOnSuccess(reopen, onWritten), [reopen, onWritten]),
    deleteComment: useMemo(() => wrapShareWriteOnSuccess(deleteComment, onWritten), [deleteComment, onWritten]),
  };
}
