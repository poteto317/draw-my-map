# 設定画面とミニマップ表示切替（#91）設計

日付: 2026-12-02  
かんばん: [#91](https://scrum-board-ajs5phscdq-an.a.run.app/items/91?project=5)

## 1. 決めたこと

| 事項 | 採用 |
| --- | --- |
| スコープ | **B** 設定ダイアログを新設し、ミニマップ表示に加え既存 UI 設定（ホイールズーム感度・Dock カスタマイズへの入口）も集約する |
| 保存先 | **A** 既存 `uiPrefsV1`（`draw-my-map.ui-prefs.v1`）に `showMinimap: boolean` を追加。マップ横断・端末ローカル |
| 初回既定 | **A** `showMinimap === true`（現状どおり表示） |
| 入り口 | **C** 編集画面ヘッダーの「設定」ボタンのみ（コマンドパレットには載せない） |
| 対象シェル | **所有者の Home 編集シェルのみ**（`MapEditor`＋`AppHeader` で `collabJoinToken` 無し）。`collabJoinToken` 付き共同編集参加シェルでは設定ボタンを出さない。共有閲覧シェルも対象外 |
| Dock のズーム感度スロット | カタログと表示は**残す**（既存の Dock カスタマイズ契約を壊さない）。設定画面にも同じ `WheelZoomSensitivityControl` を置き、どちらからでも同じ `setWheelZoomSensitivity` を呼ぶ |
| Dock カスタマイズ本体 | 設定ダイアログ内に再実装しない。設定から既存 `DockCustomizeDialog` を開くボタンを置く（**重ねない**: 設定を閉じてから Dock を開く）。Dock 閉鎖後のフォーカスは **設定トリガー（ヘッダー「設定」）へ戻す**。設定ダイアログは自動では再開しない |
| アウトライン表示 | 従来どおりミニマップは出さない。`showMinimap` はマップ表示時のみ効く |
| モーダル中の編集 | 設定 open 中は他モーダルと同型でキャンバス編集・ショートカットを止め、`resolveMapEditorModalsBlockEditing`（相当）に `settingsOpen` を含める |

## 2. 目標

利用者がヘッダーから設定画面を開き、ミニマップの表示／非表示を切り替えられ、あわせて既存の UI 設定（ズーム感度・Dock 表示スロット）へ同じ画面から到達できる。

## 3. 非目標

- コマンドパレットからの設定起動
- 共有閲覧（`ShareMapView`）への設定画面
- 共同編集参加シェル（`collabJoinToken` 付き）への設定画面（§1 のゲートと同一）
- ミニマップ以外の新規表示トグル（ピン・深さ制限 UI などの移動はしない）
- uiPrefs のクラウド同期・アカウント紐付け
- Dock スロット「wheelZoom」の削除や既定レイアウトからの除去
- 設定内容のサーバー永続化

## 4. データ（uiPrefs）

### 4.1 型

`UiPrefsV1` に次を追加する（`version` は引き続き `1`。キー追加のみで版上げしない）。

```ts
export type UiPrefsV1 = {
  readonly version: 1;
  readonly wheelZoomSensitivity: number;
  readonly dockLayout: DockLayoutPrefs;
  readonly showMinimap: boolean;
};
```

- `createDefaultUiPrefs()`: `showMinimap: true`
- `decodeUiPrefs`: キー欠落、または `typeof !== "boolean"`（数値・文字列・オブジェクト等）は `true` に補完し `repaired: true`。受理するのは `true` / `false` のみ（boolean 以外に「非有限」判定は使わない）
- `encode` / `buildUiPrefsDocument`（`useUiPrefs`）: `showMinimap` を document に含める。未知キーは従来どおり保持（浅いマージの document クローン）

### 4.2 更新 API（hook）

`useUiPrefs` に `setShowMinimap(value: boolean): void` を追加する。

- 書き込み契約は **ホイール感度と同型**: メモリ上 prefs を即更新し、`writeUiPrefs` の成否は画面を戻さない（既存感度契約に揃える）
- Dock 保存失敗メッセージ経路とは混ぜない（L-166）。ミニマップ切替の永続化失敗は今回 UI に専用 notice を出さない（感度と同様）。将来 notice を足すなら別タスク
- `buildUiPrefsDocument` に `showMinimap` を渡し、感度／Dock／ミニマップのどれを更新しても他フィールドを落とさない（L-669・既存 document マージ）

## 5. UI

### 5.1 入り口

- `AppHeader` の primary 行に「設定」ボタンを置く（「使い方」リンクの近く。`type="button"`、`aria-expanded` でダイアログ開閉を示す）
- `collabJoinToken` がある参加シェルではボタン自体を出さない（§1）
- 配線は `MapEditor`（またはヘッダーへ渡す `settingsControl`）から行う

### 5.2 設定ダイアログ（`AppSettingsDialog`）

既存ダイアログパターン（`useDialogFocusTrap`・Escape で閉じる・初期フォーカス・閉じたあとトリガーへ戻す）に従う。  
`settingsOpen` は `resolveMapEditorModalsBlockEditing`（相当）に含め、他モーダルと同様に根を `inert` にして編集・ショートカットを止める。

構成（上から）:

1. **表示**
   - チェックボックスまたはスイッチ「ミニマップを表示」
   - ON = `showMinimap === true`、OFF = `false`（ラベル極性をこの対応に固定）
2. **操作**
   - 既存 `WheelZoomSensitivityControl`（id 衝突を避けるため設定用に `id` / `htmlFor` を props 化するか、設定専用の一意 id を渡す）
3. **Dock**
   - 「Dock の表示をカスタマイズ…」ボタン → 設定を閉じ、`onOpenDockCustomize` で既存 `DockCustomizeDialog` を開く（同時 open 禁止）
   - Dock を閉じたあとのフォーカスはヘッダー「設定」トリガーへ戻す。設定ダイアログは自動再開しない

閉じる: Escape・閉じるボタン・オーバーレイ（既存ダイアログと同じ方針）。通常閉じ（Dock へ遷移しない閉じ）でもフォーカスは設定トリガーへ戻す。

### 5.3 ミニマップの描画条件

次をすべて満たすときだけ `<Minimap />` をマウントする（既存の viewport ゲートを外さない）:

`viewMode === "map" && uiPrefs.showMinimap === true && viewportFrame !== null`

- OFF 時や条件未充足時は DOM に出さない（非表示 CSS だけにしない。描画コストを止める）
- アウトライン時（`viewMode !== "map"`）は従来どおり非マウント（`showMinimap` の値は保持）

## 6. テスト観点

| 層 | 内容 |
| --- | --- |
| codec | 欠落 → true・repaired / `false` 保持 / 不正型 → true・repaired / encode 往復 |
| useUiPrefs | `setShowMinimap` で prefs とストレージキーが更新され、感度・dock を消さない |
| AppSettingsDialog | 開閉・フォーカス・ミニマップトグル・ズーム操作・Dock ボタンがコールバックを呼ぶ |
| MapEditor | ヘッダー「設定」で開く / OFF でミニマップ role が消える / ON で戻る / アウトラインでは常に無し |

## 7. 文書・ロードマップ

実装完了時に次を同じ変更で追随する（L-203）:

- `docs/specifications/features.md`
  - ミニマップ節: 設定で表示切替（既定 ON・`uiPrefs.showMinimap`・マップ表示かつ viewport 取得後のみ）
  - ホイールズーム感度: 操作場所を「Dock スロット（任意）および設定ダイアログ」と明記
  - Dock カスタマイズ: 設定ダイアログからの第二入口（設定を閉じてから開く）を追記
  - ヘッダー: 「設定」ボタン（所有者 Home 編集のみ・参加シェルでは非表示）を追記
- `docs/testing/browser-test-cases.md` の AS-01（ヘッダー内容）に「設定」を追加。必要なら設定開閉・ミニマップ OFF の短いケースを同節または隣接節に足す
- `ROADMAP.md` にかんばん #91 の完了項目を追加し、現在地を更新

## 8. 知見（手順 4）

関係しそうな優先度 A / 近縁:

- **L-669**: 全項目書き直しで他キーを既定上書きしない（document マージ維持）
- **L-921**: uiPrefs は単一キーだが、メモリ1回読み＋全体書込。今回は同一キー内のフィールド追加に留め、別経路からの上書きは既存どおり
- **L-001**: Dock カスタマイズは既存どおり成否を見る。ミニマップ／感度は既存感度契約（失敗でも UI 反映）に揃えることを設計で明示
- **L-166**: 設定ダイアログの失敗 notice を通知パネル等と相互クリアしない（今回は専用 notice なし）
- **L-203**: §7 列挙どおり、設定入口・設定画面・ズーム感度の二入口・Dock 第二入口・ミニマップ既定 ON／マップ表示時のみ・AS-01／ROADMAP を仕様・設計・テストで同じ語に揃える

## 9. 実装順（概要）

1. domain: `showMinimap` 型・codec・既定・単体テスト  
2. `useUiPrefs.setShowMinimap` と document 組み立て  
3. `AppSettingsDialog` + ヘッダー入り口  
4. `MapEditor` で Minimap 条件付けと Dock 連携  
5. features.md / ROADMAP  
