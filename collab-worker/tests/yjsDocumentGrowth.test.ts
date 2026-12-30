import {
  countDocStructs,
  measureDocumentSize,
  measureNovelGrowth,
  readNovelUpdate,
  SPLIT_STATE_BYTES,
} from "../src/yjsDocumentGrowth";
import * as encoding from "lib0/encoding";
import * as Y from "yjs";
import { createDocumentBudget } from "../src/documentBudget";
import { scanUpdate } from "../src/yjsUpdateScan";

/**
 * Y.diffUpdate の新しい部分を measureNovelGrowth で数えた結果（{ structs, bytes }。走査はしない）。
 * 分割のテストは Y.Text（ContentString）を使い、readNovelUpdate の走査では拒否されるため、Y.diffUpdate を直接呼ぶ。
 */
function novelGrowthWithoutScan(doc: Y.Doc, update: Uint8Array): { structs: number; bytes: number } {
  const novel = Y.diffUpdate(update, Y.encodeStateVector(doc));
  const { structs, bytes } = measureNovelGrowth(doc, novel, 0);
  return { structs, bytes };
}

function countStructs(doc: Y.Doc): number {
  let total = 0;
  for (const structs of doc.store.clients.values()) total += structs.length;
  return total;
}

/** 差分書き込みの地図に似た文書（ノードごとの Y.Map と、長さ 1 の値だけ） */
function editedMapDoc(nodes: number, edits: number): Y.Doc {
  const doc = new Y.Doc();
  const nodesMap = doc.getMap<Y.Map<unknown>>("nodes");
  doc.transact(() => {
    for (let id = 1; id <= nodes; id++) {
      const yNode = new Y.Map<unknown>();
      nodesMap.set(String(id), yNode);
      for (const [key, value] of Object.entries({
        id,
        parentId: id === 1 ? null : 1,
        label: `node-${id}`,
        x: id * 10,
        y: id * 5,
        width: 160,
        height: 64,
        importance: "medium",
      })) {
        yNode.set(key, value);
      }
    }
  });
  for (let edit = 0; edit < edits; edit++) {
    const yNode = nodesMap.get(String(1 + (edit % nodes)))!;
    if (edit % 2 === 0) yNode.set("label", `label-${edit}`);
    else yNode.set("x", edit);
  }
  return doc;
}

describe("measureNovelGrowth（Y.diffUpdate の新しい部分）", () => {
  it("空の文書には update 全体の byte 数と struct の数を返す", () => {
    const source = editedMapDoc(50, 100);
    const update = Y.encodeStateAsUpdate(source);
    expect(novelGrowthWithoutScan(new Y.Doc(), update)).toEqual({
      bytes: update.byteLength,
      structs: countStructs(source),
    });
  });

  it("適用済みの update は struct を増やさず、新しい部分の byte 数だけを返す", () => {
    const source = editedMapDoc(50, 100);
    const update = Y.encodeStateAsUpdate(source);
    const target = new Y.Doc();
    Y.applyUpdate(target, update);
    const growth = novelGrowthWithoutScan(target, update);
    expect(growth.structs).toBe(0);
    expect(growth.bytes).toBe(Y.diffUpdate(update, Y.encodeStateVector(target)).byteLength);
    expect(growth.bytes * 10).toBeLessThan(update.byteLength);
  });

  it("壊れた update で例外を投げる", () => {
    expect(() => novelGrowthWithoutScan(new Y.Doc(), Uint8Array.of(1, 2, 3))).toThrow();
  });

  it("既存の item の途中を指す挿入の分割を数え、実際の増加を下回らない", () => {
    const base = new Y.Doc();
    base.getText("t").insert(0, "a".repeat(200_000));
    const baseUpdate = Y.encodeStateAsUpdate(base);
    const attacker = new Y.Doc();
    Y.applyUpdate(attacker, baseUpdate);
    const sv = Y.encodeStateVector(attacker);
    const text = attacker.getText("t");
    attacker.transact(() => {
      for (let i = 0; i < 50_000; i++) text.insert(i * 4 + 1, "b");
    });
    const attack = Y.encodeStateAsUpdate(attacker, sv);

    const worker = new Y.Doc();
    Y.applyUpdate(worker, baseUpdate);
    const before = countStructs(worker);
    const growth = novelGrowthWithoutScan(worker, attack);
    Y.applyUpdate(worker, attack);
    const actual = countStructs(worker) - before;
    // 分割を数えない見積もり（新しい struct の数だけ）は実際を下回る
    expect(Y.decodeUpdate(attack).structs.length).toBeLessThan(actual);
    expect(growth.structs).toBeGreaterThanOrEqual(actual);
    expect(growth.bytes).toBeGreaterThanOrEqual(attack.byteLength);

    const full = Y.encodeStateAsUpdate(attacker);
    const empty = new Y.Doc();
    const emptyGrowth = novelGrowthWithoutScan(empty, full);
    Y.applyUpdate(empty, full);
    expect(emptyGrowth.structs).toBeGreaterThanOrEqual(countStructs(empty));
  });

  it("長さ 1 の Item と削除で生じた GC だけの文書では分割を数えない", () => {
    const doc = editedMapDoc(500, 0);
    const nodesMap = doc.getMap<Y.Map<unknown>>("nodes");
    doc.transact(() => {
      for (let id = 2; id <= 101; id++) nodesMap.delete(String(id));
    });
    const update = Y.encodeStateAsUpdate(doc);
    expect(novelGrowthWithoutScan(new Y.Doc(), update)).toEqual({
      bytes: update.byteLength,
      structs: countStructs(doc),
    });
  });

  it("削除範囲の端で既存の item が分かれる分を数える", () => {
    const base = new Y.Doc();
    base.getText("t").insert(0, "abcdef");
    const baseUpdate = Y.encodeStateAsUpdate(base);
    const editor = new Y.Doc();
    Y.applyUpdate(editor, baseUpdate);
    const svBefore = Y.encodeStateVector(editor);
    editor.getText("t").delete(2, 2);
    const deletion = Y.encodeStateAsUpdate(editor, svBefore);

    const target = new Y.Doc();
    Y.applyUpdate(target, baseUpdate);
    const before = countStructs(target);
    const novelBytes = Y.diffUpdate(deletion, Y.encodeStateVector(target)).byteLength;
    const growth = novelGrowthWithoutScan(target, deletion);
    Y.applyUpdate(target, deletion);
    expect(growth.structs).toBeGreaterThanOrEqual(countStructs(target) - before);
    expect(growth.bytes).toBeGreaterThanOrEqual(novelBytes + 2 * SPLIT_STATE_BYTES);
  });
});

/** doc の transaction ごとの update を集める */
function recordUpdates(doc: Y.Doc): Uint8Array[] {
  const updates: Uint8Array[] = [];
  doc.on("update", (update: Uint8Array) => updates.push(update));
  return updates;
}

/** origin・rightOrigin だけを指定した 1 文字の ContentString の Item を 1 個持つ V1 の update */
function singleCharUpdate(
  id: { client: number; clock: number },
  origin: { client: number; clock: number } | null,
  rightOrigin: { client: number; clock: number } | null,
): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, 1); // client の数
  encoding.writeVarUint(encoder, 1); // struct の数
  encoding.writeVarUint(encoder, id.client);
  encoding.writeVarUint(encoder, id.clock);
  // info: ContentString（4）| rightOrigin あり（0x40）| origin あり（0x80）
  encoding.writeUint8(encoder, 4 | (rightOrigin ? 0x40 : 0) | (origin ? 0x80 : 0));
  for (const target of [origin, rightOrigin]) {
    if (!target) continue;
    encoding.writeVarUint(encoder, target.client);
    encoding.writeVarUint(encoder, target.clock);
  }
  encoding.writeVarString(encoder, "X");
  encoding.writeVarUint(encoder, 0); // 削除の client の数
  return encoding.toUint8Array(encoder);
}

/** client 1 の "abcdef"（長さ 6 の Item 1 個）だけを持つ文書 */
function sixCharDoc(): Y.Doc {
  const doc = new Y.Doc();
  doc.clientID = 1;
  doc.getText("t").insert(0, "abcdef");
  return doc;
}

describe("measureNovelGrowth の分割の数え方", () => {
  it("まとめた update を空の文書に当てるときは、update の中の長い Item の分割を数える", () => {
    const base = new Y.Doc();
    base.getText("t").insert(0, "a".repeat(1_000));
    const baseUpdate = Y.encodeStateAsUpdate(base);
    const editor = new Y.Doc();
    Y.applyUpdate(editor, baseUpdate);
    const sv = Y.encodeStateVector(editor);
    const text = editor.getText("t");
    editor.transact(() => {
      for (let i = 0; i < 500; i++) text.insert(i * 3 + 1, "b");
    });
    const merged = Y.mergeUpdates([baseUpdate, Y.encodeStateAsUpdate(editor, sv)]);

    const empty = new Y.Doc();
    const growth = novelGrowthWithoutScan(empty, merged);
    Y.applyUpdate(empty, merged);
    expect(growth.structs).toBeGreaterThanOrEqual(countStructs(empty));
  });

  it("欠けた範囲を埋める Skip は数えない", () => {
    const a = new Y.Doc();
    const updates = recordUpdates(a);
    const map = a.getMap("m");
    map.set("x", 1);
    map.set("y", 2);
    map.set("z", 3);
    const gapped = Y.mergeUpdates([updates[0], updates[2]]);
    expect(Y.decodeUpdate(gapped).structs.some((struct) => struct instanceof Y.Skip)).toBe(true);
    expect(novelGrowthWithoutScan(new Y.Doc(), gapped)).toEqual({ structs: 2, bytes: gapped.byteLength });
  });

  it("Item の先頭の前・末尾の後への挿入では分割を数えない", () => {
    const worker = sixCharDoc();
    const editor = sixCharDoc();
    const sv = Y.encodeStateVector(editor);
    editor.clientID = 2;
    editor.transact(() => {
      editor.getText("t").insert(6, "Z");
      editor.getText("t").insert(0, "Y");
    });
    const update = Y.encodeStateAsUpdate(editor, sv);
    const novel = Y.diffUpdate(update, Y.encodeStateVector(worker));
    const before = countStructs(worker);
    expect(novelGrowthWithoutScan(worker, update)).toEqual({ structs: 2, bytes: novel.byteLength });
    Y.applyUpdate(worker, update);
    expect(countStructs(worker) - before).toBe(2);
  });

  it("origin だけが既存の Item の内側を指すと分割を 1 つ数える", () => {
    const worker = sixCharDoc();
    const update = singleCharUpdate({ client: 2, clock: 0 }, { client: 1, clock: 2 }, null);
    const before = countStructs(worker);
    expect(novelGrowthWithoutScan(worker, update)).toEqual({
      structs: 2,
      bytes: update.byteLength + SPLIT_STATE_BYTES,
    });
    Y.applyUpdate(worker, update);
    // "X" は "def" の後ろに並び、分かれた "abc" と "def" は transaction の終わりにまとめ直される
    expect(countStructs(worker) - before).toBeLessThanOrEqual(2);
  });

  it("rightOrigin だけが既存の Item の内側を指すと分割を 1 つ数える", () => {
    const worker = sixCharDoc();
    const update = singleCharUpdate({ client: 2, clock: 0 }, null, { client: 1, clock: 3 });
    const before = countStructs(worker);
    expect(novelGrowthWithoutScan(worker, update)).toEqual({
      structs: 2,
      bytes: update.byteLength + SPLIT_STATE_BYTES,
    });
    Y.applyUpdate(worker, update);
    expect(countStructs(worker) - before).toBe(2);
  });

  it("長さ 2 以上の GC の内側を指す挿入では分割を数えない", () => {
    const base = new Y.Doc();
    base.clientID = 1;
    const outer = base.getMap<Y.Text>("m");
    const inner = new Y.Text();
    outer.set("k", inner);
    inner.insert(0, "abcdef");
    const baseUpdate = Y.encodeStateAsUpdate(base);

    const worker = new Y.Doc();
    Y.applyUpdate(worker, baseUpdate);
    worker.clientID = 3;
    worker.getMap("m").delete("k");
    const gcs = worker.store.clients.get(1)!.filter((struct) => struct instanceof Y.GC);
    expect(gcs.some((struct) => struct.length >= 2)).toBe(true);

    const editor = new Y.Doc();
    Y.applyUpdate(editor, baseUpdate);
    editor.clientID = 2;
    const sv = Y.encodeStateVector(editor);
    editor.getMap<Y.Text>("m").get("k")!.insert(3, "X");
    const update = Y.encodeStateAsUpdate(editor, sv);
    const novel = Y.diffUpdate(update, Y.encodeStateVector(worker));
    expect(novelGrowthWithoutScan(worker, update)).toEqual({ structs: 1, bytes: novel.byteLength });
  });

  it("削除範囲の始まりだけ・終わりだけが Item の内側にあると分割を 1 つ数える", () => {
    for (const [index, length] of [
      [0, 2],
      [4, 2],
    ]) {
      const worker = sixCharDoc();
      const editor = sixCharDoc();
      const sv = Y.encodeStateVector(editor);
      editor.getText("t").delete(index, length);
      const update = Y.encodeStateAsUpdate(editor, sv);
      const novel = Y.diffUpdate(update, Y.encodeStateVector(worker));
      const before = countStructs(worker);
      expect(novelGrowthWithoutScan(worker, update)).toEqual({
        structs: 1,
        bytes: novel.byteLength + SPLIT_STATE_BYTES,
      });
      Y.applyUpdate(worker, update);
      expect(countStructs(worker) - before).toBe(1);
    }
  });
});

describe("pending が解けるときの増加", () => {
  /** 各 update の判定の直前の countDocStructs + 見積もりが、適用後の実数を下回らないか */
  function expectBoundedSequence(updates: Uint8Array[]): Y.Doc {
    const worker = new Y.Doc();
    for (const update of updates) {
      const bound = countDocStructs(worker) + novelGrowthWithoutScan(worker, update).structs;
      Y.applyUpdate(worker, update);
      expect(countStructs(worker)).toBeLessThanOrEqual(bound);
    }
    return worker;
  }

  it("pending の Item が後から届いた長い Item を分ける分を、予約として数えておく", () => {
    const a = new Y.Doc();
    a.clientID = 1;
    const aUpdates = recordUpdates(a);
    for (let i = 0; i < 3; i++) a.getText("t").insert(i * 50, "a".repeat(50));

    const b = new Y.Doc();
    b.clientID = 2;
    for (const update of aUpdates) Y.applyUpdate(b, update);
    const bUpdates = recordUpdates(b);
    const bText = b.getText("t");
    bText.insert(0, "B"); // B:0（後で届ける）
    b.transact(() => {
      // A の文字の間への挿入（origin・rightOrigin ともに A の Item の内側）
      for (let i = 0; i < 40; i++) bText.insert(i * 4 + 2, "b");
    });
    const [firstB, pendingB] = bUpdates;

    const worker = expectBoundedSequence([pendingB, ...aUpdates, firstB]);
    expect(worker.store.pendingStructs).toBeNull();
    expect(bText.toString()).toBe(worker.getText("t").toString());
  });

  it("pending の削除範囲が、後から届いた Item の内側で分ける分は、その update の見積もりに収まる", () => {
    const a = new Y.Doc();
    a.clientID = 1;
    const aUpdates = recordUpdates(a);
    a.getText("t").insert(0, "abc");
    a.getText("t").insert(3, "defghi");

    const editor = new Y.Doc();
    editor.clientID = 2;
    for (const update of aUpdates) Y.applyUpdate(editor, update);
    const sv = Y.encodeStateVector(editor);
    editor.getText("t").delete(4, 3); // A:4〜A:6（2 通目の Item の内側）
    const deletion = Y.encodeStateAsUpdate(editor, sv);

    const pendingWorker = new Y.Doc();
    Y.applyUpdate(pendingWorker, aUpdates[0]);
    Y.applyUpdate(pendingWorker, deletion);
    expect(pendingWorker.store.pendingDs).not.toBeNull();

    const worker = expectBoundedSequence([aUpdates[0], deletion, aUpdates[1]]);
    expect(worker.store.pendingDs).toBeNull();
    expect(worker.getText("t").toString()).toBe("abcdhi");
  });
});

/** 古い参加者が 3〜5 文字目を消し、Worker では別の client が全部消した（長さ 10 の削除済み Item 1 個）状態 */
function deletedTextScenario(): { worker: Y.Doc; staleDeletion: Uint8Array } {
  const base = new Y.Doc();
  base.clientID = 1;
  base.getText("t").insert(0, "abcdefghij");
  const baseUpdate = Y.encodeStateAsUpdate(base);

  const stale = new Y.Doc();
  stale.clientID = 2;
  Y.applyUpdate(stale, baseUpdate);
  stale.getText("t").delete(3, 3);

  const worker = new Y.Doc();
  Y.applyUpdate(worker, baseUpdate);
  worker.clientID = 3;
  worker.getText("t").delete(0, 10);
  const staleDeletion = Y.encodeStateAsUpdate(stale, Y.encodeStateVector(worker));
  return { worker, staleDeletion };
}

describe("削除済みの Item への削除範囲", () => {
  it("Worker で削除済みの長い Item の内側を指す削除範囲は分割に数えない", () => {
    const { worker, staleDeletion } = deletedTextScenario();
    const structs = worker.store.clients.get(1)!;
    expect(structs).toHaveLength(1);
    expect(structs[0].length).toBe(10);
    expect(structs[0].deleted).toBe(true);

    const novel = Y.diffUpdate(staleDeletion, Y.encodeStateVector(worker));
    expect(novelGrowthWithoutScan(worker, staleDeletion)).toEqual({ structs: 0, bytes: novel.byteLength });
    const before = countStructs(worker);
    Y.applyUpdate(worker, staleDeletion);
    expect(countStructs(worker)).toBe(before);
  });
});

describe("pending の予約で上限を超えた後の判定", () => {
  it("pending を作る update を通した後も、既存の参加者の struct を増やさない step2 は通る", () => {
    const participant = new Y.Doc();
    const text = participant.getText("t");
    text.insert(0, "abcdef");
    text.delete(1, 2); // step2 に削除の情報が入り、bytes が 0 にならない

    const worker = new Y.Doc();
    Y.applyUpdate(worker, Y.encodeStateAsUpdate(participant));
    const budget = createDocumentBudget({
      countStructs: () => countDocStructs(worker),
      measureDocument: () => {
        const u = Y.encodeStateAsUpdate(worker);
        return { bytes: u.byteLength, nested: 0 };
      },
      limits: { maxStructs: 100, maxBytes: 1_000_000, maxNested: 1_000_000 },
    });

    const b = new Y.Doc();
    const bUpdates = recordUpdates(b);
    const map = b.getMap("m");
    map.set("first", 0); // B:0（届けない）
    b.transact(() => {
      for (let i = 0; i < 40; i++) map.set(`k${i}`, i);
    });
    const pendingUpdate = bUpdates[1];
    const pendingGrowth = { ...novelGrowthWithoutScan(worker, pendingUpdate), nested: 0 };
    expect(budget.admit(pendingGrowth, () => pendingGrowth)).toBe(true);
    Y.applyUpdate(worker, pendingUpdate);
    // 予約（40 × 3）で上限を超える
    expect(countDocStructs(worker)).toBeGreaterThan(100);

    const step2 = Y.encodeStateAsUpdate(participant, Y.encodeStateVector(worker));
    const growth = novelGrowthWithoutScan(worker, step2);
    expect(growth.structs).toBe(0);
    expect(growth.bytes).toBeGreaterThan(2);
    const step2Growth = { ...growth, nested: 0 };
    expect(budget.admit(step2Growth, () => step2Growth)).toBe(true);
  });

  it("pending の予約で上限を超えた後も、削除済みの Item への削除だけの古い step2 は通る", () => {
    const { worker, staleDeletion } = deletedTextScenario();
    const budget = createDocumentBudget({
      countStructs: () => countDocStructs(worker),
      measureDocument: () => {
        const u = Y.encodeStateAsUpdate(worker);
        return { bytes: u.byteLength, nested: 0 };
      },
      limits: { maxStructs: 100, maxBytes: 1_000_000, maxNested: 1_000_000 },
    });
    const b = new Y.Doc();
    const bUpdates = recordUpdates(b);
    const map = b.getMap("m");
    map.set("first", 0); // B:0（届けない）
    b.transact(() => {
      for (let i = 0; i < 40; i++) map.set(`k${i}`, i);
    });
    const pendingGrowth = { ...novelGrowthWithoutScan(worker, bUpdates[1]), nested: 0 };
    expect(budget.admit(pendingGrowth, () => pendingGrowth)).toBe(true);
    Y.applyUpdate(worker, bUpdates[1]);
    expect(countDocStructs(worker)).toBeGreaterThan(100);

    const staleGrowth = { ...novelGrowthWithoutScan(worker, staleDeletion), nested: 0 };
    expect(budget.admit(staleGrowth, () => staleGrowth)).toBe(true);
  });
});

describe("readNovelUpdate", () => {
  it("空の文書には diffUpdate の結果を返し、下限は走査の struct・入れ子の数と novel の byte 数", () => {
    const update = Y.encodeStateAsUpdate(editedMapDoc(50, 100));
    const { novel, lowerBound } = readNovelUpdate(new Y.Doc(), update);
    expect(novel).toEqual(Y.diffUpdate(update, Y.encodeStateVector(new Y.Doc())));
    expect(novel.byteLength).toBe(update.byteLength);
    const scan = scanUpdate(update);
    expect(lowerBound).toEqual({ structs: scan.structs, bytes: update.byteLength, nested: scan.nested });
  });

  it("同じ内容を持つ文書には struct も入れ子の値も 0 を返す", () => {
    const update = Y.encodeStateAsUpdate(editedMapDoc(50, 100));
    const target = new Y.Doc();
    Y.applyUpdate(target, update);
    const { novel, lowerBound } = readNovelUpdate(target, update);
    expect(lowerBound.structs).toBe(0);
    expect(novel).toEqual(Y.diffUpdate(update, Y.encodeStateVector(target)));
    expect(lowerBound.bytes).toBe(novel.byteLength);
    expect(lowerBound.nested).toBe(0);
  });

  it("入れ子の値（配列 1・object 1・キー 5）を数える", () => {
    const doc = new Y.Doc();
    doc.getMap("meta").set("relations", [{ id: 1, fromId: 2, toId: 3, kind: "x", directed: true }]);
    const update = Y.encodeStateAsUpdate(doc);
    const { lowerBound } = readNovelUpdate(new Y.Doc(), update);
    expect(lowerBound.nested).toBe(7);
    expect(lowerBound.nested).toBe(scanUpdate(update).nested);
  });

  it("struct の数は decode した後に数える増加以下（下限）", () => {
    const source = editedMapDoc(50, 100);
    const nodes = source.getMap<Y.Map<unknown>>("nodes");
    for (let id = 1; id <= 10; id++) nodes.delete(String(id));
    const update = Y.encodeStateAsUpdate(source);
    expect(
      Y.decodeUpdate(update).structs.some((struct) => struct instanceof Y.GC && struct.length >= 2),
    ).toBe(true);
    const empty = new Y.Doc();
    const { novel, lowerBound } = readNovelUpdate(empty, update);
    expect(lowerBound.structs).toBeLessThanOrEqual(
      measureNovelGrowth(empty, novel, lowerBound.nested).structs,
    );
  });

  it("使わない内容の種類（Y.Text）の update で例外を投げる", () => {
    const doc = new Y.Doc();
    doc.getText("t").insert(0, "abc");
    expect(() => readNovelUpdate(new Y.Doc(), Y.encodeStateAsUpdate(doc))).toThrow();
  });
});

describe("measureNovelGrowth", () => {
  it("nested は渡した走査の値をそのまま返す", () => {
    const update = Y.encodeStateAsUpdate(editedMapDoc(5, 0));
    expect(measureNovelGrowth(new Y.Doc(), update, 123).nested).toBe(123);
  });
});

describe("measureDocumentSize", () => {
  it("空の文書は encodeStateAsUpdate の byte 数と入れ子の値 0", () => {
    const doc = new Y.Doc();
    expect(measureDocumentSize(doc)).toEqual({
      bytes: Y.encodeStateAsUpdate(doc).byteLength,
      nested: 0,
    });
  });

  it("encodeStateAsUpdate の byte 数と、その走査の入れ子の値の数を返す", () => {
    const doc = new Y.Doc();
    doc.getMap("m").set("v", { a: [1, 2], b: { c: 3 } });
    const state = Y.encodeStateAsUpdate(doc);
    const size = measureDocumentSize(doc);
    expect(size).toEqual({ bytes: state.byteLength, nested: scanUpdate(state).nested });
    // object 1 + キー 2、配列 1、object 1 + キー 1
    expect(size.nested).toBe(6);
  });
});

describe("countDocStructs", () => {
  it("空の文書は 0、適用済みの文書は store の struct の数", () => {
    expect(countDocStructs(new Y.Doc())).toBe(0);
    const doc = new Y.Doc();
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(editedMapDoc(10, 5)));
    expect(countDocStructs(doc)).toBe(countStructs(doc));
  });

  it("依存の欠けた pending の struct も数え、pending が解けたら store の数に戻る", () => {
    const a = new Y.Doc();
    const map = a.getMap("m");
    map.set("x", 1);
    const sv = Y.encodeStateVector(a);
    map.set("y", 2);
    map.set("z", 3);
    const tail = Y.encodeStateAsUpdate(a, sv);

    const p = new Y.Doc();
    Y.applyUpdate(p, tail);
    expect(countStructs(p)).toBe(0);
    // pending の Item は「長さ + 2」の予約で数える: 長さ 1 の Item 2 個で (1 + 2) × 2 = 6
    expect(countDocStructs(p)).toBe(6);
    // 同じ pending のまま 2 回呼んでも同じ値（覚えた値を使う経路）
    expect(countDocStructs(p)).toBe(6);

    Y.applyUpdate(p, Y.encodeStateAsUpdate(a));
    expect(countStructs(p)).toBe(3);
    expect(countDocStructs(p)).toBe(3);
  });

  it("先行する親の更新を待つ長さ 2 の GC は、分割せず 1 件分だけ予約する", () => {
    const source = new Y.Doc();
    const parent = source.getMap("nodes");
    const child = new Y.Map();
    parent.set("child", child);
    const before = Y.encodeStateVector(source);
    child.set("label", "old");
    child.set("x", 10);
    parent.delete("child");

    const worker = new Y.Doc();
    Y.applyUpdate(worker, Y.encodeStateAsUpdate(source, before));
    expect(countStructs(worker)).toBe(0);
    expect(worker.store.pendingStructs).not.toBeNull();
    const pending = Y.decodeUpdateV2(worker.store.pendingStructs!.update).structs;
    expect(pending).toHaveLength(1);
    expect(pending[0]).toBeInstanceOf(Y.GC);
    expect(pending[0].length).toBe(2);
    expect(countDocStructs(worker)).toBe(1);
  });

  it("pending が別の値に変わったら数え直す", () => {
    const a = new Y.Doc();
    const updates = recordUpdates(a);
    const map = a.getMap("m");
    map.set("x", 1);
    map.set("y", 2);
    map.set("z", 3);

    const p = new Y.Doc();
    Y.applyUpdate(p, updates[2]);
    // 長さ 1 の Item 1 個: 1 + 2 = 3
    expect(countDocStructs(p)).toBe(3);
    Y.applyUpdate(p, updates[1]);
    expect(p.store.pendingStructs).not.toBeNull();
    // 長さ 1 の Item 2 個: (1 + 2) × 2 = 6
    expect(countDocStructs(p)).toBe(6);
  });

  it("pendingDs（削除範囲だけ）は予約に数えず、pendingDs だけが変わっても数は変わらない", () => {
    const a = new Y.Doc();
    a.clientID = 1;
    const aUpdates = recordUpdates(a);
    a.getText("t").insert(0, "abc");
    a.getText("t").insert(3, "defghi");

    const editor = new Y.Doc();
    editor.clientID = 2;
    for (const update of aUpdates) Y.applyUpdate(editor, update);
    const sv = Y.encodeStateVector(editor);
    editor.getText("t").delete(4, 1);
    const firstDeletion = Y.encodeStateAsUpdate(editor, sv);
    const sv2 = Y.encodeStateVector(editor);
    editor.getText("t").delete(5, 1);
    const secondDeletion = Y.encodeStateAsUpdate(editor, sv2);

    const p = new Y.Doc();
    Y.applyUpdate(p, aUpdates[0]);
    Y.applyUpdate(p, firstDeletion);
    const firstPendingDs = p.store.pendingDs;
    expect(firstPendingDs).not.toBeNull();
    expect(p.store.pendingStructs).toBeNull();
    expect(countDocStructs(p)).toBe(countStructs(p));

    Y.applyUpdate(p, secondDeletion);
    expect(p.store.pendingDs).not.toBeNull();
    expect(p.store.pendingDs).not.toBe(firstPendingDs);
    expect(countDocStructs(p)).toBe(countStructs(p));
  });

  it("pending の欠けた範囲を埋める Skip は予約に数えない", () => {
    const a = new Y.Doc();
    const updates = recordUpdates(a);
    const map = a.getMap("m");
    for (const key of ["x", "y", "z", "w"]) map.set(key, 1);

    const p = new Y.Doc();
    Y.applyUpdate(p, updates[1]);
    Y.applyUpdate(p, updates[3]);
    const pending = Y.decodeUpdateV2(p.store.pendingStructs!.update).structs;
    expect(pending.some((struct) => struct instanceof Y.Skip)).toBe(true);
    // 長さ 1 の Item 2 個（y と w）: (1 + 2) × 2 = 6
    expect(countDocStructs(p)).toBe(6);
  });
});
