import {
  mockZoomControlsRender,
  renderEditor,
} from "@/components/map/testing/mapEditorSetup";
import { act } from "@testing-library/react";
import { useNodes } from "@/hooks/useNodes";
import { createTestStorageSession } from "@/testing/createTestStorageSession";

let useNodesCallCount = 0;

jest.mock("@/hooks/useNodes", () => {
  const actual = jest.requireActual<typeof import("@/hooks/useNodes")>("@/hooks/useNodes");
  return {
    ...actual,
    useNodes: jest.fn((...args: Parameters<typeof actual.useNodes>) => {
      useNodesCallCount += 1;
      return actual.useNodes(...args);
    }),
  };
});

function buildMapJson(nodeCount: number): string {
  const nodes = Array.from({ length: nodeCount }, (_, index) => {
    const id = index + 1;
    return {
      id,
      parentId: id === 1 ? null : Math.floor((id - 1) / 3) + 1,
      label: `ノード ${id}`,
      importance: id === 1 ? "high" : "low",
      x: (id % 20) * 180,
      y: Math.floor(id / 20) * 100,
      width: 100,
      height: 60,
    };
  });
  return JSON.stringify({ version: 3, layoutMode: "manual", nodes });
}

test("moveNode の連続更新は 1 コマにつき MapEditor を 1 回だけ描画する", async () => {
  const storage = createTestStorageSession({ initialJson: buildMapJson(50) });
  await renderEditor({ storage });

  const editor = () =>
    jest.mocked(useNodes).mock.results.at(-1)!.value as ReturnType<typeof useNodes>;

  useNodesCallCount = 0;
  mockZoomControlsRender.mockClear();

  for (let frame = 1; frame <= 10; frame += 1) {
    act(() => {
      editor().moveNode(1, 200 + frame * 10, 200 + frame * 5);
    });
  }

  expect(editor().nodes[0]).toMatchObject({ x: 300, y: 250 });
  expect(useNodesCallCount).toBe(10);
  expect(mockZoomControlsRender).toHaveBeenCalledTimes(10);
});
