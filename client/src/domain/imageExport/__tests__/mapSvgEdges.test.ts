import { createMapSvgEdges } from "@/domain/imageExport/mapSvgEdges";
import { createTestNode } from "@/testing/createTestNode";

it("存在する親子関係だけを入力順と出力オフセットで辺にし、入力を変更しない", () => {
  const parent = Object.freeze(createTestNode({
    id: 1,
    parentId: null,
    x: -20,
    y: 10,
    width: 100,
    height: 60,
    label: "Parent",
  }));
  const child = Object.freeze(createTestNode({
    id: 2,
    parentId: 1,
    x: 180,
    y: 90,
    width: 120,
    height: 70,
    label: "Child",
  }));
  const orphan = Object.freeze(createTestNode({
    id: 3,
    parentId: 999,
    x: 300,
    y: 20,
    width: 100,
    height: 60,
    label: "Orphan",
  }));
  const nodes = Object.freeze([parent, child, orphan]);
  const bounds = Object.freeze({
    minX: -20,
    minY: 10,
    width: 484,
    height: 214,
    offsetX: 52,
    offsetY: 22,
  });

  expect(createMapSvgEdges(nodes, bounds)).toBe(
    '<path d="M 132 62 C 182 62 182 147 232 147" fill="none" stroke="#64748b" stroke-width="2" />',
  );
  expect(nodes).toEqual([parent, child, orphan]);
});

it("同じ ID の親が 2 つあるときは先のノードの座標を使う", () => {
  const parent = createTestNode({ id: 1, parentId: null, x: -20, y: 10, width: 100, height: 60 });
  const child = createTestNode({ id: 2, parentId: 1, x: 180, y: 90, width: 120, height: 70 });
  const bounds = { minX: -20, minY: 10, width: 484, height: 214, offsetX: 52, offsetY: 22 };

  expect(createMapSvgEdges([parent, { ...parent, x: 1000, y: 900 }, child], bounds)).toBe(
    '<path d="M 132 62 C 182 62 182 147 232 147" fill="none" stroke="#64748b" stroke-width="2" />',
  );
});
