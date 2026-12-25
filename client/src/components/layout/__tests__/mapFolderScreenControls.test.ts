import type { MouseEvent } from "react";
import { guardSingleClick } from "@/components/layout/mapFolderScreenControls";

function clickEvent(detail: number) {
  return { detail } as MouseEvent<HTMLButtonElement>;
}

describe("guardSingleClick", () => {
  it("ダブルクリックの続きの click（detail: 2）だけを無視する", () => {
    const handler = jest.fn();
    const onClick = guardSingleClick(handler);

    onClick(clickEvent(2));
    expect(handler).not.toHaveBeenCalled();

    onClick(clickEvent(1));
    // キーボードによる click は detail が 0
    onClick(clickEvent(0));
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it("処理が渡されなければ何もしない", () => {
    expect(() => guardSingleClick(undefined)(clickEvent(1))).not.toThrow();
  });
});
