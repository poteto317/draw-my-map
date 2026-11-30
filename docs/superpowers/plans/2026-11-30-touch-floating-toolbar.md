# タッチ向けフローティング簡易ツールバー — 実装計画

> **For agentic workers:** REQUIRED: subagent-driven-development（Task ごと）。TDD。コミットは `/commit-ja` まで禁止。

**Goal:** #62 — 粗ポインタ＋マップ＋ノード主選択1のとき、既存 API への簡易フローティングバーを出す。

**設計:** `docs/superpowers/specs/2026-11-30-touch-floating-toolbar-design.md`

**知見:** L-001, L-048, L-061, L-1468

## Global Constraints

- 新規 mutator 禁止。`addChildNodeExpanding` / `deleteSelected`（`nodeOnlyDeletion`）/ `handleVoiceToggle` / `openCommandPalette` のみ。
- バーは listening `inert` ラッパーの外・`EditorDock` 直前。
- `aiAssist` 非依存。コミット禁止（本タスク群）。
- テストは `__tests__/` 配下（domain / hooks / layout / map）。

## File map

| ファイル | 役割 |
|----------|------|
| `client/src/domain/map/touchFloatingToolbarVisibility.ts` | 表示純関数 |
| `client/src/domain/map/__tests__/touchFloatingToolbarVisibility.test.ts` | 真偽表 |
| `client/src/hooks/usePointerCoarse.ts` | matchMedia |
| `client/src/hooks/__tests__/usePointerCoarse.test.ts` | mock |
| `client/src/testing/mockPointerCoarseMatchMedia.ts` | coarse matchMedia mock（narrow と同型） |
| `client/src/components/layout/TouchFloatingToolbar.tsx` | UI |
| `client/src/components/layout/__tests__/TouchFloatingToolbar.test.tsx` | UI |
| `client/src/components/map/MapStage.tsx` | `onContextMenuOpenChange` |
| `client/src/components/layout/NodeNoteSection.tsx` ほか | `noteFocusRequestToken` |
| `client/src/components/map/MapEditor.tsx` | 配線 |
| `docs/specifications/features.md` | Phase36 §38.2 |
| `docs/superpowers/specs/2026-11-26-phase36-voice-tablet-mobile-inventory.md` | T3 |
| `docs/testing/browser-test-cases.md` | AO |
| `ROADMAP.md` | #62 |

---

### Task 1: 表示純関数 + usePointerCoarse

**Interfaces:**
```ts
export type TouchFloatingToolbarVisibilityInput = {
  viewMode: "map" | "outline";
  selectedNodeId: number | null;
  selectedNodeIdsLength: number;
  canvasSelectionIsNodes: boolean; // 呼び出し側が canvasSelection.type === "nodes"
  pointerCoarse: boolean;
  editorModalsBlockEditing: boolean;
  learningActive: boolean;
  playingPresentation: boolean;
  storageBlocked: boolean;
  contextMenuOpen: boolean;
};
export function shouldShowTouchFloatingToolbar(input: TouchFloatingToolbarVisibilityInput): boolean;
```

**Steps:**
1. RED: 真偽表（map/outline、選択0/1/2、`canvasSelectionIsNodes` false、coarse/fine、各ブロッカー、listening は入力に含めない）。
2. GREEN: 純関数。
3. RED/GREEN: `usePointerCoarse` + `mockPointerCoarseMatchMedia`（クエリ `(pointer: coarse)`）。

---

### Task 2: TouchFloatingToolbar UI

**Props:**
```ts
{
  onAddChild: () => void;
  onDelete: () => void;
  onDetail: () => void;
  onVoice: () => void;
  onMore: () => void;
  structureDisabled: boolean; // !editorShortcutsEnabled
  deleteDisabled: boolean;    // structureDisabled || !canDelete
  voiceDisabled: boolean;     // 親が Voice 同型で合成済み
  listening: boolean;         // 音声ラベル切替用（任意）
}
```
詳細は常時 enabled。その他は `structureDisabled` で disabled（click 時も no-op 可）。

**Steps:** RED click/disabled → GREEN。タップ 44×44 クラス。`data-testid="touch-floating-toolbar"`。

---

### Task 3: MapStage contextMenuOpen lift + メモ focusRequest

**Steps:**
1. MapStage: `onContextMenuOpenChange?: (open: boolean) => void`。`menu !== null` を effect で通知。close／unmount で false。RED: 既存 MapStage コンテキスト系テストを拡張。
2. `noteFocusRequestToken?: number` を NodeDetailPanel → NodeNoteEditor → NodeNoteSection へ。Section で token 変化時に edit モード＋ `textarea.focus()`。RED/GREEN。

---

### Task 4: MapEditor 配線

**Steps:**
1. `usePointerCoarse`、`contextMenuOpen` state、`noteFocusRequestToken` state。
2. `storageBlocked = isProtectedMode || hasMapConflict || isExternallyDeleted`（既存フラグ）。
3. `canvasSelectionIsNodes = canvasSelection.type === "nodes"`（`useNodes` の `canvasSelection`）。
4. `shouldShowTouchFloatingToolbar(...)`。`playingPresentation` を再生ブロッカーに使う（modal 束と二重にしない）。
5. listening `inert` を閉じた直後・`EditorDock` 直前にバーを配置。
6. 接続:
   - 子: `addChildNodeExpanding(selectedNodeId!)`（新 notice 禁止）
   - 削除: `nodeOnlyDeletion.deleteSelected`
   - 詳細: token++
   - 音声: `handleVoiceToggle`。`voiceDisabled = (voiceStartDisabledReason !== null || collabVoiceBlocked !== null) && !listening`
   - その他: `openCommandPalette` のみ
7. `structureDisabled = !editorShortcutsEnabled`（listening 中も shortcuts が false なら disabled）。
8. 結合テスト最小（coarse mock + 選択1）: 出現／fine 非出現／listening+構造 disabled。可能なら menu open 非出現。

---

### Task 5: docs + verify

1. `docs/specifications/features.md` Phase36 `### 38.2` のみ。
2. inventory T3 表。
3. `browser-test-cases.md` AO。
4. ROADMAP #62。
5. `cd client && npm run verify` exit 0。

## 完了条件

設計の表示表どおり。verify 成功。ROADMAP #62 完了。
