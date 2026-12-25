// 要素の項目を読み取った回数を数える。計算量の退行を、時間ではなく操作の回数で確かめるために使う
export function observePropertyReads<T extends object>(items: readonly T[]) {
  let reads = 0;
  const observed = items.map((item) => new Proxy(item, {
    get(target, property, receiver) {
      reads += 1;
      return Reflect.get(target, property, receiver);
    },
  }));
  return { observed, readCount: () => reads };
}

// 件数に比例する計算なら比は約 2、件数の 2 乗なら約 4 になる。定数の分のぶれだけを許す
export const LINEAR_READ_GROWTH_LIMIT = 2.2;

// 件数を count から 2 倍にしたときの、項目の読み取り回数の比を返す。
// run には、読み取りを数える要素と、数えない元の要素を渡す（ID の一覧や期待値は元の要素から作る）
export function readGrowthOnDoubling<T extends object>(
  count: number,
  createItems: (count: number) => readonly T[],
  run: (observed: readonly T[], items: readonly T[]) => void,
): number {
  const readsFor = (itemCount: number) => {
    const items = createItems(itemCount);
    const { observed, readCount } = observePropertyReads(items);
    run(observed, items);
    return readCount();
  };
  return readsFor(count * 2) / readsFor(count);
}
