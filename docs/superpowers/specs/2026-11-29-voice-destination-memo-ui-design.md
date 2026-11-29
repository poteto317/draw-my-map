# 音声の取り込み先: メモ追記・都度選択 UI — 設計

対象: [かんばん #61](https://scrum-board-ajs5phscdq-an.a.run.app/items/61?project=5)（Phase 36・候補090 代替 **3B・3C**・**実装済み**）  
親: Phase 36 音声入力（#41）。サーバー STT（#60）は既存の確定コールバック入口を共有する。

## 決めたこと

1. **スコープ**: **3B + 3C** を 1 PR で実装する（ユーザーが推奨を採用）。
2. **都度選択（3C）**: 音声コントロール近傍に取り込み先セレクトを置く。値は `node`（新しいノード） / `memo`（選択ノードの詳細メモ末尾追記）。
3. **メモ追記（3B）**: `memo` 選択時、確定テキストを主選択ちょうど 1 ノードの `note` 末尾へ追記する。区切りは既存 `NODE_NOTE_MERGE_JOINER`（`\n\n`）。空メモならテキストのみ（区切りなし）。
4. **既定**: メモリ状態の既定は **`node`**（永続化しない。リロードで戻る）。**`mapId` 変更時も `node` にリセット**する。MapDocument に新フィールドは足さない。
5. **ノード追加（`node`）**: Phase 36 どおり — 主選択 1 → 子、未選択／複数 → 新ルート。`insertForest` 1 Undo。
6. **メモ追記の前提**: 「主選択ちょうど 1」＝ **`selectedNodeIds.length === 1 && selectedNodeId !== null`**。未選択・複数・対象消失・関連線／グループ主選択は **追記しない**（履歴なし）。日本語 notice を出し、listening は維持する（L-001・L-166）。
7. **上限**: `NODE_NOTE_MAX_LENGTH`（10000）超過なら追記しない・notice。`client/src/domain/nodes/nodeNote.ts` に純関数 `planVoiceNoteAppend` を置き、AI Assist は import しない。
8. **API**: メモは既存 `previewNodeNote`（内部 `replaceNodeNote`）で **1 回の置換＝1 Undo**。音声専用の mutator は作らない。
9. **STT**: Web Speech・サーバー STT とも **同じ確定コールバック**（現行 `insertFromTranscript` を destination 分岐する。改名可）経由。経路で取り込み先を変えない。
10. **共同編集・開始ガード**: 開始可否（`mapVoiceGuards` / inventory）は変更しない。確定時の選択は確定時点の値を使う。
11. **メモ欄編集中**: 詳細メモ textarea の **フォーカス中**はメモ追記を **no-op + notice**。検知は共有の `beginMoveHistory` / `groupStart` ではなく、`NodeNoteEditor`（または `useNodeNoteEditing`）の focus/blur で立てる **`noteEditorFocused: boolean`** を `MapEditor` → `useMapEditorVoice` へ渡す（ノード移動のグループ中は音声メモ追記を止めない）。正本の note は常に `getCurrentState()` の保存済み値。
12. **文書**: `features.md` §38、Phase 36 inventory（下記 §9）、`ROADMAP.md`（#61 完了）、本設計・実装計画を更新する。実装計画は本設計のレビュー後に `docs/superpowers/plans/2026-11-29-voice-destination-memo-ui.md` を新規作成する。

## 1. 目的

話した内容を「新しいノード」だけでなく「いま選んでいるノードのメモ」へも載せられるようにし、都度切り替えできるようにする。

## 2. 非目標

- メモ全文置換モード（AI の replace 相当）の音声 UI
- 取り込み先の localStorage / ユーザー設定への永続化
- 複数選択への一括メモ追記
- 関連線・グループ主選択中の開始許可拡大（現状どおり開始拒否）
- 音声中のメモ編集パネル自動オープン／フォーカス移動
- サーバー API・永続スキーマの変更
- コマンドパレットへの取り込み先切替コマンド

## 3. UI

### 3.1 配置

- `VoiceInputControl` に取り込み先セレクト（`<select>` または同等の native 制御）を追加する。
- ラベル例: 「取り込み先」。選択肢: 「新しいノード」「選択ノードのメモ」。
- 聞き取り中も変更可（次の確定から効く）。disabled はトグルと同じく開始不可時（listening 中は変更可＝現行 `disabled && !voiceListening` と同型）。
- 狭幅レイアウトでも折りたたまず、トグル横または直下に置く（既存 `data-testid="voice-input-control-host"` 配下）。

### 3.2 状態

- `voiceDestination: "node" | "memo"` の正本は **`useMapEditorVoice`**。`UseMapEditorVoiceReturn` に `voiceDestination` / `setVoiceDestination` を載せる。
- `mapId` 変更時（既存どおり listening 停止に加え）`voiceDestination` を **`node` へリセット**する。
- コマンドパレットに取り込み先切替は追加しない。

## 4. 確定時の振る舞い

正本は次表。空・空白のみの final は従来どおりスキップ（履歴・notice なし）。

脚注: 「主選択 1」＝ `selectedNodeIds.length === 1 && selectedNodeId !== null`。

| `voiceDestination` | 選択状態 | 動作 | Undo | 成功後 |
|--------------------|----------|------|------|--------|
| `node` | 主選択 1 | `insertForest` child | 1 | 新ノードを選択（現行） |
| `node` | 未選択 / 複数 | `insertForest` root | 1 | 新ノードを選択 |
| `memo` | 主選択 1・`noteEditorFocused === false` | `previewNodeNote` で末尾追記 | 1 | 選択は維持 |
| `memo` | 未選択 / 複数 / 対象なし / `noteEditorFocused` | no-op + notice | 0 | listening 維持 |
| `memo` | 追記後が上限超過 / unchanged | no-op + notice（unchanged は notice なし可） | 0 | listening 維持 |

**`suppressedAfterFailure`**: **node 経路の `insertForest` 失敗時のみ**現行どおり立てる。memo 経路の選択不正・上限・`noteEditorFocused`・`previewNodeNote` 失敗では **立てない**（listening と自動再 start を維持）。

### 4.1 メモ追記の計算

- **transcript 正規化（メモ用）**: 制御文字除去＋ trim。**80 文字ラベル上限（`normalizeVoiceTranscript`）は掛けない**。空ならスキップ。実装名例: `normalizeVoiceMemoTranscript`（`domain/voice`）。
- **ノード用**: 従来どおり `normalizeVoiceTranscript`（ラベル上限あり）。
- **正本の note**: `getCurrentState()` 上の対象ノードの保存済み `note`（UI 下書きは見ない）。
- **組み立て**: `planVoiceNoteAppend(current, transcript)` を `nodeNote.ts` に置き、`{ ok: true, note }` / `{ ok: false, reason: "note-too-long" | "unchanged" }`。結合は `current === undefined ? transcript : current + NODE_NOTE_MERGE_JOINER + transcript` のあと `normalizeNodeNote` と上限。
- `previewNodeNote(id, nextNote)` の成否を見て notice（L-001）。

### 4.2 コールバック契約

- `useVoiceInput` は destination を受け取り、確定時:
  - `node`: 現行どおり `insertForest`（`suppressedAfterFailure` 含む）
  - `memo`: **正規化済みメモ transcript** を `onAppendMemoTranscript(text: string): void`（または同等）へ渡すだけ。選択判定・`getCurrentState`・`planVoiceNoteAppend`・`previewNodeNote`・notice は **`useMapEditorVoice`**
- 戻り値で success を偽るな（L-001）。memo 側の成否は MapEditor 層の notice のみ。

### 4.3 notice 文言（案・実装で定数化）

- メモ追記不可（選択不正）: 「メモに追記するにはノードを 1 つ選んでください」
- メモ欄フォーカス中: 「メモ編集中は音声からの追記ができません」
- 上限超過: 「メモが長すぎるため追記できませんでした」
- その他失敗: 既存の音声失敗系に寄せる（汎用「追加できませんでした」可）

## 5. 層分割と配線

| 層 | 責務 |
|----|------|
| `domain/voice` | `normalizeVoiceMemoTranscript` |
| `domain/nodes/nodeNote.ts` | `planVoiceNoteAppend`（AI Assist 非依存） |
| `useVoiceInput` | `voiceDestination` を受け destination 分岐・node 挿入・memo 時は `onAppendMemoTranscript` |
| `useMapEditorVoice` | destination 状態、mapId リセット、`onAppendMemoTranscript` 実装（下記依存）、notice |
| `VoiceInputControl` | セレクト UI |
| `MapEditor` / `NodeNoteEditor` | `noteEditorFocused` の focus/blur、`previewNodeNote` / `getCurrentState` / 選択を `useMapEditorVoice` へ渡す |

`useMapEditorVoice` が memo 追記で必要な依存（既存 props 拡張）:

- `previewNodeNote(id, note): boolean`
- `getCurrentState(): { nodes: readonly Node[] }`（または同等の nodes 取得）
- `selectedNodeId` / `selectedNodeIds`（確定時点）
- `noteEditorFocused: boolean`
- 既存の `publishNotice` / `insertForest` / `selectNode`

## 6. テスト方針（TDD）

1. `planVoiceNoteAppend` / `normalizeVoiceMemoTranscript`: 空メモ・既存・上限・区切り・80 文字超えてもメモは切らない。
2. `useVoiceInput`: `node` 時 child/root、`memo` 時に `onAppendMemoTranscript` のみ・insertForest 非呼出。memo 失敗で `suppressedAfterFailure` が立たないこと。
3. `useMapEditorVoice`: 選択不正・`noteEditorFocused`・上限の notice、Undo 1 回、mapId で destination リセット。
4. `VoiceInputControl`: セレクト表示・変更・disabled。
5. 回帰: STT フォールバックも同じ確定コールバックを通る。

## 7. 知見（手順 4）

- **L-001**: 追記・挿入の成否を見てから成功扱い／選択変更。
- **L-048**: メモ追記は AI の append（`NODE_NOTE_MERGE_JOINER` / `previewNodeNote`）に揃える。
- **L-061**: 開始ガードは現状維持。確定時の選択不正は no-op。
- **L-166**: live notice は確定の成功／拒否／上限に限る。
- **L-1467**: 失敗 notice はメモ経路の条件に合わせる。
- **L-1468**: パレット start の同期ガードは維持。

## 8. ROADMAP

- Phase 36 見送りだった #61（3B・3C）を完了チェックする。
- 「現在地」に #61 完了と次の未完了見送り（例: #62）を反映する。

## 9. Inventory 差分（Phase 36 inventory への追記）

| ID | 入口 / 事象 | 変更 |
|----|-------------|------|
| V4 | 確定 final | destination=`node` のとき現行 `insertForest`。`memo` のとき `previewNodeNote` 追記（上表） |
| V5（新） | 取り込み先セレクト変更 | メモリ `voiceDestination` のみ。文書変更なし |
| V6（新） | `memo` + 選択不正 / フォーカス中 / 上限 | no-op + notice。listening 維持。`suppressedAfterFailure` なし |

listening 中の mutator 方針: 構造編集の `useNodes` mutator は呼ばない（現行）。**例外として memo 確定時のみ `previewNodeNote`（非構造）を許可**する。ノード移動の `beginMoveHistory` グループ中でも memo 追記は許可（`noteEditorFocused` のみ拒否）。
