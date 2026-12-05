/** 適用で文書が増える量の見積もり */
export type DocumentGrowth = { bytes: number; structs: number };

export type DocumentBudgetOptions = {
  /** 今の文書の struct の数（pending を含む） */
  countStructs: () => number;
  /** 今の文書の encodeStateAsUpdate の byte 数（重いので必要なときだけ呼ぶ） */
  encodedBytes: () => number;
  limits: { maxStructs: number; maxBytes: number };
};

export type DocumentBudget = {
  /** 適用してよければ true（通した bytes を次の見積もりに足す）。超えるなら false（何も足さない） */
  admit: (growth: DocumentGrowth) => boolean;
};

/**
 * 文書の大きさの見積もりと上限の判定（Yjs に依存しない）。
 * byte 数は「最後に測った値 + その後に通した量」で見積もり、上限を超えそうなときだけ測り直す。
 */
export function createDocumentBudget(options: DocumentBudgetOptions): DocumentBudget {
  const { maxStructs, maxBytes } = options.limits;
  let lastMeasuredBytes = 0;
  let pendingBytes = 0;
  return {
    admit(growth) {
      // 新しい struct が 0 の update は struct を増やさず pending も解けないので、struct の数は判定しない
      // （pending の予約で countStructs が上限を超えた後も、参加者の step2 を通すため）
      if (growth.structs > 0 && options.countStructs() + growth.structs > maxStructs) return false;
      if (lastMeasuredBytes + pendingBytes + growth.bytes > maxBytes) {
        lastMeasuredBytes = options.encodedBytes();
        pendingBytes = 0;
        if (lastMeasuredBytes + growth.bytes > maxBytes) return false;
      }
      pendingBytes += growth.bytes;
      return true;
    },
  };
}
