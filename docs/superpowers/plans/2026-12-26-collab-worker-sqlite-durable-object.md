# 共同編集 Worker の Durable Object を SQLite 保存方式にする実装プラン

> サブエージェント駆動で、タスクごとに実装とレビューを行う。

**Goal:** 新しい Cloudflare アカウント・Free プランでも `collab-worker` を初回デプロイできるように、`CollabRoom` を SQLite 方式で新規作成する設定にする。

**Architecture:** `collab-worker/wrangler.toml` の最初の migration だけを `new_sqlite_classes` に変える。保存処理のコード（`src/`）は変えない。設定が key-value 方式へ戻らないことをテストで固定し、手順書に保存方式と Free プランの上限を書く。

**Tech Stack:** Wrangler 4、Cloudflare Durable Objects、Jest

[かんばん #201](https://scrum-board-ajs5phscdq-an.a.run.app/items/201?project=5) は、本番環境の構築（#175）の前提となる設定変更。#175 はその後、残作業を分割して終了した。共同編集 Worker の初回デプロイは [#206](https://scrum-board-ajs5phscdq-an.a.run.app/items/206?project=5) で行う。

## 確かめた事実（2026-12-26）

公式文書（`developers.cloudflare.com/durable-objects/` の `platform/pricing`・`platform/limits`・`api/sqlite-storage-api`・`reference/durable-object-class-migrations-legacy`）:

- key-value 方式の新規作成は、既に key-value の namespace を持つアカウントだけができる。Free プランは SQLite 方式だけを使える。
- デプロイ済みのクラスの保存方式は変えられない。`migrations` の配列は引き続き使える（新しい Worker には `exports` の利用が案内されている）。
- SQLite 方式でも非同期の key-value API・`transaction`・alarm を使える。1 件はキーと値の合計で 8 MB まで、一括の put・delete は 128 件まで。
- `deleteAll()` の alarm の扱いは互換性日付で変わるが、`src/` は `deleteAll()` を使っていない。
- Free プランの Durable Objects の上限は、1 日にリクエスト 100,000、行の書き込み 100,000、行の読み取り 500 万、実行時間 13,000 GB 秒、保存量は合計 5 GB。`put` と `setAlarm` は行の書き込みに数える。行の上限を超えると、リセット（00:00 UTC）まで Durable Object を起動できない。

対象の Cloudflare アカウントに Worker `draw-my-map-collab` は無い（`wrangler deployments list` が code 10007）。移行するデータは無い。

ローカルの workerd（`wrangler dev`、設定の一時コピー、`new_sqlite_classes`）で実際の `src/` を動かし、次を確認した。

- 約 1.9 MB の文書の seed と export の一致、WebSocket の接続、同じ参加チケットの再利用の拒否。
- 差分 300 通（256 件での書き直しを含む）の後の export と、プロセスの強制終了・再起動の後の復元。`room-write-failed` は出ない。
- 空室の TTL（検証用の写しだけ 3 秒に短縮）の alarm による退避と破棄。64 KiB 以下と超の両方。
- 最大の書き込み（64 KiB の断片 40 個とメタデータ）、取引の巻き戻しと同時実行、`list` の順序、空の `Uint8Array` と `null` の保存。同じ確認は `new_classes` でも同じ結果だった。

ローカルの workerd は一括 128 件の上限を強制しない（129 件の put が通った）。コードの最大は、文書の書き込みが 41 件、チケットの削除が 128 件ずつなので、上限を超えない。

## 決めたこと

- 未デプロイなので、`v1` の `new_classes` をその場で `new_sqlite_classes` に置き換える。`v2` は足さない（デプロイ済みのクラスには効かず、初回デプロイでは `v1` が失敗する）。
- `exports` への移行はしない。`migrations` は引き続き使え、今回の目的に要らない。
- 断片の 64 KiB と世代の仕組みは変えない。両方式で動き、変える利点が無い。
- 終了したルームの文書を消す処理は足さない。`ended`・`revoked:*`・退避先が無いときの文書は残す必要があり、消す条件の設計が要るので別の対応にする。手順書には、保存量が増え続けることを書く。
- #206 で初回の配備の順序を実際に確かめ、手順書に書く。`COLLAB_ALLOWED_ORIGINS` が無くても配備は成功し、接続だけが 403 になることと、`wrangler secret put` が Worker の新規作成を確認してくることを含める。

## Global Constraints

- `collab-worker/src/` と依存のバージョンを変えない。
- 本番へのデプロイ、秘密の設定、Cloudflare 上のリソース作成をしない。
- 文書は日本語で、確かめていないことは未確認と書く。
- コミットしない（後の手順で行う）。

## Task 1: 設定と回帰テスト

**Files:** Create `collab-worker/tests/wranglerConfig.test.ts` / Modify `collab-worker/wrangler.toml`

- [x] テストを書く。`node:fs` は typecheck が通らないので、Wrangler と同じ解釈で読める `unstable_readConfig` を使う。`wrangler` を静的に import すると、その型から `@types/node` がプログラム全体に入り、`src/` で Node 専用の API を誤って使っても typecheck が通るようになる。型を解決させない動的 import にする。読み込みに数秒かかるので、時間切れを延ばす。Jest は `collab-worker` を作業ディレクトリにして動く。

```ts
describe("wrangler.toml", () => {
  // デプロイ後は保存方式を変えられないので、key-value 方式（new_classes）へ戻さないことを固定する
  it("CollabRoom を SQLite 方式で作る", async () => {
    // 型まで読み込むと @types/node が src の型検査にも入るので、パッケージ名を変数で渡す
    const wrangler: string = "wrangler";
    const { unstable_readConfig } = await import(wrangler);
    expect(unstable_readConfig({ config: "wrangler.toml" }).migrations).toEqual([
      { tag: "v1", new_sqlite_classes: ["CollabRoom"] },
    ]);
  }, 30_000);
});
```

- [x] `collab-worker` で `npm test -- tests/wranglerConfig.test.ts` を実行し、失敗（RED）を確かめる。
- [x] `wrangler.toml` の migration を次に変える。

```toml
[[migrations]]
tag = "v1"
# 保存方式はデプロイ後に変えられない。key-value 方式（new_classes）は Free プランと、その namespace をまだ持たないアカウントでは作れない。
new_sqlite_classes = ["CollabRoom"]
```

- [x] 同じテストの成功（GREEN）を確かめる。続けて `npm run typecheck`、`npm test`、`npx wrangler deploy --dry-run` が成功することを確かめる（dry-run は送信しない）。

## Task 2: 文書

**Files:** Modify `collab-worker/README.md`、`docs/setup/share-setup.md`、`docs/architecture/collaboration.md`

- [x] `collab-worker/README.md` の「配備の順序」の前に「保存方式」の節を足す。

```markdown
## 保存方式

`CollabRoom` は SQLite 方式の Durable Object として作る（`wrangler.toml` の `new_sqlite_classes`）。key-value 方式は Free プランと、その namespace をまだ持たないアカウントでは作れない。

- 保存方式は配備の後に変えられない。`new_classes` で既に配備した環境は、この設定にしても SQLite 方式にならない。保存処理は両方式に共通の API だけを使うので、そのまま使い続けられる。
- `state.storage.sql` は、key-value 方式の環境では例外になるため使わない。
- Free プランの上限は[手順書](../docs/setup/share-setup.md)の 4.4 節を見る。
```

- [x] `docs/setup/share-setup.md` 4.4 節の番号付き手順の 3（バインディング名）の下に、字下げした段落で次を足す。

```markdown
   `CollabRoom` は SQLite 方式で作られ、保存方式は最初のデプロイの後に変えられない。理由と、key-value 方式で既にデプロイした環境の扱いは [README の「保存方式」](../../collab-worker/README.md#保存方式)を見る。

   Free プランの Durable Objects には次の上限がある（2026-12-26 に公式の料金ページで確認）。どの上限も、超えると操作が失敗することがある。利用が増えるときは Cloudflare の画面で使用量を確かめる。

   | 項目 | 上限 | 戻る時刻 |
   |------|------|----------|
   | リクエスト | 100,000 / 日 | 00:00 UTC |
   | 行の書き込み | 100,000 / 日 | 00:00 UTC |
   | 行の読み取り | 500 万 / 日 | 00:00 UTC |
   | 実行時間 | 13,000 GB 秒 / 日 | 00:00 UTC |
   | 保存量 | 合計 5 GB | 戻らない |

   - **行の書き込み**: 編集の差分 1 通の保存と alarm の設定を、それぞれ 1 行以上に数える。行の上限を超えると、戻るまでアカウント内のルームを起動できない。
   - **実行時間**: 接続中のルームは休止しない。128 MB で計算すると、全ルームの合計で 1 日約 28 時間分になる（見積もり。実測していない）。
   - **保存量**: 終了したルームの文書も Durable Object に残り、自動で消す処理は無いため、増え続ける。合計が 5 GB に近づいたら、有料プランへの変更を検討する（終了したルームの文書だけを消す機能は、このアプリにはまだ無い）。
   - **空室の退避**: 1 日の上限を超えている間は、全員が切断した後の退避とルームの終了処理が進まないことがある。上限が戻っても D1 の `collab_sessions` に `status = 'active'` の行が残るときは、編集リンクを開き直して閉じ、5 分以上待つ（ルームが起動し、退避と終了がもう一度予約される。手順 5 の退避先の設定が必要）。画面を閉じた後は「終了」ボタンを使えない。未共有で開始したセッションは編集リンクで開けないため、所有者がログインした状態のアプリの画面から、本文なしの `POST /api/collab/sessions/<id>/end` を送る（[送信元の条件](#変更操作の送信元と本文形式)）。
```

- [x] `docs/architecture/collaboration.md` の「ルームの文書の保存」の項目の末尾に、「Durable Object は SQLite 方式で作るが、key-value 方式で配備済みの環境でも動くよう、両方式に共通の API（非同期の key-value・`transaction`・alarm）だけを使う（理由は [README の「保存方式」](../../collab-worker/README.md#保存方式)。#201）。」を足す。
- [x] `grep -rnE '\bnew_classes\b' collab-worker docs --include='*.md' --include='*.toml' --exclude-dir=node_modules` の結果が、README の説明・`wrangler.toml` のコメント・このプランだけであることを確かめる。

## Task 3: 進捗と最終の確認

**Files:** Modify `ROADMAP.md`、`docs/roadmap-history.md`

- [x] 親セッションが、最終の `wrangler.toml` を `--config` に指定した `wrangler dev` で実際の `src/` を動かし、確認をもう一度行う。検証用のスクリプト・変数・保存先は、作業用の一時フォルダだけに置く。合格条件は、seed と export の一致、差分 300 通の後と強制終了・再起動の後の復元、再起動後も同じ参加チケットを拒否すること、`room-write-failed` が出ないこと、TTL を短縮した写しで alarm の退避と破棄が動くこと。
- [x] `ROADMAP.md` の「現在地」の #200 の項目を `docs/roadmap-history.md` の「改善と検証の記録」の先頭へ移し、先頭を #201 の完了内容にする。Cloudflare へのデプロイは未実施で、後続の作業（当時は #175、分割後は #206）に含めることも書く。「最終更新」は 2026-12-26 のまま。Phase のチェックボックスと次の未完了項目は変えない。
- [x] `client` で `npm run verify`、`collab-worker` で `npm run typecheck` と `npm test`、ルートで `git diff --check` を実行し、成功を確かめる。
  - 結果: `npm run verify` の通しの実行は、別の作業で負荷の高いマシンで、`client` の 7 ファイル・11 件が失敗した（多くは 5 秒の時間切れ）。`client/` は変えていない。失敗した 7 ファイルを含む再実行は全件成功し、通しの実行で到達しなかった `npm run build` も成功した。`collab-worker` の全テストも 1 回だけ 1 件失敗し（テスト名は記録できなかった）、その後の 3 回は全件成功した。
