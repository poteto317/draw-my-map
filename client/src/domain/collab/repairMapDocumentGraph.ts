import type { Node } from "@/types/node";

/**
 * 共同編集の Y.Doc から読んだノードの親子関係を、決まった規則で直す（validateMapDocumentGraph に通る形にする）。
 * ノードはフィールド単位で後勝ちにマージされるので、別々の参加者の parentId の変更・ノードの削除が重なると、
 * 親の無いノードや親子の循環ができる。全員が同じ Y.Doc から同じ結果を得るよう、規則は配列の順序によらない。
 *
 * 1. 親が存在しないノードはルート（parentId null）にする。文書はルートを複数持てる。
 * 2. 循環は、循環の中で一番小さい id のノードをルートにして切る。
 *
 * 直すものが無ければ渡した配列をそのまま返す。直したノードだけ新しいオブジェクトにし、配列の順序は変えない。
 * id の重複は扱わない（Y.Map のキーで一意。重複は呼び出し側が id-collision として扱う）。
 */
export function repairMapDocumentGraph(
  nodes: readonly Node[],
  detachedCache?: WeakMap<Node, Node>,
): readonly Node[] {
  const parentById = new Map<number, number | null>();
  for (const current of nodes) parentById.set(current.id, current.parentId);

  const detached = new Set<number>();
  for (const [id, parentId] of parentById) {
    if (parentId !== null && !parentById.has(parentId)) detached.add(id);
  }
  const parentOf = (id: number): number | null =>
    detached.has(id) ? null : parentById.get(id) ?? null;

  // 親をたどる。たどっている途中のノードに戻ったら、そこから先が循環
  const stateById = new Map<number, "visiting" | "visited">();
  for (const start of parentById.keys()) {
    if (stateById.has(start)) continue;
    const path: number[] = [];
    let current: number | null = start;
    while (current !== null && !stateById.has(current)) {
      stateById.set(current, "visiting");
      path.push(current);
      current = parentOf(current);
    }
    if (current !== null && stateById.get(current) === "visiting") {
      const cycle = path.slice(path.indexOf(current));
      detached.add(Math.min(...cycle));
    }
    for (const id of path) stateById.set(id, "visited");
  }

  if (detached.size === 0) return nodes;
  return nodes.map((current) => {
    if (!detached.has(current.id)) return current;
    // 同じ正規化済みノードを再び切り離す場合だけ、前の修復結果を返す。
    const cached = detachedCache?.get(current);
    if (cached) return cached;
    const root = { ...current, parentId: null };
    detachedCache?.set(current, root);
    return root;
  });
}

function sameParents(left: readonly Node[], right: readonly Node[]): boolean {
  return left.every((current, index) => current.parentId === right[index]?.parentId);
}

/**
 * 投影の補正（repairMapDocumentGraph）で null になっただけで、Y.Doc に書き戻さず生の parentId を残すノードの id を選ぶ。
 * 書き戻すと、他の参加者の Undo（親の削除の取り消しなど）で親子関係が元に戻らなくなるため。
 *
 * rawParentById は、ローカルで parentId が null のノードについて、Y.Doc の生の parentId（数値）を持つ。
 *
 * 1. rawParentById のノードを候補にする。
 * 2. 候補の parentId を生の値に戻した配列を補正し、それでも null になる候補を残す。
 * 3. 残したノードを生の値、ほかをローカルの値にした最終のグラフを補正し、投影がローカルと
 *    一致しなければ何も残さない（全部書く）。循環の片方を明示的にルートへ移した場合などに起きる。
 *    比較は repairMapDocumentGraph が配列の順序を変えないことに依存する。
 */
export function selectRawParentIdsToKeep(
  nodes: readonly Node[],
  rawParentById: ReadonlyMap<number, number>,
): ReadonlySet<number> {
  if (rawParentById.size === 0) return new Set();

  const withRawParents = (ids: ReadonlySet<number>): Node[] =>
    nodes.map((current) => {
      const rawParentId = rawParentById.get(current.id);
      return ids.has(current.id) && rawParentId !== undefined
        ? { ...current, parentId: rawParentId }
        : current;
    });

  const repaired = repairMapDocumentGraph(
    withRawParents(new Set(rawParentById.keys())),
  );
  const kept = new Set<number>();
  for (const current of repaired) {
    if (rawParentById.has(current.id) && current.parentId === null) kept.add(current.id);
  }
  if (kept.size === 0) return kept;

  return sameParents(repairMapDocumentGraph(withRawParents(kept)), nodes)
    ? kept
    : new Set();
}
