# 文書 JSON の遅延シリアライズ 実装プラン

> **For agentic workers:** このリポジトリでは AGENTS.md に従い、`superpowers:subagent-driven-development` でタスクごとにサブエージェントを起動して進める。チェックボックス（`- [ ]`）で進捗を追う。

**Goal:** ドラッグ中の `preview` では全文 JSON を作らず、autosave 発火・履歴確定・明示保存／書き出し／共同編集開始などの要求時だけ `serializeMapDocument` する。dirty / `saveStatus` は `contentRevision` で判定し、文字列比較をやめる。

**設計書:** `docs/superpowers/specs/2026-12-11-lazy-map-document-serialize-design.md`（要件 1〜7。値と契約の正本）

**Tech Stack:** TypeScript、React、Jest（jsdom）、`@testing-library/react`。

**適用する知見:** L-012、L-060、L-061、L-203、L-295、L-521、L-861、L-1332。

## Global Constraints

- TDD: 実装より先にテストを書き、RED を確かめる。
- jest は `cd client && npx jest <file>`。各タスク末尾で `cd client && npx tsc --noEmit`。
- 一括フォーマッタを使わない。コミットはしない（メインがまとめる）。
- コメントは日本語。新しい依存を足さない。
- 既存の `documentRevision`（UI スコープ）の上げ方は変えない。`contentRevision` は **autosave / dirty 専用**（共同編集 push の信号にしない）。
- Y.Doc 差分送信・encoder の整形・イラスト格納形式は対象外。
- デバウンス待ちは Task 2 で **名前付き定数**に切り出し、テストはその定数から進める（L-295。リテラル増殖禁止）。
- サブエージェントはコミットしない。

## 段 1: 履歴の contentRevision と確定コールバック

### Task 1: mapHistory / useMapHistory

**Files**

- 変更: `client/src/domain/history/mapHistory.ts`
- 変更: `client/src/domain/history/__tests__/mapHistory.test.ts`
- 変更: `client/src/hooks/useMapHistory.ts`
- 変更: `client/src/hooks/__tests__/useMapHistory.test.ts`（無ければ追加）
- 変更: `client/src/hooks/useNodeLayoutState.ts` / `client/src/hooks/useNodes.ts`（`onContentCommitted` と `getContentRevision` / `getCurrentState` の露出。Task 3 が使う）

**Interfaces**

```ts
// MapHistoryState
contentRevision: number; // 単調増加。createMapHistory(initial, previousRevision?) は previous+1 を入れる（reset で 0 に戻さない）

// useMapHistory(initial, options?: { onContentCommitted?: () => void })
contentRevision: number;
getContentRevision: () => number; // apply 内で更新した ref を同期読み（レンダー中ミラー禁止。L-521）
getPresent: () => NodeMapState; // 既存。正本
// onContentCommitted: 次のときだけ呼ぶ（グループ中 preview・cancel・reset では呼ばない）
// - グループ内 finish（present 不変でも past に積むとき）
// - グループ外 commit（preview が commit に落ちる場合を含む）
// - undo / redo
// - beginGroup が前グループを内部 finish するとき
```

- `contentRevision` は present が変わった遷移、および reset（直前番号+1）で増やす。空でないグループの finish で present 不変なら **revision は増やさない**（既存どおり）。
- **共同編集 push は `onContentCommitted` を使う。** `contentRevision` の effect 依存にしてはいけない（finish で増えない／preview で増えるため信号が逆。L-061）。

**手順**

- [x] ドメイン: preview で +1、等価 commit で増えない、reset が previous+1（0 に戻らない）、finish（present 不変）で revision 不変かつ `onContentCommitted` 1 回。
- [x] hook テストで ref 同期読みとコールバック条件。
- [x] `tsc --noEmit`。

**完了条件:** 上記テストと tsc。

## 段 2: 保存状態を revision 化

### Task 2: deriveMapSaveStatus と autosave / persistence

**Files**

- 変更: `client/src/domain/persistence/mapSaveStatus.ts` と `__tests__`
- 変更: `client/src/hooks/useMapStorageAutoSave.ts` と `__tests__`
- 変更: `client/src/hooks/useMapStoragePersistence.ts`
- 変更: `client/src/hooks/useMapPersistence.ts` と `__tests__`
- 変更: `client/src/hooks/useMapStorageRestoration.ts`（初期基準の revision 化）
- 変更: `client/src/hooks/useMapConflictController.ts`（L-012 再比較・別名保存は `getDocumentSnapshot`）
- 変更: `client/src/hooks/useMapJsonImport.ts` / `useMapFilePersistence.ts`（`requestSnapshotSave(snapshot: string)` 維持）
- 変更: このタスク時点で `currentSnapshot` 削除により型が壊れる呼び出し（grep。共有 getter 等は `getDocumentSnapshot` に寄せ、残りは Task 3）

**Interfaces**

```ts
type MapSaveStatusInput = {
  hydrated: boolean;
  restoreOrigin: MapRestoreOrigin | null;
  contentRevision: number;
  confirmedContentRevision: number | null;
  initialPersistedContentRevision: number | null;
  forcedSnapshot: string | null; // 「この文字列を必ず書く」印を維持（番号だけにしない）
  hasSaveFailure: boolean;
  storageMode: "persistent" | "protected";
  conflictState?: ConflictState;
};

// useMapPersistence 入力（必須。既定値で旧 useMemo に戻さない。L-060）
getPresent: () => NodeMapState;       // useNodes の getCurrentState を渡す
getContentRevision: () => number;

// 戻り
getDocumentSnapshot: () => string; // getPresent() から serialize
contentRevision: number; // 表示用。confirmed 成功判定は同期の getContentRevision()
hasPendingEdits: boolean;
// currentSnapshot の毎編集 useMemo は削除
```

- autosave: `contentRevision` 変化でデバウンス（名前付き定数）。予約時に保存先を控え、発火時不一致なら書かない。切替前に控えた先へ flush（L-1332）。成功時 confirmed は **同じ同期ターンの `getContentRevision()`**（書いた世代。L-861）。
- `requestSnapshotSave(snapshot: string)` は維持。取り込みは渡された文字列を書き、replace 後 present の再 serialize にはしない。
- confirmed 合わせ: 保存＝書いた世代。復元 / rebase / 外部リロード / collab ended＝**replace 後**の番号（rebase が先なら置換後にもう一度）。
- V1: 復元直後は confirmed にすぐ揃えず 1 回書き戻し。V2/V3 は揃え。
- backup: コールバック内 `getDocumentSnapshot()`。
- L-012: 確認オープン時に revision 記憶、確定直前に再比較。
- テスト: ドラッグ中 serialize 0、デバウンス後 1+、切替前 flush、undo 後 pending、preview で dirty、backup 時点読み。

**手順**

- [x] mapSaveStatus RED → 実装。
- [x] autosave / persistence / restoration / conflict / import のテストと実装。
- [x] `tsc`（この時点で壊れる呼び出しは Files に含めて直すか、一時的に getDocumentSnapshot エイリアスで通す範囲を明記して Task 3 で消す）。

**完了条件:** 関連テストと tsc。ドラッグ中シリアライズ 0 を固定。

## 段 3: 書き出し・共同編集・組み立て

### Task 3: scoped 書き出しと collab push

**Files**

- 変更: `client/src/components/map/MapEditor.tsx`
- 変更: `client/src/hooks/useMapJsonExport.ts`
- 変更: `client/src/components/map/__tests__/MapEditor.test.tsx`、`MapEditorCollabYjsPush.test.tsx` 等
- 変更: `client/src/hooks/useMapEditorCollab.ts`
- 変更: `client/src/hooks/useNodes.ts` / `useNodeLayoutState.ts`（Task 1 の露出の最終配線）

**挙動**

- `scopedJsonSnapshot` の `useMemo` 削除。書き出しクリック時だけ serialize。
- collab: 毎編集 `currentSnapshot` effect 削除。`onContentCommitted`（および開始時の 1 回 `getDocumentSnapshot()`）でのみ push。投影エコーは適用中フラグまたは世代（文字列一致に依存しない）。
- **向き:** MapEditor は `getPresent` / `getContentRevision` / `onContentCommitted` を persistence・collab へ渡す。`getDocumentSnapshot` は persistence が公開し、MapEditor / 共有 / collab 開始がそれを呼ぶ（逆向きに渡さない）。
- L-060: 配線欠落で落ちるテスト ≥1。

**手順**

- [x] scoped / collab / 配線テスト。
- [x] `tsc`。

**完了条件:** 上記。PR 本文に「共同編集中ドラッグ途中は相手に見えない（暫定）」と「undo で内容が戻っても pending」を書く。

## 段 4: 文書

### Task 4: specs / overview / ROADMAP

**Files**

- `docs/architecture/overview.md`
- `docs/specifications/features.md`
- `docs/specifications/api.md`
- `docs/specifications/data-model.md`（5.5 / 5.6）
- `docs/superpowers/specs/2026-12-09-collab-update-send-batching-design.md`
- `ROADMAP.md`

**手順**

- [x] 設計要件 7 どおり更新。
- [x] 本プランの完了タスクを `[x]`。
- [x] `cd client && npm run verify`。

**完了条件:** 文書と実装が一致。verify 成功。
