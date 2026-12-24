import { screen } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";

import type { ShareCommentThreadView } from "@/domain/share/shareComment";
import { SHARE_COMMENT_MESSAGES } from "@/domain/share/shareCommentMessages";

const OPEN_THREAD: ShareCommentThreadView = {
  id: "t1",
  nodeId: 1,
  nodeLabelSnapshot: "根ノード",
  status: "open",
  resolvedByName: null,
  resolvedAt: null,
  createdAt: "2026-11-27T01:00:00.000Z",
  updatedAt: "2026-11-27T01:00:00.000Z",
  canResolve: true,
  comments: [
    { id: "c1", authorName: "山田", body: "本文", createdAt: "2026-11-27T01:00:00.000Z", canDelete: true },
  ],
};
const RESOLVED_THREAD: ShareCommentThreadView = {
  ...OPEN_THREAD,
  status: "resolved",
  resolvedByName: "山田",
  resolvedAt: "2026-11-27T02:00:00.000Z",
};

export type WriteCase = {
  name: "createThread" | "reply" | "resolve" | "reopen" | "deleteComment";
  thread: ShareCommentThreadView;
  args: readonly unknown[];
  operate: (user: UserEvent) => Promise<void>;
};

/** コメントの 5 つの書込みの画面操作（閲覧パネル・所有者ダイアログのテストで共用。ノード 1「根ノード」を選択しておく） */
export const WRITE_CASES: readonly WriteCase[] = [
  {
    name: "createThread",
    thread: OPEN_THREAD,
    args: [1, "新規の本文"],
    operate: async (user) => {
      await user.type(screen.getByRole("textbox", { name: `${SHARE_COMMENT_MESSAGES.title}（根ノード）` }), "新規の本文");
      await user.click(screen.getByRole("button", { name: SHARE_COMMENT_MESSAGES.submit }));
    },
  },
  {
    name: "reply",
    thread: OPEN_THREAD,
    args: ["t1", "返信の本文"],
    operate: async (user) => {
      await user.type(screen.getByRole("textbox", { name: `${SHARE_COMMENT_MESSAGES.reply}（根ノード）` }), "返信の本文");
      await user.click(screen.getByRole("button", { name: SHARE_COMMENT_MESSAGES.reply }));
    },
  },
  {
    name: "resolve",
    thread: OPEN_THREAD,
    args: ["t1"],
    operate: async (user) => {
      await user.click(screen.getByRole("button", { name: `${SHARE_COMMENT_MESSAGES.resolve}（根ノード）` }));
    },
  },
  {
    name: "reopen",
    thread: RESOLVED_THREAD,
    args: ["t1"],
    operate: async (user) => {
      await user.click(screen.getByText(`${SHARE_COMMENT_MESSAGES.resolvedSection}（1）`));
      await user.click(screen.getByRole("button", { name: `${SHARE_COMMENT_MESSAGES.reopen}（根ノード）` }));
    },
  },
  {
    name: "deleteComment",
    thread: OPEN_THREAD,
    args: ["t1", "c1"],
    operate: async (user) => {
      await user.click(screen.getByRole("button", { name: /^削除（山田/ }));
      await user.click(screen.getByRole("button", { name: SHARE_COMMENT_MESSAGES.deleteConfirmYes }));
    },
  },
];
