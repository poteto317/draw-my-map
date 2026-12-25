# カード #197 設計書: 取り込みメモ切り詰めのサロゲート保護と部品名入力欄の Enter 押し続け抑止

- 対象カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/197?project=5
- タイトル: 不具合[低] 取り込んだメモの切り詰めが絵文字の途中で切れるのと、部品名の Enter の押し続けを直す
- 参照知見: `L-636`, `L-408`, `L-474`, `L-135`, `L-168`
- 作成日: 2026-12-25

## 1. 背景と問題

### 問題 1: FreeMind・XMind 取り込み時のメモ切り詰めが絵文字の途中で切れる

- `client/src/domain/exchange/freemindCodec.ts` と `client/src/domain/exchange/xmindCodec.ts` に同一の `NOTE_TRUNCATE_WARNING` と `truncateNote` が重複している。
- どちらも `note.slice(0, NODE_NOTE_MAX_LENGTH)` で UTF-16 コード単位のまま切り詰めている。
- 上限（`NODE_NOTE_MAX_LENGTH = 10000`）の位置がサロゲートペア（例: 絵文字 `😀`）の途中にあたると、末尾に対になっていない上位サロゲート（`\uD83D` など）が残る。
- `client/src/domain/nodes/nodeForestInsertion.ts` は `normalizeNodeNote` を通さずにメモをノードへ付けるため、取り込み直後は壊れた文字（孤立サロゲート）が残る。
- 一方、保存・読み込み経路の `client/src/domain/persistence/mapDocumentNodeNote.ts` は `normalizeNodeNote` を通して末尾の上位サロゲートを削るため、取り込み直後と保存→再読込後で内容が食い違う（`L-636`）。

### 問題 2: 部品ライブラリ「登録」ダイアログの部品名欄で Enter を押し続けると繰り返し登録される

- `client/src/components/layout/PartsLibraryDialog.tsx` の登録モードの部品名 `<input>` の `onKeyDown` が `event.repeat` を見ていない。
- 登録に成功すればダイアログが閉じるが、登録に失敗してダイアログが残る場合、Enter を押し続けるとリピートのたびに `onRegister` が繰り返し呼ばれる（`L-408`）。
- 同じ形の他の入力欄（`LabelReplaceDialog.tsx` など）は `event.repeat` を確認して押し続け時の再実行を抑止している。

## 2. 決めたこと（設計方針）

1. **末尾上位サロゲートの除去を `nodeNote.ts` で共有する**
   - `client/src/domain/nodes/nodeNote.ts` の `normalizeNodeNote` にある末尾の対になっていない上位サロゲートを 1 単位削る処理を `export function stripTrailingHighSurrogate(value: string): string` として切り出す。
   - `normalizeNodeNote` は `stripTrailingHighSurrogate(value)` を呼び出し、既存の振る舞い（削った後が空白だけなら `undefined`、前後の空白・改行は削らない、上限を超える値も切り詰めない）をそのまま保つ。

2. **取り込み用メモの切り詰めを 1 か所にまとめる**
   - 新規ファイル `client/src/domain/exchange/exchangeNote.ts` を追加し、以下を export する。
     - `NOTE_TRUNCATE_WARNING = \`ノートを ${formatNodeNoteLength(NODE_NOTE_MAX_LENGTH)} 文字に切り詰めました\``
     - `truncateExchangeNote(note: string): TruncatedExchangeNote`（`{ note: string; truncated: boolean }` を返す純粋関数）
       - `note.length <= NODE_NOTE_MAX_LENGTH` の場合は `{ note, truncated: false }` を返す（既存の動作と一致させ、上限以内の値は変更しない）。
       - 超える場合は `{ note: stripTrailingHighSurrogate(note.slice(0, NODE_NOTE_MAX_LENGTH)), truncated: true }` を返す。警告フラグの更新は呼び出し側で行う。
   - `freemindCodec.ts` と `xmindCodec.ts` から重複している `NOTE_TRUNCATE_WARNING` と `truncateNote` を削除し、`exchangeNote.ts` から import して使う。
   - `nodeForestInsertion.ts` は変更しない（取り込み側の `truncateExchangeNote` で上限とサロゲートペアの整合を保証するため、また `nodeForestInsertion.ts` の既存の責務を広げないため）。

3. **部品名入力欄の Enter 押し続けを抑止する**
   - `client/src/components/layout/PartsLibraryDialog.tsx` の部品名 `<input>` の `onKeyDown` を `LabelReplaceDialog.tsx` と同じ形にする。
     ```tsx
     onKeyDown={(event) => {
       if (event.key !== "Enter" || isImeKeyEvent(event)) return;
       event.preventDefault();
       if (!event.repeat && canSubmitRegister) onRegister(name);
     }}
     ```
   - `suppressFormInputEnterKey` は IME 変換中も `preventDefault()` してしまうため使わない。既存の IME テスト（`L-474`）およびフォーム送信の抑止を両立させる。
   - `repeat: true` の Enter では `event.preventDefault()` を呼ぶことで、`<form onSubmit>` 経由での送信も起こらないようにする。

4. **コミット分割**
   - カード #197 の指示どおり、2 つの不具合はコミットを分ける（どちらも `fix`）。

## 3. 範囲外

- `client/src/domain/aiAssist/aiBranchInput.ts` の `excerptText` など、今回のカードに関係しないサロゲート処理の共通化は行わない。
- `nodeForestInsertion.ts` への `normalizeNodeNote` の組み込みは行わない（上記 2.2 の理由による）。
- 他のダイアログの `onKeyDown` 変更は行わない。

## 4. テスト方針（TDD）

### 問題 1
- `client/src/domain/nodes/__tests__/nodeNote.test.ts`
  - `stripTrailingHighSurrogate`: 空文字・通常文字列・末尾完全絵文字はそのまま、末尾の孤立上位サロゲートは 1 単位削除されること。
- `client/src/domain/exchange/__tests__/freemindCodec.test.ts` / `xmindCodec.test.ts`
  - `"あ".repeat(NODE_NOTE_MAX_LENGTH - 1) + "😀"`（上限位置に絵文字がまたがる）: 結果が `"あ".repeat(NODE_NOTE_MAX_LENGTH - 1)` で末尾に孤立上位サロゲートが無く、`normalizeNodeNote` を通した結果と一致し、`warnings` が 1 件付くこと。
  - `"あ".repeat(NODE_NOTE_MAX_LENGTH - 2) + "😀" + "x"`（絵文字がちょうど上限内に収まる）: 絵文字が削られずに残り、`warnings` が 1 件付くこと。

### 問題 2
- `client/src/components/layout/__tests__/PartsLibraryDialog.test.tsx`
  - 部品名入力後、通常 Enter を 1 回・続けて `repeat: true` の Enter を複数回送ったとき、`repeat: true` の `fireEvent.keyDown` が `false`（`preventDefault` 済み）を返し、`onRegister` が 1 回だけ呼ばれること。
  - 初回から `repeat: true` の Enter を送ったとき、`fireEvent.keyDown` が `false`（`preventDefault` 済み）を返し、`onRegister` が呼ばれないこと。
