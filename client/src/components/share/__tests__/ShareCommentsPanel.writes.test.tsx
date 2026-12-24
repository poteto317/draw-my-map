import { act, render, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { ShareCommentsPanel, type ShareCommentsPanelComments } from "@/components/share/ShareCommentsPanel";
import { WRITE_CASES, type WriteCase } from "@/components/share/testing/shareCommentWriteCases";
import { classifyShareCommentThreads } from "@/domain/share/classifyShareCommentThreads";
import type {
  ShareCommentDeleteValue,
  ShareCommentsScope,
  ShareCommentThreadView,
} from "@/domain/share/shareComment";
import type { ShareResult } from "@/domain/share/shareResult";
import type { ShareNotificationsApiClient } from "@/services/share/shareNotificationsApiClient";

const NODE_LABELS: ReadonlyMap<number, string> = new Map([[1, "根ノード"]]);
/** 描画ごとに作ると取得の effect が繰り返すので固定する */
const SCOPE: ShareCommentsScope = { kind: "token", token: "tok-1" };
const FAILURE = { ok: false, reason: "storage-error" } as const;

function stubComments(thread: ShareCommentThreadView, ok: boolean) {
  const threadResult: ShareResult<ShareCommentThreadView> = ok ? { ok: true, value: thread } : FAILURE;
  const deleteResult: ShareResult<ShareCommentDeleteValue> = ok
    ? { ok: true, value: { commentId: "c1", threadDeleted: true } }
    : FAILURE;
  return {
    listState: "ready",
    value: { threads: [thread], viewer: { signedIn: true, canPost: true, isOwner: false } },
    reload: jest.fn(async () => {}),
    createThread: jest.fn(async () => threadResult),
    reply: jest.fn(async () => threadResult),
    resolve: jest.fn(async () => threadResult),
    reopen: jest.fn(async () => threadResult),
    deleteComment: jest.fn(async () => deleteResult),
    notice: null,
    noticeSequence: 0,
    busy: false,
  } satisfies ShareCommentsPanelComments;
}

function createNotificationsApi() {
  return {
    list: jest.fn(async () => ({ ok: true as const, value: { notifications: [], unreadCount: 0 } })),
    listParticipants: jest.fn(async () => ({ ok: true as const, value: { participants: [] } })),
    getNotificationPrefs: jest.fn(async () => FAILURE),
    markRead: jest.fn(async () => FAILURE),
    patchNotificationPrefs: jest.fn(async () => FAILURE),
  } satisfies ShareNotificationsApiClient;
}

/** 操作の前後で、通知の一覧とメンション候補を取り直した回数を数える */
async function countRefetches(testCase: WriteCase, ok: boolean) {
  const user = userEvent.setup();
  const comments = stubComments(testCase.thread, ok);
  const api = createNotificationsApi();
  render(
    <ShareCommentsPanel
      comments={comments}
      sessionStatus="ready"
      signedIn
      classified={classifyShareCommentThreads([testCase.thread], new Set(NODE_LABELS.keys()))}
      nodeLabelById={NODE_LABELS}
      selectedNodeId={1}
      onSelectNode={jest.fn()}
      onLogin={jest.fn()}
      notificationsScope={SCOPE}
      notificationsApi={api}
    />,
  );
  await waitFor(() => expect(api.list).toHaveBeenCalled());
  await waitFor(() => expect(api.listParticipants).toHaveBeenCalled());
  await act(async () => {});
  const before = { list: api.list.mock.calls.length, participants: api.listParticipants.mock.calls.length };

  await testCase.operate(user);
  await act(async () => {});

  for (const { name } of WRITE_CASES) {
    expect(comments[name].mock.calls).toEqual(name === testCase.name ? [testCase.args] : []);
  }
  return {
    notifications: api.list.mock.calls.length - before.list,
    mentions: api.listParticipants.mock.calls.length - before.participants,
  };
}

describe("ShareCommentsPanel の書込み後の取り直し", () => {
  it.each(WRITE_CASES)("$name に成功すると、通知の一覧とメンション候補を 1 回ずつ取り直す", async (testCase) => {
    expect(await countRefetches(testCase, true)).toEqual({ notifications: 1, mentions: 1 });
  });

  it.each(WRITE_CASES)("$name に失敗したら、どちらも取り直さない", async (testCase) => {
    expect(await countRefetches(testCase, false)).toEqual({ notifications: 0, mentions: 0 });
  });
});
