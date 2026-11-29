# 音声取り込み先（メモ追記・都度選択）実装計画

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (this repo: Task ごとにサブエージェント。インライン実行禁止). STEPS MUST BE tiny. TDD: テスト先行→RED→実装→GREEN.

**Goal:** かんばん #61 — 音声確定を「新しいノード」または「選択ノードのメモ末尾追記」へ都度選べるようにする（3B+3C）。

**Architecture:** `voiceDestination` は `useMapEditorVoice` が保持。`useVoiceInput` は destination で `insertForest` と `onAppendMemoTranscript` を分岐。メモ組み立ては `planVoiceNoteAppend`（`nodeNote.ts`）。メモ欄フォーカスは `noteEditorFocused`。

**Tech Stack:** React / TypeScript / Jest（jsdom）/ 既存 `previewNodeNote`・`NODE_NOTE_MERGE_JOINER`

**設計書:** `docs/superpowers/specs/2026-11-29-voice-destination-memo-ui-design.md`

**知見:** L-001, L-048, L-061, L-166, L-1467, L-1468

## Global Constraints

- コミットはメインフローの `/commit-ja` までしない。
- AI Assist（`aiProposal.ts`）を voice から import しない。
- 開始ガード・共同編集拒否は変更しない。
- `suppressedAfterFailure` は node の `insertForest` 失敗時のみ。
- メモ transcript にラベル 80 文字切り詰めを掛けない。
- **メモ追記拒否は `noteEditorFocused` のみ**（ノード移動の `beginMoveHistory` / `groupStart` では止めない）。設計表の「lease」表記は使わず、本プランと設計 §11 に従う。
- **L-1467**: `startWithGuard` の unsupported は refresh 後の合成 `available` 基準のまま変更しない（本機能で触らない）。

## File map

| ファイル | 役割 |
|----------|------|
| `client/src/domain/nodes/nodeNote.ts` (+ test) | `planVoiceNoteAppend` |
| `client/src/domain/voice/normalizeVoiceMemoTranscript.ts` (+ test) | メモ用正規化 |
| `client/src/domain/map/mapVoiceGuards.ts` (+ messages) | memo notice 文言 |
| `client/src/hooks/useVoiceInput.ts` (+ tests) | destination 分岐 |
| `client/src/hooks/useMapEditorVoice.ts` (+ tests) | destination 状態・追記・notice |
| `client/src/components/layout/VoiceInputControl.tsx` (+ tests if any) | セレクト |
| `client/src/components/layout/NodeNoteEditor.tsx` 等 | `noteEditorFocused` 通知 |
| `client/src/components/map/MapEditor.tsx` | 配線 |
| `docs/specifications/features.md` | §38 |
| `docs/superpowers/specs/2026-11-26-phase36-voice-tablet-mobile-inventory.md` | V4–V6 |
| `ROADMAP.md` | #61 完了 |

---

### Task 1: domain — メモ追記計画と正規化

**Files:**
- Modify: `client/src/domain/nodes/nodeNote.ts`
- Create: `client/src/domain/nodes/__tests__/planVoiceNoteAppend.test.ts`（既存 note テスト配置に合わせる）
- Create: `client/src/domain/voice/normalizeVoiceMemoTranscript.ts`
- Create: `client/src/domain/voice/__tests__/normalizeVoiceMemoTranscript.test.ts`

**Interfaces:**
```ts
export type PlanVoiceNoteAppendResult =
  | { ok: true; note: string }
  | { ok: false; reason: "note-too-long" | "unchanged" };

export function planVoiceNoteAppend(
  current: string | undefined,
  transcript: string,
): PlanVoiceNoteAppendResult;

export function normalizeVoiceMemoTranscript(raw: string): string | null;
```

**Steps:**
1. RED: 空メモ・既存+区切り（`NODE_NOTE_MERGE_JOINER`）・上限超過・`unchanged`（同一 note）・80 文字超 transcript がメモでは切れない。結合規則は `planNoteFromSummary` append と同型（`normalizeNodeNote` + `NODE_NOTE_MAX_LENGTH`。L-048）。`aiProposal` は import しない。
2. GREEN: 実装。
3. `npx jest` 当該テスト。

---

### Task 2: useVoiceInput — destination 分岐

**Files:**
- Modify: `client/src/hooks/useVoiceInput.ts`
- Modify: `client/src/hooks/__tests__/useVoiceInput.test.tsx`

**Interfaces:**
```ts
voiceDestination: "node" | "memo"; // 確定時点の最新値を ref 経由で読む
onAppendMemoTranscript?: (text: string) => void; // normalizeVoiceMemoTranscript 後の非空文字列のみ
```

**Steps:**
1. RED: `memo` 時 `onAppendMemoTranscript` のみ・insertForest 非呼出。正規化は memo 用。hook は常にコールバックを呼ぶだけ（`suppressedAfterFailure` を memo で立てない）。
2. RED: `memo` で空白のみ → コールバック非呼出・notice なし。
3. RED: listening 中に `voiceDestination` を切り替えた次の確定が新 destination を使う（stale closure 防止）。
4. RED: `node` 時は現行 child/root 維持。
5. GREEN。
6. RED/GREEN: サーバー STT 確定で `voiceDestination=memo` のとき `onAppendMemoTranscript` のみ（既存 STT テストにケース追加）。

---

### Task 3: useMapEditorVoice — 状態・追記・notice

**Files:**
- Modify: `client/src/hooks/useMapEditorVoice.ts`
- Modify: `client/src/hooks/__tests__/useMapEditorVoice.test.ts`
- Modify: `client/src/domain/map/mapVoiceGuards.ts`（文言定数）

**Interfaces（Return 拡張）:**
```ts
voiceDestination: "node" | "memo";
setVoiceDestination: (d: "node" | "memo") => void;
```

**Options 拡張（設計 §5 と同型）:**
```ts
previewNodeNote: (id: number, note: string) => boolean;
getCurrentState: () => { nodes: readonly Node[] }; // useNodes 既存を MapEditor から渡す
noteEditorFocused: boolean;
// selectedNodeId / selectedNodeIds は既存 Options のまま
```

**memo notice（`insertWithNotice` と並記）:** 成功 → `clearNotice`。拒否・上限・preview 失敗 → `publishNotice`（L-001・L-166）。`selectNode` は node 経路の成功時のみ。文言キー例: `memoNeedsSingleSelection` / `memoEditorFocused` / `memoTooLong` / `memoAppendFailed`。

**Steps:**
1. RED: mapId 変更で destination=`node`。
2. RED: 選択不正 / 対象消失 / `noteEditorFocused` / note-too-long / `previewNodeNote === false` → 各 notice・listening 維持・`selectNode` 非呼出。正本 note は `getCurrentState().nodes`（下書き無視）。
3. RED: `unchanged` → notice なし・preview 非呼出。
4. RED: 成功追記（preview 1 回）・選択維持・listening 維持・`clearNotice`。
5. RED: 新文言キー単体（`mapVoiceGuards` / messages）。
6. GREEN。
7. destination / `onAppendMemoTranscript` を `useVoiceInput` へ渡す。

---

### Task 4: UI — VoiceInputControl + noteEditorFocused + MapEditor

**Files:**
- Modify: `client/src/components/layout/VoiceInputControl.tsx` (+ 既存テストがあれば)
- Modify: `client/src/components/layout/NodeNoteEditor.tsx` / `useNodeNoteEditing` または親で focus 通知
- Modify: `client/src/components/map/MapEditor.tsx`
- 必要なら MapEditor / Voice 結合テスト

**Interfaces（VoiceInputControlProps 拡張）:**
```ts
voiceDestination: "node" | "memo";
onVoiceDestinationChange: (d: "node" | "memo") => void;
```

**Steps:**
1. **必須** Create: `client/src/components/layout/__tests__/VoiceInputControl.test.tsx` — セレクト表示・変更・`disabled && !voiceListening`・host testid 配下。
2. GREEN: UI。
3. MapEditor / NodeNoteEditor: `noteEditorFocused`（focus/blur）と props 配線。
4. **L-1468**: `canVoiceInputStart === false` のときパレット `startVoiceInput` / `startVoiceFromPalette` が false のまま（既存 MapEditor / voice テストで回帰確認）。

---

### Task 5: docs + verify

**Files:**
- Modify: `docs/specifications/features.md`（§38 取り込み先）
- Modify: `docs/superpowers/specs/2026-11-26-phase36-voice-tablet-mobile-inventory.md`（V4–V6）
- Modify: `ROADMAP.md`（#61）
- 設計書の「見送り」表記があれば完了側へ

**Steps:**
1. `features.md` の **Phase 36 側**（後半の「## 38」音声入力 / `### 38.1`）の取込行を更新。Phase 33 の「## 38」は触らない。
2. inventory: V4 を destination 分岐に差し替え、V5/V6 を設計 §9 どおり追加。横断列と整合確認。
3. `ROADMAP.md` に #61 完了・現在地更新。
4. `cd client && npm run verify`（exit 0）。

## 完了条件

- 設計の表どおり node/memo が動く。
- verify 成功。
- ROADMAP #61 完了。
