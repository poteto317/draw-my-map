type ForcedSave = {
  snapshot: string;
  baseRevision: number;
  /** 要求世代を一度見たら true。見たあとの別世代では文字列を捨てる */
  anchored: boolean;
};

export type ForcedSaveWatch = {
  force: ForcedSave | null;
  /** 印に通した最後の世代 */
  seenRevision: number;
};

export function forcedStamp(force: ForcedSave | null): string | null {
  return force?.snapshot ?? null;
}

/** 印だけの遷移。見た世代の記録は observeForcedSave が持つ */
export function noteForcedRevision(force: ForcedSave | null, revision: number): ForcedSave | null {
  if (!force) return null;
  if (revision === force.baseRevision) {
    return force.anchored ? force : { ...force, anchored: true };
  }
  if (force.anchored || revision !== force.baseRevision + 1) return null;
  return { snapshot: force.snapshot, baseRevision: revision, anchored: true };
}

/**
 * 見た世代を記録し、強制保存の次の印を返す。引数の印は書き換えない。
 *
 * - 要求世代を見たら印を付けるだけ（文字列は残す）
 * - 印が付いたあと別の世代を見たら捨てる
 * - 印が付く前に、要求世代を見ないまま +1 だけ進んだときだけ付け替えて残す
 * - それより大きい飛びは捨てる
 *
 * `"skip"`（書かないあいだ）は、記録済みの世代をもう一度渡しても印を進めない。
 * 同じ世代に置かれた要求はここでは見ない。続く +1 だけは文字列が残る。
 * `"see"`（書くとき）は、同じ世代でも要求世代を見る。続く別の世代では印を捨てる。
 */
export function observeForcedSave(
  watch: ForcedSaveWatch,
  revision: number,
  sight: "skip" | "see",
): ForcedSaveWatch {
  if (sight === "skip" && watch.seenRevision === revision) return watch;
  return {
    seenRevision: revision,
    force: noteForcedRevision(watch.force, revision),
  };
}
