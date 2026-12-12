# 共同編集の Undo で必須キーが消えても投影と保存を止めない Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. このリポジトリではインライン実行(superpowers:executing-plans)を使わない(`AGENTS.md`)。Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 共同編集の Undo / Redo で必須キーが消えても、全員の投影・参加・終了時の書き出し・再開が失敗しないようにする。

**Architecture:** `yDocToMapDocument` が、欠けた必須キーを固定の既定値で補ってから、今までどおり検証と親子の補正をする。ノードのキーの補完は Y.Doc に依存しない純粋な関数に切り出し、`meta` の 2 キーは `yDocToMapDocument` で扱う。Y.Doc へは書き戻さない。

**Tech Stack:** TypeScript、yjs 13.6.33、Jest

**Spec:** `docs/superpowers/specs/2026-12-13-collab-undo-missing-keys-design.md`(ブランチ `fix/collab-undo-keeps-required-keys`)

## Global Constraints

- すべての返答・コメント・テスト名は日本語。識別子はそのまま。
- TDD。実装より先にテストを足し、RED を確認する。
- 範囲は `client` だけ。`collab-worker`、`collabUndoManager.ts`(UndoManager の設定)は変えない。依存パッケージは足さない。
- 投影で Y.Doc へ書き込まない。
- 補うのはキーが無いときだけ。キーがあって値が不正なら、今までどおり `invalid-document` / `decode-error`。
- 既定値は定数だけ: `label` `""`、`x`・`y` `0`、`width` `RECT_WIDTH`、`height` `RECT_HEIGHT`、`importance` `DEFAULT_NODE_IMPORTANCE`、`parentId` `null`、`meta.layoutMode` `"manual"`。
- `meta.nextId` は欠けていても検証を通す(値は入れない)。`id` と `meta.version` は補わない。任意キー(`note`・`task`・`relations` など)は扱わない。
- 順序は「キーを補う → `normalizeMapDocumentNode` → `repairMapDocumentGraph`」。
- 実装者はコミットしない(コミットは開発フローの後の手順で行う)。
- 実ブラウザ・実 Worker で確かめていないことを、完了と書かない。
- コマンドは `/Users/mash/Desktop/draw-my-map/client` で実行する。

## File Structure

| ファイル | 責務 | Task |
|---|---|---|
| `client/src/domain/collab/fillMissingCollabNodeFields.ts`(新規) | ノードの欠けた必須キーの補完 | 1 |
| `client/src/domain/collab/__tests__/fillMissingCollabNodeFields.test.ts`(新規) | 単体テスト | 1 |
| `client/src/domain/collab/mapDocumentYjs.ts` | 読むときに補う | 2 |
| `client/src/domain/collab/__tests__/mapDocumentYjs.test.ts` | 2 つの Y.Doc を使う再現テスト | 2 |
| `client/src/server/collab/__tests__/collabDocumentCodec.test.ts` | サーバー側の decode / recompact | 2 |
| `ROADMAP.md`(リポジトリのルート) | 進捗 | 3 |

Task は 1 から順に 1 つずつ進める。

---

### Task 1: 欠けた必須キーを補う純粋な関数

**Files:**
- Create: `client/src/domain/collab/fillMissingCollabNodeFields.ts`
- Test: `client/src/domain/collab/__tests__/fillMissingCollabNodeFields.test.ts`

**Interfaces:**
- Consumes: `RECT_WIDTH`・`RECT_HEIGHT`(`@/config/shapes`)、`DEFAULT_NODE_IMPORTANCE`(`@/domain/nodes/nodeImportance`)
- Produces: `fillMissingCollabNodeFields(raw: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>>`(欠けが無ければ引数と同じ参照を返す)

- [ ] **Step 1: 失敗するテストを書く**

```ts
import { fillMissingCollabNodeFields } from "@/domain/collab/fillMissingCollabNodeFields";

const complete = {
  id: 1,
  parentId: 2,
  x: 10,
  y: 20,
  width: 160,
  height: 64,
  label: "a",
  importance: "high",
};

describe("fillMissingCollabNodeFields", () => {
  it("欠けが無ければ渡したオブジェクトをそのまま返す", () => {
    expect(fillMissingCollabNodeFields(complete)).toBe(complete);
  });

  it("欠けた必須キーを固定の既定値で補い、入力は変えない", () => {
    const raw = { id: 1 };

    expect(fillMissingCollabNodeFields(raw)).toEqual({
      id: 1,
      parentId: null,
      x: 0,
      y: 0,
      width: 100,
      height: 60,
      label: "",
      importance: "medium",
    });
    expect(raw).toEqual({ id: 1 });
  });

  it("あるキーは値が不正でも上書きしない", () => {
    const raw = { ...complete, x: Number.NaN, label: 1, parentId: null };

    expect(fillMissingCollabNodeFields(raw)).toEqual(raw);
  });

  it("id と任意キーは補わない", () => {
    const filled = fillMissingCollabNodeFields({});

    expect("id" in filled).toBe(false);
    expect("note" in filled).toBe(false);
  });
});
```

- [ ] **Step 2: RED を確認する**

Run: `npx jest src/domain/collab/__tests__/fillMissingCollabNodeFields.test.ts`
Expected: FAIL(`Cannot find module '../fillMissingCollabNodeFields'` 相当のモジュール解決エラー)

- [ ] **Step 3: 実装する**

```ts
import { RECT_HEIGHT, RECT_WIDTH } from "@/config/shapes";
import { DEFAULT_NODE_IMPORTANCE } from "@/domain/nodes/nodeImportance";

// id は補わない（Y.Map のキーと照合する）。任意キーも補わない
const MISSING_FIELD_VALUES = {
  parentId: null,
  x: 0,
  y: 0,
  width: RECT_WIDTH,
  height: RECT_HEIGHT,
  label: "",
  importance: DEFAULT_NODE_IMPORTANCE,
} as const;

/**
 * 共同編集の Y.Doc から読んだノードの、欠けた必須キーを固定の既定値で補う。
 * 並行して書いたキーを Yjs の Undo / Redo が消すことがあるため。値があるキーは不正でも変えない（検証で拒む）。
 * 全員が同じ投影を得るよう、既定値は定数だけにする。欠けが無ければ渡したオブジェクトをそのまま返す。
 */
export function fillMissingCollabNodeFields(
  raw: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const missing = Object.entries(MISSING_FIELD_VALUES).filter(
    ([key]) => !Object.hasOwn(raw, key),
  );
  if (missing.length === 0) return raw;
  return { ...raw, ...Object.fromEntries(missing) };
}
```

- [ ] **Step 4: GREEN を確認する**

Run: `npx jest src/domain/collab/__tests__/fillMissingCollabNodeFields.test.ts`
Expected: PASS(4 件)

---

### Task 2: 読むときに補う(再現テストとサーバー側の確認)

**Files:**
- Modify: `client/src/domain/collab/mapDocumentYjs.ts`(`yDocToMapDocument`)
- Test: `client/src/domain/collab/__tests__/mapDocumentYjs.test.ts`
- Test: `client/src/server/collab/__tests__/collabDocumentCodec.test.ts`

**Interfaces:**
- Consumes: `fillMissingCollabNodeFields`(Task 1)、`createCollabUndoManager(doc)`、`applyMapDocumentToYDoc(doc, document, "local")`
- Produces: `yDocToMapDocument` のシグネチャは変えない。必須キーが欠けた Y.Doc でも `ok: true` を返す

- [ ] **Step 1: テストの共通ヘルパーをファイル直下へ移す**

`mapDocumentYjs.test.ts` の `describe("同時編集で親子関係が壊れても投影できる", ...)` の中にある `seededPair` と `exchange` を削除し、`describe("initialNextId", ...)` の直前へ次の形で置く(`seededPair` に `layoutMode` の引数を足す。`write` などほかのヘルパーは動かさない)。

```ts
function seededPair(
  nodes: Node[],
  layoutMode: "manual" | "auto" = "manual",
): { a: Y.Doc; b: Y.Doc } {
  const seed = mapDocumentToYDoc(createMapDocument(nodes, layoutMode));
  if (!seed.ok) throw new Error(`seed の作成に失敗: ${seed.reason}`);
  const update = Y.encodeStateAsUpdate(seed.value);
  const a = new Y.Doc();
  const b = new Y.Doc();
  Y.applyUpdate(a, update);
  Y.applyUpdate(b, update);
  return { a, b };
}

/** 互いに足りない update を送り合う（WebSocket の中継の代わり） */
function exchange(a: Y.Doc, b: Y.Doc): void {
  const toB = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b));
  const toA = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a));
  Y.applyUpdate(b, toB);
  Y.applyUpdate(a, toA);
}
```

- [ ] **Step 2: 再現テストを `mapDocumentYjs.test.ts` の末尾に足す**

並行の書き込みは clientID の大きい側が勝つ。import の追加は要らない。

```ts
describe.each([
  ["a が勝つ", 2, 1],
  ["b が勝つ", 1, 2],
])("Undo で欠けた必須キーを補って投影する（%s）", (_name, aClientId, bClientId) => {
  const seedNodes = [node(1, null), node(2, 1), node(3, 1), node(4, 1)];
  const aWins = aClientId > bClientId;

  function setup(nodes: Node[] = seedNodes, layoutMode: "manual" | "auto" = "manual") {
    const { a, b } = seededPair(nodes, layoutMode);
    a.clientID = aClientId;
    b.clientID = bClientId;
    const undoA = createCollabUndoManager(a);
    const undoB = createCollabUndoManager(b);
    const [winner, winnerUndo] = aWins ? [a, undoA] : [b, undoB];
    return { a, b, undoA, winner, winnerUndo };
  }

  function push(doc: Y.Doc, document: MapDocumentV3): void {
    const result = applyMapDocumentToYDoc(doc, document, "local");
    if (!result.ok) throw new Error(`書き込みに失敗: ${result.reason}`);
  }

  function patched(id: number, patch: Partial<Node>): MapDocumentV3 {
    return createMapDocument(
      seedNodes.map((current) => (current.id === id ? { ...current, ...patch } : current)),
      "manual",
    );
  }

  /** 両者の投影が一致することを確かめて返す（ノードの順序は比べない） */
  function converged(a: Y.Doc, b: Y.Doc): MapDocumentV3 {
    const [left, right] = [a, b].map((doc) => {
      const projected = yDocToMapDocument(doc);
      if (!projected.ok) throw new Error(`投影に失敗: ${projected.reason}`);
      return {
        ...projected.value,
        nodes: [...projected.value.nodes].sort((x, y) => x.id - y.id),
      };
    });
    expect(left).toEqual(right);
    return left;
  }

  function findIn(document: MapDocumentV3, id: number): Node | undefined {
    return document.nodes.find((current) => current.id === id);
  }

  it.each<[string, Partial<Node>, Partial<Node>, Partial<Node>]>([
    ["ラベル", { label: "A" }, { label: "B" }, { label: "" }],
    ["位置", { x: 500, y: 600 }, { x: 700, y: 800 }, { x: 0, y: 0 }],
    [
      "大きさ・重要度",
      { width: 200, height: 80, importance: "high" },
      { width: 300, height: 90, importance: "low" },
      { width: 100, height: 60, importance: "medium" },
    ],
    ["親", { parentId: 2 }, { parentId: 4 }, { parentId: null }],
  ])("%s を 2 人が変え、勝った側が Undo", (_label, patchA, patchB, expected) => {
    const { a, b, winnerUndo } = setup();
    push(a, patched(3, patchA));
    push(b, patched(3, patchB));
    exchange(a, b);

    expect(winnerUndo.undo()).toBe(true);
    exchange(a, b);

    expect(findIn(converged(a, b), 3)).toEqual({ ...seedNodes[2], ...expected });
  });

  it("layoutMode を 2 人が変え、勝った側が Undo すると manual", () => {
    const { a, b, winnerUndo } = setup(seedNodes, "auto");
    push(a, createMapDocument(seedNodes, "manual"));
    push(b, createMapDocument(seedNodes, "manual"));
    exchange(a, b);

    expect(winnerUndo.undo()).toBe(true);
    exchange(a, b);

    expect(a.getMap("meta").has("layoutMode")).toBe(false);
    expect(converged(a, b).layoutMode).toBe("manual");
  });

  it("2 人がノードを追加し、勝った側が Undo（nextId の欠落）", () => {
    const { a, b, winnerUndo } = setup([node(1, null)]);
    push(a, createMapDocument([node(1, null), node(2, 1)], "manual"));
    push(b, createMapDocument([node(1, null), node(3, 1)], "manual"));
    exchange(a, b);

    expect(winnerUndo.undo()).toBe(true);
    exchange(a, b);

    expect(a.getMap("meta").has("nextId")).toBe(false);
    expect(converged(a, b).nodes.map((current) => current.id)).toEqual([1, aWins ? 3 : 2]);
  });

  it("A が削除、B が編集、A が Undo すると B が変えた項目が既定値", () => {
    const { a, b, undoA } = setup();
    push(a, createMapDocument(seedNodes.filter((current) => current.id !== 3), "manual"));
    push(
      b,
      patched(3, {
        parentId: 2,
        x: 500,
        y: 600,
        width: 200,
        height: 80,
        label: "B",
        importance: "high",
      }),
    );
    exchange(a, b);

    expect(undoA.undo()).toBe(true);
    exchange(a, b);

    expect(findIn(converged(a, b), 3)).toEqual({
      id: 3,
      parentId: null,
      x: 0,
      y: 0,
      width: 100,
      height: 60,
      label: "",
      importance: "medium",
    });
  });

  it("欠けた状態の投影を push するとキーが入り、その Undo の後も同じ投影", () => {
    const { a, b, winner, winnerUndo } = setup();
    push(a, patched(3, { label: "A" }));
    push(b, patched(3, { label: "B" }));
    exchange(a, b);
    expect(winnerUndo.undo()).toBe(true);
    exchange(a, b);
    const missing = converged(a, b);
    const yNode = () => winner.getMap("nodes").get("3") as Y.Map<unknown>;
    expect(yNode().has("label")).toBe(false);

    push(winner, missing);
    exchange(a, b);
    expect(yNode().get("label")).toBe("");
    expect(converged(a, b)).toEqual(missing);

    expect(winnerUndo.undo()).toBe(true);
    exchange(a, b);
    expect(yNode().has("label")).toBe(false);
    expect(converged(a, b)).toEqual(missing);
  });
});

describe("Redo で欠けた必須キーを補って投影する（A が勝つ）", () => {
  const seedNodes = [node(1, null)];

  function setup() {
    const { a, b } = seededPair(seedNodes);
    a.clientID = 2;
    b.clientID = 1;
    return { a, b, undoA: createCollabUndoManager(a) };
  }

  function pushLabel(doc: Y.Doc, label: string): void {
    const result = applyMapDocumentToYDoc(
      doc,
      createMapDocument([node(1, null, { label })], "manual"),
      "local",
    );
    if (!result.ok) throw new Error(`書き込みに失敗: ${result.reason}`);
  }

  function labels(a: Y.Doc, b: Y.Doc): string[] {
    return [a, b].map((doc) => {
      const projected = yDocToMapDocument(doc);
      if (!projected.ok) throw new Error(`投影に失敗: ${projected.reason}`);
      return projected.value.nodes[0].label;
    });
  }

  it("Undo と並行して B が編集し、A が Redo すると空文字になり、続けて Undo すると戻る", () => {
    const { a, b, undoA } = setup();
    pushLabel(a, "A");
    exchange(a, b);
    expect(undoA.undo()).toBe(true);
    pushLabel(b, "B");
    exchange(a, b);

    expect(undoA.redo()).toBe(true);
    exchange(a, b);
    expect(labels(a, b)).toEqual(["", ""]);

    expect(undoA.undo()).toBe(true);
    exchange(a, b);
    // どちらの値に戻るかは Yjs の統合結果。両者が一致し、空でないことを確かめる
    const [left, right] = labels(a, b);
    expect(left).toBe(right);
    expect(left).not.toBe("");
  });

  it("Redo と並行して B が編集し、A が Undo すると空文字", () => {
    const { a, b, undoA } = setup();
    pushLabel(a, "A");
    exchange(a, b);
    expect(undoA.undo()).toBe(true);
    exchange(a, b);
    expect(undoA.redo()).toBe(true);
    pushLabel(b, "B");
    exchange(a, b);

    expect(undoA.undo()).toBe(true);
    exchange(a, b);
    expect(labels(a, b)).toEqual(["", ""]);
  });
});

describe("補わないもの", () => {
  function encoded(): Y.Doc {
    const result = mapDocumentToYDoc(createMapDocument([node(1, null)], "manual"));
    if (!result.ok) throw new Error(`作成に失敗: ${result.reason}`);
    return result.value;
  }

  function yNode(doc: Y.Doc): Y.Map<unknown> {
    return doc.getMap("nodes").get("1") as Y.Map<unknown>;
  }

  it.each<[string, (doc: Y.Doc) => void, string]>([
    ["id の欠落", (doc) => yNode(doc).delete("id"), "decode-error"],
    ["version の欠落", (doc) => doc.getMap("meta").delete("version"), "invalid-document"],
    ["不正な label", (doc) => yNode(doc).set("label", 1), "invalid-document"],
    ["不正な layoutMode", (doc) => doc.getMap("meta").set("layoutMode", "x"), "invalid-document"],
    ["不正な nextId", (doc) => doc.getMap("meta").set("nextId", 0), "decode-error"],
  ])("%s は失敗のまま", (_name, breakDoc, reason) => {
    const doc = encoded();
    breakDoc(doc);

    expect(yDocToMapDocument(doc)).toEqual({ ok: false, reason });
  });
});
```

- [ ] **Step 3: サーバー側のテストを足す**

`collabDocumentCodec.test.ts` の `describe("recompactYjsUpdate", ...)` の直前に足す(import の追加は要らない)。

```ts
  it("必須キーが欠けた update を decode・recompact できる（終了時の書き出しと再開）", () => {
    const seed = mapDocumentToYDoc(createMapDocument(sampleDoc.nodes, "auto"));
    if (!seed.ok) throw new Error(seed.reason);
    const yNode = seed.value.getMap("nodes").get("1") as Y.Map<unknown>;
    for (const key of ["parentId", "x", "y", "width", "height", "label", "importance"]) {
      yNode.delete(key);
    }
    seed.value.getMap("meta").delete("nextId");
    seed.value.getMap("meta").delete("layoutMode");
    const update = Y.encodeStateAsUpdate(seed.value);

    const decoded = decodeYjsUpdate(update);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) return;
    expect(JSON.parse(decoded.value)).toMatchObject({
      layoutMode: "manual",
      nodes: [{ id: 1, parentId: null, x: 0, y: 0, width: 100, height: 60, label: "" }],
    });

    const recompacted = recompactYjsUpdate(update);
    expect(recompacted.ok).toBe(true);
    if (!recompacted.ok) return;
    expect(decodeYjsUpdate(recompacted.value)).toEqual(decoded);
  });
```

- [ ] **Step 4: RED を確認する**

Run: `npx jest src/domain/collab/__tests__/mapDocumentYjs.test.ts src/server/collab/__tests__/collabDocumentCodec.test.ts`
Expected: FAIL。失敗するのは Step 2 の Undo / Redo のテスト(18 件)と Step 3 の 1 件。「補わないもの」の 5 件と既存のテストは成功する。

- [ ] **Step 5: `yDocToMapDocument` を直す**

import に足す。

```ts
import { fillMissingCollabNodeFields } from "@/domain/collab/fillMissingCollabNodeFields";
```

次の部分を

```ts
    const version = meta.get("version");
    const layoutMode = meta.get("layoutMode");
    const nextId = meta.get("nextId");

    if (version !== 3 || !isLayoutMode(layoutMode)) {
      return { ok: false, reason: "invalid-document" };
    }
    if (typeof nextId !== "number" || !Number.isInteger(nextId) || nextId < 1) {
      return { ok: false, reason: "decode-error" };
    }
```

こうする。

```ts
    const version = meta.get("version");
    // 必須キーは Undo / Redo で欠けうる。欠けたときだけ補い、値が不正なら失敗にする（Y.Doc へは書き戻さない）
    const layoutMode = meta.has("layoutMode") ? meta.get("layoutMode") : "manual";
    const nextId = meta.get("nextId");

    if (version !== 3 || !isLayoutMode(layoutMode)) {
      return { ok: false, reason: "invalid-document" };
    }
    // nextId は投影に出ず、次の書き込みが入れ直す
    if (
      meta.has("nextId") &&
      (typeof nextId !== "number" || !Number.isInteger(nextId) || nextId < 1)
    ) {
      return { ok: false, reason: "decode-error" };
    }
```

ノードを集めるループの `rawNodes.push(raw);` を次にする。

```ts
      rawNodes.push(fillMissingCollabNodeFields(raw));
```

- [ ] **Step 6: GREEN と型・lint を確認する**

Run: `npx jest src/domain/collab src/server/collab && npm run typecheck && npm run lint`
Expected: すべて成功

---

### Task 3: ROADMAP の更新と全体の検証

**Files:**
- Modify: `ROADMAP.md`(リポジトリのルート。`docs/` の下ではない)

**Interfaces:**
- Consumes: Task 1・2 の実装

- [ ] **Step 1: `ROADMAP.md` を更新する**

「現在地」の `#121(共同編集の client が Worker の Y.Doc を受け取ってから書く)` で始まる行の直後に、次の行を足す。`最終更新` は実施日にする(すでに同じ日付なら変えない)。Phase のチェックボックスと次の未完了項目は変えない(ロードマップ外の不具合修正)。

```markdown
- 共同編集の Undo で必須キーが消える不具合の修正が完了（ロードマップ外・かんばん「共同編集で同時に書いたキーを勝った側が Undo するとキーが消え、投影と保存が止まる」）。client と Next サーバーは、Y.Doc を読むときに欠けた必須キー（ノードの位置・大きさ・ラベル・重要度・親、`layoutMode`）を固定の既定値で補い（`nextId` は補わず、欠けても読む）、Y.Doc へは書き戻さない。他の参加者の値は戻らず（ラベルは空文字など）、任意の属性（`note`・`task`・`relations` など）が消える問題は残る。Worker は変えていない。client の Jest と `npm run verify` で確認済み。実ブラウザ・実 Worker での確認は未実施。
```

- [ ] **Step 2: 全体の検証**

Run: `cd /Users/mash/Desktop/draw-my-map/client && npm run verify`
Expected: すべて成功。失敗した場合は、この行の「`npm run verify` で確認済み」を書いたままにせず、原因を直して再実行する。

- [ ] **Step 3: 差分の範囲を確認する**

Run: `git -C /Users/mash/Desktop/draw-my-map status --short`
Expected: File Structure の 6 ファイルと、設計書・この計画だけ(`collab-worker` の変更が無い。`npm run verify` の生成物が出た場合は差分に含めない)
