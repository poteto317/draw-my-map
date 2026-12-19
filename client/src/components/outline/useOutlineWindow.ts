import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { OutlineRow } from "@/domain/outline/outlineRows";

const estimate = 48;
const overscan = 4;
const gap = 4;

function indexAt(offsets: number[], y: number) {
  let low = 0;
  let high = offsets.length - 1;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (offsets[mid] <= y) low = mid;
    else high = mid;
  }
  return low;
}

export function useOutlineWindow(rows: readonly OutlineRow[], editing?: number) {
  const viewport = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState<{ top: number; target?: number }>({ top: 0 });
  const [height, setHeight] = useState(640);
  const [sizes, setSizes] = useState(new Map<number, number>());
  const { offsets, indices } = useMemo(() => {
    const offsets = [0];
    const indices = new Map<number, number>();
    rows.forEach(({ nodeId }, index) => {
      offsets.push(offsets[index] + (sizes.get(nodeId) ?? estimate));
      indices.set(nodeId, index);
    });
    return { offsets, indices };
  }, [rows, sizes]);

  const total = offsets[rows.length];
  // 実測で位置が変わっても、表示範囲の計算前に移動先を補正して DOM を保つ。
  const target = scroll.target === undefined ? undefined : indices.get(scroll.target);
  let top = scroll.top;
  if (target !== undefined) {
    const start = offsets[target];
    const bottomAligned = offsets[target + 1] - height;
    // 行全体が収まらない場合、編集時は末尾の入力欄、通常時は先頭を優先する。
    top = scroll.target === editing && bottomAligned > start
      ? bottomAligned
      : Math.min(start, Math.max(scroll.top, bottomAligned));
  }
  useLayoutEffect(() => {
    if (target !== undefined && viewport.current) viewport.current.scrollTop = top;
  }, [target, top, total]);

  const start = Math.max(0, indexAt(offsets, Math.min(top, Math.max(0, total - height))) - overscan);
  const end = Math.min(rows.length, indexAt(offsets, top + height) + overscan + 1);
  const visible = Array.from({ length: end - start }, (_, i) => i + start);
  const pinned = editing === undefined ? undefined : indices.get(editing);
  if (pinned !== undefined && pinned < start) visible.unshift(pinned);
  if (pinned !== undefined && pinned >= end) visible.push(pinned);

  useLayoutEffect(() => {
    const container = viewport.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(entries => {
      const changes = new Map<number, number>();
      for (const {target} of entries) {
        if (target === container) {
          setHeight(container.clientHeight || 640);
          continue;
        }
        const id = Number(target.getAttribute("data-row-id"));
        const size = target.getBoundingClientRect().height + gap;
        if (size > gap && sizes.get(id) !== size) changes.set(id, size);
      }
      if (changes.size) setSizes(previous => new Map([...previous, ...changes]));
    });
    observer.observe(container);
    container.querySelectorAll("li").forEach(element => observer.observe(element));
    return () => observer.disconnect();
  }, [start, end, pinned, rows, sizes]);

  function reveal(id: number) {
    if (indices.has(id)) setScroll({ top, target: id });
  }

  function onScroll(y: number) {
    // scrollTop への代入でも scroll が届く。丸め誤差を除く移動で追従を終える。
    if (Math.abs(y - top) > 1) setScroll({ top: y });
  }
  return { viewport, visible, offsets, total, reveal, onScroll };
}
