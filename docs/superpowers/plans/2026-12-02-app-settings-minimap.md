# 設定画面とミニマップ表示切替（#91）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development。1 Task ＝ 1 サブエージェント。作業場所: メインのチェックアウトのブランチ `feat/app-settings-minimap`（worktree 不使用）。**コミットしない**（`commit-ja` で行う）。

**Goal:** ヘッダーから設定画面を開き、ミニマップ表示を切替え、既存 UI 設定（ズーム感度・Dock カスタマイズ）へ同じ画面から到達できるようにする（#91）。

**Architecture:** `uiPrefsV1` に `showMinimap` を追加。`AppSettingsDialog` を新設しヘッダー「設定」から開く。Minimap は `viewMode === "map" && showMinimap && viewportFrame !== null` のときだけマウント。Dock カスタマイズは設定から既存ダイアログへ遷移（重ねない）。

**Tech Stack:** TypeScript、React、Jest（jsdom）、localStorage（`draw-my-map.ui-prefs.v1`）

**設計:** `docs/superpowers/specs/2026-12-02-app-settings-minimap-design.md`

## Global Constraints

- 設計が正本。
- **TDD**: テスト先行、RED 確認後に実装。
- 各 Task 終わりに `client` で対象テスト成功と `npx tsc --noEmit`。
- `showMinimap` 既定 `true`。decode は欠落／非 boolean → `true` + `repaired`。
- 設定入口は所有者 Home 編集のみ（`collabJoinToken` 無し）。参加シェル・共有閲覧は対象外。
- コマンドパレットには設定を載せない。
- Dock `wheelZoom` スロットは残す。設定にも同じコントロールを置く。
- 設定 open は `resolveMapEditorModalsBlockEditing` に含める。
- 設定→Dock: 設定を閉じてから開き、Dock 閉鎖後フォーカスは設定トリガー。設定は自動再開しない。
- **コミットしない。**

## 気をつける知見 ID

| ID | 要点 |
|---|---|
| L-669 | uiPrefs document マージで他フィールドを落とさない |
| L-921 | 同一キー内フィールド追加に留める |
| L-001 | ミニマップ／感度は感度と同型（書込失敗でも UI 反映）。Dock は成否を見る |
| L-166 | 設定専用 notice を足さない（通知経路と混ぜない） |
| L-203 | features / AS-01 / ROADMAP を同変更で揃える |

## File Map

| 領域 | ファイル |
|---|---|
| Domain prefs | `uiPrefsModel.ts` / `uiPrefsCodec.ts` + tests |
| Hook | `useUiPrefs.ts` + tests（あれば拡張、無ければ新規 or MapEditor 経由） |
| Modal blocking | `mapEditorModalBlocking.ts` + test |
| Dialog | 新規 `AppSettingsDialog.tsx` + test |
| Wheel control id | `WheelZoomSensitivityControl.tsx`（任意 id props） |
| Header | `AppHeader.tsx`（設定ボタン枠） |
| Editor wiring | `MapEditor.tsx` + Minimap 条件 + tests |
| docs | features.md、browser-test-cases AS-01/新ケース、ROADMAP.md |

## Review Focus

1. OFF で Minimap 非マウント、ON で復帰（マップ＋viewportFrame）。
2. 参加シェルで設定ボタン無し。
3. settingsOpen で編集遮断。
4. codec / setShowMinimap が感度・dock を消さない。
5. 文書追随（L-203）。

---

### Task 1: uiPrefs に `showMinimap`

**Files:**
- Modify: `client/src/domain/uiPrefs/uiPrefsModel.ts`
- Modify: `client/src/domain/uiPrefs/uiPrefsCodec.ts`
- Modify: `client/src/domain/uiPrefs/__tests__/uiPrefsCodec.test.ts`
- Modify: `client/src/hooks/useUiPrefs.ts`
- Modify: `client/src/hooks/__tests__/useUiPrefs.test.tsx`（既存。新規作成しない）

**Interfaces:**
```ts
export type UiPrefsV1 = {
  readonly version: 1;
  readonly wheelZoomSensitivity: number;
  readonly dockLayout: DockLayoutPrefs;
  readonly showMinimap: boolean;
};
// createDefaultUiPrefs(): showMinimap: true
// buildUiPrefsDocument({ documentRef, wheelZoomSensitivity, dockLayout, showMinimap })
// useUiPrefs(): { prefs, setWheelZoomSensitivity, setDockLayout, setShowMinimap: (value: boolean) => void }
```

- [x] **Step 1: RED** — codec: 欠落→`true`+repaired / `false` 保持 / `"no"`→`true`+repaired / 往復。既存「正常 JSON（感度のみ）」は `showMinimap` 欠落として repaired 期待に直すか、JSON に `showMinimap: true` を足して repaired:false を維持。hook: `setShowMinimap(false)` 後に prefs と storage が false、感度・dock が残る。**対称（L-669）**: `setWheelZoomSensitivity` / `setDockLayout` のあと `showMinimap` が落ちない。

Run: `cd client && npx jest src/domain/uiPrefs/__tests__/uiPrefsCodec.test.ts src/hooks/__tests__/useUiPrefs.test.tsx --runInBand`

- [x] **Step 2: GREEN** — 型・decode・`buildUiPrefsDocument`・`setShowMinimap`（感度と同型の即時 UI 反映）を実装。

- [x] **Step 3:** `npx tsc --noEmit` と上記 jest 成功。

---

### Task 2: modal blocking + `AppSettingsDialog`

**Files:**
- Modify: `client/src/domain/map/mapEditorModalBlocking.ts`
- Modify: `client/src/domain/map/__tests__/mapEditorModalBlocking.test.ts`
- Modify: `client/src/components/map/MapEditor.tsx`（この Task では `settingsOpen: false` の仮配線のみ。本物の open state は Task 3）
- Create: `client/src/components/layout/AppSettingsDialog.tsx`
- Create: `client/src/components/layout/__tests__/AppSettingsDialog.test.tsx`
- Modify: `client/src/components/layout/WheelZoomSensitivityControl.tsx`（任意 props `id` / `htmlFor`。省略時は既存の `wheel-zoom-sensitivity`。設計 §5.2 の名前に揃える）

**Interfaces:**
```ts
// MapEditorModalBlockingInput に settingsOpen: boolean を追加
export type AppSettingsDialogProps = {
  open: boolean;
  showMinimap: boolean;
  onShowMinimapChange: (value: boolean) => void;
  wheelZoomSensitivity: number;
  onWheelZoomSensitivityChange: (value: number) => void;
  onOpenDockCustomize: () => void;
  onClose: () => void;
  initialFocusRef?: React.RefObject<HTMLElement | null>;
};
// WheelZoomSensitivityControl: id?: string; htmlFor は label 側で同じ id を使う（props 名は id）
```

- [x] **Step 1: RED** — `settingsOpen: true` で blocking true。Dialog: 開閉、初期フォーカス、focus trap（Tab 循環）、Escape／閉じるボタン／オーバーレイで `onClose`、ミニマップ checkbox 極性、ズーム onChange、Dock ボタンが `onOpenDockCustomize` を呼ぶ（Dialog 側で閉じる＋コールバック、または親が両方。契約をテストで固定）。

- [x] **Step 2: GREEN** — `useDialogFocusTrap`・見出し「設定」。閉じる UI は既存ダイアログ（例: `DockCustomizeDialog` / `MapPrintDialog`）と同型。Dock ボタンは設定を閉じたうえで `onOpenDockCustomize`。`MapEditor` の blocking 呼び出しに `settingsOpen: false` を足して `tsc` を通す。

- [x] **Step 3:** 対象 jest + `tsc`。

---

### Task 3: ヘッダー入り口と MapEditor 配線

**Files:**
- Modify: `client/src/components/layout/AppHeader.tsx`（`settingsControl?: ReactNode` を「使い方」の直前に描画、など）
- Modify: `client/src/components/map/MapEditor.tsx`
- Modify: `client/src/components/map/__tests__/MapEditor.test.tsx`（ミニマップ配線 describe を拡張）
- Modify: `client/src/domain/map/...` 呼び出し箇所すべてに `settingsOpen: false` または実値

**Interfaces:**
- ヘッダー「設定」ボタン: `type="button"`、`aria-expanded={settingsOpen}`（開閉に連動）。
- `collabJoinToken` が truthy のとき設定ボタンを**出さない**（必須）。
- Minimap: `viewMode === "map" && uiPrefs.showMinimap && viewportFrame !== null`
- `editorModalsBlockEditing` に `settingsOpen` を渡す。
- 設定→Dock: 設定を閉じ → `dockCustomize.openCustomize()`。Dock の `initialFocusRef` を設定トリガーにする（Dock 閉鎖後は設定へ戻る）。設定ダイアログは自動再開しない。
- 通常閉じ（Escape／閉じる／オーバーレイ）でもフォーカスは設定トリガーへ戻す。

- [x] **Step 1: RED** — ヘッダー「設定」で dialog（`aria-expanded` が true/false に連動）。OFF で `getByRole("group", { name: "ミニマップ" })` 消失。ON で復帰。アウトラインでは常に無し。`collabJoinToken` 付きマウントで設定ボタン非表示。通常閉じ後に設定トリガーへフォーカスが戻る。Dock 経由で閉じたあとも設定トリガーへ戻り、設定は自動では開かない。

- [x] **Step 2: GREEN** — 配線実装。

- [x] **Step 3:** 対象 jest + `tsc`。

---

### Task 4: 仕様・ROADMAP・ブラウザケース（L-203）

**Files:**
- Modify: `docs/specifications/features.md`（ミニマップ・感度・Dock・ヘッダー設定）
- Modify: `docs/testing/browser-test-cases.md`（AS-01 に「設定」、AS-04 設定とミニマップ切替を追加）
- Modify: `ROADMAP.md`（#91 完了項目・現在地・最終更新）

- [x] **Step 1:** 設計 §7 の列挙どおり追記。実ブラウザ結果は未実施のまま `-`。

- [x] **Step 2:** `cd client && npm run verify`

---

## ブランチ

実装開始時（Task 1 前）: `git checkout -b feat/app-settings-minimap`（main 最新）。`state.json` に `branch` を書く。
