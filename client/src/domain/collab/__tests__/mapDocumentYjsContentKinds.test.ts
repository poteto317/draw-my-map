/**
 * client が Y.Doc に書く update が、Worker の走査（collab-worker/src/yjsUpdateScan.ts の scanUpdate）の
 * 許可リストの内側であることを固定する（L-049・L-057）。RED にはならない固定のテスト。
 */
import * as Y from "yjs";
import { ILLUSTRATED_NODE_HEIGHT } from "@/config/shapes";
import { yDocToMapDocument } from "@/domain/collab/mapDocumentYjsRead";
import { applyMapDocumentToYDoc } from "@/domain/collab/mapDocumentYjsWrite";
import { encodeDocumentJson, recompactYjsUpdate } from "@/server/collab/collabDocumentCodec";
import { createCollabDocumentSession } from "@/services/collab/collabDocumentSession";
import { createTestNode } from "@/testing/createTestNode";
import { createJpegDataUrl } from "@/testing/jpegFixture";
import type { MapDocumentV3 } from "@/types/mapDocument";
import type { Node } from "@/types/node";

/**
 * Worker の scanUpdate（collab-worker/src/yjsUpdateScan.ts）が通す内容の種類と同じ一覧。
 * Worker のコードは client から import しない（パッケージをまたいで実装を読み込まない）。
 * 許可リストか client の書き込みを変えたら、両方のテストを合わせて直す。
 */
function expectAllowedContentKinds(update: Uint8Array): void {
  for (const struct of Y.decodeUpdate(update).structs) {
    if (struct instanceof Y.GC || struct instanceof Y.Skip) continue;
    expect(struct).toBeInstanceOf(Y.Item);
    const content = (struct as Y.Item).content;
    const allowed =
      content instanceof Y.ContentAny ||
      content instanceof Y.ContentDeleted ||
      (content instanceof Y.ContentType && content.type instanceof Y.Map);
    expect({ kind: content.constructor.name, allowed }).toEqual({
      kind: content.constructor.name,
      allowed: true,
    });
  }
}

/** 操作中に出た各 update と、操作後の文書全体の update を確かめる */
function expectUpdatesAllowed(doc: Y.Doc, operate: () => void): void {
  const updates: Uint8Array[] = [];
  const onUpdate = (update: Uint8Array) => updates.push(update);
  doc.on("update", onUpdate);
  try {
    operate();
  } finally {
    doc.off("update", onUpdate);
  }
  expect(updates.length).toBeGreaterThan(0);
  for (const update of updates) expectAllowedContentKinds(update);
  expectAllowedContentKinds(Y.encodeStateAsUpdate(doc));
}

function writeDocument(doc: Y.Doc, document: MapDocumentV3): void {
  expect(applyMapDocumentToYDoc(doc, document)).toEqual({ ok: true, value: undefined });
}

const ROOT: Node = createTestNode({ id: 1, label: "根" });

// 全属性を持つノード（値は保存形式の検証を通る値。nodeAttributePolicy.test.ts の見本と同じ考え方）
const RICH_NODE: Node = createTestNode({
  id: 2,
  parentId: 1,
  x: 200,
  y: 40,
  width: 140,
  height: ILLUSTRATED_NODE_HEIGHT,
  label: "全属性",
  importance: "high",
  illustration: createJpegDataUrl(100, 100),
  note: "メモ",
  links: ["https://example.com/a"],
  tags: ["タグ"],
  sources: [{ title: "出典", page: "1", url: "https://example.com/source" }],
  mapLinks: [{ targetMapId: "other-map", targetNodeId: 1 }],
  locked: true,
  layoutPinned: true,
  labelFontSize: 18,
  labelBold: true,
  labelUnderline: true,
  icon: "😀",
  kind: "question",
  task: { completed: false, dueDate: "2026-11-26", assignee: "担当" },
  customAttributes: [
    { name: "点数", type: "number", value: 3 },
    { name: "期日", type: "date", value: "2026-12-01" },
    { name: "状態", type: "choice", options: ["未着手", "開始"], value: "開始" },
  ],
});

const CHILD: Node = createTestNode({ id: 3, parentId: 2, label: "子" });

// 全属性を持つ文書
const RICH_DOCUMENT: MapDocumentV3 = {
  version: 3,
  layoutMode: "auto",
  nodes: [ROOT, RICH_NODE, CHILD],
  treeDirection: "tb",
  layoutSpacing: { childGap: 80, siblingGap: 30 },
  layoutStyle: "radial",
  branchLayouts: [{ nodeId: 2, direction: "rl" }],
  relations: [{ id: 10, fromId: 1, toId: 3, kind: "dependency", directed: true }],
  groups: [{ id: 20, nodeIds: [2, 3], label: "グループ" }],
  tour: {
    version: 1,
    title: "ツアー",
    steps: [
      {
        id: "s1",
        caption: "説明",
        snapshot: {
          viewport: { offsetX: 0, offsetY: 0, scale: 1 },
          selectedNodeId: 1,
          selectedNodeIds: [1],
          focusRootId: null,
          collapsedNodeIds: [],
          resolutionMode: "all",
          autoResolutionLevel: "all",
        },
      },
    ],
  },
  learn: {
    version: 1,
    revealedNodeIds: [1],
    cards: [{ id: "card-1", prompt: "問題", answer: "答え", sourceNodeIds: [2] }],
  },
};

function replaceNode(document: MapDocumentV3, id: number, next: Node | null): MapDocumentV3 {
  const nodes = document.nodes.flatMap((current) => {
    if (current.id !== id) return [current];
    return next ? [next] : [];
  });
  return { ...document, nodes };
}

// RICH_NODE の子（CHILD）と、RICH_NODE を参照する文書の属性を外した文書（RICH_NODE を消せるようにする）
const WITHOUT_RICH_NODE: MapDocumentV3 = {
  version: 3,
  layoutMode: "auto",
  nodes: [ROOT],
};

describe("client が書く update は Worker の許可する内容の種類だけを使う", () => {
  it("全属性を持つ文書の書き込みは属性を落とさずに往復する", () => {
    const doc = new Y.Doc();
    expectUpdatesAllowed(doc, () => writeDocument(doc, RICH_DOCUMENT));
    // 正規化で属性が落ちると、許可リストの確認が空振りする
    expect(yDocToMapDocument(doc)).toEqual({ ok: true, value: RICH_DOCUMENT });
  });

  it("フィールドの変更と削除", () => {
    const doc = new Y.Doc();
    writeDocument(doc, RICH_DOCUMENT);
    const changed = replaceNode(RICH_DOCUMENT, 2, {
      ...RICH_NODE,
      label: "変更",
      tags: ["別のタグ"],
      note: undefined,
      task: undefined,
    });
    expectUpdatesAllowed(doc, () => writeDocument(doc, changed));
    expectUpdatesAllowed(doc, () =>
      writeDocument(doc, { ...changed, relations: undefined, tour: undefined }),
    );
  });

  it("ノードの削除と、同じ id のノードの作り直し", () => {
    const doc = new Y.Doc();
    writeDocument(doc, RICH_DOCUMENT);
    expectUpdatesAllowed(doc, () => writeDocument(doc, WITHOUT_RICH_NODE));
    expectUpdatesAllowed(doc, () => writeDocument(doc, RICH_DOCUMENT));
  });

  it("Y.Map でない値を持つノードの作り直し", () => {
    const doc = new Y.Doc();
    writeDocument(doc, RICH_DOCUMENT);
    doc.getMap("nodes").set("2", "broken");
    expectUpdatesAllowed(doc, () => writeDocument(doc, RICH_DOCUMENT));
  });

  it("collabUndoManager の Undo と Redo", () => {
    const session = createCollabDocumentSession({ send: () => {} });
    try {
      expect(session.pushLocalDocument(RICH_DOCUMENT)).toBe(true);
      expect(
        session.pushLocalDocument(replaceNode(RICH_DOCUMENT, 2, { ...RICH_NODE, label: "変更" })),
      ).toBe(true);
      expectUpdatesAllowed(session.doc, () => expect(session.undo.undo()).toBe(true));
      expectUpdatesAllowed(session.doc, () => expect(session.undo.redo()).toBe(true));
    } finally {
      session.destroy();
    }
  });

  it("seed の update と、それを作り直した update", () => {
    const seed = encodeDocumentJson(JSON.stringify(RICH_DOCUMENT));
    expect(seed.ok).toBe(true);
    if (!seed.ok) return;
    expectAllowedContentKinds(seed.value);

    const recompacted = recompactYjsUpdate(seed.value);
    expect(recompacted.ok).toBe(true);
    if (!recompacted.ok) return;
    expectAllowedContentKinds(recompacted.value);
  });
});
