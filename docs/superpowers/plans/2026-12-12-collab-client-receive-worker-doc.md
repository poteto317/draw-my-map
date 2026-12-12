# 共同編集の client が Worker の Y.Doc を受け取ってから書く Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. このリポジトリではインライン実行(superpowers:executing-plans)を使わない(`AGENTS.md`)。Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 共同編集の client が自分の sync step1 を送り、Worker の step2 を受け取ってから UI を `active` にする。接続中と再接続中は文書の編集を止める。

**Architecture:** `collabDocumentSession` が「step2 を受け取り済みか」を持ち、`useMapEditorCollab` が WS の `active` で step1 を送って、準備完了で既存の `active` 遷移を接続ごとに 1 回だけ適用する。編集ロックは、文書の変更がすべて通る `useMapHistory` に置き、`MapEditor` がセッションの状態を反映する。`collab-worker/src` は変えない。

**Tech Stack:** Next.js / React 19(React Compiler)、TypeScript、yjs、y-protocols、lib0、Jest + Testing Library、collab-worker は ts-jest(ESM)

**Spec:** `docs/superpowers/specs/2026-12-12-collab-client-receive-worker-doc-design.md`(カード #121。ブランチ `fix/collab-client-receives-worker-doc`)

## Global Constraints

- すべての返答・コメント・テスト名・文言は日本語。識別子はそのまま。
- TDD。実装より先にテストを足し、RED を確認する(Task 1 の Worker の契約テストだけは最初から成功する)。
- `collab-worker/src`、`client/src/services/collab/collabWsSession.ts`、`client/src/hooks/useCollabLocalDocumentPush.ts` は変えない。`planCollabConnectionTransition.ts` も変えない。依存パッケージは足さない。
- `COLLAB_SYNC_TIMEOUT_MS = 30_000`。
- `document.syncStatus()` は `"pending" | "empty" | "ready"`。
- 文言: 「接続中は編集できません。」「再接続中は編集できません。」「接続エラーのため編集できません。」(`role="status"`)、ボタンは「共同編集をやめる」(ヘッダーの「退出」と名前を分ける)。
- 編集ロックは `connecting` / `reconnecting` だけ。`idle` / `active` / `error` では止めない。`reset`(`replaceMap`)は止めない。
- 完了の印は sync の step2 だけ。「最初の受信」や「何かの update」は使わない。
- origin は「`meta` に `version` が無ければ `COLLAB_INITIAL_LOCAL_ORIGIN`、あれば `COLLAB_LOCAL_ORIGIN`」。
- 実ブラウザ・実 Worker で確かめていないことを、完了と書かない。
- コミットは Conventional Commits。末尾に `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`。
- コマンドはリポジトリのルート(`/Users/mash/Desktop/draw-my-map`)から実行する。

## 画面の `inert` と退出(仕様 3.4)

`MapEditor.tsx` の編集画面の根は、`editorShortcutsEnabled` が false の間 `inert` になる。`collabInputBlocked` はその条件に含まれるので、`connecting` / `reconnecting` / `error` の間は、ヘッダーと Dock の「退出」「再試行」も含めて画面内を操作できない(jsdom は `inert` を強制しない)。`inert` の条件は変えず、次のとおりにする。

- 状態の表示は `inert` の外に置く。
- `reconnecting` と `error` では、表示の横に「共同編集をやめる」ボタン(`collab.onLeaveCollab`)を置く。`error` では API を呼ばず `idle` に戻る。`reconnecting` では退出 API が要る。オフラインでは `fetch` が例外になるので、`onLeaveCollab` はそれを `connection-error` の失敗にして通知し、退出しない(Task 4)。
- `reconnecting` で退出すると、Worker に未送達の編集は送れない(所有者の手元の文書には残る。参加者の分は失われる)。所有者はセッションを終了せずに抜けるので、ルームが空になって退避されるまで再開始が `already-exists` になりうる。他の参加者が残る間は続く(2 分の脱落と同じ結果)。
- `connecting` はボタンなし(最初の受信から最長 30 秒で `error` になる)。
- 編集ロックは、`inert` が止めない経路(window のリスナーで続くドラッグ、非同期に完了する AI・イラストの反映)を守る。

## File Structure

| ファイル | 責務 | Task |
|---|---|---|
| `client/src/services/collab/collabYjsProtocol.ts` | step2 の判定 | 1 |
| `client/src/services/collab/collabDocumentSession.ts` | step1 の送信、受け取り状態、origin | 1 |
| `client/src/hooks/useMapHistory.ts` / `useNodeLayoutState.ts` / `useNodes.ts` | 編集ロック | 2 |
| `client/src/components/map/MapEditor.tsx` / `domain/collab/collabMessages.ts` | ロックの反映と表示 | 3 |
| `client/src/hooks/useMapEditorCollab.ts` / `domain/collab/collabRoomPolicy.ts` | 準備完了、タイムアウト、再発行 | 4 |
| `docs/testing/browser-test-cases.md` / `collab-worker/README.md` / `ROADMAP.md` | 文書 | 5 |

Task は 1 から順に 1 つずつ進める。Task 1 だけを入れた状態では、実アプリはリモートの反映が止まる(`requestSync` を呼ぶのは Task 4)。途中の状態をマージしない。

---

### Task 1: step1 の送信と受け取り状態(document session と Worker の契約)

**Files:**
- Modify: `client/src/services/collab/collabYjsProtocol.ts`
- Modify: `client/src/services/collab/collabDocumentSession.ts`
- Test: `client/src/services/collab/__tests__/collabYjsProtocol.test.ts`
- Test: `client/src/services/collab/__tests__/collabDocumentSession.test.ts`
- Test: `collab-worker/tests/CollabRoom.test.ts`

**Interfaces:**
- Consumes: 既存の `encodeSyncStep1(doc: Y.Doc): Uint8Array`、`handleCollabSyncMessage(doc, data): Uint8Array | null`
- Produces:
  - `isCollabSyncStep2(data: Uint8Array): boolean`
  - `type CollabSyncStatus = "pending" | "empty" | "ready"`
  - `CollabDocumentSession.requestSync(send: (data: Uint8Array) => void): void`
  - `CollabDocumentSession.syncStatus(): CollabSyncStatus`

- [ ] **Step 1: protocol の失敗するテストを足す**

`collabYjsProtocol.test.ts` の import に `encodeSyncStep1`、`encodeSyncUpdate`、`handleCollabSyncMessage`、`isCollabSyncStep2`、`Y` を足し(既にあるものは重ねない)、末尾に追加する。

```ts
describe("isCollabSyncStep2", () => {
  it("step2 だけを true にし、step1・update・awareness・空は false にする", () => {
    const server = new Y.Doc();
    const client = new Y.Doc();
    const step2 = handleCollabSyncMessage(server, encodeSyncStep1(client))!;
    expect(isCollabSyncStep2(step2)).toBe(true);
    expect(isCollabSyncStep2(encodeSyncStep1(client))).toBe(false);
    expect(isCollabSyncStep2(encodeSyncUpdate(Y.encodeStateAsUpdate(server)))).toBe(false);
    expect(isCollabSyncStep2(Uint8Array.of(1, 1))).toBe(false);
    expect(isCollabSyncStep2(new Uint8Array())).toBe(false);
    server.destroy();
    client.destroy();
  });
});
```

- [ ] **Step 2: session の失敗するテストを足す**

`collabDocumentSession.test.ts` の import に `encodeSyncStep1`(`collabYjsProtocol`)と `type CollabDocumentSession`(`collabDocumentSession`)を足し、末尾に追加する。`baseDoc`・`makeLargeDoc`・`withNode` は既存のものを使う。

```ts
const SEED_CLIENT_ID = 1_000;

function seededServer(): Y.Doc {
  const server = new Y.Doc();
  server.clientID = SEED_CLIENT_ID;
  applyMapDocumentToYDoc(server, makeLargeDoc(2), "seed");
  return server;
}

/** Worker と同じ順で往復する（client の step1、Worker の step1、双方の step2） */
function connect(session: CollabDocumentSession, server: Y.Doc) {
  const toServer: Uint8Array[] = [];
  const send = (data: Uint8Array) => {
    toServer.push(data);
  };
  session.requestSync(send);
  session.handleMessage(encodeSyncStep1(server), send);
  for (const message of toServer) {
    const reply = handleCollabSyncMessage(server, message);
    if (reply) session.handleMessage(reply, send);
  }
}

/** session の送信をそのままサーバーへ適用する */
function sessionFor(server: Y.Doc) {
  return createCollabDocumentSession({
    send: (data) => {
      handleCollabSyncMessage(server, data);
    },
    scheduler: createFakeCollabSendScheduler().scheduler,
  });
}

function exportedLabels(server: Y.Doc): string[] {
  const exported = new Y.Doc();
  Y.applyUpdate(exported, Y.encodeStateAsUpdate(server));
  const result = yDocToMapDocument(exported);
  exported.destroy();
  if (!result.ok) throw new Error(result.reason);
  return [...result.value.nodes].sort((a, b) => a.id - b.id).map((n) => n.label);
}

function structCount(doc: Y.Doc): number {
  return Y.decodeUpdate(Y.encodeStateAsUpdate(doc)).structs.length;
}

describe("createCollabDocumentSession の初回同期", () => {
  it.each([1, 2_000])(
    "受け取ってから書けば、clientID %i でも編集がサーバーの書き出しに出る",
    (clientId) => {
      const server = seededServer();
      const session = sessionFor(server);
      session.doc.clientID = clientId;
      connect(session, server);
      const received = session.readDocument()!;

      expect(session.pushLocalDocument(withNode(received, 2, { label: "EDITED" }))).toBe(true);
      session.flushPendingUpdates();

      expect(exportedLabels(server)).toEqual(["ルート", "EDITED"]);
      session.destroy();
    },
  );

  it("つなぎ直すと他者の変更が届き、投影を通知する", () => {
    const server = seededServer();
    const session = sessionFor(server);
    const listener = jest.fn<void, [MapDocumentV3]>();
    session.onRemoteOrUndoDocument(listener);
    connect(session, server);
    applyMapDocumentToYDoc(server, withNode(makeLargeDoc(2), 2, { label: "OTHER" }), "other");

    connect(session, server);

    expect(session.readDocument()?.nodes.find((n) => n.id === 2)?.label).toBe("OTHER");
    expect(listener.mock.calls.at(-1)?.[0].nodes.find((n) => n.id === 2)?.label).toBe("OTHER");
    session.destroy();
  });

  it("join を繰り返しても struct が増えない", () => {
    const server = seededServer();
    const before = structCount(server);
    for (let i = 0; i < 4; i++) {
      const session = sessionFor(server);
      connect(session, server);
      expect(session.pushLocalDocument(session.readDocument()!)).toBe(true);
      session.flushPendingUpdates();
      session.destroy();
    }
    expect(structCount(server)).toBe(before);
  });

  it("syncStatus は step2 の前は pending、空は empty、読める文書は ready を返す", () => {
    const empty = new Y.Doc();
    const session = sessionFor(empty);
    expect(session.syncStatus()).toBe("pending");
    connect(session, empty);
    expect(session.syncStatus()).toBe("empty");
    session.destroy();

    const server = seededServer();
    const seeded = sessionFor(server);
    connect(seeded, server);
    expect(seeded.syncStatus()).toBe("ready");
    seeded.requestSync(() => {});
    expect(seeded.syncStatus()).toBe("pending");
    seeded.destroy();

    const broken = new Y.Doc();
    broken.getMap("nodes").set("1", new Y.Map());
    const unreadable = sessionFor(broken);
    connect(unreadable, broken);
    expect(unreadable.syncStatus()).toBe("pending");
    unreadable.destroy();
  });

  it("step2 を受け取るまではリモートの更新を投影しない", () => {
    const server = seededServer();
    const session = sessionFor(server);
    const listener = jest.fn<void, [MapDocumentV3]>();
    session.onRemoteOrUndoDocument(listener);
    session.requestSync(() => {});

    session.handleMessage(encodeSyncUpdate(Y.encodeStateAsUpdate(server)), () => {});

    expect(listener).not.toHaveBeenCalled();
    expect(session.syncStatus()).toBe("pending");
    session.destroy();
  });

  it("受け取った文書への最初の編集は Undo できる", () => {
    const server = seededServer();
    const session = sessionFor(server);
    connect(session, server);

    session.pushLocalDocument(withNode(session.readDocument()!, 2, { label: "EDITED" }));

    expect(session.undo.canUndo()).toBe(true);
    expect(session.undo.undo()).toBe(true);
    expect(session.readDocument()?.nodes.find((n) => n.id === 2)?.label).toBe("ノード2");
    session.destroy();
  });
});
```

- [ ] **Step 3: RED を確認する**

Run: `cd client && npx jest src/services/collab/__tests__/collabDocumentSession.test.ts src/services/collab/__tests__/collabYjsProtocol.test.ts`
Expected: FAIL。`TypeError: ... isCollabSyncStep2 is not a function` と `TypeError: session.requestSync is not a function`(`syncStatus is not a function` を含む)。

- [ ] **Step 4: 実装する**

`collabYjsProtocol.ts` の `classifyCollabMessage` の後に追加する。

```ts
/** 受信が sync の step2（こちらの step1 への応答）か */
export function isCollabSyncStep2(data: Uint8Array): boolean {
  try {
    const decoder = decoding.createDecoder(data);
    if (decoding.readVarUint(decoder) !== MSG_SYNC) return false;
    return decoding.readVarUint(decoder) === syncProtocol.messageYjsSyncStep2;
  } catch {
    return false;
  }
}
```

`collabDocumentSession.ts`:

1. import に `encodeSyncStep1` と `isCollabSyncStep2` を足す。
2. `CollabDocumentSession` 型の前と中に追加し、`pushLocalDocument` のコメントを差し替える。

```ts
/** pending: 受け取り前か読めない内容 / empty: 受け取ったが空 / ready: 読める */
export type CollabSyncStatus = "pending" | "empty" | "ready";
```

```ts
  /** 受け取り済みを戻して自分の step1 を送る。接続のたびに呼ぶ */
  requestSync: (send: (data: Uint8Array) => void) => void;
  syncStatus: () => CollabSyncStatus;
  /** ローカル MapDocument を Yjs 正本へ。空の文書を作る書き込みは Undo 対象外、それ以外は自操作 Undo 対象 */
```

3. `initialPushDone` の宣言を次に置き換える。

```ts
  /** 今の接続で step2 を受け取ったか。受け取るまでリモートの更新を投影しない */
  let received = false;
```

4. `onDocUpdate` のリモートの分岐を置き換える。

```ts
    if (origin === COLLAB_REMOTE_WS_ORIGIN) {
      if (received) notifyProjection();
      return;
    }
```

5. `handleMessage` の sync の分岐を置き換える(適用の後に印を立てる)。

```ts
      if (kind === "sync") {
        const reply = handleCollabSyncMessage(doc, data);
        if (reply) send(reply);
        if (isCollabSyncStep2(data)) received = true;
        return;
      }
```

6. `handleMessage` の後に追加し、`pushLocalDocument` を置き換える。

```ts
    requestSync(send) {
      if (destroyed) return;
      received = false;
      send(encodeSyncStep1(doc));
    },

    syncStatus() {
      if (!received) return "pending";
      if (doc.getMap("meta").size === 0 && doc.getMap("nodes").size === 0) return "empty";
      return yDocToMapDocument(doc).ok ? "ready" : "pending";
    },

    pushLocalDocument(document) {
      if (destroyed) return false;
      pushingLocal = true;
      try {
        const origin = doc.getMap("meta").has("version")
          ? COLLAB_LOCAL_ORIGIN
          : COLLAB_INITIAL_LOCAL_ORIGIN;
        return applyMapDocumentToYDoc(doc, document, origin).ok;
      } finally {
        pushingLocal = false;
      }
    },
```

- [ ] **Step 5: GREEN を確認する**

Run: `cd client && npx jest src/services/collab src/domain/collab && npm run typecheck`
Expected: PASS

- [ ] **Step 6: Worker の契約テストを足す(最初から成功する)**

`collab-worker/tests/CollabRoom.test.ts` の末尾に追加する。`createRoom`・`openAs`・`exportBytes`・`encodeSyncStep1`・`encodeSyncUpdate`・`handleSyncMessage` は同じファイルにある。

```ts
describe("client が step1 を送って受け取ってから書く契約", () => {
  it.each([1, 2_000])(
    "seed の後の step1 に step2 が返り、差分の編集が export に出る（clientID %i）",
    async (clientId) => {
      const { admin, open } = createRoom();
      const seed = new Y.Doc();
      seed.clientID = 1_000;
      const node = new Y.Map<unknown>();
      seed.getMap<Y.Map<unknown>>("nodes").set("1", node);
      node.set("label", "child");
      await expect(admin("seed", "POST", Y.encodeStateAsUpdate(seed))).resolves.toMatchObject({ status: 204 });
      const socket = await openAs(open, "client");
      const doc = new Y.Doc();
      doc.clientID = clientId;

      socket.message(encodeSyncStep1(doc));
      expect(socket.send).toHaveBeenCalledTimes(1);
      handleSyncMessage(doc, socket.send.mock.calls[0]![0]);
      const before = Y.encodeStateVector(doc);
      doc.getMap<Y.Map<unknown>>("nodes").get("1")!.set("label", "EDITED");
      socket.message(encodeSyncUpdate(Y.encodeStateAsUpdate(doc, before)));

      const exported = new Y.Doc();
      Y.applyUpdate(exported, await exportBytes(admin));
      expect(exported.getMap<Y.Map<unknown>>("nodes").get("1")!.get("label")).toBe("EDITED");
      seed.destroy();
      doc.destroy();
      exported.destroy();
    },
  );
});
```

Run: `cd collab-worker && npm test && npm run typecheck`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add client/src/services/collab collab-worker/tests/CollabRoom.test.ts
git commit -m "fix(collab): client が step1 を送り、受け取り状態を判定できるようにする"
```

---

### Task 2: 接続中の編集ロック(history / layout / nodes)

**Files:**
- Modify: `client/src/hooks/useMapHistory.ts`
- Modify: `client/src/hooks/useNodeLayoutState.ts`
- Modify: `client/src/hooks/useNodes.ts`
- Test: `client/src/hooks/__tests__/useMapHistory.test.ts`
- Create: `client/src/hooks/__tests__/useNodesEditLock.test.ts`

**Interfaces:**
- Consumes: 既存の `cancelMapHistoryGroup(history)`
- Produces:
  - `useMapHistory().setEditLocked(locked: boolean): void` / `isEditLocked(): boolean`
  - `useNodeLayoutState().setEditLocked` / `isEditLocked`(同じ型)
  - `useNodes().setEditLocked(locked: boolean): void`(参照は安定)

- [ ] **Step 1: useMapHistory の失敗するテストを足す**

`useMapHistory.test.ts` の `describe` の中の末尾に追加する(`a`〜`d` は既存)。

```ts
  it("ロック中は編集を受け付けず、状態・履歴・世代を変えない", () => {
    const onContentCommitted = jest.fn();
    const { result } = renderHook(() => useMapHistory(a, { onContentCommitted }));
    act(() => {
      result.current.commit(b);
      result.current.commit(c);
      result.current.undo();
    });
    onContentCommitted.mockClear();
    const revision = result.current.getContentRevision();

    act(() => {
      result.current.setEditLocked(true);
      expect(result.current.isEditLocked()).toBe(true);
      expect(result.current.commit(d)).toBe(false);
      expect(result.current.preview(d)).toBe(false);
      expect(result.current.undo()).toBe(false);
      expect(result.current.redo()).toBe(false);
      expect(result.current.beginGroup().isActive()).toBe(false);
    });

    expect(result.current.present).toEqual(b);
    expect(result.current.getContentRevision()).toBe(revision);
    expect(result.current.canUndo).toBe(true);
    expect(result.current.canRedo).toBe(true);
    expect(onContentCommitted).not.toHaveBeenCalled();
  });

  it("ロック中も reset は反映し、解除後は編集できる", () => {
    const { result } = renderHook(() => useMapHistory(a));
    act(() => {
      result.current.setEditLocked(true);
      result.current.reset(b);
    });
    expect(result.current.present).toEqual(b);

    act(() => {
      result.current.setEditLocked(false);
      expect(result.current.commit(c)).toBe(true);
    });
    expect(result.current.present).toEqual(c);
  });

  it("ロックした時点で進行中のグループを取り消し、lease を無効にする", () => {
    const { result } = renderHook(() => useMapHistory(a));
    act(() => {
      const lease = result.current.beginGroup();
      result.current.preview(b);
      result.current.setEditLocked(true);
      expect(lease.isActive()).toBe(false);
      lease.finish();
    });
    expect(result.current.present).toEqual(a);
    expect(result.current.canUndo).toBe(false);
  });
```

- [ ] **Step 2: useNodes の失敗するテストを書く**

`useNodesEditLock.test.ts` を作る。

```ts
import { act, renderHook } from "@testing-library/react";
import { useNodes } from "@/hooks/useNodes";
import { planNodeSplit } from "@/domain/nodes/nodeSplit";
import { planNodeMerge } from "@/domain/nodes/nodeMerge";
import { createTestNode } from "@/testing/createTestNode";
import type { MapViewSnapshot } from "@/types/mapViewSnapshot";

const snapshot: MapViewSnapshot = {
  viewport: { offsetX: 0, offsetY: 0, scale: 1 },
  selectedNodeId: 1,
  selectedNodeIds: [1],
  focusRootId: null,
  collapsedNodeIds: [],
  resolutionMode: "all",
  autoResolutionLevel: "all",
};

const guard = {
  learningActive: true,
  playingPresentation: false,
  selectedNodeIds: [1],
  isProtectedMode: false,
  hasConflict: false,
  isExternallyDeleted: false,
};

/** 関連線・グループ・ツアーと、Undo / Redo の両方がある文書を作る */
function setup() {
  const { result } = renderHook(() => useNodes());
  act(() => {
    result.current.replaceMap({
      layoutMode: "manual",
      nodes: [
        createTestNode({ id: 1, label: "根" }),
        createTestNode({ id: 2, parentId: 1, x: 200, label: "子a,子b" }),
        createTestNode({ id: 3, parentId: 1, x: 200, y: 200, label: "子c" }),
      ],
    });
  });
  act(() => {
    result.current.addRelation(2, 3);
    result.current.addGroup([2, 3], "組");
    result.current.createTour("案内");
    result.current.addTourStep(snapshot, "s1");
    result.current.updateNodeLabel(3, "子c2");
  });
  act(() => {
    result.current.undo();
  });
  return result;
}

describe("useNodes の編集ロック", () => {
  it("ロック中は文書を変える公開関数が状態を変えず、結果を返すものは失敗を返す", () => {
    const result = setup();
    const relationId = result.current.relations![0]!.id;
    const groupId = result.current.groups![0]!.id;
    const visible: ReadonlySet<number> = new Set([1, 2, 3]);
    const splitPlan = planNodeSplit(result.current.getCurrentState().nodes, 2, ",", visible);
    const mergePlan = planNodeMerge(result.current.getCurrentState().nodes, [2, 3], 2, " ", visible, "m1");
    const before = result.current.getCurrentState();
    const revision = result.current.getContentRevision();

    act(() => {
      result.current.setEditLocked(true);
    });

    act(() => {
      const n = result.current;
      const failures = [
        n.addRelation(1, 3),
        n.removeRelation(relationId),
        n.updateRelation(relationId, { directed: true }),
        n.addGroup([1, 2]),
        n.removeGroup(groupId),
        n.updateGroupLabel(groupId, "新"),
        n.createTour("別"),
        n.removeTour(),
        n.setTourTitle("別"),
        n.addTourStep(snapshot, "s2"),
        n.removeTourStep("s1"),
        n.reorderTourStep(0, 0),
        n.overwriteTourStepSnapshot("s1", snapshot),
        n.setTourStepCaption("s1", "説明"),
        n.revealLearnNode(1, { ...guard, revealedNodeIds: new Set<number>() }),
        n.resetLearnProgress(guard),
        n.replaceLearnCards([{ id: "c1", prompt: "問", answer: "答", sourceNodeIds: [1] }]),
        n.generateLearnReviewCards(guard),
        n.applyTask(1, undefined, { completed: true }),
        n.applyCustomAttribute(1, null, null, { name: "数", type: "number", value: 1 }),
        n.applyAiProposals([]),
        n.applyAiStructureProposals([], visible, "m1"),
        n.addNodeLink(1, "https://example.com"),
        n.addNodeTag(1, "札"),
        n.addNodeSource(1, { title: "本" }),
        n.addNodeMapLink(1, "m1", { targetMapId: "m2" }),
        n.insertForest([{ label: "森", parentIndex: null }], { kind: "root" }),
        n.reorderSibling(2, { kind: "step", direction: "down" }, visible),
        n.changeNodeIndent(3, "indent", visible),
        n.insertParentNode(2, visible),
        n.splitNode(2, ",", visible, splitPlan),
        n.mergeNodes([2, 3], 2, " ", visible, mergePlan, "m1"),
        n.moveBranch(3, 2),
        n.deleteNodeOnly(2, visible),
        n.setNodeLayoutPinned(2, true),
        n.setBranchLayout(1, "tb"),
      ];
      expect(failures.map((outcome) => outcome.ok)).toEqual(failures.map(() => false));

      const rejected = [
        n.updateNodeLabel(1, "変"),
        n.updateNodeLabels(new Map([[1, "変"]])),
        n.setLabelFontSize(1, 24),
        n.toggleLabelBold(1),
        n.toggleLabelUnderline(1),
        n.setNodeIcon(1, "★"),
        n.setNodeKind(1, "idea"),
        n.updateNodeImportance(1, "high"),
        n.updateNodesImportance([1, 2], "high"),
        n.attachIllustration(1, "data:image/png;base64,AA=="),
        n.removeIllustration(1),
        n.previewNodeNote(1, "メモ"),
        n.removeNodeLink(1, "https://example.com"),
        n.removeNodeTag(1, "札"),
        n.removeNodeSource(1, 0),
        n.removeNodeMapLink(1, { targetMapId: "m2" }),
        n.commitManualNodes([createTestNode({ id: 1, x: 9 })]),
        n.toggleNodeEditLock(1),
        n.lockNodeSubtree(1),
        n.unlockNodeSubtree(1),
        n.movePinnedNode(1, 5, 5),
        n.finalizePinnedNodeMove(),
        n.connectNodes(2, 3),
        n.commitNodeResize(1, { x: 0, y: 0, width: 300, height: 300 }),
        n.undo(),
        n.redo(),
      ];
      expect(rejected).toEqual(rejected.map(() => false));

      expect(n.addChildNode(1)).toBeNull();
      expect(n.addSiblingNode(2)).toBeNull();
      expect(n.duplicateSubtree(2)).toBeNull();
      expect(n.pasteSubtree({ nodes: [createTestNode({ id: 1 })], rootId: 1 })).toBeNull();
      expect(n.insertSubtree([createTestNode({ id: 1 })], 1, null)).toBeNull();

      n.addNode(10, 10);
      n.moveNode(1, 50, 50);
      n.deleteNode(2);
      n.setLayoutMode("auto");
      n.setTreeDirection("tb");
      n.setLayoutSpacing({ childGap: 120, siblingGap: 80 });
      n.setLayoutStyle("radial");
      n.beginNodeResize(1);
      n.previewNodeResize(1, { x: 0, y: 0, width: 300, height: 300 });
      n.beginMoveHistory().finish();
    });

    expect(result.current.getCurrentState()).toBe(before);
    expect(result.current.getContentRevision()).toBe(revision);
  });

  it("解除後は編集できる", () => {
    const result = setup();
    act(() => {
      result.current.setEditLocked(true);
      result.current.setEditLocked(false);
    });
    act(() => {
      expect(result.current.updateNodeLabel(1, "変")).toBe(true);
    });
    expect(result.current.nodes[0]?.label).toBe("変");
  });
});
```

引数が型に合わない場合は、`types/` の定義に合わせて値だけを直す(検証する関数は減らさない)。

- [ ] **Step 3: RED を確認する**

Run: `cd client && npx jest src/hooks/__tests__/useMapHistory.test.ts src/hooks/__tests__/useNodesEditLock.test.ts`
Expected: FAIL。`TypeError: result.current.setEditLocked is not a function`

- [ ] **Step 4: useMapHistory を実装する**

`nextTokenRef` の後に追加する。

```ts
  // 共同編集の接続中は true。文書の変更はすべてここを通るので、この 1 か所で止める
  const editLockedRef = useRef(false);
```

`transition` の先頭に足す。

```ts
      if (editLockedRef.current) return false;
```

`beginGroup` の先頭に足す。

```ts
    if (editLockedRef.current) {
      return { isActive: () => false, finish: () => {}, cancel: () => {} };
    }
```

`beginGroup` の後に追加し、戻り値に `setEditLocked` と `isEditLocked` を足す。

```ts
  // ロックする時点で進行中のグループ（ドラッグ・リサイズ・入力中のメモ）は取り消す
  const setEditLocked = useCallback((locked: boolean) => {
    editLockedRef.current = locked;
    if (locked && historyRef.current.groupStart !== null) {
      apply(cancelMapHistoryGroup(historyRef.current), false);
    }
  }, [apply]);
  const isEditLocked = useCallback(() => editLockedRef.current, []);
```

- [ ] **Step 5: useNodeLayoutState を実装する**

1. `useMapHistory` の分割代入に `setEditLocked`、`isEditLocked` を足し、戻り値と `UseNodeLayoutStateReturn` にも足す。

```ts
  // 共同編集の接続中の編集ロック
  setEditLocked: (locked: boolean) => void;
  isEditLocked: () => boolean;
```

2. `commit` の戻り値を見ずに true を返すので、`applyNonStructuralChange`、`applyNonStructuralPreview`、`applyManualMove`、`applyTreeChange`、`applyStateChange`、`applyPinnedCoordinateMove`、`relayoutAfterPinnedMove` の 7 つの先頭に次を足し、各依存配列に `isEditLocked` を足す。

```ts
    if (isEditLocked()) return false;
```

3. `setBranchLayout` の先頭に足し、依存配列に `isEditLocked` を足す。

```ts
    if (isEditLocked()) return { ok: false, reason: "invalid" } as const;
```

- [ ] **Step 6: useNodes を実装する**

1. `useNodeLayoutState` の分割代入に `setEditLocked`、`isEditLocked` を足す。`UseNodesReturn` と戻り値に `setEditLocked` を足す。

```ts
  // 共同編集の接続中は文書の変更を止める（replaceMap は止めない）
  setEditLocked: (locked: boolean) => void;
```

2. `isNodeMutationBlocked` を置き換える(`setNodeLayoutPinned` と `setBranchLayout` が `invalid` を返すようになる)。

```ts
  const isNodeMutationBlocked = useCallback(
    () => isNodeOpBlocked() || isNodeResizeInProgress() || isEditLocked(),
    [isNodeOpBlocked, isNodeResizeInProgress, isEditLocked],
  );
```

3. `addNodeLink`、`addNodeTag`、`addNodeSource`、`addNodeMapLink` は拒否されても成功を返すので、4 つとも次の形にする(`addNodeMapLink` も同じ 2 行)。

```ts
    if (!applyNonStructuralChange(() => result.nodes)) return { ok: false, reason: "locked" };
    return { ok: true };
```

`addNode` の型と呼び出し元は変えない(拒否時の戻り値は現状の「関連線の選択中」と同じ)。

- [ ] **Step 7: GREEN を確認する**

Run: `cd client && npx jest src/hooks && npm run typecheck`
Expected: PASS

- [ ] **Step 8: Commit**

```bash
git add client/src/hooks
git commit -m "feat(collab): 文書の編集を止めるロックを履歴に追加する"
```

---

### Task 3: MapEditor へのロックの反映と表示

**Files:**
- Modify: `client/src/domain/collab/collabMessages.ts`
- Modify: `client/src/components/map/MapEditor.tsx`
- Create: `client/src/components/map/__tests__/MapEditorCollabLock.test.tsx`

**Interfaces:**
- Consumes: `useNodes().setEditLocked(locked: boolean): void`(Task 2)、既存の `collab.onLeaveCollab()`
- Produces: `COLLAB_MESSAGES.lockedWhileConnecting` / `lockedWhileReconnecting` / `lockedAfterError` / `leaveWhileLocked`、`data-testid="collab-lock-status"`

- [ ] **Step 1: 失敗するテストを書く**

```tsx
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { MapEditor } from "@/components/map/MapEditor";
import {
  mockNodePointerHandlers,
  mockStageHandlers,
  pointer,
  renderReady,
  resetMapStageTestRuntime,
} from "@/components/map/testing/mapStageTestRuntime";
import { COLLAB_MESSAGES } from "@/domain/collab/collabMessages";
import type { CollabSessionUi } from "@/domain/collab/collabSessionUi";
import { createEmptyMapLibraryMeta } from "@/domain/mapLibrary/mapLibraryMeta";
import { createTestStorageSession } from "@/testing/createTestStorageSession";
import type { MapDocumentV3 } from "@/types/mapDocument";

jest.mock("pixi.js", () => {
  const runtime = jest.requireActual<typeof import("@/components/map/testing/mapStageTestRuntime")>(
    "@/components/map/testing/mapStageTestRuntime",
  );
  return runtime.createMockPixiModule();
});

jest.mock("@/services/illustration/illustrationGeneration", () => {
  const actual = jest.requireActual("@/services/illustration/illustrationGeneration");
  return { ...actual, generateIllustrationThumbnail: jest.fn() };
});

jest.mock("@/services/imageExport/mapTextMeasurement", () => ({
  createMapTextMeasurer: () => (text: string) => text.length * 8,
}));

const active: CollabSessionUi = { status: "active", sessionId: "s1", role: "owner" };
const connecting: CollabSessionUi = { status: "connecting" };
const reconnecting: CollabSessionUi = { status: "reconnecting", sessionId: "s1", since: 1 };

let mockCollabSession: CollabSessionUi = active;
const mockPushLocalDocumentJson = jest.fn((_documentJson: string) => true);
const mockOnLeaveCollab = jest.fn(async () => ({ ok: true as const, value: undefined }));
let capturedOnYjsDocument: ((document: MapDocumentV3) => void) | undefined;

jest.mock("@/hooks/useMapEditorCollab", () => ({
  useMapEditorCollab: (options: { onYjsDocument?: (document: MapDocumentV3) => void }) => {
    capturedOnYjsDocument = options.onYjsDocument;
    return {
      collabSession: mockCollabSession,
      participants: [],
      participantsState: "ready" as const,
      remoteSelections: new Map<string, readonly number[]>(),
      remoteViewports: new Map<string, { x: number; y: number }>(),
      notice: null,
      noticeSequence: 0,
      startDisabledReason: null,
      canYjsUndo: false,
      canYjsRedo: false,
      yjsUndo: () => false,
      yjsRedo: () => false,
      pushLocalDocumentJson: mockPushLocalDocumentJson,
      onStartCollab: async () => ({ ok: true as const, value: { sessionId: "s1" } }),
      onLeaveCollab: mockOnLeaveCollab,
      onEndCollab: async () => ({ ok: true as const, value: undefined }),
      onRetryCollab: async () => ({ ok: true as const, value: { sessionId: "s1" } }),
      clearNotice: jest.fn(),
    };
  },
}));

const baseNodesJson = JSON.stringify({
  version: 3,
  layoutMode: "manual",
  nodes: [
    { id: 1, parentId: null, label: "ルート", importance: "high", x: 100, y: 100, width: 100, height: 60 },
  ],
});

function editorProps(): ComponentProps<typeof MapEditor> {
  const storage = createTestStorageSession({ initialJson: baseNodesJson });
  return {
    mapId: storage.session.mapId,
    mapName: "テスト",
    storageSession: storage.session,
    storageMode: "persistent",
    mapControls: null,
    exportButtonRef: { current: null },
    mapMoveTargets: [],
    libraryMeta: createEmptyMapLibraryMeta(),
    onMoveBranchToMap: () => ({ ok: true, remounted: false, notice: null, saveRetryNotice: null }),
    onExtractBranchToNewMap: () => ({ ok: true, remounted: false, notice: null, saveRetryNotice: null }),
    shortcutsEnabled: true,
    dialogMouseClickedAtRef: { current: null },
    pendingNavigation: null,
    onConsumePendingNavigation: () => {},
    onSwitchToMapTarget: () => {},
    brokenLinksDialogRequest: 0,
    onBrokenLinksDialogClosed: () => {},
    shareSession: { userId: "u1", email: "a@example.com", displayName: null },
    shareSessionStatus: "ready",
    shareDialogOpen: false,
    onShareDialogOpenChange: () => {},
    onShareRequest: () => {},
    onShareLogin: () => {},
  };
}

beforeEach(() => {
  resetMapStageTestRuntime();
  mockCollabSession = active;
  mockPushLocalDocumentJson.mockClear();
  mockOnLeaveCollab.mockClear();
  capturedOnYjsDocument = undefined;
  globalThis.fetch = jest.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ ok: true, value: [] }),
  })) as unknown as typeof fetch;
});

afterEach(() => {
  // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
  delete (globalThis as { fetch?: typeof fetch }).fetch;
});

async function renderEditor() {
  const props = editorProps();
  const view = await renderReady(<MapEditor {...props} />);
  await waitFor(() => expect(mockPushLocalDocumentJson).toHaveBeenCalled());
  const switchTo = async (session: CollabSessionUi) => {
    mockCollabSession = session;
    await act(async () => {
      view.rerender(<MapEditor {...props} />);
    });
  };
  return { switchTo };
}

/** active に戻るたびの開始時 push から、今の文書を読む */
function pushedDocument(): MapDocumentV3 {
  return JSON.parse(mockPushLocalDocumentJson.mock.calls.at(-1)![0]) as MapDocumentV3;
}

function startDrag() {
  act(() => {
    mockNodePointerHandlers.at(-1)?.pointerdown?.(pointer(120, 130));
    mockStageHandlers.pointermove?.(pointer(240, 250));
  });
}

function endDrag() {
  act(() => {
    mockStageHandlers.pointerup?.(pointer(240, 250));
  });
}

describe("MapEditor の接続中の編集ロック", () => {
  it.each([
    ["connecting", connecting, COLLAB_MESSAGES.lockedWhileConnecting],
    ["reconnecting", reconnecting, COLLAB_MESSAGES.lockedWhileReconnecting],
  ])("%s は inert の外に状態を出し、ドラッグで文書が変わらない", async (_name, session, message) => {
    const { switchTo } = await renderEditor();
    await switchTo(session);

    const status = screen.getByTestId("collab-lock-status");
    expect(status.querySelector('[role="status"]')).toHaveTextContent(message);
    expect(status.closest("[inert]")).toBeNull();
    const leave = screen.queryByRole("button", { name: COLLAB_MESSAGES.leaveWhileLocked });
    if (session.status === "reconnecting") {
      fireEvent.click(leave!);
      expect(mockOnLeaveCollab).toHaveBeenCalledTimes(1);
    } else {
      expect(leave).toBeNull();
    }

    startDrag();
    endDrag();
    await switchTo(active);

    expect(screen.queryByTestId("collab-lock-status")).not.toBeInTheDocument();
    expect(pushedDocument().nodes[0]?.x).toBe(100);
  });

  it("ドラッグ中に切断すると位置が戻り、再接続の投影が反映される", async () => {
    const { switchTo } = await renderEditor();
    startDrag();
    await switchTo(reconnecting);
    endDrag();
    await switchTo(active);
    expect(pushedDocument().nodes[0]?.x).toBe(100);

    await switchTo(reconnecting);
    act(() => {
      capturedOnYjsDocument?.({
        version: 3,
        layoutMode: "manual",
        nodes: [
          { id: 1, parentId: null, label: "リモート更新", importance: "high", x: 120, y: 140, width: 100, height: 60 },
        ],
      });
    });
    await switchTo(active);
    act(() => {
      mockNodePointerHandlers.at(-1)?.pointerdown?.(pointer(140, 160));
      mockStageHandlers.pointerup?.(pointer(140, 160));
    });
    fireEvent.click(screen.getByRole("button", { name: "枝を複製" }));
    expect(pushedDocument().nodes[0]?.label).toBe("リモート更新");
  });

  it("切断中のツールバーの Undo は文書を変えない", async () => {
    const { switchTo } = await renderEditor();
    startDrag();
    endDrag();
    await switchTo(reconnecting);
    for (const button of screen.getAllByRole("button", { name: /元に戻す/ })) {
      fireEvent.click(button);
    }
    await switchTo(active);
    expect(pushedDocument().nodes[0]?.x).not.toBe(100);
  });

  it("error は inert の外から退出でき、編集ロックは解ける", async () => {
    const { switchTo } = await renderEditor();
    await switchTo(reconnecting);
    await switchTo({ status: "error", error: "connection-error" });
    const status = screen.getByTestId("collab-lock-status");
    expect(status).toHaveTextContent(COLLAB_MESSAGES.lockedAfterError);
    const leave = screen.getByRole("button", { name: COLLAB_MESSAGES.leaveWhileLocked });
    expect(leave.closest("[inert]")).toBeNull();
    fireEvent.click(leave);
    expect(mockOnLeaveCollab).toHaveBeenCalledTimes(1);
    startDrag();
    endDrag();
    await switchTo(active);
    expect(pushedDocument().nodes[0]?.x).not.toBe(100);
  });
});
```

- [ ] **Step 2: RED を確認する**

Run: `cd client && npx jest src/components/map/__tests__/MapEditorCollabLock.test.tsx`
Expected: FAIL。`Unable to find an element by: [data-testid="collab-lock-status"]` と、ドラッグ中の切断の `Expected: 100` / `Received: 220`。「切断中のツールバーの Undo」は回帰の固定で、最初から成功してよい。

- [ ] **Step 3: 実装する**

`collabMessages.ts` の `blockedWhileReconnecting` の後に追加する。

```ts
  /** 接続中の編集ロックの表示 */
  lockedWhileConnecting: "接続中は編集できません。",
  lockedWhileReconnecting: "再接続中は編集できません。",
  lockedAfterError: "接続エラーのため編集できません。",
  leaveWhileLocked: "共同編集をやめる",
```

`MapEditor.tsx`:

1. `useNodes` の分割代入に `setEditLocked` を足す。
2. `const collabInputBlocked = ...` の行の後に追加する(`useLayoutEffect` と `COLLAB_MESSAGES` が未 import なら足す)。

```tsx
  // useNodes は collab より前に呼ぶので、ロックは状態が決まってから反映する
  const collabStatus = collab.collabSession.status;
  const collabEditLocked = collabStatus === "connecting" || collabStatus === "reconnecting";
  useLayoutEffect(() => {
    setEditLocked(collabEditLocked);
  }, [collabEditLocked, setEditLocked]);
  // 根が inert になる状態の表示。error は編集ロックしないが、退出するまで画面は inert
  const collabBlockedNotice = collabStatus === "connecting"
    ? COLLAB_MESSAGES.lockedWhileConnecting
    : collabStatus === "reconnecting"
      ? COLLAB_MESSAGES.lockedWhileReconnecting
      : collabStatus === "error"
        ? COLLAB_MESSAGES.lockedAfterError
        : null;
```

3. `{collab.notice ? (` の直前(根の `inert` の外)に追加する。

```tsx
      {collabBlockedNotice ? (
        <div
          data-testid="collab-lock-status"
          className="fixed left-1/2 top-2 z-50 flex -translate-x-1/2 items-center gap-2 rounded border border-neutral-300 bg-white px-3 py-1 text-sm text-neutral-900 shadow"
        >
          <span role="status">{collabBlockedNotice}</span>
          {collabStatus !== "connecting" ? (
            <button
              type="button"
              className="rounded-md bg-zinc-100 px-2 py-0.5 text-sm text-zinc-700"
              onClick={() => {
                void collab.onLeaveCollab();
              }}
              onKeyDown={preventRepeatedActivationClick}
            >
              {COLLAB_MESSAGES.leaveWhileLocked}
            </button>
          ) : null}
        </div>
      ) : null}
```

根の `inert` の条件は変えない(「画面の `inert` と退出」)。`preventRepeatedActivationClick` は `MapEditor.tsx` で import 済み。

- [ ] **Step 4: GREEN を確認する**

Run: `cd client && npx jest src/components/map src/app && npm run typecheck`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add client/src/components/map client/src/domain/collab/collabMessages.ts
git commit -m "feat(collab): 接続中と再接続中は編集を止めて表示する"
```

---

### Task 4: 準備完了まで active にしない・タイムアウト・再発行の修正

**Files:**
- Modify: `client/src/domain/collab/collabRoomPolicy.ts`
- Modify: `client/src/hooks/useMapEditorCollab.ts`
- Test: `client/src/hooks/__tests__/useMapEditorCollab.test.tsx`

**Interfaces:**
- Consumes: `document.requestSync(send)`、`document.syncStatus(): "pending" | "empty" | "ready"`(Task 1)、`CollabConnectionState`
- Produces: `COLLAB_SYNC_TIMEOUT_MS = 30_000`。hook の戻り値の型は変えない

- [ ] **Step 1: 既存のモック session を広げる**

`mockEncodeEndUpdate` の後に追加する。

```ts
const mockRequestSync = jest.fn<void, [(data: Uint8Array) => void]>();
const mockSyncStatus = jest.fn<"pending" | "empty" | "ready", []>(() => "ready");
```

`mockCreateCollabDocumentSession` の返すオブジェクトに足す。

```ts
  requestSync: mockRequestSync,
  syncStatus: mockSyncStatus,
```

- [ ] **Step 2: 失敗するテストを足す**

import に `import { COLLAB_SYNC_TIMEOUT_MS } from "@/domain/collab/collabRoomPolicy";` を足し(既存の同じ import にまとめる)、ファイル末尾に追加する。

```ts
describe("useMapEditorCollab の初回同期", () => {
  const readyDocument: MapDocumentV3 = { version: 3, layoutMode: "manual", nodes: [] };

  beforeEach(() => {
    jest.useFakeTimers();
    mockSyncStatus.mockReset().mockReturnValue("pending");
    mockRequestSync.mockReset();
    mockReadDocument.mockReset().mockReturnValue(readyDocument);
    mockHandleMessage.mockReset();
  });

  afterEach(() => {
    mockSyncStatus.mockReset().mockReturnValue("ready");
    jest.useRealTimers();
  });

  const flush = () => act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

  async function setup(overrides: Partial<UseMapEditorCollabOptions> = {}) {
    const transport = createTransport();
    const api = createApi();
    const onYjsDocument = jest.fn();
    const rendered = renderHook(() => useMapEditorCollab({
      viewportFrameStore: emptyViewportFrameStore,
      mapId: "m1",
      shareSession: { userId: "u1", email: "a@example.com", displayName: null },
      getDocumentJson: () => "{}",
      getSharedMapId: () => null,
      getStartGuard: () => baseGuard,
      createTransport: () => transport,
      nowMs: () => 1_000_000,
      onYjsDocument,
      api,
      ...overrides,
    }));
    if (overrides.joinToken) {
      await waitFor(() => expect(transport.handlers.onOpen).toBeDefined());
    } else {
      await act(async () => {
        await rendered.result.current.onStartCollab();
      });
    }
    const receive = () => act(() => {
      transport.handlers.onMessage?.(new Uint8Array([1]));
    });
    /** ticket 受理（最初の受信） */
    const open = () => {
      act(() => {
        transport.handlers.onOpen?.();
      });
      receive();
    };
    const close = () => act(() => {
      transport.handlers.onClose?.();
    });
    const advance = (ms: number) => act(() => {
      jest.advanceTimersByTime(ms);
    });
    return { ...rendered, transport, api, onYjsDocument, open, receive, close, advance };
  }

  it("step2 前は active にせず、step1 を 1 回送り、active の適用は 1 回にする", async () => {
    const t = await setup();
    t.open();
    expect(mockRequestSync).toHaveBeenCalledTimes(1);
    expect(t.result.current.collabSession.status).toBe("connecting");
    expect(t.onYjsDocument).not.toHaveBeenCalled();

    mockSyncStatus.mockReturnValue("ready");
    t.receive();
    t.receive();

    expect(t.result.current.collabSession.status).toBe("active");
    expect(t.onYjsDocument).toHaveBeenCalledTimes(1);
  });

  it("空のルームは、所有者なら active にする", async () => {
    mockReadDocument.mockReturnValue(null);
    const t = await setup();
    mockSyncStatus.mockReturnValue("empty");
    t.open();
    expect(t.result.current.collabSession.status).toBe("active");
  });

  it("空のルームは、参加者なら内容が届くまで待つ", async () => {
    const t = await setup({ joinToken: "invite" });
    mockSyncStatus.mockReturnValue("empty");
    t.open();
    expect(t.result.current.collabSession.status).toBe("connecting");

    mockSyncStatus.mockReturnValue("ready");
    t.receive();
    expect(t.result.current.collabSession.status).toBe("active");
  });

  it("初回の準備完了が 30 秒で来なければ error にしてタイマーを残さない", async () => {
    const t = await setup();
    t.open();
    t.advance(COLLAB_SYNC_TIMEOUT_MS - 1);
    expect(t.result.current.collabSession.status).toBe("connecting");
    t.advance(1);
    expect(t.result.current.collabSession).toEqual({ status: "error", error: "connection-error" });
    expect(t.result.current.notice?.kind).toBe("error");
    expect(mockDocumentSessionDestroy).toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);

    // エラー後は退出して idle に戻れる（画面の inert が解ける）
    await act(async () => {
      await t.result.current.onLeaveCollab();
    });
    expect(t.result.current.collabSession.status).toBe("idle");
  });

  it("step2 前の切断は 30 秒を数え直さず、reconnecting 中でも error にする", async () => {
    const t = await setup();
    t.open();
    t.advance(20_000);
    t.close();
    await flush();
    t.open();
    expect(t.result.current.collabSession.status).toBe("reconnecting");
    t.advance(COLLAB_SYNC_TIMEOUT_MS - 20_000);
    expect(t.result.current.collabSession).toEqual({ status: "error", error: "connection-error" });
    expect(jest.getTimerCount()).toBe(0);
  });

  it("準備完了後の再接続はタイムアウトで破棄せず、次の step2 で 1 回だけ active にする", async () => {
    const t = await setup();
    mockSyncStatus.mockReturnValue("ready");
    t.open();
    mockSyncStatus.mockReturnValue("pending");
    t.close();
    await flush();
    t.open();
    t.advance(COLLAB_SYNC_TIMEOUT_MS + 1_000);
    expect(t.result.current.collabSession).toMatchObject({ status: "reconnecting", since: 1_000_000 });
    expect(mockRequestSync).toHaveBeenCalledTimes(2);

    mockSyncStatus.mockReturnValue("ready");
    t.receive();
    t.receive();
    expect(t.result.current.collabSession.status).toBe("active");
    expect(t.onYjsDocument).toHaveBeenCalledTimes(2);
  });

  it("再接続で step2 が遅れてもチケットの再発行は 1 回", async () => {
    const t = await setup();
    mockSyncStatus.mockReturnValue("ready");
    t.open();
    mockSyncStatus.mockReturnValue("pending");
    t.close();
    await flush();
    await flush();
    t.open();
    await flush();
    expect(t.api.reissueTicket).toHaveBeenCalledTimes(1);
  });

  it("error の後に close が来ても失敗は 1 回と数え、接続の失敗では再試行する", async () => {
    const t = await setup();
    mockSyncStatus.mockReturnValue("ready");
    t.open();
    const { onError, onClose } = t.transport.handlers;
    act(() => {
      onError?.("failed");
    });
    act(() => {
      onClose?.();
    });
    await flush();
    expect(t.api.reissueTicket).toHaveBeenCalledTimes(1);

    t.close();
    await flush();
    expect(t.api.reissueTicket).toHaveBeenCalledTimes(2);
  });

  it("再発行が通信エラーで例外になっても 2 秒後にやり直す", async () => {
    const t = await setup();
    mockSyncStatus.mockReturnValue("ready");
    t.open();
    jest.mocked(t.api.reissueTicket).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    t.close();
    await flush();
    t.advance(2_000);
    await flush();
    expect(t.api.reissueTicket).toHaveBeenCalledTimes(2);
  });

  it("退出の API が例外なら、失敗を返して退出せず通知する", async () => {
    const t = await setup();
    mockSyncStatus.mockReturnValue("ready");
    t.open();
    jest.mocked(t.api.leaveSession).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    let outcome: unknown;
    await act(async () => {
      outcome = await t.result.current.onLeaveCollab();
    });
    expect(outcome).toEqual({ ok: false, reason: "connection-error" });
    expect(t.result.current.collabSession.status).toBe("active");
    expect(t.result.current.notice?.kind).toBe("error");
  });

  it("準備完了前にアンマウントしてもタイマーが残らない", async () => {
    const t = await setup();
    t.open();
    t.unmount();
    expect(jest.getTimerCount()).toBe(0);
  });
});
```

- [ ] **Step 3: RED を確認する**

Run: `cd client && npx jest src/hooks/__tests__/useMapEditorCollab.test.tsx`
Expected: 追加したテストが FAIL。`Expected number of calls: 1 Received number of calls: 0`(`mockRequestSync`)、`Expected: "connecting" Received: "active"`、再発行の回数の超過。既存のテストは PASS。

- [ ] **Step 4: 定数を足す**

`collabRoomPolicy.ts` の `COLLAB_EMPTY_ROOM_TTL_MS` の後に追加する。

```ts
/**
 * 初回の同期（Worker の step2 の受け取り）を待つ時間。2 MiB の受信を遅い回線でも待つ。
 * client だけの値（Worker に対応する定数は無い）。
 */
export const COLLAB_SYNC_TIMEOUT_MS = 30_000;
```

- [ ] **Step 5: hook を実装する**

1. import に `COLLAB_SYNC_TIMEOUT_MS` を足す(`knownTerminalCloseReason` と同じ import)。
2. `const [canYjsRedo, ...]` の後に追加する。

```ts
  /** 再接続の失敗回数。接続の試行ごとに 1 回だけ増やし、チケットを再発行する */
  const [reconnectFailures, setReconnectFailures] = useState(0);
```

3. `attachWs` の `let terminalCloseReason ...` の後に追加する。

```ts
      // 以下は runtime ごとの状態。準備完了は接続ごとに 1 回適用し、タイマーは最初の準備完了まで 1 本だけ持つ
      let syncApplied = false;
      let everSynced = false;
      let syncTimer: number | undefined;
      let previousWsState: CollabConnectionState = "closed";
      const clearSyncTimer = () => {
        if (syncTimer !== undefined) window.clearTimeout(syncTimer);
        syncTimer = undefined;
      };
```

4. 既存の `const applyConnection = (state: CollabConnectionState) => { ... }` を 2 つに分ける。`state === "closed"` 以外の本体(`planCollabConnectionTransition` 以降)を、そのまま `applyTransition` にする。

```ts
      const applyTransition = (state: Exclude<CollabConnectionState, "closed">) => {
        const plan = planCollabConnectionTransition({
          connection: state,
          // 以降は既存の applyConnection の本体を変えずに置く
        });
      };

      const applyConnection = (state: CollabConnectionState) => {
        const previous = previousWsState;
        previousWsState = state;
        if (state === "closed") {
          clearSyncTimer();
          // intentional disconnect / tearDown 後の実 WS 非同期 close。
          // error（connection-error / dropped-grace）を idle で潰さない（functional setState）。
          setCollabSession((prev) => nextCollabSessionAfterClosed(prev));
          setParticipants([]);
          setParticipantsState("ready");
          clearPresenceMaps();
          syncYjsHistoryFlags(null);
          return;
        }
        if (state === "active") {
          // UI は connecting / reconnecting のまま。step2 の受け取りで active にする
          syncApplied = false;
          if (!everSynced && syncTimer === undefined) {
            syncTimer = window.setTimeout(() => {
              syncTimer = undefined;
              applyTransition("error");
            }, COLLAB_SYNC_TIMEOUT_MS);
          }
          document.requestSync((data) => {
            ws.send(data);
          });
          return;
        }
        if (state === "error") clearSyncTimer();
        // error → close の順の通知でも、1 回の試行の失敗は 1 回と数える
        if (state === "reconnecting" && previous !== "reconnecting") {
          setReconnectFailures((count) => count + 1);
        }
        applyTransition(state);
      };

      const applySyncIfReady = () => {
        if (syncApplied || ws.getState() !== "active") return;
        const status = document.syncStatus();
        // 空のルームは、所有者なら開始時 push が文書を作る。参加者は内容を待つ
        if (status === "pending" || (status === "empty" && role !== "owner")) return;
        syncApplied = true;
        everSynced = true;
        clearSyncTimer();
        applyTransition("active");
      };
```

`applyTransition` の中の「`// 以降は…`」のコメントは残さず、既存の `sessionId, role, reconnectingSince, nowMs: nowMs()` から `if (plan.enterActive) { ... }` の終わりまでを移す。

5. `onMessage` の `document.handleMessage(...)` と `refreshAwarenessUi(document)` の後に追加する。

```ts
          applySyncIfReady();
```

6. `onLeaveCollab` の退出 API の呼び出しに `.catch` を足す(以降の `!leaveResult.ok` の分岐は変えない)。

```ts
      const leaveResult = await resolveApi()
        .leaveSession(sessionId)
        .catch(() => ({ ok: false, reason: "connection-error" } as const));
```

7. チケット再発行の effect を置き換える(`attempt` は、例外も失敗として再試行する点だけ変える)。

```ts
  // reconnecting 中は ticket 再発行 API で短命 ticket を取り直してから WS 再接続。
  // 依存はセッション id と失敗回数。connecting への遷移では再発行しない
  const reconnectingSessionId =
    collabSession.status === "reconnecting" ? collabSession.sessionId : null;
  useEffect(() => {
    if (reconnectingSessionId === null) return;
    const sessionId = reconnectingSessionId;
    let cancelled = false;
    let retryTimer: number | undefined;

    const attempt = async () => {
      // オフラインでは fetch が例外になる。失敗と同じく再試行する
      const result = await resolveApi()
        .reissueTicket(sessionId)
        .catch(() => ({ ok: false, reason: "connection-error" } as const));
      if (cancelled) return;
      if (!result.ok) {
        retryTimer = window.setTimeout(() => {
          void attempt();
        }, 2000);
        return;
      }
      const runtime = runtimeRef.current;
      if (!runtime || runtime.sessionId !== sessionId) return;
      runtime.ws.connect(result.value.ticket);
    };

    void attempt();
    return () => {
      cancelled = true;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
  }, [reconnectingSessionId, reconnectFailures, resolveApi]);
```

- [ ] **Step 6: GREEN を確認する**

Run: `cd client && npx jest src/hooks src/components/map src/app src/domain/collab && npm run typecheck && npm run lint`
Expected: PASS

- [ ] **Step 7: Commit**

```bash
git add client/src/hooks client/src/domain/collab/collabRoomPolicy.ts
git commit -m "fix(collab): Worker の文書を受け取るまで active にしない"
```

---

### Task 5: 文書・ROADMAP・全体の検証

**Files:**
- Modify: `docs/testing/browser-test-cases.md`
- Modify: `collab-worker/README.md`
- Modify: `client/src/domain/collab/collabRoomPolicy.ts`(コメントのみ)
- Modify: `ROADMAP.md`

**Interfaces:**
- Consumes: Task 1〜4 の実装
- Produces: なし

- [ ] **Step 1: 手動確認の項目を足す**

`browser-test-cases.md` の AR-07 の後(`## AS.` の前)に追加する。結果は `-` のままにする。

```markdown
### AR-08 参加直後と再読込後の編集が成果物に残る【高】

- 手順: (1) AR-01 の手順で接続する。(2) 参加者側でノードのラベルを変える。(3) 参加者側を再読込して参加し直し、もう一度ラベルを変える。(4) 所有者が「終了」する。
- 期待: 参加した時点で所有者の文書が表示される。2 回の変更が所有者の画面と保存結果に残る。
- 結果: -

### AR-09 接続中と再接続中は編集できない【高】

- 手順: (1) AR-01 の手順で接続する。(2) 参加者側のノードをドラッグしたまま Offline にする。(3) 所有者側でラベルを変える。(4) 2 分以内に Offline を解除する。
- 期待: 「再接続中は編集できません。」が表示され、ドラッグは元の位置に戻る。再接続後に所有者の変更が届き、表示が消えて編集できる。接続を始めた直後は「接続中は編集できません。」が表示される。通信がある状態の再接続中に「共同編集をやめる」を押すと退出でき、手元の文書を編集できる。Offline のまま押した場合は接続エラーの通知が出て、退出しない。
- 結果: -

### AR-10 同期できないときは接続エラーになる【中】

- 手順: (1) DevTools の通信速度を大きく絞る、または Worker を step2 が返らない状態にして共同編集を開始する。(2) 30 秒以上待つ。
- 期待: 接続エラーの通知と「接続エラーのため編集できません。」が出る。手元の文書は変わらない。「共同編集をやめる」を押すと編集できる。
- 結果: -
```

同じファイルの AR-03 の「期待」の「再接続後に入力ブロックが解け、編集を続けられる(Yjs 再同期)」に「切断中の他の参加者の変更が届く。」を足す。「結果の集計」の Phase 39 の行は、件数 `7` を `10`、「AR-01〜AR-07」を「AR-01〜AR-10」にする。

- [ ] **Step 2: step1 の上限の記述を見直す**

`collab-worker/README.md` の「client が将来自分から step1 を送るようにするときは、…見直す」の行を置き換える。

```markdown
  - client は接続と再接続のたびに自分の step1 を送る。state vector は clientID ごとに最大 10 byte 程度で、64 KiB は書き込んだ clientID が数千個まで収まる。超える文書では接続が `message-too-large` で閉じる。step1 もユーザー単位の更新制限(`COLLAB_DOC_UPDATE_LIMIT`)に数える
```

`collabRoomPolicy.ts` の `COLLAB_LOCAL_UPDATE_SEND_INTERVAL_MS` のコメントの「step2 と終了時の flush に各タブ 2 通分を残す」の後に追記する。

```ts
 * 接続と再接続では step1 も数えるが、その間は編集ロックで通常送信が無い（同じユーザーの別タブの送信とは窓を分け合う）。
```

- [ ] **Step 3: ROADMAP を更新する**

「現在地」の `#120` の項目の後に追加し、「最終更新」を `2026-12-12` にする。チェックボックスは増やさない。

```markdown
- #121（共同編集の client が Worker の Y.Doc を受け取ってから書く）は、実装と Jest の確認まで（ロードマップ外・かんばん #121）。client は自分の sync step1 を送り、Worker の step2 を受け取るまで `active` にしない（初回は 30 秒で接続エラー）。`connecting` / `reconnecting` 中は文書の編集を止めて表示する。Worker のソースは変えていない。実ブラウザ・実 Worker での確認（`docs/testing/browser-test-cases.md` の AR-08〜AR-10）は未実施。
```

- [ ] **Step 4: 全体を検証する**

Run: `cd client && npm run verify`
Expected: tailwind:scan、lint、typecheck、test、build がすべて成功する。

Run: `cd collab-worker && npm test && npm run typecheck`
Expected: PASS

Run: `git status --short && git diff main --stat -- collab-worker/src client/src/services/collab/collabWsSession.ts client/src/hooks/useCollabLocalDocumentPush.ts`
Expected: `git diff --stat` の出力が空。

- [ ] **Step 5: Commit**

```bash
git add docs/testing/browser-test-cases.md collab-worker/README.md client/src/domain/collab/collabRoomPolicy.ts ROADMAP.md docs/superpowers
git commit -m "docs: 共同編集の初回同期と編集ロックを反映する"
```

## リスク

- 根の `inert` により、接続中・再接続中(最長 2 分)は移動・拡大縮小・マップの切り替えができない(現状どおり)。退出は `inert` の外の「共同編集をやめる」で行う(接続中は最長 30 秒待つ。最初の受信より前の時間は現状どおり上限が無い)。
- step1 は更新制限に数える。同じユーザーの複数タブが上限近くまで送っている間に接続すると step1 が捨てられ、30 秒のタイムアウト(再接続では 2 分の脱落)になりうる。
- 多数の clientID を持つ文書では、step1 が 64 KiB を超えうる。
- `inert`、実 WebSocket の `error` → `close`、遅い回線のタイムアウトは Jest で確かめられない。AR-03・AR-08〜AR-10 は未実施のまま残る。
