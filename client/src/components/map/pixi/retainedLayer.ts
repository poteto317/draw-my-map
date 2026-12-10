import type { MapVisibilityTarget } from "@/components/map/pixi/mapVisibilityAnimator";
import type { Container } from "pixi.js";

export type RetainedDisplay<Inputs> = {
  inputs: Inputs;
  display: Container;
  target: MapVisibilityTarget;
};

/**
 * 専用レイヤー内の表示物を、キー単位で保持しながら更新する。
 * - 入力から消えたキーの表示物を取り除いて destroy する
 * - updateDisplay が別の表示物を返したキーは、古い表示物を destroy して差し替える
 * - 新しい表示物を挿入し、入力順に並べ替える
 * - 可視性ターゲットの Map をキャッシュし、構成が変わらない間は同じ参照を返す
 *
 * Inputs は、呼び出し側が「表示物を作り直すか」を判断するために各表示物へ持たせる入力値の型。
 * この層は中身を解釈せず、previous として updateDisplay へ渡すだけである。
 */
export function createRetainedLayer<Inputs>(layer: Container) {
  let entries = new Map<string, RetainedDisplay<Inputs>>();
  let targets = new Map<string, MapVisibilityTarget>();

  return {
    update<Item>(
      items: readonly Item[],
      updateDisplay: (item: Item, previous: RetainedDisplay<Inputs> | undefined) => RetainedDisplay<Inputs> | null,
      keyOf: (item: Item) => string,
    ): Map<string, MapVisibilityTarget> {
      const next = new Map<string, RetainedDisplay<Inputs>>();
      for (const item of items) {
        const key = keyOf(item);
        if (next.has(key)) continue;
        const previous = entries.get(key);
        const entry = updateDisplay(item, previous);
        if (entry) next.set(key, entry);
      }

      let targetsChanged = next.size !== entries.size;
      for (const [key, previous] of entries) {
        const replacement = next.get(key);
        if (replacement?.display === previous.display) continue;
        layer.removeChild(previous.display);
        previous.display.destroy({ children: true, context: true });
        targetsChanged = true;
      }

      let index = 0;
      for (const [key, entry] of next) {
        if (entries.get(key)?.display !== entry.display) {
          layer.addChildAt(entry.display, index);
          targetsChanged = true;
        } else if (layer.children[index] !== entry.display) {
          layer.setChildIndex(entry.display, index);
        }
        index++;
      }
      entries = next;
      if (targetsChanged) targets = new Map([...entries].map(([key, entry]) => [key, entry.target]));
      return targets;
    },
  };
}
