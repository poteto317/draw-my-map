# カード #197 実装プラン: 取り込みメモ切り詰めのサロゲート保護と部品名入力欄の Enter 押し続け抑止

- 設計書: `docs/superpowers/specs/2026-12-25-note-truncate-and-parts-enter.md`
- 対象カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/197?project=5
- 実行方式: サブエージェント駆動（`AGENTS.md` 準拠。1 タスクずつ新しい実装サブエージェントを起動し、完了ごとに別のサブエージェントで仕様適合・コード品質の二段階レビューを行う）

## Global Constraints

- すべての返答・コメント・ドキュメント・テスト名は日本語で書く（識別子・コマンド・技術用語は英語可）。
- TDD: 各タスクで実装コードより先にテストを追加し、RED を確認してから最小限の実装で GREEN にする。
- コミットは行わない（後続の `commit-ja` で 2 つの不具合を別々の `fix` コミットに分けて行う）。
- 設計書の「範囲外」に含まれる変更は行わない（`aiBranchInput.ts`、`nodeForestInsertion.ts`、他ダイアログなど）。
- 既存コードの責務分割・命名・層の依存ルールに従う。
- 全タスク完了後、`client` ディレクトリで `npm run verify` を実行して成功を確認する。

## Interfaces

- `client/src/domain/nodes/nodeNote.ts`:
  - `export function stripTrailingHighSurrogate(value: string): string`
  - 既存の `normalizeNodeNote`, `NODE_NOTE_MAX_LENGTH`, `formatNodeNoteLength` のシグネチャは変更しない。
- `client/src/domain/exchange/exchangeNote.ts`:
  - `export const NOTE_TRUNCATE_WARNING: string`
  - `export type TruncatedExchangeNote = { note: string; truncated: boolean }`
  - `export function truncateExchangeNote(note: string): TruncatedExchangeNote`
- `client/src/components/layout/PartsLibraryDialog.tsx`:
  - 既存の Props・UI・IME 動作は変更せず、部品名 `<input>` の `onKeyDown` での `event.repeat` の扱いのみ修正する。

---

## Task 1: FreeMind・XMind のメモ切り詰めで絵文字の途中を切らないようにする

**対象ファイル**:
- 変更: `client/src/domain/nodes/nodeNote.ts`
- 新規: `client/src/domain/exchange/exchangeNote.ts`
- 変更: `client/src/domain/exchange/freemindCodec.ts`
- 変更: `client/src/domain/exchange/xmindCodec.ts`
- テスト変更: `client/src/domain/nodes/__tests__/nodeNote.test.ts`
- テスト変更: `client/src/domain/exchange/__tests__/freemindCodec.test.ts`
- テスト変更: `client/src/domain/exchange/__tests__/xmindCodec.test.ts`

**手順**:
1. **RED**: 先に以下 3 つのテストファイルへテストを追加し、`cd client && npx jest src/domain/nodes/__tests__/nodeNote.test.ts src/domain/exchange/__tests__/freemindCodec.test.ts src/domain/exchange/__tests__/xmindCodec.test.ts` で失敗を確認する。
   - `nodeNote.test.ts`: `stripTrailingHighSurrogate` のテスト（空文字・通常文字・末尾完全絵文字はそのまま、末尾の孤立上位サロゲート `\uD83D` は 1 単位削除）。
   - `freemindCodec.test.ts`:
     - 上限境界をまたぐ絵文字 `"あ".repeat(NODE_NOTE_MAX_LENGTH - 1) + "😀"` の切り詰め結果が `"あ".repeat(NODE_NOTE_MAX_LENGTH - 1)` となり、`normalizeNodeNote(result.items[0]!.note!)` と一致し、`warnings` が 1 件付くこと。
     - 上限内に絵文字がちょうど収まる `"あ".repeat(NODE_NOTE_MAX_LENGTH - 2) + "😀" + "x"` の切り詰め結果が `"あ".repeat(NODE_NOTE_MAX_LENGTH - 2) + "😀"` となり、絵文字が残り、`warnings` が 1 件付くこと。
   - `xmindCodec.test.ts`: `freemindCodec.test.ts` と同じ 2 ケースを追加する。
2. **GREEN**:
   - `nodeNote.ts`: 末尾の対になっていない上位サロゲートを削る処理を `export function stripTrailingHighSurrogate(value: string): string` に切り出し、`normalizeNodeNote` から呼ぶ。
   - `exchangeNote.ts`: `NOTE_TRUNCATE_WARNING` と `truncateExchangeNote(note)` を純粋関数として定義する（`note.length <= NODE_NOTE_MAX_LENGTH` は `{ note, truncated: false }` を返す。超過時は `{ note: stripTrailingHighSurrogate(note.slice(0, NODE_NOTE_MAX_LENGTH)), truncated: true }` を返し、フラグ更新は呼び出し側で行う）。
   - `freemindCodec.ts` / `xmindCodec.ts`: ローカルの `NOTE_TRUNCATE_WARNING` と `truncateNote` を削除し、`exchangeNote.ts` から import して使う。未使用 import（`NODE_NOTE_MAX_LENGTH`, `formatNodeNoteLength`）を消す。
3. **検証**: 対象 3 テストを実行し、すべて通ることを確認する。

---

## Task 2: 部品登録ダイアログの部品名入力欄で Enter 押し続けによる重複登録を防ぐ

**対象ファイル**:
- 変更: `client/src/components/layout/PartsLibraryDialog.tsx`
- テスト変更: `client/src/components/layout/__tests__/PartsLibraryDialog.test.tsx`

**手順**:
1. **RED**: `PartsLibraryDialog.test.tsx` に以下 2 つのテストを追加し、`cd client && npx jest src/components/layout/__tests__/PartsLibraryDialog.test.tsx` で失敗を確認する。
   - 部品名を入力し、通常の Enter を 1 回・続けて `repeat: true` の Enter を 2 回送ったとき、`repeat: true` の `fireEvent.keyDown` が `false`（`preventDefault` 済み）を返し、`onRegister` が 1 回だけ呼ばれること。
   - 部品名を入力し、初回から `repeat: true` の Enter を送ったとき、`fireEvent.keyDown` が `false`（`preventDefault` 済み）を返し、`onRegister` が呼ばれないこと。
2. **GREEN**: `PartsLibraryDialog.tsx` の部品名 `<input>` の `onKeyDown` を以下に修正する（IME 変換中の既存挙動は変えない）。
   ```tsx
   onKeyDown={(event) => {
     if (event.key !== "Enter" || isImeKeyEvent(event)) return;
     event.preventDefault();
     if (!event.repeat && canSubmitRegister) onRegister(name);
   }}
   ```
3. **検証**: `PartsLibraryDialog.test.tsx` を実行し、既存 IME テストを含めすべて通ることを確認する。

---

## Task 3: ROADMAP.md（現在地・最終更新）の更新

**対象ファイル**:
- 変更: `ROADMAP.md`
- 変更（必要に応じて）: `docs/roadmap-history.md`

**手順**:
1. `ROADMAP.md` の規約（`AGENTS.md`）に従い、「現在地」には直近の完了内容（#197）、進行中の Phase、次の未完了項目、`docs/roadmap-history.md` へのリンクだけを置く。
2. #196 の要約を `docs/roadmap-history.md` の先頭（または既存エントリの書式に合わせた位置）へ移すか確認し、重複を残さない。
3. 「最終更新」の日付は `2026-12-25`（既存どおり）を確認する。
4. 実装していないチェックボックスは完了にしない。
