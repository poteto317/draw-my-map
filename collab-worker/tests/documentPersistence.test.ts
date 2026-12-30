import {
  createDocumentPersistence,
  MAX_LOG_BYTES,
  MAX_LOG_ENTRIES,
  MAX_LOG_UPDATE_BYTES,
} from "../src/documentPersistence";
import { loadDocument, storeDocument, storeDocumentUpdate } from "../src/roomDocument";
import { Y } from "../src/yjsProtocol";

type Outcome = "ok" | "fail" | Promise<void>;
type Data = Map<string, unknown>;

/** 書き込みの成否を呼び出しごとに決められる storage。成功が決まったときにだけ中身へ反映する */
function createStorage(data: Data = new Map()) {
  const puts: string[][] = [];
  const control = { next: [] as Outcome[], always: "ok" as Outcome };
  const storage = {
    get: async (key: string) => data.get(key),
    list: async ({ prefix }: { prefix: string }) =>
      new Map([...data].filter(([key]) => key.startsWith(prefix)).reverse()),
    put: async (key: string | Record<string, unknown>, value?: unknown) => {
      const entries = structuredClone(typeof key === "string" ? { [key]: value } : key);
      puts.push(Object.keys(entries));
      const outcome = control.next.shift() ?? control.always;
      if (outcome === "fail") throw new Error("storage down");
      if (outcome !== "ok") await outcome;
      for (const [k, v] of Object.entries(entries)) data.set(k, v);
    },
  } as unknown as DurableObjectStorage;
  return { storage, data, puts, control };
}

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject: () => reject(new Error("storage down")) };
}

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const isSnapshot = (keys: string[] | undefined) => keys?.includes("document") ?? false;

/** バイト数だけを見るテスト用（中身は Yjs の update でなくてよい） */
function createRaw(data?: Data) {
  const fake = createStorage(data);
  let failures = 0;
  const persistence = createDocumentPersistence({
    storage: fake.storage,
    encodeDocument: () => new Uint8Array([1]),
    onWriteFailed: () => { failures++; },
  });
  return {
    ...fake,
    persistence,
    failures: () => failures,
    save: (size = 1) => persistence.saveUpdate("map", new Uint8Array(size)),
  };
}

/** 文書の変更をそのまま保存へ流す */
function createLive(data?: Data, doc = new Y.Doc()) {
  const fake = createStorage(data);
  const persistence = createDocumentPersistence({
    storage: fake.storage,
    encodeDocument: () => Y.encodeStateAsUpdate(doc),
    onWriteFailed: () => {},
  });
  const listen = () => doc.on("update", (update: Uint8Array, origin: unknown) => {
    if (origin !== "seed") persistence.saveUpdate("map", update);
  });
  return { ...fake, persistence, doc, listen, set: (key: string, value: unknown) => doc.getMap("m").set(key, value) };
}

function live() {
  const room = createLive();
  room.listen();
  return room;
}

async function reopen(data: Data) {
  const room = createLive(new Map(data));
  const saved = await room.persistence.restore();
  for (const update of saved?.updates ?? []) Y.applyUpdate(room.doc, update, "seed");
  room.listen();
  return room;
}

function expectSameDoc(actual: Y.Doc, expected: Y.Doc) {
  expect(actual.getMap("m").toJSON()).toEqual(expected.getMap("m").toJSON());
  expect(Y.decodeStateVector(Y.encodeStateVector(actual))).toEqual(
    Y.decodeStateVector(Y.encodeStateVector(expected)),
  );
}

const generationOf = (data: Data) => (data.get("document") as { generation?: number }).generation;

describe("差分の追記と圧縮", () => {
  it("保存が無ければ null を返し、flush は何も書かない", async () => {
    const { persistence, puts } = createRaw();
    expect(await persistence.restore()).toBeNull();
    await persistence.flush();
    expect(puts).toEqual([]);
  });

  it("最初の確定までは毎回全体を書き、確定後は同じターンで 1 キーだけ追記する", async () => {
    const { save, puts, persistence } = createRaw();
    save();
    save();
    expect(puts).toEqual([["document", "doc:0"], ["document", "doc:0"]]);
    await persistence.flush();
    save();
    save();
    expect(puts.slice(2)).toEqual([["upd:1:000000"], ["upd:1:000001"]]);
  });

  it("差分がちょうど上限の件数までは追記し、次の 1 通で圧縮する", async () => {
    const { save, puts, persistence } = createRaw();
    save();
    await persistence.flush();
    for (let i = 0; i < MAX_LOG_ENTRIES; i++) save();
    expect(puts.filter(isSnapshot)).toHaveLength(1);
    save();
    expect(isSnapshot(puts.at(-1))).toBe(true);
    save();
    expect(puts.at(-1)).toEqual(["upd:0:000000"]);
  });

  it("差分の合計がちょうど上限までは追記し、1 バイト超えると圧縮する", async () => {
    const { save, puts, persistence } = createRaw();
    save();
    await persistence.flush();
    for (let i = 0; i < MAX_LOG_BYTES / MAX_LOG_UPDATE_BYTES; i++) save(MAX_LOG_UPDATE_BYTES);
    expect(puts.filter(isSnapshot)).toHaveLength(1);
    save(1);
    expect(isSnapshot(puts.at(-1))).toBe(true);
  });

  it("1 通がちょうど上限なら追記し、1 バイト超えると圧縮する", async () => {
    const { save, puts, persistence } = createRaw();
    save();
    await persistence.flush();
    save(MAX_LOG_UPDATE_BYTES);
    expect(puts.at(-1)).toEqual(["upd:1:000000"]);
    save(MAX_LOG_UPDATE_BYTES + 1);
    expect(isSnapshot(puts.at(-1))).toBe(true);
  });

  it("saveSnapshot は差分の量によらず全体を書く", () => {
    const { save, puts, persistence } = createRaw();
    save();
    persistence.saveSnapshot("map");
    expect(puts.filter(isSnapshot)).toHaveLength(2);
  });

  it("圧縮後は前の世代の差分を読まず、枠は 2 世代後に使い回す", async () => {
    const { save, puts, persistence, storage } = createRaw();
    save();
    await persistence.flush();
    save();
    save();
    await persistence.flush();
    persistence.saveSnapshot("map");
    await persistence.flush();
    expect(await loadDocument(storage)).toMatchObject({ generation: 2, updates: [], nextUpdates: [] });
    persistence.saveSnapshot("map");
    await persistence.flush();
    save();
    await persistence.flush();
    expect(puts.at(-1)).toEqual(["upd:1:000000"]);
    const loaded = await loadDocument(storage);
    expect(loaded).toMatchObject({ generation: 3, nextUpdates: [] });
    expect(loaded!.updates.map(({ index }) => index)).toEqual([0]);
  });
});

describe("復元", () => {
  it.each(["欠落", "1 バイト不足", "1 バイト超過"])("分割保存した末尾の断片が%sなら復元を拒否する", async (damage) => {
    const room = live();
    const chunkBytes = 64 * 1024;
    room.set("label", "a".repeat(chunkBytes));
    await room.persistence.flush();
    const key = `doc:${chunkBytes}`;
    const tail = Y.encodeStateAsUpdate(room.doc).slice(chunkBytes);
    expect(room.data.get("doc:0")).toHaveLength(chunkBytes);
    expect(tail.length).toBeGreaterThan(1);
    expect(room.data.get(key)).toEqual(tail);

    if (damage === "欠落") room.data.delete(key);
    else if (damage === "1 バイト不足") room.data.set(key, tail.slice(0, -1));
    else room.data.set(key, Uint8Array.of(...tail, 0));

    const next = createRaw(room.data);
    await expect(next.persistence.restore()).rejects.toThrow(/^missing-room-chunk$/);
    expect(next.puts).toEqual([]);
  });

  it("続きの番号から追記を再開する", async () => {
    const room = live();
    for (let i = 0; i < 4; i++) {
      room.set(`k${i}`, i);
      await room.persistence.flush();
    }
    const next = await reopen(room.data);
    expectSameDoc(next.doc, room.doc);
    next.set("after", 1);
    expect(next.puts).toEqual([["upd:1:000003"]]);
    await next.persistence.flush();
    expectSameDoc((await reopen(next.data)).doc, next.doc);
  });

  it("件数を引き継いで上限で圧縮する", async () => {
    const first = createRaw();
    first.save();
    await first.persistence.flush();
    for (let i = 1; i < MAX_LOG_ENTRIES; i++) first.save();
    await first.persistence.flush();
    const next = createRaw(first.data);
    await next.persistence.restore();
    next.save();
    expect(next.puts).toEqual([["upd:1:000255"]]);
    next.save();
    expect(isSnapshot(next.puts.at(-1))).toBe(true);
  });

  it.each([[0, false], [1, true]])("合計のバイト数を引き継いで上限で圧縮する（超過=%i）", async (over, compacted) => {
    const first = createRaw();
    first.save();
    await first.persistence.flush();
    for (let i = 1; i < MAX_LOG_BYTES / MAX_LOG_UPDATE_BYTES; i++) first.save(MAX_LOG_UPDATE_BYTES);
    first.save(MAX_LOG_UPDATE_BYTES - 1);
    await first.persistence.flush();
    const next = createRaw(first.data);
    await next.persistence.restore();
    next.save(1 + over);
    expect(isSnapshot(next.puts.at(-1))).toBe(compacted);
  });

  it("旧形式を読み、残っている差分は使わず、次の保存はスナップショットにする", async () => {
    const old = new Y.Doc();
    old.getMap("m").set("a", 1);
    const update = Y.encodeStateAsUpdate(old);
    const room = await reopen(new Map<string, unknown>([
      ["document", { sessionId: "map", length: update.length }],
      ["doc:0", update],
      ["upd:1:000000", { generation: 1, update: new Uint8Array([9]) }],
    ]));
    expectSameDoc(room.doc, old);
    expect(await loadDocument(room.storage)).toMatchObject({ generation: null, updates: [], nextUpdates: [] });
    room.set("b", 2);
    expect(isSnapshot(room.puts[0])).toBe(true);
    await room.persistence.flush();
    expect(generationOf(room.data)).toBe(1);
  });

  it.each([0, -1, 1.5, "1", null])("generation が不正（%p）なら例外にする", async (generation) => {
    const { storage } = createStorage(new Map<string, unknown>([
      ["document", { sessionId: "map", length: 1, generation }],
      ["doc:0", new Uint8Array([1])],
    ]));
    await expect(loadDocument(storage)).rejects.toThrow("invalid-room-document");
  });

  it.each([
    ["upd:1:000000", { generation: 1, update: "text" }],
    ["upd:0:000000", { generation: 2 }],
    ["upd:1:000000", { update: new Uint8Array([1]) }],
    ["upd:1:000000", null],
    ["upd:1:x", { generation: 1, update: new Uint8Array([1]) }],
  ])("形の壊れた差分（%s %j）は例外にする", async (key, value) => {
    const { storage, data } = createStorage();
    await storeDocument(storage, "map", new Uint8Array([1]), 1);
    data.set(key, value);
    await expect(loadDocument(storage)).rejects.toThrow("invalid-room-document");
  });

  it("欠番があれば読める差分を適用し、次の flush がスナップショットを書く", async () => {
    const room = live();
    for (let i = 0; i < 4; i++) {
      room.set(`k${i}`, i);
      await room.persistence.flush();
    }
    room.data.delete("upd:1:000001");
    const next = await reopen(room.data);
    expect(next.doc.getMap("m").get("k1")).toBe(1);
    expect(next.puts).toEqual([]);
    await next.persistence.flush();
    expect(next.puts).toHaveLength(1);
    expect(isSnapshot(next.puts[0])).toBe(true);
    await next.persistence.flush();
    expect(next.puts).toHaveLength(1);
  });

  it("1 つ新しい世代の差分も適用し、番号はその続きから使う", async () => {
    const room = live();
    room.set("a", 1);
    await room.persistence.flush();
    room.set("b", 2);
    await room.persistence.flush();
    let update!: Uint8Array;
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(room.doc));
    other.once("update", (value: Uint8Array) => { update = value; });
    other.getMap("m").set("c", 3);
    await storeDocumentUpdate(room.storage, 2, 4, update);

    const next = await reopen(room.data);
    expectSameDoc(next.doc, other);
    next.set("d", 4);
    expect(isSnapshot(next.puts[0])).toBe(true);
    await next.persistence.flush();
    expect(generationOf(next.data)).toBe(2);
    next.set("e", 5);
    expect(next.puts.at(-1)).toEqual(["upd:0:000005"]);
    await next.persistence.flush();
    expectSameDoc((await reopen(next.data)).doc, next.doc);
  });
});

describe("書き込みの失敗", () => {
  it("圧縮の put が失敗しても、前の世代から全編集を復元できる", async () => {
    const room = live();
    for (let i = 0; i < 5; i++) {
      room.set(`k${i}`, i);
      await room.persistence.flush();
    }
    room.control.always = "fail";
    room.persistence.saveSnapshot("map");
    await expect(room.persistence.flush()).rejects.toThrow("storage down");
    expect(generationOf(room.data)).toBe(1);
    expectSameDoc((await reopen(room.data)).doc, room.doc);
  });

  it("追記が失敗したら、書き直しも失敗しても次の保存はスナップショットにする", async () => {
    const { save, puts, control, persistence, failures } = createRaw();
    save();
    await persistence.flush();
    control.next = ["fail", "fail"];
    save();
    await settle();
    expect(failures()).toBe(2);
    // 書き直しは 1 回だけ
    expect(puts.map(isSnapshot)).toEqual([true, false, true]);
    save();
    expect(puts.map(isSnapshot)).toEqual([true, false, true, true]);
    await persistence.flush();
    save();
    expect(isSnapshot(puts.at(-1))).toBe(false);
  });

  it.each(["追記", "スナップショット"])("%sだけが失敗して後の追記が成功し、以後 update が無くても全編集が残る", async (kind) => {
    const room = live();
    room.set("a", 1);
    await room.persistence.flush();
    room.set("b", 2);
    await room.persistence.flush();
    room.control.next = ["fail"];
    room.set("lost", kind === "追記" ? 1 : "x".repeat(MAX_LOG_UPDATE_BYTES));
    room.set("later", 1);
    await settle();
    expect(room.puts.filter(isSnapshot)).toHaveLength(kind === "追記" ? 2 : 3);
    expectSameDoc((await reopen(room.data)).doc, room.doc);
  });

  it("flush は書き直しを待ち、穴を残さない", async () => {
    const room = live();
    room.set("a", 1);
    await room.persistence.flush();
    const rewrite = deferred();
    room.control.next = ["fail", "ok", rewrite.promise];
    room.set("lost", 1);
    room.set("later", 1);
    let flushed = false;
    const flush = room.persistence.flush().then(() => { flushed = true; });
    await settle();
    expect(flushed).toBe(false);
    rewrite.resolve();
    await flush;
    expectSameDoc((await reopen(room.data)).doc, room.doc);
  });

  it("失敗し続ける間は flush が 1 回だけ書いて例外にし、その次の flush で回復する", async () => {
    const room = live();
    room.set("a", 1);
    await room.persistence.flush();
    room.control.always = "fail";
    room.set("b", 2);
    await settle();
    const before = room.puts.length;
    await expect(room.persistence.flush()).rejects.toThrow("storage down");
    await settle();
    expect(room.puts).toHaveLength(before + 1);
    room.control.always = "ok";
    await room.persistence.flush();
    expectSameDoc((await reopen(room.data)).doc, room.doc);
  });

  it("続けて失敗しても、書き直しは重ねない", async () => {
    const { save, puts, control, persistence } = createRaw();
    save();
    await persistence.flush();
    control.next = ["fail", "fail", "fail"];
    save();
    save();
    save();
    await persistence.flush();
    expect(puts.filter(isSnapshot)).toHaveLength(2);
  });

  it("確定待ちの間に追記し、スナップショットだけが失敗しても、確定済みの世代の差分は欠けない", async () => {
    const room = live();
    for (let i = 0; i < 4; i++) {
      room.set(`k${i}`, i);
      await room.persistence.flush();
    }
    const confirmed = await loadDocument(room.storage);
    const snapshot = deferred();
    room.control.next = [snapshot.promise];
    room.persistence.saveSnapshot("map");
    room.set("during", 1);
    expect(room.puts.at(-1)).toEqual(["upd:0:000000"]);
    room.control.always = "fail";
    snapshot.reject();
    await settle();
    expect((await loadDocument(room.storage))!.updates).toEqual(confirmed!.updates);
    expectSameDoc((await reopen(room.data)).doc, room.doc);
  });

  it("確定待ちの間にスナップショットを重ね、後の方だけが失敗しても欠けない", async () => {
    const room = live();
    for (let i = 0; i < 4; i++) {
      room.set(`k${i}`, i);
      await room.persistence.flush();
    }
    const [first, second] = [deferred(), deferred()];
    room.control.next = [first.promise, "ok", second.promise];
    room.persistence.saveSnapshot("map");
    room.set("between", 1);
    room.persistence.saveSnapshot("map");
    room.set("after", 1);
    // 世代は確定済みの 1 つ先のままなので、番号は続きになる
    expect(room.puts.at(-1)).toEqual(["upd:0:000001"]);
    room.control.always = "fail";
    first.resolve();
    await settle();
    second.reject();
    await settle();
    expect(generationOf(room.data)).toBe(2);
    expectSameDoc((await reopen(room.data)).doc, room.doc);
  });

  it.each([true, false])("確定待ち中の追記が失敗し、後でそのスナップショットが成功しても書き直す（書き直しの成功=%s）", async (ok) => {
    const room = live();
    room.set("a", 1);
    await room.persistence.flush();
    const snapshot = deferred();
    room.control.next = [snapshot.promise, "fail"];
    room.control.always = ok ? "ok" : "fail";
    room.persistence.saveSnapshot("map");
    room.set("lost", 1);
    snapshot.resolve();
    await settle();
    expect(room.puts).toHaveLength(4);
    expect(isSnapshot(room.puts[3])).toBe(true);
    if (ok) {
      await room.persistence.flush();
      expect(room.puts).toHaveLength(4);
      expectSameDoc((await reopen(room.data)).doc, room.doc);
    } else {
      await expect(room.persistence.flush()).rejects.toThrow("storage down");
    }
  });

  it("書き直しの確定待ち中の保存が失敗しても、以後 update が無いまま全編集が残る", async () => {
    const room = live();
    room.set("a", 1);
    await room.persistence.flush();
    const rewrite = deferred();
    room.control.next = ["fail", rewrite.promise, "fail"];
    room.set("lost", 1);
    await settle();
    room.set("lostToo", 1);
    await settle();
    rewrite.resolve();
    await settle();
    expectSameDoc((await reopen(room.data)).doc, room.doc);
  });

  it.each(["旧形式", "文書なし"])("最初のスナップショットだけが失敗し、後の保存が成功すれば、flush せずに復元しても全編集が残る（%s）", async (start) => {
    const old = new Y.Doc();
    old.getMap("m").set("old", 1);
    const update = Y.encodeStateAsUpdate(old);
    const room = await reopen(start === "文書なし" ? new Map() : new Map<string, unknown>([
      ["document", { sessionId: "map", length: update.length }],
      ["doc:0", update],
    ]));
    const first = deferred();
    room.control.next = [first.promise, "ok"];
    room.control.always = "fail";
    room.set("a", 1);
    room.set("b", 2);
    first.reject();
    await settle();
    expectSameDoc((await reopen(room.data)).doc, room.doc);
  });
});

/** 種を固定した乱数（mulberry32） */
function random(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("乱数の編集列", () => {
  it.each([[1, 0], [2, 0], [3, 0.1], [4, 0.3]])("任意の時点で復元した文書が元と一致する（種=%i、失敗率=%d）", async (seed, failureRate) => {
    const next = random(seed);
    let room = live();
    for (let i = 0; i < 900; i++) {
      if (next() < failureRate) room.control.next = ["fail"];
      const key = `n${Math.floor(next() * 40)}`;
      const action = next();
      if (action < 0.1) room.doc.getMap("m").delete(key);
      else if (action < 0.12) room.set(key, "x".repeat(MAX_LOG_UPDATE_BYTES + 1));
      else if (action < 0.3) room.set(key, "y".repeat(Math.floor(next() * 4000)));
      else room.set(key, i);
      if (next() < 0.05) {
        room.control.next = [];
        await room.persistence.flush();
        const restored = await reopen(room.data);
        expectSameDoc(restored.doc, room.doc);
        if (next() < 0.3) room = restored;
      }
    }
  });
});

describe("乱数の確定待ち・失敗・停止", () => {
  type Put = { entries: Record<string, unknown>; ok: boolean; applied: boolean; resolve: () => void; reject: (error: Error) => void };

  // 編集を番号で表し、update は番号の一覧にする（どの編集が残ったかを直接比べるため）
  const encode = (ids: Iterable<number>, size = 0) =>
    new TextEncoder().encode(JSON.stringify([...ids]).padEnd(size));
  const decode = (update: Uint8Array): number[] => JSON.parse(new TextDecoder().decode(update));

  async function restoredIds(data: Data) {
    const loaded = await loadDocument(createStorage(data).storage);
    if (!loaded) return new Set<number>();
    const logs = [...loaded.updates, ...loaded.nextUpdates].map(({ update }) => update);
    return new Set([loaded.update, ...logs].flatMap(decode));
  }

  /** put は呼び出し順に適用し、完了の通知は適用済みの中から任意の順で返す */
  async function openRoom(data: Data, stored: Set<number>, succeeds: () => boolean) {
    const queue: Put[] = [];
    const ids = new Set<number>();
    const persistence = createDocumentPersistence({
      storage: {
        ...createStorage(data).storage,
        put: (key: string | Record<string, unknown>, value?: unknown) => new Promise<void>((resolve, reject) => {
          const entries = structuredClone(typeof key === "string" ? { [key]: value } : key);
          queue.push({ entries, ok: succeeds(), applied: false, resolve, reject });
        }),
      } as unknown as DurableObjectStorage,
      encodeDocument: () => encode(ids),
      onWriteFailed: () => {},
    });
    const saved = await persistence.restore();
    for (const id of saved?.updates.flatMap(decode) ?? []) ids.add(id);
    return {
      persistence,
      ids,
      queue,
      apply() {
        const put = queue.find(({ applied }) => !applied);
        if (!put) return;
        put.applied = true;
        if (!put.ok) return;
        for (const [key, value] of Object.entries(put.entries)) {
          data.set(key, value);
          if (key.startsWith("doc:")) decode(value as Uint8Array).forEach((id) => stored.add(id));
          if (key.startsWith("upd:")) decode((value as { update: Uint8Array }).update).forEach((id) => stored.add(id));
        }
      },
      notify(pick: number) {
        const applied = queue.filter((put) => put.applied);
        const put = applied[Math.floor(pick * applied.length)];
        if (!put) return;
        queue.splice(queue.indexOf(put), 1);
        if (put.ok) put.resolve();
        else put.reject(new Error("storage down"));
      },
    };
  }

  const starts = ["世代あり", "旧形式", "文書なし"];
  const failureRates = [0, 0.05, 0.3, 0.7];

  it.each(starts.flatMap((start) => failureRates.map((rate) => [start, rate] as const)))(
    "成功した put の編集はすべて復元でき、一度復元できた編集は消えない（%s、失敗率=%d）",
    async (start, failureRate) => {
      for (let seed = 1; seed <= 20; seed++) {
        const next = random(seed);
        const data: Data = new Map();
        if (start !== "文書なし") {
          const update = encode([0]);
          data.set("document", { sessionId: "map", length: update.length, ...(start === "世代あり" && { generation: 1 }) });
          data.set("doc:0", update);
        }
        // 成功した put の編集と、一度復元できた編集。どちらも以後は必ず復元できる
        const stored = await restoredIds(data);
        const lost: string[] = [];
        const check = async (when: string, expected: Iterable<number> = stored) => {
          const restored = await restoredIds(data);
          for (const id of expected) if (!restored.has(id)) lost.push(`種=${seed} ${when}: ${id}`);
          restored.forEach((id) => stored.add(id));
        };
        let failing = true;
        const open = () => openRoom(data, stored, () => !failing || next() >= failureRate);
        let room = await open();

        for (let step = 1; step <= 150; step++) {
          const action = next();
          if (action < 0.35) {
            room.ids.add(step);
            const size = next();
            room.persistence.saveUpdate("map", encode([step], size < 0.08 ? MAX_LOG_UPDATE_BYTES + 1 : size < 0.4 ? 12_000 : 0));
          } else if (action < 0.6) room.apply();
          else if (action < 0.85) room.notify(next());
          else if (action < 0.88) room.persistence.saveSnapshot("map");
          else if (action < 0.93) {
            const wanted = [...room.ids];
            room.persistence.flush().then(() => check(`flush（手順 ${step}）`, wanted), () => {});
          } else if (action < 0.95) room = await open(); // 確定待ちを残したまま停止する
          if (next() < 0.6) await settle();
          await check(`手順 ${step}`);
          expect(lost).toEqual([]);
        }

        // 以後 update が無くても、書き込みが通れば全編集が残る
        failing = false;
        let done = false;
        const flushed = room.persistence.flush().catch(() => room.persistence.flush()).finally(() => { done = true; });
        while (!done) {
          room.apply();
          room.notify(next());
          await settle();
        }
        await flushed;
        await check("最後", room.ids);
        expect(lost).toEqual([]);
      }
    },
  );
});
