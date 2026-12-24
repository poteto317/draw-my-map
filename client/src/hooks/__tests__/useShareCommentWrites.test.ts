import { act, renderHook } from "@testing-library/react";

import type {
  ShareCommentDeleteValue,
  ShareCommentThreadView,
  ShareCommentWrites,
} from "@/domain/share/shareComment";
import type { ShareResult } from "@/domain/share/shareResult";
import { useShareCommentWrites } from "@/hooks/useShareCommentWrites";

const THREAD: ShareCommentThreadView = {
  id: "t1",
  nodeId: 7,
  nodeLabelSnapshot: "根ノード",
  status: "open",
  resolvedByName: null,
  resolvedAt: null,
  createdAt: "2026-11-27T01:00:00.000Z",
  updatedAt: "2026-11-27T01:00:00.000Z",
  canResolve: true,
  comments: [],
};
const THREAD_OK: ShareResult<ShareCommentThreadView> = { ok: true, value: THREAD };
const DELETE_OK: ShareResult<ShareCommentDeleteValue> = {
  ok: true,
  value: { commentId: "c1", threadDeleted: false },
};
const FAILURE = { ok: false, reason: "storage-error" } as const;

function createWrites() {
  return {
    createThread: jest.fn<Promise<ShareResult<ShareCommentThreadView>>, [number, string]>(async () => THREAD_OK),
    reply: jest.fn<Promise<ShareResult<ShareCommentThreadView>>, [string, string]>(async () => THREAD_OK),
    resolve: jest.fn<Promise<ShareResult<ShareCommentThreadView>>, [string]>(async () => THREAD_OK),
    reopen: jest.fn<Promise<ShareResult<ShareCommentThreadView>>, [string]>(async () => THREAD_OK),
    deleteComment: jest.fn<Promise<ShareResult<ShareCommentDeleteValue>>, [string, string]>(async () => DELETE_OK),
  } satisfies ShareCommentWrites;
}

type WriteName = keyof ShareCommentWrites;

const CASES: readonly {
  name: WriteName;
  args: readonly unknown[];
  success: ShareResult<unknown>;
  call: (writes: ShareCommentWrites) => Promise<ShareResult<unknown>>;
}[] = [
  { name: "createThread", args: [7, "本文"], success: THREAD_OK, call: (writes) => writes.createThread(7, "本文") },
  { name: "reply", args: ["t1", "返信"], success: THREAD_OK, call: (writes) => writes.reply("t1", "返信") },
  { name: "resolve", args: ["t1"], success: THREAD_OK, call: (writes) => writes.resolve("t1") },
  { name: "reopen", args: ["t1"], success: THREAD_OK, call: (writes) => writes.reopen("t1") },
  { name: "deleteComment", args: ["t1", "c1"], success: DELETE_OK, call: (writes) => writes.deleteComment("t1", "c1") },
];
const NAMES: readonly WriteName[] = CASES.map(({ name }) => name);

function setup() {
  const comments = createWrites();
  const onWritten = jest.fn<void, []>();
  const clearThreadDraft = jest.fn<void, [number]>();
  const initialProps = { comments: comments as ShareCommentWrites, onWritten, clearThreadDraft };
  const hook = renderHook((props: typeof initialProps) => useShareCommentWrites(props), { initialProps });
  return { ...hook, initialProps, comments, onWritten, clearThreadDraft };
}

describe("useShareCommentWrites", () => {
  it.each(CASES)("$name: 引数と結果をそのまま渡し、成功したら onWritten を 1 回呼ぶ", async ({ name, args, success, call }) => {
    const { result, comments, onWritten, clearThreadDraft } = setup();
    await act(async () => {
      expect(await call(result.current)).toBe(success);
    });
    for (const other of NAMES) {
      expect(comments[other].mock.calls).toEqual(other === name ? [args] : []);
    }
    expect(onWritten).toHaveBeenCalledTimes(1);
    // 下書きを消すのは新規投稿だけ
    expect(clearThreadDraft.mock.calls).toEqual(name === "createThread" ? [[7]] : []);
  });

  it.each(CASES)("$name: 失敗したら結果だけを返し、onWritten も clearThreadDraft も呼ばない", async ({ name, call }) => {
    const { result, comments, onWritten, clearThreadDraft } = setup();
    comments[name].mockResolvedValueOnce(FAILURE);
    await act(async () => {
      expect(await call(result.current)).toBe(FAILURE);
    });
    expect(onWritten).not.toHaveBeenCalled();
    expect(clearThreadDraft).not.toHaveBeenCalled();
  });

  it.each(CASES)("$name: 拒否されたら例外をそのまま伝え、どちらも呼ばない", async ({ name, call }) => {
    const { result, comments, onWritten, clearThreadDraft } = setup();
    const error = new Error("network");
    comments[name].mockRejectedValueOnce(error);
    await act(async () => {
      await expect(call(result.current)).rejects.toBe(error);
    });
    expect(onWritten).not.toHaveBeenCalled();
    expect(clearThreadDraft).not.toHaveBeenCalled();
  });

  it("新規投稿では onWritten の後に clearThreadDraft を呼ぶ", async () => {
    const { result, onWritten, clearThreadDraft } = setup();
    const calls: string[] = [];
    onWritten.mockImplementation(() => void calls.push("onWritten"));
    clearThreadDraft.mockImplementation(() => void calls.push("clearThreadDraft"));
    await act(async () => {
      await result.current.createThread(7, "本文");
    });
    expect(calls).toEqual(["onWritten", "clearThreadDraft"]);
  });

  it("comments のオブジェクトだけが新しくなっても、5 つとも同じ関数を返す", () => {
    const { result, rerender, initialProps, comments } = setup();
    const before = result.current;
    rerender({ ...initialProps, comments: { ...comments } });
    for (const name of NAMES) expect(result.current[name]).toBe(before[name]);
  });

  it.each(CASES)("$name: 元の操作を差し替えると新しい方を呼び、ほかの 4 つは同じ関数のまま", async ({ name, args, call }) => {
    const { result, rerender, initialProps, comments } = setup();
    const before = result.current;
    const replaced = createWrites();
    rerender({ ...initialProps, comments: { ...comments, [name]: replaced[name] } });
    for (const other of NAMES) {
      if (other !== name) expect(result.current[other]).toBe(before[other]);
    }
    await act(async () => {
      await call(result.current);
    });
    expect(replaced[name].mock.calls).toEqual([args]);
    expect(comments[name]).not.toHaveBeenCalled();
  });

  it.each(CASES)("$name: onWritten を差し替えると新しい方を呼ぶ", async ({ call }) => {
    const { result, rerender, initialProps, onWritten } = setup();
    const next = jest.fn<void, []>();
    rerender({ ...initialProps, onWritten: next });
    await act(async () => {
      await call(result.current);
    });
    expect(next).toHaveBeenCalledTimes(1);
    expect(onWritten).not.toHaveBeenCalled();
  });

  it("clearThreadDraft を差し替えると createThread だけを作り直し、新しい方を呼ぶ", async () => {
    const { result, rerender, initialProps, clearThreadDraft } = setup();
    const before = result.current;
    const next = jest.fn<void, [number]>();
    rerender({ ...initialProps, clearThreadDraft: next });
    for (const name of NAMES) {
      if (name !== "createThread") expect(result.current[name]).toBe(before[name]);
    }
    await act(async () => {
      await result.current.createThread(7, "本文");
    });
    expect(next.mock.calls).toEqual([[7]]);
    expect(clearThreadDraft).not.toHaveBeenCalled();
  });
});
