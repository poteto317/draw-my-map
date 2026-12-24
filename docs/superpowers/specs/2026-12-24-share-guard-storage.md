# #185 共有サービスのストア例外の変換の共通化

## 背景

- ストア（D1・R2）の例外を `{ ok: false, reason: "storage-error" }` に変える `guardStorage` と定数 `STORAGE_ERROR` が、`shareCommentService` と `shareNotificationService` に同じ内容で2つある。`shareService` は同じ変換を各メソッドの try/catch で書いている。
- `shareService` の `publish`・`createLink`・`revokeLink`・`reissueLink`・`deleteShare` は、所有者の確認（`requireOwnedMap`・`requireOwnedLink`）を try の外で呼ぶ。確認中に D1 が失敗すると例外がそのままハンドラとルートの外へ出て、他の D1 の失敗で返る 502 の `storage-error` にならない。

## 決めたこと

1. `client/src/server/share/guardStorage.ts` を新設し、`STORAGE_ERROR` と `guardStorage` を置く。`shareCommentService`・`shareNotificationService` の定義は消して、このファイルから読む。
2. 所有者の確認は、呼び出し側ではなく `requireOwnedMap`・`requireOwnedLink` の中のストアの読み取りを `guardStorage` で包む。5つのメソッドすべてに効き、今後この関数を使うメソッドで包み忘れることもない。未ログインの判定（`requireOwner`）はストアを読まないので包む範囲の外に置く。
3. `shareService` の `listMaps`・`createShare`・`publish`・`createLink`・`revokeLink`・`deleteShare` と、`reissueLink` の差し替えの確定（`commitShare`）にある try/catch は、包む範囲を変えずに `guardStorage` へ置き換える。範囲をメソッド全体へは広げない（ID・トークンの生成などストア以外の例外を `storage-error` に見せないため）。
4. `reissueLink` の切断失敗時の補償（新しいリンクの削除）は、例外の変換ではなく補償の処理なので try/catch のまま残す。
5. `shareCommentService` の `resolveAccess` は、これまでどおり全体を `guardStorage` で包む。`requireOwnedMap` が例外を投げなくなっても、返る結果は同じ `storage-error` になる。

## 変わる動作

所有者の確認中に `getMap` か `getLink` が例外を投げたとき、5つのメソッドは例外を投げずに `storage-error` を返し、HTTP の応答は 502 と `{ ok: false, reason: "storage-error" }` になる。このとき書き込み（`commitShare`・`putDocument`・失効・削除・切断）は一切行わない。確認できないことを「所有者でない」（`not-found`）とも「所有者である」とも扱わない。

これ以外の応答、理由の文字列、処理の順序、補償は変えない。例外の生のメッセージは応答に含めない。

## 対象外

- `resolveShareLinkByToken`・`resolveShareViewByToken`・`loadShareDocumentFromRevision`・`loadCurrentShareDocument` の try/catch、通知サービスの送信系の try/catch（補償を伴うものや、意図して握りつぶすものを含む）。例外を外へ漏らしておらず、不具合はない。
- `server/collab` の例外の扱い、`shareRoutes` への catch の追加。

## テスト

- `guardStorage`: 成功・失敗の結果をそのまま返す。同期・非同期の例外を `storage-error` に変え、元のメッセージを含めない。
- 5つのメソッドを、ハンドラ経由で `getMap` が例外を投げる場合と、リンクを使う2つは `getLink` が例外を投げる場合とで確かめる。502 と `storage-error` を返し、書き込みが呼ばれないこと。修正前に失敗することを確かめる。
- 既存のテストは変更せずに通す。

## 完了条件

- `guardStorage` の定義が1つになる。
- 上のテストと、`client` の `npm run verify` が通る。
