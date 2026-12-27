import { act } from "@testing-library/react";
import { useMapLibrary } from "@/hooks/useMapLibrary";
import { MAP_INDEX_STORAGE_KEY, mapBodyKey } from "@/services/persistence/mapLibraryStorage";
import { LIBRARY_RESTORE_JOURNAL_KEY } from "@/services/persistence/libraryRestoreJournal";
import type { MapBackupSnapshot, MapStorageSession } from "@/types/mapStorageSession";
import {
  EMPTY_V3,
  BACKUP_FILE_JSON,
  backupFile,
  twoMapsInitial,
  singleMapInitial,
  setup,
  readyView,
  storedIndex,
} from "../testing/useMapLibrarySetup";

describe("useMapLibrary のライブラリバックアップ境界", () => {
  it("保存成功実績の無い復元失敗 editor は書き出せず、実保存後は最新 snapshot を含める", () => {
    const { result } = setup({ initial: singleMapInitial() });
    const session = readyView(result.current.view).storageSession;
    let json = EMPTY_V3;
    let saved = false;
    session.registerBackupSnapshot(() => ({ json, hydrated: true, restoreOrigin: "failed", hasSavedBodyThisMount: saved }));
    expect(result.current.prepareBackup().ok).toBe(false);
    act(() => { expect(session.writeBody(json).status).toBe("saved"); });
    saved = true;
    json = '{"version":3,"layoutMode":"auto","nodes":[]}';
    const prepared = result.current.prepareBackup();
    expect(prepared.ok).toBe(true);
    if (prepared.ok) expect(JSON.parse(prepared.value.json).maps[0].document.layoutMode).toBe("auto");
  });

  it("確認後に一覧が変われば download を拒否し、click 例外も成功にしない", () => {
    const { result, entries, storage } = setup({ initial: singleMapInitial() });
    readyView(result.current.view).storageSession.registerBackupSnapshot(() => ({
      json: EMPTY_V3, hydrated: true, restoreOrigin: "restored", hasSavedBodyThisMount: false,
    }));
    const prepared = result.current.prepareBackup();
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    storage.setItem(MAP_INDEX_STORAGE_KEY, `${entries()[MAP_INDEX_STORAGE_KEY]} `);
    expect(result.current.downloadBackup(prepared.value).ok).toBe(false);
    storage.setItem(MAP_INDEX_STORAGE_KEY, prepared.value.indexRaw);
    const oldCreate = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
    const oldRevoke = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
    URL.createObjectURL = jest.fn(() => "blob:test");
    URL.revokeObjectURL = jest.fn();
    const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => { throw new Error("click failed"); });
    expect(result.current.downloadBackup(prepared.value).ok).toBe(false);
    click.mockRestore();
    if (oldCreate) Object.defineProperty(URL, "createObjectURL", oldCreate);
    else delete (URL as unknown as Record<string, unknown>).createObjectURL;
    if (oldRevoke) Object.defineProperty(URL, "revokeObjectURL", oldRevoke);
    else delete (URL as unknown as Record<string, unknown>).revokeObjectURL;
  });

  it("file 読込中の A→B→A で古い preview を返さない", async () => {
    const { result } = setup({ initial: twoMapsInitial() });
    let release!: (json: string) => void;
    const file = backupFile(() => new Promise(resolve => { release = resolve; }));
    let pending!: ReturnType<typeof result.current.previewRestore>;
    act(() => { pending = result.current.previewRestore(file); });
    act(() => {
      result.current.switchMap("map-2");
      result.current.switchMap("map-1");
      release(BACKUP_FILE_JSON);
    });
    const preview = await pending;
    expect(preview.ok).toBe(false);
  });

  it("flush failed と flush による一覧更新は追加復元を拒否する", async () => {
    const { result, entries } = setup({ initial: singleMapInitial() });
    const preview = await result.current.previewRestore(backupFile());
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    const session = readyView(result.current.view).storageSession;
    const unregister = session.registerFlush(() => ({ status: "failed", error: "raw secret" }));
    expect(result.current.confirmRestore(preview.value).ok).toBe(false);
    unregister();
    session.registerBackupSnapshot(() => ({ json: EMPTY_V3, hydrated: true, restoreOrigin: "restored", hasSavedBodyThisMount: false }));
    session.registerFlush(() => { session.writeBody(EMPTY_V3); return { status: "saved" }; });
    act(() => { expect(result.current.confirmRestore(preview.value).ok).toBe(false); });
    expect(storedIndex(entries()).maps).toHaveLength(1);
  });

  it("flush unchanged だけでは初回復元失敗の editor を復元資格ありと扱わない", async () => {
    const { result, entries } = setup({ initial: singleMapInitial(), ids: ["new-source"] });
    const session = readyView(result.current.view).storageSession;
    session.registerBackupSnapshot(() => ({
      json: EMPTY_V3, hydrated: true, restoreOrigin: "failed", hasSavedBodyThisMount: false,
    }));
    const preview = await result.current.previewRestore(backupFile());
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(result.current.confirmRestore(preview.value).ok).toBe(false);
    expect(storedIndex(entries()).maps).toHaveLength(1);
    expect(entries()[LIBRARY_RESTORE_JOURNAL_KEY]).toBeUndefined();
  });

  it("初回復元失敗の実保存後は後続の編集を追加復元できる", async () => {
    const { result, entries } = setup({ initial: singleMapInitial(), ids: ["new-source"] });
    const session = readyView(result.current.view).storageSession;
    let json = EMPTY_V3;
    let saved = false;
    session.registerBackupSnapshot(() => ({ json, hydrated: true, restoreOrigin: "failed", hasSavedBodyThisMount: saved }));
    const preview = await result.current.previewRestore(backupFile());
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(result.current.confirmRestore(preview.value).ok).toBe(false);
    act(() => { expect(session.writeBody(json).status).toBe("saved"); });
    saved = true;
    json = '{"version":3,"layoutMode":"auto","nodes":[]}';
    const afterSave = await result.current.previewRestore(backupFile());
    expect(afterSave.ok).toBe(true);
    if (!afterSave.ok) return;
    act(() => { expect(result.current.confirmRestore(afterSave.value).ok).toBe(true); });
    expect(storedIndex(entries()).maps).toHaveLength(2);
    expect(readyView(result.current.view).storageSession).toBe(session);
  });

  it("追加復元の書込直前に未保存の復元失敗 snapshot へ変われば書き込まない", async () => {
    let snapshot: MapBackupSnapshot = { json: EMPTY_V3, hydrated: true, restoreOrigin: "restored", hasSavedBodyThisMount: false };
    const { result, entries } = setup({
      initial: singleMapInitial(), ids: ["new-source"],
      onGenerateId: () => { snapshot = { ...snapshot, restoreOrigin: "failed" }; },
    });
    readyView(result.current.view).storageSession.registerBackupSnapshot(() => snapshot);
    const preview = await result.current.previewRestore(backupFile());
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(result.current.confirmRestore(preview.value).ok).toBe(false);
    expect(storedIndex(entries()).maps).toHaveLength(1);
    expect(entries()[LIBRARY_RESTORE_JOURNAL_KEY]).toBeUndefined();
  });

  it("復元成功は既存 session と現在本体を維持して新規 ID を追加する", async () => {
    const { result, entries } = setup({ initial: singleMapInitial(), ids: ["new-source"] });
    const session = readyView(result.current.view).storageSession;
    session.registerBackupSnapshot(() => ({ json: EMPTY_V3, hydrated: true, restoreOrigin: "restored", hasSavedBodyThisMount: false }));
    const preview = await result.current.previewRestore(backupFile());
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    let outcome: ReturnType<typeof result.current.confirmRestore> | undefined;
    act(() => { outcome = result.current.confirmRestore(preview.value); });
    expect(outcome).toMatchObject({ ok: true, remounted: false });
    expect(readyView(result.current.view).storageSession).toBe(session);
    expect(storedIndex(entries()).currentMapId).toBe("only");
    expect(entries()[mapBodyKey("only")]).toBe("body-only");
    expect(entries()[mapBodyKey("new-source")]).toBe(EMPTY_V3);
  });

  it("復元確定中に再入した一覧操作と backup/restore を拒否する", async () => {
    let reentered: boolean[] = [];
    const state: {
      result?: ReturnType<typeof useMapLibrary>;
      restorePreview?: Awaited<ReturnType<ReturnType<typeof useMapLibrary>["previewRestore"]>>;
      backupPreview?: ReturnType<ReturnType<typeof useMapLibrary>["prepareBackup"]>;
      session?: MapStorageSession;
    } = {};
    const { result } = setup({
      initial: singleMapInitial(), ids: ["new-source"],
      beforeRemoveItem: (key) => {
        if (key !== LIBRARY_RESTORE_JOURNAL_KEY) return;
        reentered = [
          state.result!.createMap("再入"), state.result!.switchMap("only"),
          state.result!.renameMap("only", "再入"), state.result!.deleteMap("only"),
          state.result!.moveBranchToMap(state.session!, "only", 1),
          state.result!.downloadBackup(state.backupPreview!.ok ? state.backupPreview!.value : ({} as never)),
          state.result!.confirmRestore(state.restorePreview!.ok ? state.restorePreview!.value : ({} as never)),
        ].map(outcome => outcome.ok);
        reentered.push(state.result!.prepareBackup().ok);
      },
    });
    state.result = result.current;
    const session = state.session = readyView(result.current.view).storageSession;
    session.registerBackupSnapshot(() => ({ json: EMPTY_V3, hydrated: true, restoreOrigin: "restored", hasSavedBodyThisMount: false }));
    state.backupPreview = result.current.prepareBackup();
    const preview = await result.current.previewRestore(backupFile());
    state.restorePreview = preview;
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    act(() => { expect(result.current.confirmRestore(preview.value).ok).toBe(true); });
    expect(reentered).toEqual([false, false, false, false, false, false, false, false]);
  });

  it("rollback 不能時は書込直前の最新 JSON を保護 session へ渡す", async () => {
    const { result } = setup({ initial: singleMapInitial(), ids: ["new-source"],
      failRemoveItem: key => key === LIBRARY_RESTORE_JOURNAL_KEY });
    const session = readyView(result.current.view).storageSession;
    let json = EMPTY_V3;
    session.registerBackupSnapshot(() => ({ json, hydrated: true, restoreOrigin: "restored", hasSavedBodyThisMount: false }));
    const preview = await result.current.previewRestore(backupFile());
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    json = '{"version":3,"layoutMode":"auto","nodes":[]}';
    let outcome: ReturnType<typeof result.current.confirmRestore> | undefined;
    act(() => { outcome = result.current.confirmRestore(preview.value); });
    expect(outcome).toMatchObject({ ok: false, enteredProtectedMode: true });
    const view = readyView(result.current.view);
    expect(view.storageMode).toBe("protected");
    expect(view.storageSession).not.toBe(session);
    expect(view.storageSession.readBody()).toEqual({ ok: true, value: json });
  });

  it("復元計画中に editor が変われば保護 session は書込直前の内容を採る", async () => {
    const latest = '{"version":3,"layoutMode":"auto","nodes":[]}';
    let json = EMPTY_V3;
    const { result } = setup({ initial: singleMapInitial(), ids: ["new-source"],
      failRemoveItem: key => key === LIBRARY_RESTORE_JOURNAL_KEY,
      onGenerateId: () => { json = latest; },
    });
    const session = readyView(result.current.view).storageSession;
    session.registerBackupSnapshot(() => ({ json, hydrated: true, restoreOrigin: "restored", hasSavedBodyThisMount: false }));
    const preview = await result.current.previewRestore(backupFile());
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    act(() => { expect(result.current.confirmRestore(preview.value)).toMatchObject({ ok: false, enteredProtectedMode: true }); });
    expect(readyView(result.current.view).storageSession.readBody()).toEqual({ ok: true, value: latest });
  });

  it("復元で保護モードへ移った後は、古いセッションの書き込みが inactive になり、保存済みの本文を変えない", async () => {
    const { result, entries } = setup({ initial: singleMapInitial(), ids: ["new-source"],
      failRemoveItem: key => key === LIBRARY_RESTORE_JOURNAL_KEY });
    const old = readyView(result.current.view).storageSession;
    old.registerBackupSnapshot(() => ({ json: EMPTY_V3, hydrated: true, restoreOrigin: "restored", hasSavedBodyThisMount: false }));
    const preview = await result.current.previewRestore(backupFile());
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    act(() => { expect(result.current.confirmRestore(preview.value)).toMatchObject({ ok: false, enteredProtectedMode: true }); });
    const entriesBefore = { ...entries() };
    expect(entriesBefore[mapBodyKey("only")]).toBe("body-only");
    expect(old.writeBody("late")).toEqual({ status: "inactive" });
    expect(entries()).toEqual(entriesBefore);
  });

  describe("競合検知とガード（Task 3）", () => {
    it("saveCurrentAsNewMap は旧マップの flush をバイパスし、新マップを保存して切り替える（知見 L-061）", () => {
      const { result, entries } = setup({
        initial: twoMapsInitial(),
        ids: ["evacuated-map-id"],
      });
      const session = readyView(result.current.view).storageSession;
      const flushSpy = jest.fn(() => ({ status: "conflict" as const }));
      session.registerFlush(flushSpy);

      const snapshotJson = '{"version":3,"layoutMode":"manual","nodes":[{"id":1,"label":"退避ノード"}]}';
      let outcome: ReturnType<ReturnType<typeof useMapLibrary>["saveCurrentAsNewMap"]>;
      act(() => {
        outcome = result.current.saveCurrentAsNewMap("退避マップ", snapshotJson);
      });

      // 旧マップへの flush は一切呼ばれない
      expect(flushSpy).not.toHaveBeenCalled();
      expect(outcome!.ok).toBe(true);

      const view = readyView(result.current.view);
      expect(view.currentMap.id).toBe("evacuated-map-id");
      expect(view.currentMap.name).toBe("退避マップ");
      expect(entries()[mapBodyKey("evacuated-map-id")]).toBe(snapshotJson);
      expect(storedIndex(entries()).currentMapId).toBe("evacuated-map-id");
    });

    it("saveCurrentAsNewMap は不正なマップ名の場合は保存せずエラーを返す", () => {
      const { result, entries } = setup({ initial: twoMapsInitial(), ids: ["evac-id"] });
      let outcome: ReturnType<ReturnType<typeof useMapLibrary>["saveCurrentAsNewMap"]>;
      act(() => {
        outcome = result.current.saveCurrentAsNewMap("a".repeat(51), "{}");
      });
      expect(outcome!.ok).toBe(false);
      expect(storedIndex(entries()).currentMapId).toBe("map-1");
    });

    it("createMapFromTemplate はテンプレ本体を書いて新しいマップを開く", () => {
      const { result, entries } = setup({
        initial: twoMapsInitial(),
        ids: ["from-template"],
      });
      let outcome: ReturnType<ReturnType<typeof useMapLibrary>["createMapFromTemplate"]>;
      act(() => {
        outcome = result.current.createMapFromTemplate({
          name: "議事録マップ",
          templateId: "meeting-minutes",
        });
      });

      expect(outcome!.ok).toBe(true);
      const view = readyView(result.current.view);
      expect(view.currentMap.id).toBe("from-template");
      expect(view.currentMap.name).toBe("議事録マップ");
      const body = entries()[mapBodyKey("from-template")];
      expect(body).toEqual(expect.any(String));
      expect(JSON.parse(body).version).toBe(3);
      expect(JSON.parse(body).nodes.length).toBeGreaterThan(0);
      expect(storedIndex(entries()).maps.some((map) => map.id === "from-template")).toBe(true);
    });

    it("createMapFromTemplate は templateId が null のとき従来の createMap と同じく本体を書かない", () => {
      const { result, entries } = setup({
        initial: twoMapsInitial(),
        ids: ["empty-created"],
      });
      let outcome: ReturnType<ReturnType<typeof useMapLibrary>["createMapFromTemplate"]>;
      act(() => {
        outcome = result.current.createMapFromTemplate({
          name: "空マップ",
          templateId: null,
        });
      });

      expect(outcome!.ok).toBe(true);
      expect(readyView(result.current.view).currentMap.id).toBe("empty-created");
      expect(entries()[mapBodyKey("empty-created")]).toBeUndefined();
    });

    it("createMapFromTemplate は未知の templateId で失敗しマップを変えない", () => {
      const { result, entries } = setup({
        initial: twoMapsInitial(),
        ids: ["should-not-create"],
      });
      const indexBefore = storedIndex(entries());
      const entriesBefore = { ...entries() };
      let outcome: ReturnType<ReturnType<typeof useMapLibrary>["createMapFromTemplate"]>;
      act(() => {
        outcome = result.current.createMapFromTemplate({
          name: "未知テンプレ",
          templateId: "not-a-real-template",
        });
      });

      expect(outcome!.ok).toBe(false);
      expect(outcome!.notice?.kind).toBe("error");
      expect(outcome!.notice?.message).toMatch(/テンプレート/);
      expect(storedIndex(entries())).toEqual(indexBefore);
      expect(entries()[mapBodyKey("should-not-create")]).toBeUndefined();
      expect(entries()).toEqual(entriesBefore);
      expect(readyView(result.current.view).currentMap.id).toBe("map-1");
    });

    it("createMapFromTemplate は writeMapBody 失敗時に index 非追加・body 未残存で失敗する", () => {
      const { result, entries } = setup({
        initial: twoMapsInitial(),
        ids: ["body-fail"],
        failSetItem: (key) => key === mapBodyKey("body-fail"),
      });
      const indexBefore = storedIndex(entries());
      let outcome: ReturnType<ReturnType<typeof useMapLibrary>["createMapFromTemplate"]>;
      act(() => {
        outcome = result.current.createMapFromTemplate({
          name: "失敗マップ",
          templateId: "learning",
        });
      });

      expect(outcome!.ok).toBe(false);
      expect(outcome!.notice?.kind).toBe("error");
      expect(storedIndex(entries())).toEqual(indexBefore);
      expect(entries()[mapBodyKey("body-fail")]).toBeUndefined();
      expect(readyView(result.current.view).currentMap.id).toBe("map-1");
    });

    it("createMapFromTemplate は index 書込失敗時に書いた body を除去する", () => {
      const { result, entries, setFailIndexWrite } = setup({
        initial: twoMapsInitial(),
        ids: ["index-fail"],
      });
      setFailIndexWrite(true);
      let outcome: ReturnType<ReturnType<typeof useMapLibrary>["createMapFromTemplate"]>;
      act(() => {
        outcome = result.current.createMapFromTemplate({
          name: "残さない",
          templateId: "planning",
        });
      });

      expect(outcome!.ok).toBe(false);
      expect(entries()[mapBodyKey("index-fail")]).toBeUndefined();
      expect(storedIndex(entries()).maps.some((map) => map.id === "index-fail")).toBe(false);
    });

    it("switchMap は flush が conflict を返したときに安全に中断し、競合通知を返す", () => {
      const { result } = setup({ initial: twoMapsInitial() });
      const session = readyView(result.current.view).storageSession;
      session.registerFlush(() => ({ status: "conflict" }));

      let outcome: ReturnType<ReturnType<typeof useMapLibrary>["switchMap"]>;
      act(() => {
        outcome = result.current.switchMap("map-2");
      });

      expect(outcome!.ok).toBe(false);
      expect(outcome!.notice?.message).toBe(
        "競合中のため切り替えられません。『別名で保存』または『最新を読み込む』で解決してください。",
      );
      expect(readyView(result.current.view).currentMap.id).toBe("map-1");
    });

    it("moveBranchToMap は flush が conflict を返したときに枝移動を拒否する", () => {
      const { result } = setup({ initial: twoMapsInitial() });
      const session = readyView(result.current.view).storageSession;
      session.registerFlush(() => ({ status: "conflict" }));

      let outcome: ReturnType<ReturnType<typeof useMapLibrary>["moveBranchToMap"]>;
      act(() => {
        outcome = result.current.moveBranchToMap(session, "map-2", 1);
      });

      expect(outcome!.ok).toBe(false);
      expect(outcome!.notice?.message).toBe(
        "別タブでマップが更新または削除されているため、枝を移動できませんでした。",
      );
    });

    it("confirmRestore は flush が conflict を返したときに復元を拒否する", async () => {
      const { result } = setup({ initial: singleMapInitial(), ids: ["new-source"] });
      const session = readyView(result.current.view).storageSession;
      session.registerBackupSnapshot(() => ({
        json: EMPTY_V3,
        hydrated: true,
        restoreOrigin: "restored",
        hasSavedBodyThisMount: false,
      }));
      const preview = await result.current.previewRestore(backupFile());
      expect(preview.ok).toBe(true);
      if (!preview.ok) return;

      // flush が conflict を返すように登録
      session.registerFlush(() => ({ status: "conflict" }));

      let outcome: ReturnType<ReturnType<typeof useMapLibrary>["confirmRestore"]>;
      act(() => {
        outcome = result.current.confirmRestore(preview.value);
      });

      expect(outcome!.ok).toBe(false);
      expect(outcome!.notice?.message).toBe(
        "別タブで競合または更新が発生しているため、一括復元できませんでした。",
      );
    });

    it("createMap は flush が conflict の場合でも旧マップ flush をバイパスして新規マップ作成を継続する", () => {
      const { result, entries } = setup({ initial: twoMapsInitial(), ids: ["created-map-id"] });
      const session = readyView(result.current.view).storageSession;
      session.registerFlush(() => ({ status: "conflict" }));

      let outcome: ReturnType<ReturnType<typeof useMapLibrary>["createMap"]>;
      act(() => {
        outcome = result.current.createMap("新規マップ");
      });

      expect(outcome!.ok).toBe(true);
      expect(readyView(result.current.view).currentMap.id).toBe("created-map-id");
      expect(readyView(result.current.view).currentMap.name).toBe("新規マップ");
      expect(storedIndex(entries()).currentMapId).toBe("created-map-id");
    });
  });
});
