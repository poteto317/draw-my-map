import { act, renderHook } from "@testing-library/react";
import {
  decideCollabLocalDocumentStartPush,
  noteProjectedRevisionIfApplied,
  shouldPushCollabLocalDocumentOnCommit,
  useCollabLocalDocumentPush,
  useCollabLocalDocumentPushSession,
} from "@/hooks/useCollabLocalDocumentPush";

type Session = {
  status: string;
  seedFromArtifact?: boolean;
  push: (documentJson: string) => boolean;
  getSnapshot: () => string;
  getContentRevision: () => number;
};

function useHarness(session: Session) {
  const push = useCollabLocalDocumentPush();
  useCollabLocalDocumentPushSession(push.controller, session);
  return push;
}

function session(overrides: Partial<Session> = {}): Session {
  return {
    status: "idle",
    push: () => false,
    getSnapshot: () => "",
    getContentRevision: () => 1,
    ...overrides,
  };
}

describe("共同編集 push の判定", () => {
  it("active 以外の確定は送らない", () => {
    expect(shouldPushCollabLocalDocumentOnCommit(false, "idle")).toBe(false);
    expect(shouldPushCollabLocalDocumentOnCommit(false, "active")).toBe(true);
    expect(shouldPushCollabLocalDocumentOnCommit(true, "active")).toBe(false);
  });

  it("成果物から再開すると初回送信を抑え、その後の編集は送る", () => {
    const push = jest.fn(() => true);
    const { result } = renderHook(() => useHarness(session({ status: "active", seedFromArtifact: true, push })));
    expect(push).not.toHaveBeenCalled();
    act(() => result.current.onContentCommitted());
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("開始前は世代を読まない", () => {
    const readContentRevision = jest.fn(() => 2);
    expect(decideCollabLocalDocumentStartPush({
      status: "idle",
      didPushOnStart: true,
      applying: false,
      projectedRevision: null,
      readContentRevision,
    })).toEqual({ didPushOnStart: false, push: false });
    expect(readContentRevision).not.toHaveBeenCalled();
  });

  it("同じ active の再入では世代を読まず送らない", () => {
    const readContentRevision = jest.fn(() => 2);
    expect(decideCollabLocalDocumentStartPush({
      status: "active",
      didPushOnStart: true,
      applying: false,
      projectedRevision: null,
      readContentRevision,
    })).toEqual({ didPushOnStart: true, push: false });
    expect(readContentRevision).not.toHaveBeenCalled();
  });

  it("投影の適用中は試行を消費して送らない", () => {
    const readContentRevision = jest.fn(() => 4);
    expect(decideCollabLocalDocumentStartPush({
      status: "active",
      didPushOnStart: false,
      applying: true,
      projectedRevision: 4,
      readContentRevision,
    })).toEqual({ didPushOnStart: true, push: false });
    expect(readContentRevision).not.toHaveBeenCalled();
  });

  it("世代が進んだときだけ投影世代を覚える", () => {
    const note = jest.fn();
    expect(noteProjectedRevisionIfApplied(3, 3, note)).toBe(false);
    expect(note).not.toHaveBeenCalled();
    expect(noteProjectedRevisionIfApplied(3, 4, note)).toBe(true);
    expect(note).toHaveBeenCalledWith(4);
  });

  it("投影で進んだ世代は送らず、違う世代は送る", () => {
    const same = jest.fn(() => 4);
    expect(decideCollabLocalDocumentStartPush({
      status: "active",
      didPushOnStart: false,
      applying: false,
      projectedRevision: 4,
      readContentRevision: same,
    })).toEqual({ didPushOnStart: true, push: false });
    expect(same).toHaveBeenCalledTimes(1);

    const edited = jest.fn(() => 5);
    expect(decideCollabLocalDocumentStartPush({
      status: "active",
      didPushOnStart: false,
      applying: false,
      projectedRevision: 4,
      readContentRevision: edited,
    })).toEqual({ didPushOnStart: true, push: true });
  });
});

describe("useCollabLocalDocumentPush", () => {
  it("active でない間は確定でも開始でもスナップショットを作らない", () => {
    const push = jest.fn(() => true);
    const getSnapshot = jest.fn(() => "{\"nodes\":[]}");
    const getContentRevision = jest.fn(() => 2);
    const { result } = renderHook(() => useHarness(session({
      status: "idle",
      push,
      getSnapshot,
      getContentRevision,
    })));

    act(() => result.current.onContentCommitted());

    expect(push).not.toHaveBeenCalled();
    expect(getSnapshot).not.toHaveBeenCalled();
    expect(getContentRevision).not.toHaveBeenCalled();
  });

  it("active の開始時に 1 回だけ送り、同じ active の再描画では送らない", () => {
    const push = jest.fn(() => true);
    const getSnapshot = jest.fn(() => "doc-v1");
    const { rerender } = renderHook(
      (props: Session) => useHarness(props),
      { initialProps: session({ status: "active", push, getSnapshot }) },
    );

    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("doc-v1");
    expect(getSnapshot).toHaveBeenCalledTimes(1);

    rerender(session({ status: "active", push, getSnapshot }));
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("active を離れて戻ると、開始時にもう 1 回送る", () => {
    const push = jest.fn(() => true);
    const getSnapshot = jest.fn(() => "doc");
    const props = session({ status: "active", push, getSnapshot });
    const { rerender } = renderHook(
      (next: Session) => useHarness(next),
      { initialProps: props },
    );

    rerender(session({ status: "idle", push, getSnapshot }));
    rerender(session({ status: "active", push, getSnapshot }));
    expect(push).toHaveBeenCalledTimes(2);
  });

  it("active 中の確定は、その時点のスナップショットを送る", () => {
    const push = jest.fn(() => true);
    const firstSnapshot = jest.fn(() => "first");
    const secondSnapshot = jest.fn(() => "second");
    const { result, rerender } = renderHook(
      (props: Session) => useHarness(props),
      { initialProps: session({ status: "active", push, getSnapshot: firstSnapshot }) },
    );
    push.mockClear();

    rerender(session({ status: "active", push, getSnapshot: secondSnapshot }));
    act(() => result.current.onContentCommitted());

    expect(secondSnapshot).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("second");
  });

  it("投影の適用中は確定を送らない", () => {
    const push = jest.fn(() => true);
    const getSnapshot = jest.fn(() => "doc");
    const { result } = renderHook(() => useHarness(session({
      status: "active",
      push,
      getSnapshot,
    })));
    push.mockClear();
    getSnapshot.mockClear();

    act(() => {
      result.current.runApplyingProjection(() => {
        result.current.onContentCommitted();
      });
    });

    expect(push).not.toHaveBeenCalled();
    expect(getSnapshot).not.toHaveBeenCalled();
  });

  it("投影で進んだ世代の開始時は送らず、その後の確定は送る", () => {
    const push = jest.fn(() => true);
    const getSnapshot = jest.fn(() => "projected");
    const getContentRevision = jest.fn(() => 4);
    const { result, rerender } = renderHook(
      (props: Session) => useHarness(props),
      {
        initialProps: session({
          status: "idle",
          push,
          getSnapshot,
          getContentRevision,
        }),
      },
    );

    act(() => result.current.noteProjectedContentRevision(4));
    rerender(session({ status: "active", push, getSnapshot, getContentRevision }));

    expect(push).not.toHaveBeenCalled();
    expect(getSnapshot).not.toHaveBeenCalled();
    expect(getContentRevision).toHaveBeenCalledTimes(1);

    getSnapshot.mockReturnValue("edited");
    act(() => result.current.onContentCommitted());
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("edited");
  });
});
