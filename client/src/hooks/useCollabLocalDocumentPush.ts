import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { wasDocumentReplacementApplied } from "@/domain/history/mapHistory";

type CollabLocalDocumentPushGate = {
  status: string;
  push: (documentJson: string) => boolean;
  getSnapshot: () => string;
};

type PushRuntime = {
  applying: boolean;
  projectedRevision: number | null;
  /** 開始時の試行を 1 回にしたら true。skip しても立てたまま（離脱で戻す） */
  didPushOnStart: boolean;
  gate: CollabLocalDocumentPushGate;
};

export type CollabLocalDocumentPushController = {
  /** collab が useNodes より後にできるので、gate だけ後から渡す */
  bindGate: (gate: CollabLocalDocumentPushGate) => void;
  /** セッション状態の変化。送るかは decideCollabLocalDocumentStartPush */
  syncSession: (status: string, getContentRevision: () => number, seedFromArtifact?: boolean) => void;
};

function idleGate(): CollabLocalDocumentPushGate {
  return {
    status: "idle",
    push: () => false,
    getSnapshot: () => "",
  };
}

/** 置換が世代を進めたときだけ投影世代を覚える。false のとき呼び出し側は rebase しない。 */
export function noteProjectedRevisionIfApplied(
  revisionBefore: number,
  revisionAfter: number,
  noteProjectedContentRevision: (revision: number) => void,
): boolean {
  if (!wasDocumentReplacementApplied(revisionBefore, revisionAfter)) return false;
  noteProjectedContentRevision(revisionAfter);
  return true;
}

/** 履歴確定で送るか。投影の適用中と、active 以外は送らない。 */
export function shouldPushCollabLocalDocumentOnCommit(applying: boolean, status: string): boolean {
  return !applying && status === "active";
}

/**
 * 開始時に送るか。試行は 1 回で、skip しても didPushOnStart は true のまま。
 * 世代の読みは、active かつ未試行かつ投影中でないときだけ行う。
 */
export function decideCollabLocalDocumentStartPush(input: {
  status: string;
  didPushOnStart: boolean;
  applying: boolean;
  projectedRevision: number | null;
  readContentRevision: () => number;
}): { didPushOnStart: boolean; push: boolean } {
  if (input.status !== "active") return { didPushOnStart: false, push: false };
  if (input.didPushOnStart) return { didPushOnStart: true, push: false };
  if (input.applying) return { didPushOnStart: true, push: false };
  if (input.readContentRevision() === input.projectedRevision) {
    return { didPushOnStart: true, push: false };
  }
  return { didPushOnStart: true, push: true };
}

/**
 * 共同編集へローカル文書 JSON を送るタイミング。
 * 履歴の確定と、セッション開始の 1 回だけ。投影の適用中は送らない。
 * 開始時は、投影で進んだ世代なら送らない（その試行は消費し、離脱までやり直さない）。
 */
export function useCollabLocalDocumentPush() {
  const runtimeRef = useRef<PushRuntime>({
    applying: false,
    projectedRevision: null,
    didPushOnStart: false,
    gate: idleGate(),
  });
  // マウント中は同じ controller を返す（レンダー中に ref.current を読まない）
  const [controller] = useState<CollabLocalDocumentPushController>(() => ({
    bindGate(gate) {
      runtimeRef.current.gate = gate;
    },
    syncSession(status, getContentRevision, seedFromArtifact) {
      const runtime = runtimeRef.current;
      const decision = decideCollabLocalDocumentStartPush({
        status,
        didPushOnStart: runtime.didPushOnStart || !!seedFromArtifact,
        applying: runtime.applying,
        projectedRevision: runtime.projectedRevision,
        readContentRevision: getContentRevision,
      });
      runtime.didPushOnStart = decision.didPushOnStart;
      if (!decision.push) return;
      runtime.gate.push(runtime.gate.getSnapshot());
    },
  }));

  const onContentCommitted = useCallback(() => {
    const runtime = runtimeRef.current;
    if (!shouldPushCollabLocalDocumentOnCommit(runtime.applying, runtime.gate.status)) return;
    runtime.gate.push(runtime.gate.getSnapshot());
  }, []);

  const runApplyingProjection = useCallback((apply: () => void) => {
    const runtime = runtimeRef.current;
    runtime.applying = true;
    try {
      apply();
    } finally {
      runtime.applying = false;
    }
  }, []);

  const noteProjectedContentRevision = useCallback((revision: number) => {
    runtimeRef.current.projectedRevision = revision;
  }, []);

  return {
    onContentCommitted,
    runApplyingProjection,
    noteProjectedContentRevision,
    controller,
  };
}

export function useCollabLocalDocumentPushSession(
  controller: CollabLocalDocumentPushController,
  args: {
    seedFromArtifact?: boolean;
    status: string;
    push: (documentJson: string) => boolean;
    getSnapshot: () => string;
    getContentRevision: () => number;
  },
): void {
  const { seedFromArtifact, status, push, getSnapshot, getContentRevision } = args;

  useLayoutEffect(() => {
    controller.bindGate({ status, push, getSnapshot });
  }, [controller, getSnapshot, push, status]);

  useEffect(() => {
    controller.syncSession(status, getContentRevision, seedFromArtifact);
  }, [controller, getContentRevision, seedFromArtifact, status]);
}
