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
export function repairMapDocumentGraph(nodes: readonly Node[]): readonly Node[] {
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
  return nodes.map((current) =>
    detached.has(current.id) ? { ...current, parentId: null } : current,
  );
}
