/** 適用で文書が増える量の見積もり */
export type DocumentGrowth = { bytes: number; structs: number; nested: number };

export type DocumentBudgetOptions = {
  /** 今の文書の struct の数（pending を含む） */
  countStructs: () => number;
  /** 今の文書の encodeStateAsUpdate の byte 数と入れ子の値の数（重いので必要なときだけ呼ぶ） */
  measureDocument: () => { bytes: number; nested: number };
  limits: { maxStructs: number; maxBytes: number; maxNested: number };
};

export type DocumentBudget = {
  /**
   * lowerBound（decode の前に分かる下限）で判定し、超えるなら measure を呼ばずに false。
   * 通れば measure()（decode して数えた増加）で同じ判定をし、通したら byte 数と入れ子の値の数を次の見積もりに足して true。
   * measureDocument を呼ぶのは 1 回の admit で多くても 1 回。measure の例外はそのまま投げる（見積もりには足さない）。
   */
  admit: (lowerBound: DocumentGrowth, measure: () => DocumentGrowth) => boolean;
};

/**
 * 文書の大きさの見積もりと上限の判定（Yjs に依存しない）。
 * byte 数と入れ子の値の数は「最後に測った値 + その後に通した量」で見積もり、上限を超えそうなときだけ測り直す。
 */
export function createDocumentBudget(options: DocumentBudgetOptions): DocumentBudget {
  const { maxStructs, maxBytes, maxNested } = options.limits;
  let lastMeasuredBytes = 0;
  let lastMeasuredNested = 0;
  let pendingBytes = 0;
  let pendingNested = 0;

  const exceedsEstimate = (growth: DocumentGrowth): boolean =>
    lastMeasuredBytes + pendingBytes + growth.bytes > maxBytes ||
    lastMeasuredNested + pendingNested + growth.nested > maxNested;

  return {
    admit(lowerBound, measure) {
      let remeasured = false;
      const fits = (growth: DocumentGrowth): boolean => {
        // 新しい struct が 0 の update は struct を増やさず pending も解けないので、struct の数は判定しない
        // （pending の予約で countStructs が上限を超えた後も、参加者の step2 を通すため）
        if (growth.structs > 0 && options.countStructs() + growth.structs > maxStructs) {
          return false;
        }
        if (!exceedsEstimate(growth)) return true;
        if (remeasured) return false;
        const measured = options.measureDocument();
        lastMeasuredBytes = measured.bytes;
        lastMeasuredNested = measured.nested;
        pendingBytes = 0;
        pendingNested = 0;
        remeasured = true;
        return !exceedsEstimate(growth);
      };

      if (!fits(lowerBound)) return false;
      const growth = measure();
      if (!fits(growth)) return false;
      pendingBytes += growth.bytes;
      pendingNested += growth.nested;
      return true;
    },
  };
}
