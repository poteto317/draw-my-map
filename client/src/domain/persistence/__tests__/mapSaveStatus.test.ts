import {
  deriveMapSaveStatus,
  hasPendingContentEdits,
  resolveConfirmedContentRevision,
} from "@/domain/persistence/mapSaveStatus";

type StatusInput = Parameters<typeof deriveMapSaveStatus>[0];

const base: StatusInput = {
  hydrated: true,
  restoreOrigin: "restored",
  contentRevision: 1,
  confirmedContentRevision: 1,
  initialPersistedContentRevision: 1,
  forcedSnapshot: null,
  hasSaveFailure: false,
  storageMode: "persistent",
};

const cases: Array<[string, Partial<StatusInput>, ReturnType<typeof deriveMapSaveStatus>]> = [
  ["復元前は確認中", { hydrated: false, restoreOrigin: null, confirmedContentRevision: null }, "checking"],
  ["復元由来が未確定なら確認中", { restoreOrigin: null }, "checking"],
  ["保護モードを復元前より優先", { storageMode: "protected", hydrated: false, restoreOrigin: null }, "protected"],
  ["保護モードを確認済み・失敗より優先", { storageMode: "protected", hasSaveFailure: true }, "protected"],
  ["復元済み本体と同一世代なら保存済み", {}, "saved"],
  ["復元済み本体から編集したら待機", { contentRevision: 2 }, "pending"],
  ["undo で番号だけ進んでも待機", { contentRevision: 2, confirmedContentRevision: 1 }, "pending"],
  ["V1はconfirmedを揃えず移行待ち", {
    confirmedContentRevision: null,
  }, "pending"],
  ["本体なしの仮基準と同一なら保存前", {
    restoreOrigin: "empty", confirmedContentRevision: null,
  }, "beforeSave"],
  ["復元失敗の仮基準と同一なら復元失敗", {
    restoreOrigin: "failed", confirmedContentRevision: null,
  }, "restoreFailed"],
  ["本体なしで編集後は待機", {
    restoreOrigin: "empty", confirmedContentRevision: null, contentRevision: 2,
  }, "pending"],
  ["復元失敗後の編集は待機", {
    restoreOrigin: "failed", confirmedContentRevision: null, contentRevision: 2,
  }, "pending"],
  ["強制要求があるなら世代が一致しても待機", { forcedSnapshot: "must-write" }, "pending"],
  ["仮基準と同一でも強制要求中は待機", {
    restoreOrigin: "empty", confirmedContentRevision: null, forcedSnapshot: "must-write",
  }, "pending"],
  ["書込失敗は編集中も維持", { contentRevision: 2, hasSaveFailure: true }, "failed"],
  ["失敗後に確認済み世代へ戻れば保存済み", { hasSaveFailure: true }, "saved"],
  ["失敗後に本体なしの仮基準へ戻っても失敗", {
    restoreOrigin: "empty", confirmedContentRevision: null, hasSaveFailure: true,
  }, "failed"],
  ["失敗後に復元失敗の仮基準へ戻っても失敗", {
    restoreOrigin: "failed", confirmedContentRevision: null, hasSaveFailure: true,
  }, "failed"],
  ["失敗後に確認済み世代へ戻っても強制要求中は失敗", {
    hasSaveFailure: true, forcedSnapshot: "must-write",
  }, "failed"],
  ["仮基準とは異なる保存成功世代に一致すれば保存済み", {
    restoreOrigin: "empty", initialPersistedContentRevision: 0, confirmedContentRevision: 1,
  }, "saved"],
  ["競合状態ならconflictを最優先で返却", { conflictState: "conflict" }, "conflict"],
  ["外部削除状態ならexternallyDeletedを最優先で返却", { conflictState: "externallyDeleted" }, "externallyDeleted"],
  ["競合状態は保護モードや復元前より優先", { conflictState: "conflict", storageMode: "protected", hydrated: false }, "conflict"],
  ["外部削除状態は保存失敗より優先", { conflictState: "externallyDeleted", hasSaveFailure: true }, "externallyDeleted"],
  ["noneなら通常の判定（保存済み）", { conflictState: "none" }, "saved"],
  ["externalUpdateなら通常の判定（保存済み）", { conflictState: "externalUpdate" }, "saved"],
];

describe("deriveMapSaveStatus", () => {
  it.each(cases)("%s", (_name, overrides, expected) => {
    expect(deriveMapSaveStatus({ ...base, ...overrides })).toBe(expected);
  });
});

describe("resolveConfirmedContentRevision", () => {
  it("確定済みの世代をそのまま使う", () => {
    expect(resolveConfirmedContentRevision(4, true, 1)).toBe(4);
    expect(resolveConfirmedContentRevision(4, false, 1)).toBe(4);
  });

  it("V2/V3 の復元は初期世代を確認済みにする", () => {
    expect(resolveConfirmedContentRevision(null, true, 3)).toBe(3);
  });

  it("V1 は初期世代があっても確認済みにしない", () => {
    expect(resolveConfirmedContentRevision(null, false, 3)).toBeNull();
  });

  it("揃える対象の初期世代が無いときは null", () => {
    expect(resolveConfirmedContentRevision(null, true, null)).toBeNull();
  });
});

describe("hasPendingContentEdits", () => {
  const pendingBase = {
    hydrated: true,
    contentRevision: 1,
    confirmedContentRevision: 1 as number | null,
    initialPersistedContentRevision: 1 as number | null,
    restoreOrigin: "restored" as const,
  };

  it("復元前は未保存にしない", () => {
    expect(hasPendingContentEdits({ ...pendingBase, hydrated: false, contentRevision: 2 })).toBe(false);
  });

  it("確認済み世代と一致すれば未保存ではない", () => {
    expect(hasPendingContentEdits(pendingBase)).toBe(false);
  });

  it("番号が進んだら内容が同じでも未保存", () => {
    expect(hasPendingContentEdits({ ...pendingBase, contentRevision: 2 })).toBe(true);
  });

  it("V1はconfirmedを揃えないあいだ未保存", () => {
    expect(hasPendingContentEdits({
      ...pendingBase,
      confirmedContentRevision: null,
    })).toBe(true);
  });

  it("本体なしの仮基準と同一なら未保存ではない", () => {
    expect(hasPendingContentEdits({
      ...pendingBase,
      restoreOrigin: "empty",
      confirmedContentRevision: null,
    })).toBe(false);
  });

  it("本体なしから編集したら未保存", () => {
    expect(hasPendingContentEdits({
      ...pendingBase,
      restoreOrigin: "empty",
      confirmedContentRevision: null,
      contentRevision: 2,
    })).toBe(true);
  });
});
