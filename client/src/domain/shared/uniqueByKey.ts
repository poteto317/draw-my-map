// 鍵が同じものは、最初に出てきたものを残して除く（順は元のまま。元の並びは変えない）
export function uniqueByKey<T>(items: readonly T[], keyOf: (item: T) => string): T[] {
  const keys = new Set<string>();
  const unique: T[] = [];
  for (const item of items) {
    const key = keyOf(item);
    if (keys.has(key)) continue;
    keys.add(key);
    unique.push(item);
  }
  return unique;
}
