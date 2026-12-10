import { createRetainedLayer } from "@/components/map/pixi/retainedLayer";
import { createPixiTestHarness } from "../testing/pixiTestHarness";

type Item = { key: string; value: number };

function setup() {
  const pixi = createPixiTestHarness();
  const layer = new pixi.Container();
  const retained = createRetainedLayer<number>(layer as never);
  const created: Array<{ item: Item; display: InstanceType<typeof pixi.Container> }> = [];
  const update = (items: Item[], replaceKeys: string[] = []) =>
    retained.update(
      items,
      (item, previous) => {
        if (previous && !replaceKeys.includes(item.key)) return previous;
        const display = new pixi.Container();
        created.push({ item, display });
        return {
          inputs: item.value,
          display: display as never,
          target: { key: item.key, setOpacity: jest.fn(), setInteractive: jest.fn(), setRendered: jest.fn() },
        };
      },
      (item) => item.key,
    );
  const displayOf = (key: string) => created.filter(({ item }) => item.key === key).at(-1)!.display;
  return { layer, update, displayOf, created };
}

const a = { key: "a", value: 1 };
const b = { key: "b", value: 2 };
const c = { key: "c", value: 3 };

describe("createRetainedLayer", () => {
  it("既存の表示の順序だけが変わると、再作成せず setChildIndex で新しい順序にそろえる", () => {
    const { layer, update, displayOf, created } = setup();
    update([a, b, c]);
    const [da, db, dc] = [displayOf("a"), displayOf("b"), displayOf("c")];

    update([c, a, b]);

    expect(layer.children).toEqual([dc, da, db]);
    expect(layer.setChildIndex).toHaveBeenCalled();
    expect(created).toHaveLength(3);
    expect(da.destroy).not.toHaveBeenCalled();
  });

  it("入力から消えた表示はレイヤーから外して破棄し、ターゲットも取り除く", () => {
    const { layer, update, displayOf } = setup();
    update([a, b]);
    const db = displayOf("b");

    const targets = update([a]);

    expect(layer.removeChild).toHaveBeenCalledWith(db);
    expect(db.destroy).toHaveBeenCalledWith({ children: true, context: true });
    expect(layer.children).toEqual([displayOf("a")]);
    expect([...targets.keys()]).toEqual(["a"]);
  });

  it("差し替えられた表示は古い方を外して破棄し、新しい表示を同じ位置に入れる", () => {
    const { layer, update, displayOf } = setup();
    update([a, b, c]);
    const [da, oldB, dc] = [displayOf("a"), displayOf("b"), displayOf("c")];

    const targets = update([a, b, c], ["b"]);

    const newB = displayOf("b");
    expect(newB).not.toBe(oldB);
    expect(layer.removeChild).toHaveBeenCalledWith(oldB);
    expect(oldB.destroy).toHaveBeenCalledTimes(1);
    expect(newB.destroy).not.toHaveBeenCalled();
    expect(layer.children).toEqual([da, newB, dc]);
    expect(targets.size).toBe(3);
  });

  it("同じキーが重複した入力では後の項目を無視する", () => {
    const { layer, update, created } = setup();

    const targets = update([a, { key: "a", value: 99 }, b]);

    expect(created.map(({ item }) => item.value)).toEqual([1, 2]);
    expect(layer.children).toHaveLength(2);
    expect([...targets.keys()]).toEqual(["a", "b"]);
  });

  it("変更がなければ同じ Map 参照を返し、表示を触らない", () => {
    const { layer, update } = setup();
    const first = update([a, b]);
    layer.addChildAt.mockClear();
    layer.removeChild.mockClear();
    layer.setChildIndex.mockClear();

    const second = update([a, b]);

    expect(second).toBe(first);
    expect(layer.addChildAt).not.toHaveBeenCalled();
    expect(layer.removeChild).not.toHaveBeenCalled();
    expect(layer.setChildIndex).not.toHaveBeenCalled();
  });
});
