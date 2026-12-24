# 上限付きの本文の読み取りを 1 か所にまとめる

カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/184?project=5

## 問題

上限付きの本文の読み取りは `server/common/requestBody.ts` が正本だが、同じ処理の写しが STT（`sttRequestBody.ts` の `readSttBodyWithinLimit`）と AI 支援（`handleAiAssistRequest.ts` の `readBodyWithinLimit`）に残っている。イラスト API は `request.json()` を直接呼び、上限が無いので、大きな本文をすべてメモリに読む。

## 決めたこと

- **STT は `readBytesWithinLimit` を使う。** 今はレート制限の前に Content-Length だけを見て 413 を返し、本文はレート制限と設定の確認の後に読む。この順序を保つため、ハンドラの先頭の Content-Length の確認は残す。
- **AI 支援は `readBodyWithinLimit` を使う。** Content-Length の確認は本文の読み取りの直前にあり、共通関数が同じ確認をするので、ハンドラの側は消す。
- **イラスト API は `readBodyWithinLimit` で読み、上限を 16 KiB にする。** ラベルは前後の空白を除いて 200 文字までなので、JSON の文字の置き換え（1 文字あたり最大 6 バイト）を含めても約 1.2 KB に収まる。上限を超えたら `{ error: "too-large" }` の 413 を返す。送信元の確認が先、設定の確認が後という順序は変えない。読み取りの途中の失敗と JSON でない本文は、今と同じ 400 `invalid-request` にする。
- **画面は 413 を、長すぎるラベルと同じ文言で伝える。** 画面は送信前にラベルを検証し、空白を除いた 200 文字以内だけを送るので、通常は 413 が届かない。届いたときに「時間をおいて、再度お試しください」と案内しないよう、`illustrationClient` の `kindFromStatus` で 413 を `invalid-label`（「ノードのテキストが空、または長すぎるため…」）にする。
- `readJsonWithinLimit` には寄せない。空の本文を `{}` として扱うので、空を不正な JSON とする今の扱いと意味が違う。今は後の検証で同じ 400 になるが、それに頼らない。
- `checkMutationRequest.ts` にもストリームを読む処理があるが、Content-Type が無いときに本文が空かだけを確かめるもので、上限付きの読み取りの写しではない。変えない。

## 保つ振る舞い

STT と AI 支援の応答（状態コード・`error` の値・確認の順序・上限を超えた時点で読むのをやめること）。イラスト API の 16 KiB 以下の本文への応答。16 KiB を超える本文は、内容によらず 413 になる（JSON でない本文や、余分な空白・キーで大きくなった本文も含む）。

## テスト

- イラスト API: Content-Length が上限を超えると本文を読まずに 413。Content-Length が無い分割転送と、小さく偽った Content-Length では、上限を超えた時点で読むのをやめて 413（長いストリームを最後まで読まない）。どれも翻訳と生成を呼ばない。ちょうど 16 KiB は 413 にしない。上限はバイト数で数える。送信元が違えば、大きな本文でも 403。設定が無くても、大きな本文は 413。読み取りの途中の失敗と空の本文は 400 `invalid-request`。
- `illustrationClient`: 413 を `invalid-label` として扱う。
- `requestBody`: 上限ちょうど・Content-Length なし・途中の失敗・本文なしを、正本のテストとして確かめる（既にあるものは足さない）。
- STT: 大きすぎる Content-Length は、レート制限を消費せずに 413。無ければ足す。
- STT: Content-Length の無い上限超過の本文は、設定が無ければ 503 で本文を読まない。レート制限を超えていれば 429 で本文を読まない（本文を読むのが両方の確認の後であることを固定する）。
- 既存の STT と AI 支援のテストは変えずに通る。

## 文書

`docs/specifications/api.md` のイラスト API の検証の段階・エラーの表・シーケンス図に、16 KiB の上限と 413 `too-large` を書く。画面の文言の表では、`invalid-label` の対応ステータスを 400 と 413 にする。STT と AI 支援の記述は変えない。

## 対象外

- ホスティング側の本文の上限。アプリ側の上限は、前段の設定によらず働く。
- レート制限の追加。
