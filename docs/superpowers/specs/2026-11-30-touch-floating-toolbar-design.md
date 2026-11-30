# タッチ向けフローティング簡易ツールバー — 設計

対象: [かんばん #62](https://scrum-board-ajs5phscdq-an.a.run.app/items/62?project=5)（Phase 36 見送り / 候補091 代替 **4B**）  
親: Phase 36 タブレット操作（#41）。ヒット拡大・長押しコンテキスト・誤タップ抑止は既存のまま。

## 決めたこと

1. **スコープ**: ユーザー推奨どおり **フローティング簡易ツールバー**のみ。専用「タッチ編集モード」切替・デスクトップ UI の全面差し替えはしない。
2. **表示条件**（`shouldShowTouchFloatingToolbar` — すべて true）:
   - `viewMode === "map"`
   - ノード主選択ちょうど 1: `selectedNodeIds.length === 1 && selectedNodeId !== null` かつ **`canvasSelection.type === "nodes"`**（関連線／グループ主選択では出さない。正本は `MapCanvasSelection.type`）
   - `pointerCoarse === true`（`matchMedia("(pointer: coarse)")`。Phase 36 T1 の `pointerType==="touch"` ヒット拡大とは別軸）
   - **表示ブロッカーなし**（下記 §3）。表示の隠す／出すと、ボタン disabled は分離する（L-061）
3. **表示ブロッカー**（どれか true ならバー全体をマウントしない）:
   - `editorModalsBlockEditing`（既存 `mapEditorModalBlocking`）
   - `learningActive` / `playingPresentation`（`playingPresentation` を再生中の正本とする。modal 束の `presentationPlaybackOpen` と二重にしない）
   - `storageBlocked`: MapEditor 既存の `storageMode === "protected"` / `persistence.conflictState === "conflict"` / `persistence.conflictState === "externallyDeleted"` を OR して渡す
   - **ノードコンテキストメニュー開中**（`contextMenuOpen`。MapStage から lift）
   - **含まない**: `listening`（音声中もバーは出し、構造ボタンは disabled・音声は停止可）
   - **含まない**: `collabVoiceBlocked` 単独（共同編集中は構造を `editorShortcutsEnabled` で disabled。バー自体は出す）
4. **配置**: listening 用 `inert` ラッパーを閉じた**直後**、`EditorDock` の直前（EditorDock と同じ兄弟）。listening 中も音声停止が inert にならない。キャンバス内 absolute 追従はしない。高さ約 56px のオーバーレイ帯。外側の `inert={!editorShortcutsEnabled && ... && !listening}` 配下に置く（Dock と同条件。shortcuts 無効かつ非 listening 時はバー全体も inert になり得るが、listening 中は外側 inert が外れ音声操作可）。
5. **操作**（新規 mutator 禁止。既存経路のみ）:

| ボタン | 正本 API | enabled 条件 | 備考 |
|--------|----------|--------------|------|
| 子を追加 | `addChildNodeExpanding(selectedNodeId)`（MapStage `onAddChildNode` と同経路） | `editorShortcutsEnabled` | `createdId === null` は静默（新 notice なし。L-001） |
| 削除 | `useNodeOnlyDeletionAction` の `deleteSelected` | `editorShortcutsEnabled && canDelete` | |
| 詳細 | `requestNoteEditorFocus`（§4） | 常に enabled（選択 1 前提） | listening 中もタップ可。メモ textarea は listening inert 配下のため focus は best-effort（失敗し得る。タブは edit へ切替） |
| 音声 | `handleVoiceToggle` のみ（L-1468） | Header 正本と同型: `(voiceStartDisabledReason !== null \|\| collabVoiceBlocked !== null) && !listening` なら disabled | |
| その他 | `openCommandPalette`（`openPalette` 直叩き禁止） | `editorShortcutsEnabled` | 新 notice なし |

6. **見た目**: 最小タップ約 44×44 CSS px。日本語短ラベル。既存 zinc 系。多重シャドウ・丸 pill 過剰装飾は避ける。
7. **長押しコンテキスト**: 変更しない。
8. **狭幅**: 表示判定に `NARROW_VIEWPORT` を使わない。`viewMode==="outline"` なら出ない。狭幅＋マップ＋粗ポインタなら **出る**。
9. **永続化**: なし。MapDocument 変更なし。
10. **粗ポインタの購読**: `usePointerCoarse` が `matchMedia("(pointer: coarse)")` を subscribe。テストは matchMedia mock（`mockNarrowViewportMatchMedia` と同型の coarse 用を追加可）。
11. **文書**: `docs/specifications/features.md` の Phase 36 `### 38.2 タブレット向け操作` のみ。Phase 33 の「### 38.2 入口」は触らない。`docs/superpowers/specs/2026-11-26-phase36-voice-tablet-mobile-inventory.md` に **T3** 表を追加。`docs/testing/browser-test-cases.md` の AO に追記。`ROADMAP.md` で #62 完了。

## 1. 目的

タッチ第一端末で、選択中ノードへの頻出編集へ Dock／パレットなしで到達する。

## 2. 非目標

- タッチ編集モード切替・ショートカット体系の差し替え
- ノード座標追従アンカー
- Dock 全スロット複製・アウトライン専用バー
- PWA／`(pointer: coarse)` 手動切替 UI
- `pointerType==="touch"` への表示条件一本化
- listening 中に NodeDetailPanel を inert 外へ移すこと（スコープ外。詳細 focus は best-effort）

## 3. 表示と disabled の分離

| 関心事 | 正本 |
|--------|------|
| バーを出すか | `shouldShowTouchFloatingToolbar`（domain 純関数） |
| 構造ボタン | `editorShortcutsEnabled` 等（決めたこと 5） |
| 音声ボタン | Header `VoiceInputControl` と同合成 |

`domain/map/touchFloatingToolbarVisibility.ts` に純関数。`matchMedia` は呼ばない。

## 4. 「詳細」ボタン

- マップ表示では `NodeDetailPanel` は常時存在。
- `MapEditor` が `noteFocusRequestToken`（number）を保持し、詳細タップでインクリメント。
- 伝播: `MapEditor → NodeDetailPanel → NodeNoteEditor → NodeNoteSection`。Section が token 変化で edit タブへ切替＋ `textarea.focus()`。
- 保護モードで読み取り専用でも focus は試みる。

## 5. コンテキストメニュー open の lift

- `MapStage` → `onContextMenuOpenChange?: (open: boolean) => void`。
- `contextMenu.menu !== null` の変化を effect で通知。アンマウント／close で false。

## 6. 層分割

| 層 | 責務 |
|----|------|
| `touchFloatingToolbarVisibility.ts` | 表示純関数 |
| `usePointerCoarse.ts` | matchMedia 購読 |
| `TouchFloatingToolbar.tsx` | UI |
| `MapEditor` | 配線・lift・アクション・token |
| `MapStage` | contextMenu open 通知 |
| `NodeNoteSection` 系 | focusRequest 消費 |

## 7. テスト方針

1. 純関数: 真偽表（`type==="nodes"`・選択1・coarse・各ブロッカー・playingPresentation・learningActive）。
2. `usePointerCoarse`: matchMedia mock。
3. コンポーネント: click → handler、disabled（詳細常時 / 構造 / voice / その他）。
4. MapEditor 結合（`MapEditorVoice.test.tsx` の `renderEditor` 踏襲）: coarse+選択1+map 出現、fine 非出現、メニュー open 非出現、listening 出現＋構造 disabled。relationPartner 中はバー表示＋構造 disabled（Task 4 か結合のどちらか）。
5. 回帰: 長押しメニュー・Dock・音声。

## 8. Inventory 差分（T3）

| ID | 入口 | map+coarse+選択1 | listening | モーダル/パレット | contextMenu | outline | fine pointer |
|----|------|------------------|-----------|-------------------|-------------|---------|--------------|
| T3-show | バー表示 | 表示 | 表示 | 非表示 | 非表示 | 非表示 | 非表示 |
| T3-add | 子を追加 | `editorShortcutsEnabled` | disabled | — | — | — | — |
| T3-del | 削除 | 同上+canDelete | disabled | — | — | — | — |
| T3-detail | 詳細 | enabled | enabled（focus best-effort） | — | — | — | — |
| T3-voice | 音声 | Voice 同型 | 停止可 | — | — | — | — |
| T3-more | その他 | `editorShortcutsEnabled` | disabled | — | — | — | — |

## 9. 知見

- **L-061**: 表示ブロッカーとボタンガードを既存述語に揃える。
- **L-001**: 既存 API の成否／notice をそのまま。
- **L-048**: 子追加・削除は Dock と同関数。
- **L-1468**: 「その他」は `openCommandPalette` のみ。

## 10. ROADMAP

- #62 完了。現在地の次見送りを #63 へ。
