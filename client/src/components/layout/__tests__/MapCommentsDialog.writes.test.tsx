import { act, render, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { MapCommentsDialog } from "@/components/layout/MapCommentsDialog";
import { WRITE_CASES, type WriteCase } from "@/components/share/testing/shareCommentWriteCases";
import { classifyShareCommentThreads } from "@/domain/share/classifyShareCommentThreads";
import type {
  ShareCommentDeleteValue,
  ShareCommentsScope,
  ShareCommentThreadView,
} from "@/domain/share/shareComment";
import type { ShareResult } from "@/domain/share/shareResult";
import type { ShareSession } from "@/domain/share/shareSession";
import type { MapEditorComments } from "@/hooks/useMapEditorComments";

const NODE_LABELS: ReadonlyMap<number, string> = new Map([[1, "根ノード"]]);
/** 描画ごとに作ると取得の effect が繰り返すので固定する */
const SCOPE: ShareCommentsScope = { kind: "owner", sharedMapId: "shared-1" };
const OWNER: ShareSession = { userId: "user-1", email: "owner@example.com", displayName: null };
const FAILURE = { ok: false, reason: "storage-error" } as const;

function stubComments(thread: ShareCommentThreadView, ok: boolean) {
  const threadResult: ShareResult<ShareCommentThreadView> = ok ? { ok: true, value: thread } : FAILURE;
  const deleteResult: ShareResult<ShareCommentDeleteValue> = ok
    ? { ok: true, value: { commentId: "c1", threadDeleted: true } }
    : FAILURE;
  return {
    listState: "ready",
    value: { threads: [thread], viewer: { signedIn: true, canPost: true, isOwner: true } },
    classified: classifyShareCommentThreads([thread], new Set(NODE_LABELS.keys())),
    openCountByNode: new Map(),
    summaryForNode: () => ({ open: 0, resolved: 0 }),
    reload: jest.fn(async () => {}),
    createThread: jest.fn(async () => threadResult),
    reply: jest.fn(async () => threadResult),
    resolve: jest.fn(async () => threadResult),
    reopen: jest.fn(async () => threadResult),
    deleteComment: jest.fn(async () => deleteResult),
    notice: null,
    noticeSequence: 0,
    busy: false,
    clearNotice: jest.fn(),
  } satisfies MapEditorComments;
}

/** ダイアログは通知の API を受け取らないので、メンション候補の取得は fetch で数える */
const fetchMock = jest.fn<Promise<unknown>, [string]>(async () => ({
  ok: true,
  status: 200,
  json: async () => ({ ok: true, value: { participants: [] } }),
}));

function countParticipantRequests(): number {
  return fetchMock.mock.calls.filter(([url]) => url.endsWith("/comment-participants")).length;
}

/** 操作の前後で、通知の一覧とメンション候補を取り直した回数を数える */
async function countRefetches(testCase: WriteCase, ok: boolean) {
  const user = userEvent.setup();
  const comments = stubComments(testCase.thread, ok);
  const onNotificationsReload = jest.fn();
  render(
    <MapCommentsDialog
      comments={comments}
      nodeLabelById={NODE_LABELS}
      selectedNodeId={1}
      initialFilter="selected"
      shareSession={OWNER}
      shareSessionStatus="ready"
      onLogin={jest.fn()}
      onClose={jest.fn()}
      dialogMouseClickedAtRef={{ current: null }}
      notificationsScope={SCOPE}
      onNotificationsReload={onNotificationsReload}
    />,
  );
  await waitFor(() => expect(countParticipantRequests()).toBeGreaterThan(0));
  await act(async () => {});
  const before = { list: onNotificationsReload.mock.calls.length, participants: countParticipantRequests() };

  await testCase.operate(user);
  await act(async () => {});

  for (const { name } of WRITE_CASES) {
    expect(comments[name].mock.calls).toEqual(name === testCase.name ? [testCase.args] : []);
  }
  return {
    notifications: onNotificationsReload.mock.calls.length - before.list,
    mentions: countParticipantRequests() - before.participants,
  };
}

describe("MapCommentsDialog の書込み後の取り直し", () => {
  beforeEach(() => {
    fetchMock.mockClear();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    delete (globalThis as { fetch?: typeof fetch }).fetch;
  });

  it.each(WRITE_CASES)("$name に成功すると、通知の一覧とメンション候補を 1 回ずつ取り直す", async (testCase) => {
    expect(await countRefetches(testCase, true)).toEqual({ notifications: 1, mentions: 1 });
  });

  it.each(WRITE_CASES)("$name に失敗したら、どちらも取り直さない", async (testCase) => {
    expect(await countRefetches(testCase, false)).toEqual({ notifications: 0, mentions: 0 });
  });
});
