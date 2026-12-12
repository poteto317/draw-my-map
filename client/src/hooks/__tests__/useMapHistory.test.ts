import { act, renderHook } from "@testing-library/react";
import { useMapHistory } from "@/hooks/useMapHistory";
import { createTestNode } from "@/testing/createTestNode";
import type { NodeMapState } from "@/types/nodeMapState";

function state(label: string): NodeMapState {
  return { layoutMode: "manual", nodes: [createTestNode({ id: 1, label })] };
}

const a = state("a");
const b = state("b");
const c = state("c");
const d = state("d");

describe("useMapHistory", () => {
  it("同一act内のcommit->undo->redoが順に反映される", () => {
    const { result } = renderHook(() => useMapHistory(a));
    const results: boolean[] = [];

    act(() => {
      results.push(result.current.commit(b));
      results.push(result.current.undo());
      expect(result.current.getPresent()).toEqual(a);
      results.push(result.current.redo());
    });

    expect(results).toEqual([true, true, true]);
    expect(result.current.present).toEqual(b);
    expect(result.current.canUndo).toBe(true);
    expect(result.current.canRedo).toBe(false);
  });

  it("実際に変わらない操作はfalseを返す", () => {
    const { result } = renderHook(() => useMapHistory(a));

    act(() => {
      expect(result.current.commit(state("a"))).toBe(false);
      expect(result.current.preview(state("a"))).toBe(false);
      expect(result.current.undo()).toBe(false);
      expect(result.current.redo()).toBe(false);
    });
    expect(result.current.canUndo).toBe(false);
  });

  it("関数参照は再描画しても安定している", () => {
    const { result, rerender } = renderHook(() => useMapHistory(a));
    const first = result.current;

    act(() => {
      result.current.commit(b);
    });
    rerender();

    for (const key of ["getPresent", "getContentRevision", "commit", "preview", "beginGroup", "reset", "undo", "redo"] as const) {
      expect(result.current[key]).toBe(first[key]);
    }
  });

  it("グループ内のpreviewは終了時に1操作としてUndoされる", () => {
    const { result } = renderHook(() => useMapHistory(a));

    act(() => {
      const lease = result.current.beginGroup();
      result.current.preview(b);
      result.current.preview(c);
      expect(lease.isActive()).toBe(true);
      lease.finish();
      expect(lease.isActive()).toBe(false);
      lease.finish();
    });
    expect(result.current.present).toEqual(c);

    act(() => {
      result.current.undo();
    });
    expect(result.current.present).toEqual(a);
  });

  it("lease.cancel は preview を破棄し past に積まない", () => {
    const { result } = renderHook(() => useMapHistory(a));

    act(() => {
      result.current.commit(b);
    });
    act(() => {
      const lease = result.current.beginGroup();
      result.current.preview(c);
      lease.cancel();
      expect(lease.isActive()).toBe(false);
      lease.cancel();
    });
    expect(result.current.present).toEqual(b);
    act(() => {
      result.current.undo();
    });
    expect(result.current.present).toEqual(a);
  });

  it("reset後の古いleaseのfinishは何も変えない", () => {
    const { result } = renderHook(() => useMapHistory(a));

    act(() => {
      const lease = result.current.beginGroup();
      result.current.preview(b);
      result.current.reset(c);
      expect(lease.isActive()).toBe(false);
      lease.finish();
    });
    expect(result.current.present).toEqual(c);
    expect(result.current.canUndo).toBe(false);
  });

  it("undo後の古いleaseのfinishは何も変えない", () => {
    const { result } = renderHook(() => useMapHistory(c));

    act(() => {
      const lease = result.current.beginGroup();
      result.current.preview(d);
      expect(result.current.undo()).toBe(true);
      expect(lease.isActive()).toBe(false);
      lease.finish();
    });
    expect(result.current.present).toEqual(c);
    expect(result.current.canRedo).toBe(true);
  });

  it("次グループ中の古いleaseのfinishは進行中のグループを閉じない", () => {
    const { result } = renderHook(() => useMapHistory(c));

    act(() => {
      const old = result.current.beginGroup();
      const next = result.current.beginGroup();
      expect(old.isActive()).toBe(false);
      result.current.preview(b);
      old.finish();
      expect(next.isActive()).toBe(true);
      next.finish();
    });
    expect(result.current.present).toEqual(b);
    expect(result.current.canUndo).toBe(true);
  });

  it("undoがfalseでも終了済みgroupのleaseは失効する", () => {
    const { result } = renderHook(() => useMapHistory(a));

    act(() => {
      const lease = result.current.beginGroup();
      expect(result.current.undo()).toBe(false);
      expect(lease.isActive()).toBe(false);
    });
  });

  it("commitは進行中グループを閉じてleaseを失効させる", () => {
    const { result } = renderHook(() => useMapHistory(a));

    act(() => {
      const lease = result.current.beginGroup();
      result.current.preview(b);
      result.current.commit(c);
      expect(lease.isActive()).toBe(false);
    });
    act(() => {
      result.current.undo();
    });
    expect(result.current.present).toEqual(b);
  });

  it("redoは進行中グループを閉じてleaseを失効させる", () => {
    const { result } = renderHook(() => useMapHistory(a));

    act(() => {
      result.current.commit(b);
      result.current.undo();
      const lease = result.current.beginGroup();
      expect(result.current.redo()).toBe(true);
      expect(lease.isActive()).toBe(false);
      lease.finish();
    });
    expect(result.current.present).toEqual(b);
    expect(result.current.canRedo).toBe(false);
  });

  it("グループ内のpreviewはleaseを失効させない", () => {
    const { result } = renderHook(() => useMapHistory(a));

    act(() => {
      const lease = result.current.beginGroup();
      result.current.preview(b);
      result.current.preview(a);
      expect(lease.isActive()).toBe(true);
      lease.finish();
    });
    expect(result.current.canUndo).toBe(false);
  });

  it.each<[string, (history: ReturnType<typeof useMapHistory>) => void]>([
    ["変化のないグループ中", () => {}],
    ["previewで元に戻したグループ中", (history) => {
      history.preview(b);
      history.preview(a);
    }],
  ])("%sの同値commitは履歴を変えずにleaseを失効させる", (_, setup) => {
    const { result } = renderHook(() => useMapHistory(a));

    act(() => {
      const lease = result.current.beginGroup();
      setup(result.current);
      expect(result.current.commit(a)).toBe(false);
      expect(lease.isActive()).toBe(false);
      result.current.preview(b);
      lease.finish();
    });
    expect(result.current.present).toEqual(b);
    expect(result.current.canUndo).toBe(true);
    act(() => {
      result.current.undo();
    });
    expect(result.current.present).toEqual(a);
    expect(result.current.canUndo).toBe(false);
  });

  it("redoがfalseでも進行中グループのleaseは失効する", () => {
    const { result } = renderHook(() => useMapHistory(a));

    act(() => {
      const lease = result.current.beginGroup();
      expect(result.current.redo()).toBe(false);
      expect(lease.isActive()).toBe(false);
    });
  });

  it("finishは冪等で、2回目以降は後続のグループを閉じない", () => {
    const { result } = renderHook(() => useMapHistory(a));

    act(() => {
      const lease = result.current.beginGroup();
      result.current.preview(b);
      lease.finish();
      lease.finish();
      const next = result.current.beginGroup();
      result.current.preview(c);
      lease.finish();
      expect(next.isActive()).toBe(true);
      next.finish();
    });
    expect(result.current.present).toEqual(c);
    act(() => {
      result.current.undo();
    });
    expect(result.current.present).toEqual(b);
  });

  describe("contentRevision と onContentCommitted", () => {
    it("getContentRevision は apply 内の ref を同期で読み、描画中の値は追いつかない", () => {
      let duringCommit = { getter: -1, rendered: -1, present: state("unset") };
      const { result } = renderHook(() => useMapHistory(a, {
        onContentCommitted: () => {
          duringCommit = {
            getter: result.current.getContentRevision(),
            rendered: result.current.contentRevision,
            present: result.current.getPresent(),
          };
        },
      }));
      const initial = result.current.contentRevision;

      act(() => {
        result.current.commit(b);
        expect(result.current.getContentRevision()).toBe(initial + 1);
        expect(result.current.getPresent()).toEqual(b);
      });

      expect(duringCommit.getter).toBe(initial + 1);
      expect(duringCommit.rendered).toBe(initial);
      expect(duringCommit.present).toEqual(b);
      expect(result.current.contentRevision).toBe(initial + 1);
      expect(result.current.getContentRevision()).toBe(initial + 1);
    });

    it("グループ中の preview では呼ばず、finish は present 不変でも 1 回だけ呼ぶ", () => {
      const onContentCommitted = jest.fn();
      const { result } = renderHook(() => useMapHistory(a, { onContentCommitted }));
      const initial = result.current.getContentRevision();

      act(() => {
        const lease = result.current.beginGroup();
        expect(result.current.preview(b)).toBe(true);
        expect(result.current.getContentRevision()).toBe(initial + 1);
        expect(onContentCommitted).not.toHaveBeenCalled();
        result.current.preview(c);
        expect(result.current.getContentRevision()).toBe(initial + 2);
        lease.finish();
        expect(result.current.getContentRevision()).toBe(initial + 2);
        expect(result.current.getPresent()).toEqual(c);
      });

      expect(onContentCommitted).toHaveBeenCalledTimes(1);
    });

    it("変更のない finish では onContentCommitted を呼ばない", () => {
      const onContentCommitted = jest.fn();
      const { result } = renderHook(() => useMapHistory(a, { onContentCommitted }));
      const initial = result.current.getContentRevision();

      act(() => {
        const lease = result.current.beginGroup();
        result.current.preview(b);
        result.current.preview(a);
        lease.finish();
      });

      expect(onContentCommitted).not.toHaveBeenCalled();
      expect(result.current.canUndo).toBe(false);
      expect(result.current.getContentRevision()).toBe(initial + 2);
      expect(result.current.getPresent()).toEqual(a);
    });

    it("グループ外の preview / undo / redo は各 1 回呼び、revision も進む", () => {
      const onContentCommitted = jest.fn();
      const { result } = renderHook(() => useMapHistory(a, { onContentCommitted }));
      const initial = result.current.getContentRevision();

      act(() => {
        expect(result.current.preview(b)).toBe(true);
      });
      expect(onContentCommitted).toHaveBeenCalledTimes(1);
      expect(result.current.getContentRevision()).toBe(initial + 1);

      act(() => {
        result.current.undo();
      });
      expect(onContentCommitted).toHaveBeenCalledTimes(2);
      expect(result.current.getPresent()).toEqual(a);
      expect(result.current.getContentRevision()).toBe(initial + 2);

      act(() => {
        result.current.redo();
      });
      expect(onContentCommitted).toHaveBeenCalledTimes(3);
      expect(result.current.getPresent()).toEqual(b);
      expect(result.current.getContentRevision()).toBe(initial + 3);
    });

    it("等価な commit では revision も onContentCommitted も増えない", () => {
      const onContentCommitted = jest.fn();
      const { result } = renderHook(() => useMapHistory(a, { onContentCommitted }));
      const initial = result.current.getContentRevision();

      act(() => {
        expect(result.current.commit(state("a"))).toBe(false);
      });

      expect(onContentCommitted).not.toHaveBeenCalled();
      expect(result.current.getContentRevision()).toBe(initial);
    });

    it("beginGroup が前グループを finish するとき 1 回呼ぶ", () => {
      const onContentCommitted = jest.fn();
      const { result } = renderHook(() => useMapHistory(a, { onContentCommitted }));
      const initial = result.current.getContentRevision();

      act(() => {
        const first = result.current.beginGroup();
        result.current.preview(b);
        expect(onContentCommitted).not.toHaveBeenCalled();
        const second = result.current.beginGroup();
        expect(first.isActive()).toBe(false);
        expect(second.isActive()).toBe(true);
        expect(result.current.getContentRevision()).toBe(initial + 1);
        expect(result.current.getPresent()).toEqual(b);
      });

      expect(onContentCommitted).toHaveBeenCalledTimes(1);
    });

    it("グループを閉じる commit と、進行中グループの undo は確定を 1 回だけ知らせる", () => {
      const onContentCommitted = jest.fn();
      const { result } = renderHook(() => useMapHistory(a, { onContentCommitted }));
      const initial = result.current.getContentRevision();

      act(() => {
        result.current.beginGroup();
        result.current.preview(b);
        result.current.commit(c);
      });
      expect(onContentCommitted).toHaveBeenCalledTimes(1);
      expect(result.current.getPresent()).toEqual(c);
      expect(result.current.getContentRevision()).toBe(initial + 2);

      onContentCommitted.mockClear();
      const revision = result.current.getContentRevision();
      act(() => {
        result.current.beginGroup();
        result.current.preview(d);
        result.current.undo();
      });
      expect(onContentCommitted).toHaveBeenCalledTimes(1);
      expect(result.current.getPresent()).toEqual(c);
      expect(result.current.getContentRevision()).toBe(revision + 2);
    });

    it("cancel と reset では呼ばず、reset は直前番号+1", () => {
      const onContentCommitted = jest.fn();
      const { result } = renderHook(() => useMapHistory(a, { onContentCommitted }));
      const initial = result.current.getContentRevision();

      act(() => {
        const lease = result.current.beginGroup();
        result.current.preview(b);
        lease.cancel();
      });
      expect(onContentCommitted).not.toHaveBeenCalled();
      expect(result.current.getPresent()).toEqual(a);
      expect(result.current.getContentRevision()).toBe(initial + 2);

      act(() => {
        result.current.commit(b);
      });
      expect(onContentCommitted).toHaveBeenCalledTimes(1);
      const afterCommit = result.current.getContentRevision();

      act(() => {
        result.current.reset(c);
      });
      expect(onContentCommitted).toHaveBeenCalledTimes(1);
      expect(result.current.getContentRevision()).toBe(afterCommit + 1);
      expect(result.current.contentRevision).toBe(afterCommit + 1);
      expect(result.current.getPresent()).toEqual(c);
      expect(result.current.canUndo).toBe(false);
    });

    it("onContentCommitted の差し替えは次の確定から使う", () => {
      const first = jest.fn();
      const second = jest.fn();
      const { result, rerender } = renderHook(
        ({ cb }: { cb: () => void }) => useMapHistory(a, { onContentCommitted: cb }),
        { initialProps: { cb: first } },
      );

      rerender({ cb: second });
      act(() => {
        result.current.commit(b);
      });

      expect(first).not.toHaveBeenCalled();
      expect(second).toHaveBeenCalledTimes(1);
    });
  });

  it("ロック中は編集を受け付けず、状態・履歴・世代を変えない", () => {
    const onContentCommitted = jest.fn();
    const { result } = renderHook(() => useMapHistory(a, { onContentCommitted }));
    act(() => {
      result.current.commit(b);
      result.current.commit(c);
      result.current.undo();
    });
    onContentCommitted.mockClear();
    const revision = result.current.getContentRevision();

    act(() => {
      result.current.setEditLocked(true);
      expect(result.current.isEditLocked()).toBe(true);
      expect(result.current.commit(d)).toBe(false);
      expect(result.current.preview(d)).toBe(false);
      expect(result.current.undo()).toBe(false);
      expect(result.current.redo()).toBe(false);
      expect(result.current.beginGroup().isActive()).toBe(false);
    });

    expect(result.current.present).toEqual(b);
    expect(result.current.getContentRevision()).toBe(revision);
    expect(result.current.canUndo).toBe(true);
    expect(result.current.canRedo).toBe(true);
    expect(onContentCommitted).not.toHaveBeenCalled();
  });

  it("ロック中も reset は反映し、解除後は編集できる", () => {
    const { result } = renderHook(() => useMapHistory(a));
    act(() => {
      result.current.setEditLocked(true);
      result.current.reset(b);
    });
    expect(result.current.present).toEqual(b);

    act(() => {
      result.current.setEditLocked(false);
      expect(result.current.commit(c)).toBe(true);
    });
    expect(result.current.present).toEqual(c);
  });

  it("ロックした時点で進行中のグループを取り消し、lease を無効にする", () => {
    const { result } = renderHook(() => useMapHistory(a));
    act(() => {
      const lease = result.current.beginGroup();
      result.current.preview(b);
      result.current.setEditLocked(true);
      expect(lease.isActive()).toBe(false);
      lease.finish();
    });
    expect(result.current.present).toEqual(a);
    expect(result.current.canUndo).toBe(false);
  });
});
