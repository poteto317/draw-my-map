/** @jest-environment node */

import {
  createMapDocument,
  serializeMapDocument,
} from "@/domain/persistence/mapDocumentCodec";
import { buildNotificationSummary } from "@/domain/share/shareNotificationSummary";
import type { ShareCommenter, ShareSession } from "@/domain/share/shareSession";
import {
  createShareCommentService,
  type ShareCommentService,
} from "@/server/share/shareCommentService";
import type {
  ShareCommentRecord,
  ShareCommentStore,
  ShareCommentThreadRecord,
} from "@/server/share/shareCommentStore";
import {
  DEFAULT_SHARE_NOTIFICATION_PREFS,
  type ShareNotificationPrefs,
} from "@/domain/share/shareNotificationPrefs";
import type { EmailSender } from "@/server/share/emailSender";
import {
  createShareNotificationService,
  type ShareNotificationService,
} from "@/server/share/shareNotificationService";
import type { ShareNotificationPrefsStore } from "@/server/share/shareNotificationPrefsStore";
import type { ShareNotificationStore } from "@/server/share/shareNotificationStore";
import { createShareService } from "@/server/share/shareService";
import type { ShareUserEmailStore } from "@/server/share/shareUserEmailStore";
import {
  createMemoryShareCommentStore,
  type MemoryShareCommentStore,
} from "@/server/share/testing/memoryShareCommentStore";
import {
  createMemoryShareNotificationStore,
  type MemoryShareNotificationStore,
} from "@/server/share/testing/memoryShareNotificationStore";
import { createMemoryShareNotificationPrefsStore } from "@/server/share/testing/memoryShareNotificationPrefsStore";
import { createMemoryShareStore } from "@/server/share/testing/memoryShareStore";
import { createMemoryShareUserEmailStore } from "@/server/share/testing/memoryShareUserEmailStore";
import { createTestNode } from "@/testing/createTestNode";

const SECRET = "test-token-secret";
const OWNER_ID = "sub-owner-0001";
const ALICE_ID = "sub-alice-0002";
const BOB_ID = "sub-bob-0003";
const CAROL_ID = "sub-carol-0004";

const OWNER_SESSION: ShareSession = {
  userId: OWNER_ID,
  email: "owner@example.com",
  displayName: null,
};
const ALICE: ShareCommenter = { userId: ALICE_ID, displayName: "Alice" };
const BOB: ShareCommenter = { userId: BOB_ID, displayName: "Bob" };
const CAROL: ShareCommenter = { userId: CAROL_ID, displayName: "Carol" };

function documentJson(): string {
  return serializeMapDocument(
    createMapDocument(
      [
        createTestNode({ id: 1, parentId: null, label: "根" }),
        createTestNode({ id: 2, parentId: 1, label: "子" }),
      ],
      "manual",
    ),
  );
}

function threadRecord(
  overrides: Partial<ShareCommentThreadRecord> & {
    id: string;
    sharedMapId: string;
  },
): ShareCommentThreadRecord {
  return {
    nodeId: 1,
    nodeLabelSnapshot: "根",
    status: "open",
    createdByUserId: ALICE_ID,
    createdAt: "2026-11-20T00:00:00.000Z",
    updatedAt: "2026-11-20T00:00:00.000Z",
    resolvedByUserId: null,
    resolvedByName: null,
    resolvedAt: null,
    ...overrides,
  };
}

function commentRecord(
  overrides: Partial<ShareCommentRecord> & {
    id: string;
    threadId: string;
    sharedMapId: string;
  },
): ShareCommentRecord {
  return {
    authorUserId: ALICE_ID,
    authorName: "Alice",
    body: "本文",
    createdAt: "2026-11-20T00:00:00.000Z",
    ...overrides,
  };
}

/** createShareNotificationService の prefsStore 型と揃える */
type ShareNotificationServiceDepsPrefs = Pick<
  ShareNotificationPrefsStore,
  "getPrefs" | "getPrefsForUsers"
> &
  Partial<Pick<ShareNotificationPrefsStore, "upsertPrefs">>;

function createNotificationService(args: {
  commentStore: ShareCommentStore;
  notificationStore: ShareNotificationStore;
  createId?: () => string;
  nowIso?: () => string;
  emailDirectory?: Pick<ShareUserEmailStore, "getEmails">;
  emailSender?: EmailSender;
  prefsStore?: ShareNotificationServiceDepsPrefs;
}): ShareNotificationService {
  let idSeq = 0;
  return createShareNotificationService({
    commentStore: args.commentStore,
    notificationStore: args.notificationStore,
    createId: args.createId ?? (() => `n-${++idSeq}`),
    nowIso: args.nowIso ?? (() => "2026-11-30T12:00:00.000Z"),
    emailDirectory: args.emailDirectory,
    emailSender: args.emailSender,
    reserveEmail: async () => true,
    prefsStore: args.prefsStore,
  });
}

async function seedPrefs(
  prefsStore: ReturnType<typeof createMemoryShareNotificationPrefsStore>,
  userId: string,
  patch: Partial<ShareNotificationPrefs>,
): Promise<void> {
  await prefsStore.upsertPrefs(userId, patch, "2026-12-01T00:00:00.000Z");
}

function createRecordingSender(): EmailSender & {
  calls: Array<{ to: string; subject: string; text: string }>;
} {
  const calls: Array<{ to: string; subject: string; text: string }> = [];
  return {
    calls,
    async send(input) {
      calls.push(input);
      return { ok: true };
    },
  };
}

async function seedReplyRecipients(
  commentStore: MemoryShareCommentStore,
): Promise<{
  sharedMapId: string;
  threadId: string;
}> {
  const sharedMapId = "m1";
  const threadId = "t1";
  commentStore.threads.push(
    threadRecord({ id: threadId, sharedMapId, createdByUserId: ALICE_ID }),
  );
  commentStore.comments.push(
    commentRecord({
      id: "c-alice",
      threadId,
      sharedMapId,
      authorUserId: ALICE_ID,
      authorName: "Alice",
    }),
    commentRecord({
      id: "c-bob",
      threadId,
      sharedMapId,
      authorUserId: BOB_ID,
      authorName: "Bob",
      createdAt: "2026-11-20T00:01:00.000Z",
    }),
    commentRecord({
      id: "c-carol-reply",
      threadId,
      sharedMapId,
      authorUserId: CAROL_ID,
      authorName: "Carol",
      body: "返信です",
      createdAt: "2026-11-20T00:02:00.000Z",
    }),
  );
  return { sharedMapId, threadId };
}

/** 全件を書いてから失敗するラッパ（D1 側で確定した後の時間切れの再現） */
function failAfterInsertMany(
  store: MemoryShareNotificationStore,
): ShareNotificationStore {
  return {
    ...store,
    async insertMany(rows) {
      await store.insertMany(rows);
      throw new Error("simulated-insert-failure");
    },
  };
}

describe("ShareNotificationService.notifyForReply", () => {
  it("残存コメント author の distinct（actor 除く）へ reply 通知を書き、commentId を付ける", async () => {
    const commentStore = createMemoryShareCommentStore();
    const notificationStore = createMemoryShareNotificationStore();
    const sharedMapId = "m1";
    const threadId = "t1";
    commentStore.threads.push(
      threadRecord({ id: threadId, sharedMapId, createdByUserId: ALICE_ID }),
    );
    commentStore.comments.push(
      commentRecord({
        id: "c-alice",
        threadId,
        sharedMapId,
        authorUserId: ALICE_ID,
        authorName: "Alice",
      }),
      commentRecord({
        id: "c-bob",
        threadId,
        sharedMapId,
        authorUserId: BOB_ID,
        authorName: "Bob",
        createdAt: "2026-11-20T00:01:00.000Z",
      }),
      commentRecord({
        id: "c-carol-reply",
        threadId,
        sharedMapId,
        authorUserId: CAROL_ID,
        authorName: "Carol",
        body: "返信です",
        createdAt: "2026-11-20T00:02:00.000Z",
      }),
    );
    const service = createNotificationService({
      commentStore,
      notificationStore,
    });

    const result = await service.notifyForReply({
      sharedMapId,
      threadId,
      commentId: "c-carol-reply",
      actorUserId: CAROL_ID,
      actorName: "Carol",
      body: "返信です",
    });

    expect(result).toEqual({
      ok: true,
      value: { notificationIds: ["n-1", "n-2"] },
    });
    const kinds = notificationStore.rows.map((r) => ({
      recipientUserId: r.recipientUserId,
      kind: r.kind,
      commentId: r.commentId,
      summary: r.summary,
    }));
    expect(kinds).toEqual(
      expect.arrayContaining([
        {
          recipientUserId: ALICE_ID,
          kind: "reply",
          commentId: "c-carol-reply",
          summary: buildNotificationSummary("reply", "Carol", "返信です"),
        },
        {
          recipientUserId: BOB_ID,
          kind: "reply",
          commentId: "c-carol-reply",
          summary: buildNotificationSummary("reply", "Carol", "返信です"),
        },
      ]),
    );
    expect(kinds).toHaveLength(2);
  });

  it("複数宛先の insert が書いた後に失敗しても通知を deleteByIds し storage-error を返す", async () => {
    const commentStore = createMemoryShareCommentStore();
    const base = createMemoryShareNotificationStore();
    const notificationStore = failAfterInsertMany(base);
    const sharedMapId = "m1";
    const threadId = "t1";
    commentStore.threads.push(
      threadRecord({ id: threadId, sharedMapId }),
    );
    commentStore.comments.push(
      commentRecord({
        id: "c1",
        threadId,
        sharedMapId,
        authorUserId: ALICE_ID,
      }),
      commentRecord({
        id: "c2",
        threadId,
        sharedMapId,
        authorUserId: BOB_ID,
        authorName: "Bob",
        createdAt: "2026-11-20T00:01:00.000Z",
      }),
      commentRecord({
        id: "c3",
        threadId,
        sharedMapId,
        authorUserId: CAROL_ID,
        authorName: "Carol",
        createdAt: "2026-11-20T00:02:00.000Z",
      }),
    );
    const service = createNotificationService({
      commentStore,
      notificationStore,
    });

    const result = await service.notifyForReply({
      sharedMapId,
      threadId,
      commentId: "c3",
      actorUserId: CAROL_ID,
      actorName: "Carol",
      body: "hi",
    });

    expect(result).toEqual({ ok: false, reason: "storage-error" });
    expect(base.rows).toEqual([]);
  });

  it("INSERT 成功後に受信者をまとめて trimRecipientsToLimit を呼ぶ", async () => {
    const commentStore = createMemoryShareCommentStore();
    const notificationStore = createMemoryShareNotificationStore();
    const trimmed: Array<{
      sharedMapId: string;
      recipientUserIds: readonly string[];
    }> = [];
    const wrapping: ShareNotificationStore = {
      ...notificationStore,
      async trimRecipientsToLimit(sharedMapId, recipientUserIds, limit) {
        trimmed.push({ sharedMapId, recipientUserIds });
        return notificationStore.trimRecipientsToLimit(
          sharedMapId,
          recipientUserIds,
          limit,
        );
      },
    };
    const sharedMapId = "m1";
    const threadId = "t1";
    commentStore.threads.push(threadRecord({ id: threadId, sharedMapId }));
    commentStore.comments.push(
      commentRecord({
        id: "c1",
        threadId,
        sharedMapId,
        authorUserId: ALICE_ID,
      }),
      commentRecord({
        id: "c2",
        threadId,
        sharedMapId,
        authorUserId: BOB_ID,
        authorName: "Bob",
        createdAt: "2026-11-20T00:01:00.000Z",
      }),
    );
    const service = createNotificationService({
      commentStore,
      notificationStore: wrapping,
    });

    await service.notifyForReply({
      sharedMapId,
      threadId,
      commentId: "c2",
      actorUserId: BOB_ID,
      actorName: "Bob",
      body: "返信",
    });

    expect(trimmed).toEqual([{ sharedMapId, recipientUserIds: [ALICE_ID] }]);
  });
});

describe("ShareNotificationService.notifyForMentions", () => {
  it("曖昧なメンションは通知せず成功する", async () => {
    const commentStore = createMemoryShareCommentStore();
    const notificationStore = createMemoryShareNotificationStore();
    const sharedMapId = "m1";
    commentStore.comments.push(
      commentRecord({
        id: "c-a",
        threadId: "t1",
        sharedMapId,
        authorUserId: ALICE_ID,
        authorName: "山田",
      }),
      commentRecord({
        id: "c-b",
        threadId: "t1",
        sharedMapId,
        authorUserId: BOB_ID,
        authorName: "山田",
        createdAt: "2026-11-20T00:01:00.000Z",
      }),
    );
    const service = createNotificationService({
      commentStore,
      notificationStore,
    });

    const result = await service.notifyForMentions({
      sharedMapId,
      threadId: "t1",
      commentId: "c-new",
      actorUserId: CAROL_ID,
      actorName: "Carol",
      body: "こんにちは @山田 さん",
    });

    expect(result).toEqual({ ok: true, value: { notificationIds: [] } });
    expect(notificationStore.rows).toEqual([]);
  });

  it("解決できたメンションは kind=mention・commentId 付きで書く（actor 除外）", async () => {
    const commentStore = createMemoryShareCommentStore();
    const notificationStore = createMemoryShareNotificationStore();
    const sharedMapId = "m1";
    commentStore.comments.push(
      commentRecord({
        id: "c-a",
        threadId: "t1",
        sharedMapId,
        authorUserId: ALICE_ID,
        authorName: "Alice",
      }),
      commentRecord({
        id: "c-self",
        threadId: "t2",
        sharedMapId,
        authorUserId: CAROL_ID,
        authorName: "Carol",
        createdAt: "2026-11-20T00:01:00.000Z",
      }),
    );
    const service = createNotificationService({
      commentStore,
      notificationStore,
    });

    const result = await service.notifyForMentions({
      sharedMapId,
      threadId: "t2",
      commentId: "c-new",
      actorUserId: CAROL_ID,
      actorName: "Carol",
      body: "@Alice と @Carol へ",
    });

    expect(result.ok).toBe(true);
    expect(notificationStore.rows).toEqual([
      expect.objectContaining({
        recipientUserId: ALICE_ID,
        kind: "mention",
        commentId: "c-new",
        summary: buildNotificationSummary(
          "mention",
          "Carol",
          "@Alice と @Carol へ",
        ),
      }),
    ]);
  });
});

describe("ShareNotificationService.notifyForResolve / notifyForReopen", () => {
  it("didTransition === false なら通知も trim もスキップして成功", async () => {
    const commentStore = createMemoryShareCommentStore();
    const notificationStore = createMemoryShareNotificationStore();
    let trimCalls = 0;
    const wrapping: ShareNotificationStore = {
      ...notificationStore,
      async trimRecipientsToLimit(...args) {
        trimCalls += 1;
        return notificationStore.trimRecipientsToLimit(...args);
      },
    };
    commentStore.threads.push(threadRecord({ id: "t1", sharedMapId: "m1" }));
    commentStore.comments.push(
      commentRecord({
        id: "c1",
        threadId: "t1",
        sharedMapId: "m1",
        authorUserId: ALICE_ID,
      }),
    );
    const service = createNotificationService({
      commentStore,
      notificationStore: wrapping,
    });

    await expect(
      service.notifyForResolve({
        sharedMapId: "m1",
        threadId: "t1",
        actorUserId: BOB_ID,
        actorName: "Bob",
        didTransition: false,
      }),
    ).resolves.toEqual({ ok: true, value: { notificationIds: [] } });
    await expect(
      service.notifyForReopen({
        sharedMapId: "m1",
        threadId: "t1",
        actorUserId: BOB_ID,
        actorName: "Bob",
        didTransition: false,
      }),
    ).resolves.toEqual({ ok: true, value: { notificationIds: [] } });
    expect(notificationStore.rows).toEqual([]);
    expect(trimCalls).toBe(0);
  });

  it("実遷移時は commentId=null の resolve/reopen 通知を書く", async () => {
    const commentStore = createMemoryShareCommentStore();
    const notificationStore = createMemoryShareNotificationStore();
    commentStore.threads.push(threadRecord({ id: "t1", sharedMapId: "m1" }));
    commentStore.comments.push(
      commentRecord({
        id: "c1",
        threadId: "t1",
        sharedMapId: "m1",
        authorUserId: ALICE_ID,
      }),
      commentRecord({
        id: "c2",
        threadId: "t1",
        sharedMapId: "m1",
        authorUserId: BOB_ID,
        authorName: "Bob",
        createdAt: "2026-11-20T00:01:00.000Z",
      }),
    );
    const service = createNotificationService({
      commentStore,
      notificationStore,
    });

    const resolved = await service.notifyForResolve({
      sharedMapId: "m1",
      threadId: "t1",
      actorUserId: BOB_ID,
      actorName: "Bob",
      didTransition: true,
    });
    expect(resolved.ok).toBe(true);
    expect(notificationStore.rows).toEqual([
      expect.objectContaining({
        recipientUserId: ALICE_ID,
        kind: "resolve",
        commentId: null,
        summary: buildNotificationSummary("resolve", "Bob"),
      }),
    ]);

    notificationStore.rows.splice(0, notificationStore.rows.length);
    const reopened = await service.notifyForReopen({
      sharedMapId: "m1",
      threadId: "t1",
      actorUserId: ALICE_ID,
      actorName: "Alice",
      didTransition: true,
    });
    expect(reopened.ok).toBe(true);
    expect(notificationStore.rows).toEqual([
      expect.objectContaining({
        recipientUserId: BOB_ID,
        kind: "reopen",
        commentId: null,
      }),
    ]);
  });
});

describe("ShareNotificationService.listParticipants / listNotifications / markRead", () => {
  it("listParticipants は表示名のみを返し userId を載せない", async () => {
    const commentStore = createMemoryShareCommentStore();
    const notificationStore = createMemoryShareNotificationStore();
    commentStore.comments.push(
      commentRecord({
        id: "c1",
        threadId: "t1",
        sharedMapId: "m1",
        authorUserId: ALICE_ID,
        authorName: "Alice",
      }),
      commentRecord({
        id: "c2",
        threadId: "t1",
        sharedMapId: "m1",
        authorUserId: BOB_ID,
        authorName: "Bob",
        createdAt: "2026-11-20T00:01:00.000Z",
      }),
    );
    const service = createNotificationService({
      commentStore,
      notificationStore,
    });
    await expect(service.listParticipants("m1")).resolves.toEqual({
      ok: true,
      value: {
        participants: [{ displayName: "Alice" }, { displayName: "Bob" }],
      },
    });
  });

  it("listNotifications は一覧と未読数を返し、ストア例外は storage-error", async () => {
    const commentStore = createMemoryShareCommentStore();
    const notificationStore = createMemoryShareNotificationStore();
    await notificationStore.insertMany([
      {
        id: "n1",
        sharedMapId: "m1",
        recipientUserId: ALICE_ID,
        actorUserId: BOB_ID,
        actorName: "Bob",
        kind: "reply",
        threadId: "t1",
        commentId: "c1",
        summary: "Bob が返信しました",
        createdAt: "2026-11-28T00:00:00.000Z",
      },
    ]);
    const service = createNotificationService({
      commentStore,
      notificationStore,
    });
    await expect(
      service.listNotifications("m1", ALICE_ID),
    ).resolves.toEqual({
      ok: true,
      value: {
        notifications: [
          expect.objectContaining({ id: "n1", readAt: null }),
        ],
        unreadCount: 1,
      },
    });

    const failing: ShareNotificationStore = {
      ...notificationStore,
      listForRecipient: async () => {
        throw new Error("db down: secret-leak");
      },
    };
    const failingService = createNotificationService({
      commentStore,
      notificationStore: failing,
    });
    await expect(
      failingService.listNotifications("m1", ALICE_ID),
    ).resolves.toEqual({ ok: false, reason: "storage-error" });
  });

  it("markRead は既読結果を返し、ストア例外は storage-error", async () => {
    const commentStore = createMemoryShareCommentStore();
    const notificationStore = createMemoryShareNotificationStore();
    await notificationStore.insertMany([
      {
        id: "n1",
        sharedMapId: "m1",
        recipientUserId: ALICE_ID,
        actorUserId: BOB_ID,
        actorName: "Bob",
        kind: "reply",
        threadId: "t1",
        commentId: "c1",
        summary: "Bob が返信しました",
        createdAt: "2026-11-28T00:00:00.000Z",
      },
    ]);
    const fixedNow = "2026-11-30T15:30:00.000Z";
    const service = createNotificationService({
      commentStore,
      notificationStore,
      nowIso: () => fixedNow,
    });
    await expect(
      service.markRead({
        sharedMapId: "m1",
        recipientUserId: ALICE_ID,
        ids: ["n1"],
      }),
    ).resolves.toEqual({
      ok: true,
      value: { readIds: ["n1"], unreadCount: 0 },
    });
    const listed = await notificationStore.listForRecipient("m1", ALICE_ID);
    expect(listed[0]?.readAt).toBe(fixedNow);

    const failing: ShareNotificationStore = {
      ...notificationStore,
      markRead: async () => {
        throw new Error("db down: secret-leak");
      },
    };
    const failingService = createNotificationService({
      commentStore,
      notificationStore: failing,
    });
    await expect(
      failingService.markRead({
        sharedMapId: "m1",
        recipientUserId: ALICE_ID,
      }),
    ).resolves.toEqual({ ok: false, reason: "storage-error" });
  });
});

describe("ShareNotificationService.getPrefs / upsertPrefs", () => {
  it("getPrefs: 行無しは DEFAULT。upsertPrefs は nowIso で更新しフル prefs を返す", async () => {
    const commentStore = createMemoryShareCommentStore();
    const notificationStore = createMemoryShareNotificationStore();
    const prefsStore = createMemoryShareNotificationPrefsStore();
    const fixedNow = "2026-12-01T12:34:56.000Z";
    const service = createNotificationService({
      commentStore,
      notificationStore,
      prefsStore,
      nowIso: () => fixedNow,
    });

    await expect(service.getPrefs(ALICE_ID)).resolves.toEqual({
      ok: true,
      value: DEFAULT_SHARE_NOTIFICATION_PREFS,
    });

    await expect(
      service.upsertPrefs(ALICE_ID, { mutedAll: true, emailEnabled: false }),
    ).resolves.toEqual({
      ok: true,
      value: {
        ...DEFAULT_SHARE_NOTIFICATION_PREFS,
        mutedAll: true,
        emailEnabled: false,
      },
    });
    await expect(prefsStore.getPrefs(ALICE_ID)).resolves.toEqual({
      ...DEFAULT_SHARE_NOTIFICATION_PREFS,
      mutedAll: true,
      emailEnabled: false,
    });
    // 呼び出し側の userId のみ更新（他人は DEFAULT のまま）
    await expect(service.getPrefs(BOB_ID)).resolves.toEqual({
      ok: true,
      value: DEFAULT_SHARE_NOTIFICATION_PREFS,
    });
  });

  it("prefsStore 未注入・例外は storage-error（生メッセージなし）", async () => {
    const commentStore = createMemoryShareCommentStore();
    const notificationStore = createMemoryShareNotificationStore();
    const bare = createNotificationService({
      commentStore,
      notificationStore,
    });
    await expect(bare.getPrefs(ALICE_ID)).resolves.toEqual({
      ok: false,
      reason: "storage-error",
    });
    await expect(
      bare.upsertPrefs(ALICE_ID, { mutedAll: true }),
    ).resolves.toEqual({ ok: false, reason: "storage-error" });

    const leaky = new Error("db down: secret-prefs-xyz");
    const throwingPrefs: ShareNotificationPrefsStore = {
      getPrefs: async () => {
        throw leaky;
      },
      getPrefsForUsers: async () => {
        throw leaky;
      },
      upsertPrefs: async () => {
        throw leaky;
      },
    };
    const failing = createNotificationService({
      commentStore,
      notificationStore,
      prefsStore: throwingPrefs,
    });
    await expect(failing.getPrefs(ALICE_ID)).resolves.toEqual({
      ok: false,
      reason: "storage-error",
    });
    const upsert = await failing.upsertPrefs(ALICE_ID, { mutedAll: true });
    expect(upsert).toEqual({ ok: false, reason: "storage-error" });
    expect(JSON.stringify(upsert)).not.toContain("secret-prefs-xyz");
  });
});

describe("ShareNotificationService メール best-effort 送信", () => {
  const EMAIL_SUBJECT = "Draw My Map: コメント通知";

  it("通知成功後、recipient ごとに send 1 回（定型文一致・sub/他人 email 無し）", async () => {
    const commentStore = createMemoryShareCommentStore();
    const notificationStore = createMemoryShareNotificationStore();
    const emailDirectory = createMemoryShareUserEmailStore();
    const sender = createRecordingSender();
    const { sharedMapId, threadId } = await seedReplyRecipients(commentStore);
    await emailDirectory.upsert({
      userId: ALICE_ID,
      email: "alice@example.com",
      updatedAt: "2026-11-30T12:00:00.000Z",
    });
    await emailDirectory.upsert({
      userId: BOB_ID,
      email: "bob@example.com",
      updatedAt: "2026-11-30T12:00:00.000Z",
    });
    const service = createNotificationService({
      commentStore,
      notificationStore,
      emailDirectory,
      emailSender: sender,
    });

    const result = await service.notifyForReply({
      sharedMapId,
      threadId,
      commentId: "c-carol-reply",
      actorUserId: CAROL_ID,
      actorName: "Carol",
      body: "返信です",
    });

    expect(result).toEqual({
      ok: true,
      value: { notificationIds: ["n-1", "n-2"] },
    });
    expect(sender.calls).toHaveLength(2);
    expect(sender.calls).toEqual(
      expect.arrayContaining([
        {
          to: "alice@example.com",
          subject: EMAIL_SUBJECT,
          text: "返信\nアプリで確認",
        },
        {
          to: "bob@example.com",
          subject: EMAIL_SUBJECT,
          text: "返信\nアプリで確認",
        },
      ]),
    );
    // 本文に sub / 他人 email を載せない
    for (const call of sender.calls) {
      expect(call.text).not.toContain(ALICE_ID);
      expect(call.text).not.toContain(BOB_ID);
      expect(call.text).not.toContain(CAROL_ID);
    }
    const aliceCall = sender.calls.find((c) => c.to === "alice@example.com")!;
    const bobCall = sender.calls.find((c) => c.to === "bob@example.com")!;
    expect(aliceCall.text).not.toContain("bob@example.com");
    expect(bobCall.text).not.toContain("alice@example.com");
  });

  it("宛先の行が無い人には send しない", async () => {
    const commentStore = createMemoryShareCommentStore();
    const notificationStore = createMemoryShareNotificationStore();
    const emailDirectory = createMemoryShareUserEmailStore();
    const sender = createRecordingSender();
    const { sharedMapId, threadId } = await seedReplyRecipients(commentStore);
    // Alice のみ登録。Bob は行なし
    await emailDirectory.upsert({
      userId: ALICE_ID,
      email: "alice@example.com",
      updatedAt: "2026-11-30T12:00:00.000Z",
    });
    const service = createNotificationService({
      commentStore,
      notificationStore,
      emailDirectory,
      emailSender: sender,
    });

    const result = await service.notifyForReply({
      sharedMapId,
      threadId,
      commentId: "c-carol-reply",
      actorUserId: CAROL_ID,
      actorName: "Carol",
      body: "返信です",
    });

    expect(result.ok).toBe(true);
    expect(sender.calls).toEqual([
      {
        to: "alice@example.com",
        subject: EMAIL_SUBJECT,
        text: expect.any(String),
      },
    ]);
  });

  it("send { ok:false } でも insert 結果は ok", async () => {
    const commentStore = createMemoryShareCommentStore();
    const notificationStore = createMemoryShareNotificationStore();
    const emailDirectory = createMemoryShareUserEmailStore();
    await emailDirectory.upsert({
      userId: ALICE_ID,
      email: "alice@example.com",
      updatedAt: "2026-11-30T12:00:00.000Z",
    });
    commentStore.threads.push(threadRecord({ id: "t1", sharedMapId: "m1" }));
    commentStore.comments.push(
      commentRecord({
        id: "c1",
        threadId: "t1",
        sharedMapId: "m1",
        authorUserId: ALICE_ID,
      }),
      commentRecord({
        id: "c2",
        threadId: "t1",
        sharedMapId: "m1",
        authorUserId: BOB_ID,
        authorName: "Bob",
        createdAt: "2026-11-20T00:01:00.000Z",
      }),
    );
    const service = createNotificationService({
      commentStore,
      notificationStore,
      emailDirectory,
      emailSender: {
        async send() {
          return { ok: false, reason: "resend-http-401" };
        },
      },
    });

    const result = await service.notifyForReply({
      sharedMapId: "m1",
      threadId: "t1",
      commentId: "c2",
      actorUserId: BOB_ID,
      actorName: "Bob",
      body: "返信",
    });

    expect(result).toEqual({
      ok: true,
      value: { notificationIds: ["n-1"] },
    });
    expect(notificationStore.rows).toHaveLength(1);
  });

  it("send が throw／reject しても insert 結果は ok", async () => {
    const commentStore = createMemoryShareCommentStore();
    const notificationStore = createMemoryShareNotificationStore();
    const emailDirectory = createMemoryShareUserEmailStore();
    await emailDirectory.upsert({
      userId: ALICE_ID,
      email: "alice@example.com",
      updatedAt: "2026-11-30T12:00:00.000Z",
    });
    commentStore.threads.push(threadRecord({ id: "t1", sharedMapId: "m1" }));
    commentStore.comments.push(
      commentRecord({
        id: "c1",
        threadId: "t1",
        sharedMapId: "m1",
        authorUserId: ALICE_ID,
      }),
      commentRecord({
        id: "c2",
        threadId: "t1",
        sharedMapId: "m1",
        authorUserId: BOB_ID,
        authorName: "Bob",
        createdAt: "2026-11-20T00:01:00.000Z",
      }),
    );

    const throwing = createNotificationService({
      commentStore,
      notificationStore,
      emailDirectory,
      emailSender: {
        async send() {
          throw new Error("boom");
        },
      },
    });
    await expect(
      throwing.notifyForReply({
        sharedMapId: "m1",
        threadId: "t1",
        commentId: "c2",
        actorUserId: BOB_ID,
        actorName: "Bob",
        body: "返信",
      }),
    ).resolves.toEqual({
      ok: true,
      value: { notificationIds: ["n-1"] },
    });

    notificationStore.rows.splice(0, notificationStore.rows.length);
    const rejecting = createNotificationService({
      commentStore,
      notificationStore,
      emailDirectory,
      emailSender: {
        async send() {
          return Promise.reject(new Error("network"));
        },
      },
    });
    await expect(
      rejecting.notifyForReply({
        sharedMapId: "m1",
        threadId: "t1",
        commentId: "c2",
        actorUserId: BOB_ID,
        actorName: "Bob",
        body: "返信",
      }),
    ).resolves.toEqual({
      ok: true,
      value: { notificationIds: ["n-1"] },
    });
  });

  it("emailDirectory / emailSender 未注入 → send なし", async () => {
    const commentStore = createMemoryShareCommentStore();
    const notificationStore = createMemoryShareNotificationStore();
    const sender = createRecordingSender();
    const emailDirectory = createMemoryShareUserEmailStore();
    await emailDirectory.upsert({
      userId: ALICE_ID,
      email: "alice@example.com",
      updatedAt: "2026-11-30T12:00:00.000Z",
    });
    commentStore.threads.push(threadRecord({ id: "t1", sharedMapId: "m1" }));
    commentStore.comments.push(
      commentRecord({
        id: "c1",
        threadId: "t1",
        sharedMapId: "m1",
        authorUserId: ALICE_ID,
      }),
      commentRecord({
        id: "c2",
        threadId: "t1",
        sharedMapId: "m1",
        authorUserId: BOB_ID,
        authorName: "Bob",
        createdAt: "2026-11-20T00:01:00.000Z",
      }),
    );

    await createNotificationService({
      commentStore,
      notificationStore,
      emailDirectory,
    }).notifyForReply({
      sharedMapId: "m1",
      threadId: "t1",
      commentId: "c2",
      actorUserId: BOB_ID,
      actorName: "Bob",
      body: "返信",
    });
    expect(sender.calls).toEqual([]);

    notificationStore.rows.splice(0, notificationStore.rows.length);
    await createNotificationService({
      commentStore,
      notificationStore,
      emailSender: sender,
    }).notifyForReply({
      sharedMapId: "m1",
      threadId: "t1",
      commentId: "c2",
      actorUserId: BOB_ID,
      actorName: "Bob",
      body: "返信",
    });
    expect(sender.calls).toEqual([]);
  });

  it("INSERT 失敗→補償後は send を呼ばない", async () => {
    const commentStore = createMemoryShareCommentStore();
    const base = createMemoryShareNotificationStore();
    const notificationStore = failAfterInsertMany(base);
    const emailDirectory = createMemoryShareUserEmailStore();
    const sender = createRecordingSender();
    const { sharedMapId, threadId } = await seedReplyRecipients(commentStore);
    await emailDirectory.upsert({
      userId: ALICE_ID,
      email: "alice@example.com",
      updatedAt: "2026-11-30T12:00:00.000Z",
    });
    await emailDirectory.upsert({
      userId: BOB_ID,
      email: "bob@example.com",
      updatedAt: "2026-11-30T12:00:00.000Z",
    });
    const service = createNotificationService({
      commentStore,
      notificationStore,
      emailDirectory,
      emailSender: sender,
    });

    const result = await service.notifyForReply({
      sharedMapId,
      threadId,
      commentId: "c-carol-reply",
      actorUserId: CAROL_ID,
      actorName: "Carol",
      body: "返信です",
    });

    expect(result).toEqual({ ok: false, reason: "storage-error" });
    expect(sender.calls).toEqual([]);
  });
});

describe("ShareNotificationService prefs ゲート", () => {

  async function setupReplyWithEmail(): Promise<{
    commentStore: MemoryShareCommentStore;
    notificationStore: MemoryShareNotificationStore;
    prefsStore: ReturnType<typeof createMemoryShareNotificationPrefsStore>;
    emailDirectory: ReturnType<typeof createMemoryShareUserEmailStore>;
    sender: ReturnType<typeof createRecordingSender>;
    sharedMapId: string;
    threadId: string;
  }> {
    const commentStore = createMemoryShareCommentStore();
    const notificationStore = createMemoryShareNotificationStore();
    const prefsStore = createMemoryShareNotificationPrefsStore();
    const emailDirectory = createMemoryShareUserEmailStore();
    const sender = createRecordingSender();
    const { sharedMapId, threadId } = await seedReplyRecipients(commentStore);
    await emailDirectory.upsert({
      userId: ALICE_ID,
      email: "alice@example.com",
      updatedAt: "2026-11-30T12:00:00.000Z",
    });
    await emailDirectory.upsert({
      userId: BOB_ID,
      email: "bob@example.com",
      updatedAt: "2026-11-30T12:00:00.000Z",
    });
    return {
      commentStore,
      notificationStore,
      prefsStore,
      emailDirectory,
      sender,
      sharedMapId,
      threadId,
    };
  }

  it("muted_all → INSERT 0・send 0", async () => {
    const fx = await setupReplyWithEmail();
    await seedPrefs(fx.prefsStore, ALICE_ID, { mutedAll: true });
    await seedPrefs(fx.prefsStore, BOB_ID, { mutedAll: true });
    const service = createNotificationService({
      commentStore: fx.commentStore,
      notificationStore: fx.notificationStore,
      emailDirectory: fx.emailDirectory,
      emailSender: fx.sender,
      prefsStore: fx.prefsStore,
    });

    const result = await service.notifyForReply({
      sharedMapId: fx.sharedMapId,
      threadId: fx.threadId,
      commentId: "c-carol-reply",
      actorUserId: CAROL_ID,
      actorName: "Carol",
      body: "返信です",
    });

    expect(result).toEqual({ ok: true, value: { notificationIds: [] } });
    expect(fx.notificationStore.rows).toEqual([]);
    expect(fx.sender.calls).toEqual([]);
  });

  it("kind off（reply）→ その kind のみ skip", async () => {
    const fx = await setupReplyWithEmail();
    await seedPrefs(fx.prefsStore, ALICE_ID, { replyEnabled: false });
    // Bob は DEFAULT（reply on）。本文にメンションはない。
    const service = createNotificationService({
      commentStore: fx.commentStore,
      notificationStore: fx.notificationStore,
      emailDirectory: fx.emailDirectory,
      emailSender: fx.sender,
      prefsStore: fx.prefsStore,
    });

    const result = await service.notifyForReply({
      sharedMapId: fx.sharedMapId,
      threadId: fx.threadId,
      commentId: "c-carol-reply",
      actorUserId: CAROL_ID,
      actorName: "Carol",
      body: "返信です",
    });

    expect(result).toEqual({ ok: true, value: { notificationIds: ["n-1"] } });
    expect(fx.notificationStore.rows).toEqual([
      expect.objectContaining({ recipientUserId: BOB_ID, kind: "reply" }),
    ]);
    expect(fx.sender.calls).toEqual([
      expect.objectContaining({ to: "bob@example.com" }),
    ]);
  });

  it.each([
    ["未注入", undefined],
    ["障害", async (): Promise<boolean> => { throw new Error("storage-error"); }],
    ["超過", async (): Promise<boolean> => false],
  ] as const)("予約%sでもアプリ内通知は残す", async (_, reserveEmail) => {
    const fx = await setupReplyWithEmail();
    const service = createShareNotificationService({ ...fx, emailSender: fx.sender, reserveEmail });
    await service.notifyForResolve({
      sharedMapId: fx.sharedMapId, threadId: fx.threadId,
      actorUserId: CAROL_ID, actorName: "Carol", didTransition: true,
    });
    expect(fx.notificationStore.rows).toHaveLength(2);
    expect(fx.sender.calls).toEqual([]);
  });

  it("異なるユーザー、マップ、通知種別でも同じ宛先の枠を共有する", async () => {
    const fx = await setupReplyWithEmail();
    const second = createMemoryShareCommentStore();
    await seedReplyRecipients(second);
    for (const comment of second.comments) {
      fx.commentStore.comments.push({ ...comment, sharedMapId: "m2", threadId: "t2" });
    }
    let remaining = 3;
    const reserveEmail = jest.fn(async () => remaining-- > 0);
    const service = createShareNotificationService({
      ...fx, emailSender: fx.sender, reserveEmail,
      emailDirectory: {
        getEmails: async (ids) => new Map(ids.map((id) => [id, "shared@example.com"])),
      },
    });
    const actor = { actorUserId: CAROL_ID, actorName: "Carol", didTransition: true };
    await service.notifyForResolve({ ...actor, sharedMapId: "m1", threadId: "t1" });
    await service.notifyForReopen({ ...actor, sharedMapId: "m2", threadId: "t2" });
    expect(reserveEmail.mock.calls).toEqual(Array(4).fill(["shared@example.com"]));
    expect(fx.notificationStore.rows).toHaveLength(4);
    expect(fx.sender.calls.map(({ text }) => text)).toEqual([
      "解決\nアプリで確認", "解決\nアプリで確認", "再開\nアプリで確認",
    ]);
  });

  it("email_enabled=0 → INSERT あり・send 無し", async () => {
    const fx = await setupReplyWithEmail();
    await seedPrefs(fx.prefsStore, ALICE_ID, { emailEnabled: false });
    await seedPrefs(fx.prefsStore, BOB_ID, { emailEnabled: false });
    let id = 0;
    const reserveEmail = jest.fn(async () => true);
    const service = createShareNotificationService({
      reserveEmail,
      createId: () => `n-${++id}`,
      commentStore: fx.commentStore,
      notificationStore: fx.notificationStore,
      emailDirectory: fx.emailDirectory,
      emailSender: fx.sender,
      prefsStore: fx.prefsStore,
    });

    const result = await service.notifyForReply({
      sharedMapId: fx.sharedMapId,
      threadId: fx.threadId,
      commentId: "c-carol-reply",
      actorUserId: CAROL_ID,
      actorName: "Carol",
      body: "返信です",
    });

    expect(result).toEqual({
      ok: true,
      value: { notificationIds: ["n-1", "n-2"] },
    });
    expect(fx.notificationStore.rows).toHaveLength(2);
    expect(fx.sender.calls).toEqual([]);
    expect(reserveEmail).not.toHaveBeenCalled();
  });

  it("INSERT 後・send 前に prefs を再取得し、muted／kind off なら send しない", async () => {
    const fx = await setupReplyWithEmail();
    const getPrefsCalls: Array<readonly string[]> = [];
    const prefsStore = {
      ...fx.prefsStore,
      async getPrefsForUsers(userIds: readonly string[]) {
        getPrefsCalls.push(userIds);
        // INSERT 前は配信可、メール直前の再取得では Alice が muted
        if (getPrefsCalls.length === 1) return new Map();
        return new Map([
          [ALICE_ID, { ...DEFAULT_SHARE_NOTIFICATION_PREFS, mutedAll: true }],
        ]);
      },
    };
    const service = createNotificationService({
      commentStore: fx.commentStore,
      notificationStore: fx.notificationStore,
      emailDirectory: fx.emailDirectory,
      emailSender: fx.sender,
      prefsStore,
    });

    const result = await service.notifyForReply({
      sharedMapId: fx.sharedMapId,
      threadId: fx.threadId,
      commentId: "c-carol-reply",
      actorUserId: CAROL_ID,
      actorName: "Carol",
      body: "返信です",
    });

    expect(result.ok).toBe(true);
    expect(fx.notificationStore.rows).toHaveLength(2);
    // Alice は再取得で muted → send 無し。Bob は send あり
    expect(fx.sender.calls).toEqual([
      expect.objectContaining({ to: "bob@example.com" }),
    ]);
    // INSERT 前とメール直前の両方で取得する（再取得をモックで検証）
    expect(getPrefsCalls).toEqual([
      [ALICE_ID, BOB_ID],
      [ALICE_ID, BOB_ID],
    ]);
  });

  it("prefs の行無し → 従来どおり両方（INSERT・send）", async () => {
    const fx = await setupReplyWithEmail();
    // 行無しは DEFAULT 相当で両方配信
    const service = createNotificationService({
      commentStore: fx.commentStore,
      notificationStore: fx.notificationStore,
      emailDirectory: fx.emailDirectory,
      emailSender: fx.sender,
      prefsStore: fx.prefsStore,
    });

    const result = await service.notifyForReply({
      sharedMapId: fx.sharedMapId,
      threadId: fx.threadId,
      commentId: "c-carol-reply",
      actorUserId: CAROL_ID,
      actorName: "Carol",
      body: "返信です",
    });

    expect(result).toEqual({
      ok: true,
      value: { notificationIds: ["n-1", "n-2"] },
    });
    expect(fx.notificationStore.rows).toHaveLength(2);
    expect(fx.sender.calls).toHaveLength(2);
  });

  it("getPrefsForUsers throw → 両方配信（L-001）", async () => {
    const fx = await setupReplyWithEmail();
    const prefsStore = {
      ...fx.prefsStore,
      async getPrefsForUsers() {
        throw new Error("prefs-db-down");
      },
    };
    const service = createNotificationService({
      commentStore: fx.commentStore,
      notificationStore: fx.notificationStore,
      emailDirectory: fx.emailDirectory,
      emailSender: fx.sender,
      prefsStore,
    });

    const result = await service.notifyForReply({
      sharedMapId: fx.sharedMapId,
      threadId: fx.threadId,
      commentId: "c-carol-reply",
      actorUserId: CAROL_ID,
      actorName: "Carol",
      body: "返信です",
    });

    expect(result).toEqual({
      ok: true,
      value: { notificationIds: ["n-1", "n-2"] },
    });
    expect(fx.notificationStore.rows).toHaveLength(2);
    expect(fx.sender.calls).toHaveLength(2);
  });

  it("INSERT 失敗補償後は send なし（prefs 注入時も回帰）", async () => {
    const commentStore = createMemoryShareCommentStore();
    const base = createMemoryShareNotificationStore();
    const notificationStore = failAfterInsertMany(base);
    const prefsStore = createMemoryShareNotificationPrefsStore();
    const emailDirectory = createMemoryShareUserEmailStore();
    const sender = createRecordingSender();
    const { sharedMapId, threadId } = await seedReplyRecipients(commentStore);
    await emailDirectory.upsert({
      userId: ALICE_ID,
      email: "alice@example.com",
      updatedAt: "2026-11-30T12:00:00.000Z",
    });
    await emailDirectory.upsert({
      userId: BOB_ID,
      email: "bob@example.com",
      updatedAt: "2026-11-30T12:00:00.000Z",
    });
    const service = createNotificationService({
      commentStore,
      notificationStore,
      emailDirectory,
      emailSender: sender,
      prefsStore,
    });

    const result = await service.notifyForReply({
      sharedMapId,
      threadId,
      commentId: "c-carol-reply",
      actorUserId: CAROL_ID,
      actorName: "Carol",
      body: "返信です",
    });

    expect(result).toEqual({ ok: false, reason: "storage-error" });
    expect(sender.calls).toEqual([]);
  });
});

describe("ShareNotificationService 複数の受信者のまとめた処理", () => {
  /** 受信者 count 人（user-00 から順）とメールの宛先を用意し、保存先の呼び出しを記録する */
  async function setupRecipients(count: number) {
    const commentStore = createMemoryShareCommentStore();
    const base = createMemoryShareNotificationStore();
    const prefsStore = createMemoryShareNotificationPrefsStore();
    const emailDirectory = createMemoryShareUserEmailStore();
    const userIds = Array.from(
      { length: count },
      (_, i) => `user-${String(i).padStart(2, "0")}`,
    );
    commentStore.threads.push(threadRecord({ id: "t1", sharedMapId: "m1" }));
    for (const [i, userId] of userIds.entries()) {
      commentStore.comments.push(
        commentRecord({
          id: `c-${userId}`,
          threadId: "t1",
          sharedMapId: "m1",
          authorUserId: userId,
          authorName: userId,
          createdAt: `2026-11-20T00:00:${String(i).padStart(2, "0")}.000Z`,
        }),
      );
      await emailDirectory.upsert({
        userId,
        email: `${userId}@example.com`,
        updatedAt: "2026-11-30T12:00:00.000Z",
      });
    }
    const spies = {
      listCommentsByThread: jest.spyOn(commentStore, "listCommentsByThread"),
      listParticipants: jest.spyOn(commentStore, "listParticipants"),
      listReplyParticipants: jest.spyOn(commentStore, "listReplyParticipants"),
      insertMany: jest.spyOn(base, "insertMany"),
      trim: jest.spyOn(base, "trimRecipientsToLimit"),
      deleteByIds: jest.spyOn(base, "deleteByIds"),
      getPrefsForUsers: jest.spyOn(prefsStore, "getPrefsForUsers"),
      getEmails: jest.spyOn(emailDirectory, "getEmails"),
    };
    return { commentStore, base, prefsStore, emailDirectory, userIds, spies };
  }

  type Setup = Awaited<ReturnType<typeof setupRecipients>>;

  function notify(
    fx: Setup,
    options: {
      body?: string;
      send?: EmailSender["send"];
      reserveEmail?: (address: string) => Promise<boolean>;
    } = {},
  ) {
    let seq = 0;
    let time = 0;
    return createShareNotificationService({
      commentStore: fx.commentStore,
      notificationStore: fx.base,
      prefsStore: fx.prefsStore,
      emailDirectory: fx.emailDirectory,
      emailSender: options.send && { send: options.send },
      reserveEmail: options.reserveEmail ?? (async () => true),
      createId: () => `n-${++seq}`,
      nowIso: () => `2026-11-30T12:00:${String(time++).padStart(2, "0")}.000Z`,
    }).notifyForReply({
      sharedMapId: "m1",
      threadId: "t1",
      commentId: "c-new",
      actorUserId: CAROL_ID,
      actorName: "Carol",
      body: options.body ?? "返信です",
    });
  }

  const addressOf = (userId: string) => `${userId}@example.com`;
  const idsFor = (count: number) =>
    Array.from({ length: count }, (_, i) => `n-${i + 1}`);

  it("受信者 20 人でも、通知の保存先と設定の呼び出しは計 3 回", async () => {
    const fx = await setupRecipients(20);
    const result = await notify(fx);

    expect(result).toEqual({ ok: true, value: { notificationIds: idsFor(20) } });
    expect(fx.base.rows.map((r) => r.recipientUserId)).toEqual(fx.userIds);
    expect(fx.base.rows.every((r) => r.actorUserId === CAROL_ID)).toBe(true);
    expect(fx.spies.listCommentsByThread.mock.calls).toEqual([["m1", "t1"]]);
    expect(fx.spies.listParticipants).not.toHaveBeenCalled();
    expect(fx.spies.listReplyParticipants).not.toHaveBeenCalled();
    expect(fx.spies.getPrefsForUsers.mock.calls).toEqual([[fx.userIds]]);
    expect(fx.spies.insertMany).toHaveBeenCalledTimes(1);
    expect(fx.spies.trim.mock.calls).toEqual([["m1", fx.userIds]]);
    expect(fx.spies.deleteByIds).not.toHaveBeenCalled();
  });

  it("返信とメンションの対象をまとめて読み、同じ人にも種類別の行を一度に保存する", async () => {
    const fx = await setupRecipients(2);
    fx.commentStore.comments.push(
      commentRecord({ id: "c-alice", sharedMapId: "m1", threadId: "t2" }),
    );
    const body = "@Alice @user-01 @user-01";
    const result = await notify(fx, { body });

    expect(result).toEqual({ ok: true, value: { notificationIds: idsFor(4) } });
    expect(fx.spies.listReplyParticipants.mock.calls).toEqual([["m1", "t1"]]);
    expect(fx.spies.listParticipants).not.toHaveBeenCalled();
    expect(fx.spies.listCommentsByThread).not.toHaveBeenCalled();
    const users = ["user-00", "user-01", ALICE_ID];
    expect(fx.spies.getPrefsForUsers.mock.calls).toEqual([[users]]);
    expect(fx.spies.insertMany).toHaveBeenCalledTimes(1);
    expect(fx.spies.trim.mock.calls).toEqual([["m1", users]]);
    const reply = `Carolさんが返信しました: ${body}`;
    const mention = `Carolさんがあなたをメンションしました: ${body}`;
    expect(
      fx.base.rows.map((r) => [r.id, r.recipientUserId, r.kind, r.summary]),
    ).toEqual([
      ["n-1", "user-00", "reply", reply],
      ["n-2", "user-01", "reply", reply],
      ["n-3", ALICE_ID, "mention", mention],
      ["n-4", "user-01", "mention", mention],
    ]);
    expect(new Set(fx.base.rows.map((r) => r.createdAt)).size).toBe(1);
    expect(fx.base.rows.every((r) => r.commentId === "c-new")).toBe(true);
  });

  it("スレッドにほかの著者がいなくても、別スレッドの参加者へのメンションは保存する", async () => {
    const fx = await setupRecipients(0);
    fx.commentStore.comments.push(
      commentRecord({ id: "c-alice", sharedMapId: "m1", threadId: "t2" }),
    );
    await notify(fx, { body: "@Alice" });
    expect(fx.base.rows).toEqual([
      expect.objectContaining({ recipientUserId: ALICE_ID, kind: "mention" }),
    ]);
    expect(fx.spies.getPrefsForUsers.mock.calls).toEqual([[[ALICE_ID]]]);
    expect(fx.spies.trim.mock.calls).toEqual([["m1", [ALICE_ID]]]);
  });

  it("宛先のない返信では設定取得・保存・整理・メールを省く", async () => {
    const fx = await setupRecipients(0);
    const sender = createRecordingSender();
    const result = await notify(fx, { body: "@不明", send: sender.send });
    expect(result).toEqual({ ok: true, value: { notificationIds: [] } });
    expect(fx.spies.getPrefsForUsers).not.toHaveBeenCalled();
    expect(fx.spies.insertMany).not.toHaveBeenCalled();
    expect(fx.spies.trim).not.toHaveBeenCalled();
    expect(fx.spies.getEmails).not.toHaveBeenCalled();
  });

  it("種類ごとにミュートを適用し、通知を保存した受信者だけを整理・配信する", async () => {
    const fx = await setupRecipients(3);
    await seedPrefs(fx.prefsStore, "user-00", { mentionEnabled: false });
    await seedPrefs(fx.prefsStore, "user-01", { replyEnabled: false });
    await seedPrefs(fx.prefsStore, "user-02", { mutedAll: true });
    const sender = createRecordingSender();
    const result = await notify(fx, {
      body: "@user-00 @user-01 @user-02",
      send: sender.send,
    });
    expect(result).toEqual({ ok: true, value: { notificationIds: idsFor(2) } });
    expect(fx.spies.getPrefsForUsers.mock.calls).toEqual([
      [fx.userIds],
      [["user-00"]],
      [["user-01"]],
    ]);
    expect(fx.spies.trim.mock.calls).toEqual([["m1", ["user-00", "user-01"]]]);
    expect(fx.base.rows.map((r) => [r.recipientUserId, r.kind])).toEqual([
      ["user-00", "reply"],
      ["user-01", "mention"],
    ]);
    expect(sender.calls.map(({ to, text }) => [to, text])).toEqual([
      [addressOf("user-00"), "返信\nアプリで確認"],
      [addressOf("user-01"), "メンション\nアプリで確認"],
    ]);
  });

  it("返信メールの送信中にメンションを止めても保存済みの行は残し、次のメールだけ止める", async () => {
    const fx = await setupRecipients(1);
    const sent: string[] = [];
    await notify(fx, {
      body: "@user-00",
      async send({ text }) {
        sent.push(text);
        await seedPrefs(fx.prefsStore, "user-00", { mentionEnabled: false });
        return { ok: true };
      },
    });
    expect(fx.base.rows.map((r) => r.kind)).toEqual(["reply", "mention"]);
    expect(fx.spies.getPrefsForUsers.mock.calls).toEqual([
      [fx.userIds],
      [fx.userIds],
      [fx.userIds],
    ]);
    expect(fx.spies.getEmails.mock.calls).toEqual([[fx.userIds], [fx.userIds]]);
    expect(sent).toEqual(["返信\nアプリで確認"]);
  });

  it("メールの枠の確保と送信は最大 2 件ずつ並列で、全員に 1 回ずつ送る", async () => {
    const fx = await setupRecipients(20);
    let active = 0;
    let maxActive = 0;
    const sent: string[] = [];
    const wait = () => new Promise((resolve) => setImmediate(resolve));
    await notify(fx, {
      async reserveEmail() {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await wait();
        return true;
      },
      async send({ to }) {
        await wait();
        sent.push(to);
        active -= 1;
        return { ok: true };
      },
    });
    expect(maxActive).toBe(2);
    expect(sent.sort()).toEqual(fx.userIds.map(addressOf));
  });

  it("1 人の枠の確保・送信の失敗と例外は、ほかの人の送信を止めない", async () => {
    const fx = await setupRecipients(6);
    const attempted: string[] = [];
    const result = await notify(fx, {
      async reserveEmail(address) {
        if (address === addressOf("user-00")) throw new Error("reserve-down");
        return address !== addressOf("user-01");
      },
      // async にせず、同期的な例外も含める
      send({ to }) {
        attempted.push(to);
        if (to === addressOf("user-02")) throw new Error("sync-boom");
        if (to === addressOf("user-03")) return Promise.reject(new Error("boom"));
        if (to === addressOf("user-04")) {
          return Promise.resolve({ ok: false, reason: "resend-http-429" });
        }
        return Promise.resolve({ ok: true });
      },
    });
    expect(result.ok).toBe(true);
    expect(attempted.sort()).toEqual(fx.userIds.slice(2).map(addressOf));
    expect(fx.base.rows).toHaveLength(6);
  });

  it("まとめた設定の取得が失敗したら全員に配信する", async () => {
    const fx = await setupRecipients(3);
    for (const userId of fx.userIds) {
      await seedPrefs(fx.prefsStore, userId, { mutedAll: true });
    }
    fx.spies.getPrefsForUsers.mockRejectedValue(new Error("prefs-down"));
    const sender = createRecordingSender();
    const result = await notify(fx, { send: sender.send });
    expect(result.ok).toBe(true);
    expect(fx.base.rows).toHaveLength(3);
    expect(sender.calls).toHaveLength(3);
  });

  it("1 組目の宛先の取得だけが失敗したら、残りの組には送り、投稿は成功する", async () => {
    const fx = await setupRecipients(21);
    fx.spies.getEmails.mockRejectedValueOnce(new Error("emails-down"));
    const sender = createRecordingSender();
    const result = await notify(fx, { send: sender.send });
    expect(result).toEqual({ ok: true, value: { notificationIds: idsFor(21) } });
    expect(sender.calls.map((c) => c.to).sort()).toEqual(
      fx.userIds.slice(10).map(addressOf),
    );
  });

  it("設定と宛先は 10 人ごとに送信の直前に取得し、前の組の送信中に止めた人には送らない", async () => {
    const fx = await setupRecipients(21);
    const sent: string[] = [];
    await notify(fx, {
      async send({ to }) {
        if (sent.length === 0) {
          await seedPrefs(fx.prefsStore, "user-15", { emailEnabled: false });
        }
        sent.push(to);
        return { ok: true };
      },
    });
    const groups = [
      [fx.userIds.slice(0, 10)],
      [fx.userIds.slice(10, 20)],
      [fx.userIds.slice(20)],
    ];
    // 先頭は insert の前の取得
    expect(fx.spies.getPrefsForUsers.mock.calls).toEqual([
      [fx.userIds],
      ...groups,
    ]);
    expect(fx.spies.getEmails.mock.calls).toEqual(groups);
    expect(sent.sort()).toEqual(
      fx.userIds.filter((id) => id !== "user-15").map(addressOf),
    );
  });

  it.each(["insertMany", "trim"] as const)(
    "%s が失敗したら用意した全 id を補償削除し、行を残さずメールも送らない",
    async (method) => {
      const fx = await setupRecipients(3);
      if (method === "insertMany") {
        fx.spies.insertMany.mockImplementation(async (rows) => {
          fx.base.rows.push(...rows.map((row) => ({ ...row, readAt: null })));
          throw new Error("insert-timeout");
        });
      } else {
        fx.spies.trim.mockRejectedValue(new Error("trim-down"));
      }
      const sender = createRecordingSender();
      const result = await notify(fx, { send: sender.send });
      expect(result).toEqual({ ok: false, reason: "storage-error" });
      expect(fx.spies.insertMany).toHaveBeenCalledTimes(1);
      expect(fx.spies.deleteByIds.mock.calls).toEqual([[idsFor(3)]]);
      expect(fx.base.rows).toEqual([]);
      expect(sender.calls).toEqual([]);
    },
  );

  it("全員が設定で止めていれば insert・整理・メールを呼ばない", async () => {
    const fx = await setupRecipients(3);
    for (const userId of fx.userIds) {
      await seedPrefs(fx.prefsStore, userId, { replyEnabled: false });
    }
    const sender = createRecordingSender();
    const result = await notify(fx, { send: sender.send });
    expect(result).toEqual({ ok: true, value: { notificationIds: [] } });
    expect(fx.spies.insertMany).not.toHaveBeenCalled();
    expect(fx.spies.trim).not.toHaveBeenCalled();
    expect(fx.spies.getEmails).not.toHaveBeenCalled();
    expect(sender.calls).toEqual([]);
  });
});

describe("ShareCommentService × ShareNotificationService 結合", () => {
  type Fixture = {
    shareService: ReturnType<typeof createShareService>;
    commentLinkId: string;
    sharedMapId: string;
    commentToken: string;
    commentStore: ReturnType<typeof createMemoryShareCommentStore>;
    notificationStore: MemoryShareNotificationStore;
    service(ctx: {
      commenter: ShareCommenter | null;
      notificationStore?: ShareNotificationStore;
    }): ShareCommentService;
  };

  async function setupFixture(
    options: {
      emailSender?: EmailSender;
      notificationStore?: MemoryShareNotificationStore;
    } = {},
  ): Promise<Fixture> {
    const store = createMemoryShareStore();
    const commentStore = createMemoryShareCommentStore();
    const notificationStore =
      options.notificationStore ?? createMemoryShareNotificationStore();
    let shareSeq = 0;
    const shareService = createShareService({
      store,
      commentStore,
      notificationStore,
      tokenSecret: SECRET,
      publicOrigin: "http://localhost:3000",
      nowIso: () => "2026-11-26T00:00:00.000Z",
      createId: () => `share-id-${++shareSeq}`,
      createToken: () => `token-${++shareSeq}`,
    });
    const created = await shareService.createShare(OWNER_SESSION, {
      localMapId: "local-a",
      title: "A",
      documentJson: documentJson(),
    });
    if (!created.ok) throw new Error(created.reason);
    const comment = await shareService.createLink(
      OWNER_SESSION,
      created.value.sharedMapId,
      { permission: "comment" },
    );
    if (!comment.ok) throw new Error(comment.reason);
    let idSeq = 0;
    let time = 0;
    return {
      sharedMapId: created.value.sharedMapId,
      shareService,
      commentLinkId: comment.value.linkId,
      commentToken: comment.value.token,
      commentStore,
      notificationStore,
      service: (ctx) => {
        const nStore = ctx.notificationStore ?? notificationStore;
        const notificationService = createShareNotificationService({
          commentStore,
          notificationStore: nStore,
          emailSender: options.emailSender,
          reserveEmail: async () => true,
          emailDirectory: {
            getEmails: async (ids) =>
              new Map(
                ids
                  .filter((id) => id === ALICE_ID)
                  .map((id) => [id, "alice@example.com"]),
              ),
          },
          createId: () => `n-${++idSeq}`,
          nowIso: () =>
            `2026-11-30T12:00:${String(time++).padStart(2, "0")}.000Z`,
        });
        return createShareCommentService({
          store,
          commentStore,
          notificationService,
          tokenSecret: SECRET,
          getSession: async () => OWNER_SESSION,
          getCommenter: async () => ctx.commenter,
          nowIso: () =>
            `2026-11-30T12:00:${String(time++).padStart(2, "0")}.000Z`,
          createId: () => `c-${++idSeq}`,
        });
      },
    };
  }

  async function accessAs(fx: Fixture, commenter: ShareCommenter) {
    const service = fx.service({ commenter });
    const access = await service.resolveAccess(
      { kind: "token", token: fx.commentToken },
      { requireActor: true },
    );
    if (!access.ok) throw new Error(access.reason);
    return { service, access: access.value };
  }

  it("失効したリンクの参加者には新リンクや自由入力を含まない定型メールだけが届く", async () => {
    const sender = createRecordingSender();
    const fx = await setupFixture({ emailSender: sender });
    const alice = await accessAs(fx, ALICE);
    const thread = await alice.service.createThread(alice.access, {
      nodeId: 1,
      body: "開始",
    });
    if (!thread.ok) throw new Error(thread.reason);
    const next = await fx.shareService.reissueLink(OWNER_SESSION, fx.commentLinkId);
    if (!next.ok) throw new Error(next.reason);
    expect(next.value.token).not.toBe(fx.commentToken);
    const old = await alice.service.resolveAccess(
      { kind: "token", token: fx.commentToken },
      { requireActor: true },
    );
    expect(old.ok).toBe(false);

    const actor = { userId: OWNER_ID, displayName: next.value.token };
    const { service, access } = await accessAs(
      { ...fx, commentToken: next.value.token },
      actor,
    );
    const id = thread.value.id;
    const body = `@Alice https://app.example/share/${next.value.token}`;
    expect((await service.reply(access, id, { body })).ok).toBe(true);
    expect((await service.resolveThread(access, id)).ok).toBe(true);
    expect((await service.reopenThread(access, id)).ok).toBe(true);
    expect(fx.notificationStore.rows.find((row) => row.kind === "reply")?.summary)
      .toBe(buildNotificationSummary("reply", actor.displayName, body));
    expect(sender.calls).toEqual(
      ["返信", "メンション", "解決", "再開"].map((label) => ({
        to: "alice@example.com",
        subject: "Draw My Map: コメント通知",
        text: `${label}\nアプリで確認`,
      })),
    );
  });

  it("createThread は mention のみ（reply 通知なし）。メンション失敗時はコメントとスレッドを消す", async () => {
    const fx = await setupFixture();
    const alice = await accessAs(fx, ALICE);
    const seeded = await alice.service.createThread(alice.access, {
      nodeId: 1,
      body: "先住",
    });
    expect(seeded.ok).toBe(true);
    // 成功時の createThread は reply 通知を作らない
    expect(fx.notificationStore.rows.filter((r) => r.kind === "reply")).toEqual(
      [],
    );
    fx.notificationStore.rows.splice(0, fx.notificationStore.rows.length);

    const failing: ShareNotificationStore = {
      ...fx.notificationStore,
      async insertMany() {
        throw new Error("no-notify");
      },
    };
    const bobService = fx.service({
      commenter: BOB,
      notificationStore: failing,
    });
    const bobAccess = await bobService.resolveAccess(
      { kind: "token", token: fx.commentToken },
      { requireActor: true },
    );
    if (!bobAccess.ok) throw new Error(bobAccess.reason);

    const beforeThreads = fx.commentStore.threads.length;
    const beforeComments = fx.commentStore.comments.length;
    const result = await bobService.createThread(bobAccess.value, {
      nodeId: 1,
      body: "@Alice 見て",
    });
    expect(result).toEqual({ ok: false, reason: "storage-error" });
    expect(fx.commentStore.threads).toHaveLength(beforeThreads);
    expect(fx.commentStore.comments).toHaveLength(beforeComments);
    expect(fx.notificationStore.rows).toEqual([]);
  });

  it("createThread 成功時の応答形は通知導入前と同じ（スレッド View のみ）", async () => {
    const fx = await setupFixture();
    const { service, access } = await accessAs(fx, ALICE);
    const result = await service.createThread(access, {
      nodeId: 1,
      body: "最初",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Object.keys(result.value).sort()).toEqual(
      [
        "canResolve",
        "comments",
        "createdAt",
        "id",
        "nodeId",
        "nodeLabelSnapshot",
        "resolvedAt",
        "resolvedByName",
        "status",
        "updatedAt",
      ].sort(),
    );
    expect(result.value.comments[0]).toEqual(
      expect.objectContaining({
        authorName: "Alice",
        body: "最初",
        canDelete: true,
        createdAt: expect.any(String),
        id: expect.any(String),
      }),
    );
    expect(JSON.stringify(result.value)).not.toContain(ALICE_ID);
  });

  async function setupReply(commenter: ShareCommenter = BOB) {
    const sender = createRecordingSender();
    const fx = await setupFixture({ emailSender: sender });
    const alice = await accessAs(fx, ALICE);
    const thread = await alice.service.createThread(alice.access, {
      nodeId: 1,
      body: "スレッド開始",
    });
    if (!thread.ok) throw new Error(thread.reason);
    const { service, access } = await accessAs(fx, commenter);
    return {
      ...fx,
      sender,
      threadId: thread.value.id,
      reply: (body: string) => service.reply(access, thread.value.id, { body }),
    };
  }

  it("同じ人に返信とメンションの 2 行を保存し、各メールを順に 1 通ずつ送る", async () => {
    const fx = await setupReply();
    const insert = jest.spyOn(fx.notificationStore, "insertMany");
    const participants = jest.spyOn(fx.commentStore, "listParticipants");
    const replied = await fx.reply("@Alice への返信");
    expect(replied.ok).toBe(true);
    if (!replied.ok) return;
    expect(Object.keys(replied.value).sort()).toEqual(
      [
        "canResolve",
        "comments",
        "createdAt",
        "id",
        "nodeId",
        "nodeLabelSnapshot",
        "resolvedAt",
        "resolvedByName",
        "status",
        "updatedAt",
      ].sort(),
    );

    expect(participants).not.toHaveBeenCalled();
    expect(insert).toHaveBeenCalledTimes(1);
    const commentId = replied.value.comments[1].id;
    expect(fx.notificationStore.rows).toEqual([
      expect.objectContaining({ recipientUserId: ALICE_ID, kind: "reply", commentId }),
      expect.objectContaining({ recipientUserId: ALICE_ID, kind: "mention", commentId }),
    ]);
    expect(fx.sender.calls.map((c) => c.text)).toEqual([
      "返信\nアプリで確認",
      "メンション\nアプリで確認",
    ]);
  });

  it.each(["Alice", "Alice2"])(
    "投稿者名 @%s を同名または接頭辞の Alice へのメンションにしない",
    async (displayName) => {
      const fx = await setupReply({ ...BOB, displayName });
      const read = jest.spyOn(fx.commentStore, "listReplyParticipants");
      const result = await fx.reply(`@${displayName}`);
      expect(result.ok).toBe(true);
      expect(read.mock.calls).toEqual([[fx.sharedMapId, fx.threadId]]);
      expect(fx.notificationStore.rows).toEqual([
        expect.objectContaining({ recipientUserId: ALICE_ID, kind: "reply" }),
      ]);
      expect(fx.sender.calls.map((c) => c.text)).toEqual(["返信\nアプリで確認"]);
    },
  );

  it("半角 @ のない返信ではマップの参加者を読まず、通知後にコメントを読み直す", async () => {
    const fx = await setupReply();
    const participants = jest.spyOn(fx.commentStore, "listParticipants");
    const combined = jest.spyOn(fx.commentStore, "listReplyParticipants");
    const comments = jest.spyOn(fx.commentStore, "listCommentsByThread");
    const result = await fx.reply("＠Alice への返信");
    expect(result.ok).toBe(true);
    expect(participants).not.toHaveBeenCalled();
    expect(combined).not.toHaveBeenCalled();
    expect(comments.mock.calls).toEqual([
      [fx.sharedMapId, fx.threadId],
      [fx.sharedMapId, fx.threadId],
    ]);
    expect(fx.notificationStore.rows.map((r) => r.kind)).toEqual(["reply"]);
  });

  it("reply の通知失敗時は追加コメントを消し、書いた通知も残らない", async () => {
    const fx = await setupFixture();
    const alice = await accessAs(fx, ALICE);
    const thread = await alice.service.createThread(alice.access, {
      nodeId: 1,
      body: "開始",
    });
    if (!thread.ok) throw new Error(thread.reason);

    const failing = failAfterInsertMany(fx.notificationStore);
    // 複数の通知が書かれた後の失敗にするため、受信者を 2 人にする
    const carolSeed = await accessAs(fx, CAROL);
    await carolSeed.service.reply(carolSeed.access, thread.value.id, {
      body: "参加",
    });
    // Carol 参加後の通知を消してから失敗ラッパで Bob が返信
    fx.notificationStore.rows.splice(0, fx.notificationStore.rows.length);

    const bobService = fx.service({
      commenter: BOB,
      notificationStore: failing,
    });
    const bobAccess = await bobService.resolveAccess(
      { kind: "token", token: fx.commentToken },
      { requireActor: true },
    );
    if (!bobAccess.ok) throw new Error(bobAccess.reason);

    const commentsBefore = fx.commentStore.comments.length;
    const result = await bobService.reply(bobAccess.value, thread.value.id, {
      body: "失敗する返信",
    });
    expect(result).toEqual({ ok: false, reason: "storage-error" });
    expect(fx.commentStore.comments).toHaveLength(commentsBefore);
    expect(fx.notificationStore.rows).toEqual([]);
  });

  it("返信の対象取得に失敗したら投稿を補償し、通知もメールも出さない", async () => {
    const fx = await setupReply();
    jest.spyOn(fx.commentStore, "listReplyParticipants").mockRejectedValue(
      new Error("lookup-error"),
    );
    const insert = jest.spyOn(fx.notificationStore, "insertMany");
    const result = await fx.reply("@Alice 見て");
    expect(result).toEqual({ ok: false, reason: "storage-error" });
    expect(fx.commentStore.comments.map((c) => c.body)).toEqual(["スレッド開始"]);
    expect(insert).not.toHaveBeenCalled();
    expect(fx.sender.calls).toEqual([]);
  });

  it.each(["insertMany", "trimRecipientsToLimit"] as const)(
    "%s の実行後に応答を失ったら両種の通知と返信を補償し、メールは送らない",
    async (method) => {
      const fx = await setupReply();
      const store = fx.notificationStore;
      const { insertMany, trimRecipientsToLimit } = store;
      const insert = jest.spyOn(store, "insertMany");
      if (method === "insertMany") {
        insert.mockImplementation(async (rows) => {
          await insertMany(rows);
          throw new Error("insert-timeout");
        });
      } else {
        jest.spyOn(store, "trimRecipientsToLimit").mockImplementation(async (...args) => {
          await trimRecipientsToLimit(...args);
          throw new Error("trim-timeout");
        });
      }
      const remove = jest.spyOn(store, "deleteByIds");
      const result = await fx.reply("@Alice 見て");
      expect(result).toEqual({ ok: false, reason: "storage-error" });
      expect(insert).toHaveBeenCalledTimes(1);
      const [rows] = insert.mock.calls[0];
      expect(rows.map((r) => r.kind)).toEqual(["reply", "mention"]);
      expect(remove.mock.calls).toEqual([[rows.map((r) => r.id)]]);
      expect(store.rows).toEqual([]);
      expect(fx.commentStore.comments.map((c) => c.body)).toEqual(["スレッド開始"]);
      expect(fx.sender.calls).toEqual([]);
    },
  );

  it("通知の補償が失敗しても続けて返信を取り消す", async () => {
    const fx = await setupReply();
    jest.spyOn(fx.notificationStore, "trimRecipientsToLimit")
      .mockRejectedValue(new Error("trim-error"));
    const remove = jest.spyOn(fx.notificationStore, "deleteByIds")
      .mockRejectedValue(new Error("delete-error"));
    const removeComment = jest.spyOn(fx.commentStore, "deleteComment");
    const result = await fx.reply("@Alice 見て");
    expect(result).toEqual({ ok: false, reason: "storage-error" });
    const rows = fx.notificationStore.rows;
    expect(rows.map((r) => r.kind)).toEqual(["reply", "mention"]);
    expect(remove.mock.calls).toEqual([[rows.map((r) => r.id)]]);
    expect(remove.mock.invocationCallOrder[0]).toBeLessThan(
      removeComment.mock.invocationCallOrder[0],
    );
    expect(fx.commentStore.comments.map((c) => c.body)).toEqual(["スレッド開始"]);
    expect(fx.sender.calls).toEqual([]);
  });

  it.each(["thread", "comments"] as const)(
    "メール配信後に再取得を並列で始め、%s が未完了なら返信の応答を返さない",
    async (pending) => {
      const fx = await setupReply();
      const afterTurn = () => new Promise<void>((resolve) => setImmediate(resolve));
      const mail = Promise.withResolvers<void>();
      const read = Promise.withResolvers<void>();
      const send = jest.spyOn(fx.sender, "send").mockResolvedValueOnce({ ok: true })
        .mockImplementationOnce(async () => {
          await mail.promise;
          return { ok: true };
        });
      const { getThread, listCommentsByThread } = fx.commentStore;
      const thread = jest.spyOn(fx.commentStore, "getThread");
      const comments = jest.spyOn(fx.commentStore, "listCommentsByThread");
      let finished = false;
      const response = fx.reply("@Alice").finally(() => { finished = true; });
      try {
        await afterTurn();
        expect(send).toHaveBeenCalledTimes(2);
        expect(thread).not.toHaveBeenCalled();
        expect(comments).not.toHaveBeenCalled();
        // 配信中の変更も応答に反映する。
        await fx.commentStore.deleteComment(fx.sharedMapId, fx.commentStore.comments[0].id);
        await fx.commentStore.resolveThread(fx.sharedMapId, fx.threadId, {
          userId: ALICE_ID,
          name: "Alice",
          at: "2026-11-30T12:01:00.000Z",
        });
        thread.mockImplementation(async (...args) => {
          if (pending === "thread") await read.promise;
          return getThread(...args);
        });
        comments.mockImplementation(async (...args) => {
          if (pending === "comments") await read.promise;
          return listCommentsByThread(...args);
        });
        mail.resolve();
        await afterTurn();
        expect(thread.mock.calls).toEqual([[fx.sharedMapId, fx.threadId]]);
        expect(comments.mock.calls).toEqual([[fx.sharedMapId, fx.threadId]]);
        expect(finished).toBe(false);
      } finally {
        mail.resolve();
        read.resolve();
      }
      await expect(response).resolves.toMatchObject({
        ok: true,
        value: { status: "resolved", comments: [{ body: "@Alice" }] },
      });
    },
  );

  it.each([
    ["消失", "成功", "not-found"],
    ["消失", "失敗", "not-found"],
    ["失敗", "成功", "storage-error"],
    ["失敗", "失敗", "storage-error"],
    ["成功", "失敗", "storage-error"],
  ])(
    "再取得でスレッドが%s、コメントが%sなら %s を返し投稿と通知は残す",
    async (threadResult, commentsResult, reason) => {
      const fx = await setupReply();
      const thread = jest.spyOn(fx.commentStore, "getThread");
      const comments = jest.spyOn(fx.commentStore, "listCommentsByThread");
      if (threadResult === "消失") thread.mockResolvedValue(null);
      if (threadResult === "失敗") thread.mockRejectedValue(new Error("thread-error"));
      if (commentsResult === "失敗") comments.mockRejectedValue(new Error("comments-error"));
      const result = await fx.reply("@Alice");
      expect(result).toEqual({ ok: false, reason });
      expect(thread).toHaveBeenCalledTimes(1);
      expect(comments).toHaveBeenCalledTimes(1);
      expect(fx.commentStore.comments.map((c) => c.body)).toEqual(["スレッド開始", "@Alice"]);
      expect(fx.notificationStore.rows.map((r) => r.kind)).toEqual(["reply", "mention"]);
      expect(fx.sender.calls).toHaveLength(2);
    },
  );

  it("冪等 resolve では通知が増えない", async () => {
    const fx = await setupFixture();
    const alice = await accessAs(fx, ALICE);
    const thread = await alice.service.createThread(alice.access, {
      nodeId: 1,
      body: "開始",
    });
    if (!thread.ok) throw new Error(thread.reason);
    const bob = await accessAs(fx, BOB);
    await bob.service.reply(bob.access, thread.value.id, { body: "参加" });
    fx.notificationStore.rows.splice(0, fx.notificationStore.rows.length);

    const first = await alice.service.resolveThread(
      alice.access,
      thread.value.id,
    );
    expect(first.ok).toBe(true);
    const afterFirst = fx.notificationStore.rows.length;
    expect(afterFirst).toBeGreaterThan(0);

    const second = await alice.service.resolveThread(
      alice.access,
      thread.value.id,
    );
    expect(second.ok).toBe(true);
    expect(fx.notificationStore.rows).toHaveLength(afterFirst);
  });

  it("resolve 通知失敗時はステータスを遷移前へ戻す", async () => {
    const fx = await setupFixture();
    const alice = await accessAs(fx, ALICE);
    const thread = await alice.service.createThread(alice.access, {
      nodeId: 1,
      body: "開始",
    });
    if (!thread.ok) throw new Error(thread.reason);
    const bob = await accessAs(fx, BOB);
    await bob.service.reply(bob.access, thread.value.id, { body: "参加" });
    fx.notificationStore.rows.splice(0, fx.notificationStore.rows.length);

    const failing: ShareNotificationStore = {
      ...fx.notificationStore,
      async insertMany() {
        throw new Error("notify-fail");
      },
    };
    const aliceFailing = fx.service({
      commenter: ALICE,
      notificationStore: failing,
    });
    const access = await aliceFailing.resolveAccess(
      { kind: "token", token: fx.commentToken },
      { requireActor: true },
    );
    if (!access.ok) throw new Error(access.reason);

    const result = await aliceFailing.resolveThread(
      access.value,
      thread.value.id,
    );
    expect(result).toEqual({ ok: false, reason: "storage-error" });
    expect(fx.commentStore.threads[0].status).toBe("open");
    expect(fx.commentStore.threads[0].resolvedAt).toBeNull();
    expect(fx.notificationStore.rows).toEqual([]);
  });

  it("reopen 通知失敗時はステータスを resolved に戻し通知は残らない", async () => {
    const fx = await setupFixture();
    const alice = await accessAs(fx, ALICE);
    const thread = await alice.service.createThread(alice.access, {
      nodeId: 1,
      body: "開始",
    });
    if (!thread.ok) throw new Error(thread.reason);
    const bob = await accessAs(fx, BOB);
    await bob.service.reply(bob.access, thread.value.id, { body: "参加" });

    const resolved = await alice.service.resolveThread(
      alice.access,
      thread.value.id,
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    const previous = fx.commentStore.threads[0]!;
    expect(previous.status).toBe("resolved");
    expect(previous.resolvedByUserId).toBe(ALICE_ID);
    expect(previous.resolvedByName).toBe("Alice");
    expect(previous.resolvedAt).not.toBeNull();
    fx.notificationStore.rows.splice(0, fx.notificationStore.rows.length);

    const failing: ShareNotificationStore = {
      ...fx.notificationStore,
      async insertMany() {
        throw new Error("reopen-notify-fail");
      },
    };
    const aliceFailing = fx.service({
      commenter: ALICE,
      notificationStore: failing,
    });
    const access = await aliceFailing.resolveAccess(
      { kind: "token", token: fx.commentToken },
      { requireActor: true },
    );
    if (!access.ok) throw new Error(access.reason);

    const result = await aliceFailing.reopenThread(
      access.value,
      thread.value.id,
    );
    expect(result).toEqual({ ok: false, reason: "storage-error" });
    expect(fx.commentStore.threads[0].status).toBe("resolved");
    expect(fx.commentStore.threads[0].resolvedByUserId).toBe(
      previous.resolvedByUserId,
    );
    expect(fx.commentStore.threads[0].resolvedByName).toBe(
      previous.resolvedByName,
    );
    expect(fx.commentStore.threads[0].resolvedAt).toBe(previous.resolvedAt);
    expect(fx.notificationStore.rows).toEqual([]);
  });
});
