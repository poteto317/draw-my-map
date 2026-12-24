import { loadDocument, storeDocument, storeDocumentUpdate } from "./roomDocument.js";

/** 1 世代に追記する差分の上限（件数・合計・1 通）。超えるときは文書全体を書き直す */
export const MAX_LOG_ENTRIES = 256;
export const MAX_LOG_BYTES = 256 * 1024;
export const MAX_LOG_UPDATE_BYTES = 16 * 1024;

export type DocumentPersistence = {
  /** 保存済みの文書を適用順に返す（先頭がスナップショット）。無ければ null */
  restore(): Promise<{ sessionId: string; updates: Uint8Array[] } | null>;
  saveUpdate(sessionId: string, update: Uint8Array): void;
  saveSnapshot(sessionId: string): void;
  /** 未完了の書き込みをすべて待つ。失敗が残っていればスナップショットで書き直し、それも失敗すれば例外 */
  flush(): Promise<void>;
};

/** 文書の保存を、スナップショットと差分の追記に分ける。世代・番号・圧縮の判断と、失敗後の書き直しを受け持つ */
export function createDocumentPersistence(options: {
  storage: DurableObjectStorage;
  /** 今の文書全体。スナップショットを書くターンで呼ぶ */
  encodeDocument: () => Uint8Array;
  onWriteFailed: () => void;
}): DocumentPersistence {
  const { storage } = options;
  let sessionId = "";
  /** 確定済みのスナップショットの世代（0 は無し・旧形式） */
  let confirmedGeneration = 0;
  /** 差分を追記する世代。2 世代目からは、スナップショットの確定待ちの間も confirmedGeneration + 1 へ追記する */
  let generation = 0;
  let nextIndex = 0;
  let logBytes = 0;

  // 書き込みを始めた順の番号。後から始めたスナップショットの成功だけが、前の失敗を埋める。
  let sequence = 0;
  let lastFailed = 0;
  let lastSnapshot = 0;
  let lastError: unknown = new Error("room-write-failed");

  const pending = new Set<Promise<void>>();
  let rewriting: Promise<void> | null = null;

  const needsSnapshot = () => lastFailed > lastSnapshot;

  /** put を同じターンで呼び、成否を返す。失敗は記録し、例外にしない */
  async function attempt(put: () => Promise<void>, onStored?: (started: number) => void): Promise<boolean> {
    const started = ++sequence;
    try {
      await put();
      onStored?.(started);
      return true;
    } catch (error) {
      lastFailed = Math.max(lastFailed, started);
      lastError = error;
      options.onWriteFailed();
      return false;
    }
  }

  function writeSnapshot(): Promise<boolean> {
    // 確定済みの世代の差分を上書きしないよう、確定前に重ねて書くときも世代は 1 つしか進めない。
    const target = confirmedGeneration + 1;
    if (generation !== target) {
      generation = target;
      nextIndex = 0;
      logBytes = 0;
    }
    return attempt(
      async () => storeDocument(storage, sessionId, options.encodeDocument(), target),
      (started) => {
        confirmedGeneration = Math.max(confirmedGeneration, target);
        lastSnapshot = Math.max(lastSnapshot, started);
      },
    );
  }

  /** needsSnapshot() のときだけ呼ぶ。書き直し自身が失敗したらやめ、待つ間の別の失敗はもう一度書いて埋める */
  function rewrite(): Promise<void> {
    rewriting ??= (async () => {
      while (await writeSnapshot() && needsSnapshot());
      rewriting = null;
    })();
    return rewriting;
  }

  /** 書き込みと、失敗したときの書き直しまでを 1 つの未完了として数える */
  function track(write: Promise<boolean>): void {
    const settled = write
      .then((stored) => (!stored && needsSnapshot() ? rewrite() : undefined))
      .finally(() => pending.delete(settled));
    pending.add(settled);
  }

  return {
    async restore() {
      const saved = await loadDocument(storage);
      if (!saved) return null;
      const { updates, nextUpdates } = saved;
      sessionId = saved.sessionId;
      confirmedGeneration = saved.generation ?? 0;
      generation = nextUpdates.length > 0 ? confirmedGeneration + 1 : confirmedGeneration;
      const current = nextUpdates.length > 0 ? nextUpdates : updates;
      nextIndex = (current.at(-1)?.index ?? -1) + 1;
      logBytes = current.reduce((total, { update }) => total + update.length, 0);
      const hasGap = updates.some(({ index }, position) => index !== position);
      // 前の実行で失敗した書き込みの跡。失敗の記録はメモリにしか無いので、ここで立て直す。
      if (hasGap || nextUpdates.length > 0) lastFailed = ++sequence;
      return {
        sessionId,
        updates: [saved.update, ...updates.map(({ update }) => update), ...nextUpdates.map(({ update }) => update)],
      };
    },

    saveUpdate(id, update) {
      sessionId = id;
      // 確定済みの世代が無い間の差分は、そのスナップショットが失敗すると復元で読まれない。
      if (confirmedGeneration === 0 || needsSnapshot() || nextIndex >= MAX_LOG_ENTRIES ||
          update.length > MAX_LOG_UPDATE_BYTES || logBytes + update.length > MAX_LOG_BYTES) {
        track(writeSnapshot());
        return;
      }
      const index = nextIndex++;
      const target = generation;
      logBytes += update.length;
      track(attempt(() => storeDocumentUpdate(storage, target, index, update)));
    },

    saveSnapshot(id) {
      sessionId = id;
      track(writeSnapshot());
    },

    async flush() {
      await Promise.all(pending);
      if (!needsSnapshot()) return;
      await rewrite();
      if (needsSnapshot()) throw lastError;
    },
  };
}
