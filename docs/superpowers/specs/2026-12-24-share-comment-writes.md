# コメントの 5 つの操作の配線を 1 つのフックにまとめる

カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/193?project=5

## 問題

所有者のコメントダイアログ（`components/layout/MapCommentsDialog.tsx`）と閲覧シェルのコメントパネル（`components/share/ShareCommentsPanel.tsx`）に、作成・返信・解決・再開・削除を `wrapShareWriteOnSuccess` で包む同じ配線と、新規投稿に成功したら下書きを消す同じ処理がある。操作を足すときや、成功後の更新を変えるときに 2 か所を直すことになる。

## 決めたこと

- **`hooks/useShareCommentWrites.ts` を置く。**

  ```ts
  useShareCommentWrites(input: {
    comments: ShareCommentWrites; // 5 つの操作だけを持つ型
    onWritten: () => void;        // どの操作でも、成功したときだけ呼ぶ
    clearThreadDraft: (nodeId: number) => void; // 新規投稿に成功したときだけ呼ぶ
  }): ShareCommentWrites
  ```

  返す 5 つの操作は、包む前と同じ引数を取り、同じ結果を返す。`createThread` は成功すると `onWritten` の後に `clearThreadDraft(nodeId)` を呼ぶ（今の順と同じ）。
- **`ShareCommentWrites`（5 つの操作の型）は `domain/share/shareComment.ts` に置き**、`ShareCommentsPanelComments` と `useShareCommentsController` の戻り値の型もこの型から組み立てる。
- **`wrapShareWriteOnSuccess` は `domain/share/` へ移す。** 副作用を持たない高階関数で、Hooks 層から使えるようにするため。テストも一緒に移す。
- 成功後に何を更新するか（ダイアログは `onNotificationsReload` とメンション候補、パネルは通知の一覧とメンション候補）は、各部品が `onWritten` として渡す。
- 返信・解決・再開・削除は、元の操作か `onWritten` が変わったときだけ作り直す（今と同じ）。`createThread` は、`clearThreadDraft` が変わったときも作り直す。`comments` は毎回新しいオブジェクトなので、全体を依存にしない。両方の部品は、`onWritten` と `clearThreadDraft` を `useCallback` で安定させて渡す。

## 保つ振る舞い

成功したときだけ更新すること、失敗したときに下書きを残すこと、結果を呼び出し元へそのまま返すこと、絞り込みと表示。例外は捕まえずにそのまま呼び出し元へ伝える（更新も下書きの消去もしない）。

## テスト

- `useShareCommentWrites`: 5 つの操作それぞれで、引数がそのまま渡ること、成功したときだけ `onWritten` を 1 回呼ぶこと、失敗では呼ばないこと、結果がそのまま返ること。`createThread` だけが `clearThreadDraft` を、成功したときだけ、そのノードの ID で呼ぶこと。`onWritten`、`clearThreadDraft` の順に呼ぶこと。元の操作が拒否されたら、どちらも呼ばずに例外を伝えること。5 つの操作が同じなら、`comments` のオブジェクトだけが新しくなっても、5 つとも同じ関数を返すこと。`onWritten`・元の操作・`clearThreadDraft` を差し替えると、新しい方を呼ぶこと。`clearThreadDraft` だけを替えたときは、`createThread` 以外の 4 つは同じ関数のままであること。
- ダイアログとパネルのそれぞれで、5 つの操作ごとに、成功すると通知の一覧とメンション候補を 1 回ずつ取り直し、失敗ではどちらも取り直さないこと。今はこのテストが無いので、置き換える前に足し、変更前の実装で通ることを確かめる。パネルは `notificationsScope` と `notificationsApi` を渡す。ダイアログは API を差し込めないので `fetch` を差し替える（`MapCommentsDialog.test.tsx` に前例がある）。
- 既存のテストは変えずに通す。下書きが成功で消え、失敗で残ることは、両方の画面に既存のテストがある。

## 文書

- `docs/architecture/comments.md`: ドメインの項に `wrapShareWriteOnSuccess`、クライアントの項に `useShareCommentWrites` を足す。コメントのフックはこの文書にまとまっているので、`hooks.md` には書かない。
- `docs/specifications/api.md` の、共通のフックと部品の説明。
- コメント: `wrapShareWriteOnSuccess` の「パネル／ダイアログで重複させない」と、`useNodeKeyedDrafts` の「送信成功時は呼び出し元が空文字を入れる」を、新しい分担に合わせる。

## 対象外

- 絞り込み・一覧・投稿欄の表示の共通化。2 つの画面で違うため。
- `useShareCommentsController` などの、書き込みそのものの処理。
