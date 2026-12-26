# GitHub Actions を無効のままにする方針の文書化（かんばん #209）

## 背景

- リポジトリの Actions は無効（`enabled: false`）で、`.github/workflows/ci.yml` は 2026-12-06 を最後に実行されていない。PR のチェックは 0 件になる。
- `docs/development/developer-guide.md` などは、PR で CI が動く前提のまま書かれている。
- 2026-12-26 に、所有者が無効のままにすると決めた。理由は利用枠と費用のため。
- GitHub の[料金の説明](https://docs.github.com/en/billing/concepts/product-billing/github-actions)では、公開リポジトリでの標準ランナーの利用は無料で、利用枠も減らない（2026-12-26 に確認）。`ci.yml` は標準ランナーだけを使う。所有者はこれを踏まえたうえで、無効を継続すると決めた。

## 目的

Actions が無効である事実・理由・代わりに行うローカル検証を 1 か所に書き、CI が動く前提の記述をなくす。

## 要件

1. `developer-guide.md` に「1.4 GitHub Actions とローカル検証」を設けて正本にし、次を書く。今の 1.4 は 1.5 にする。
   - Actions は所有者の決定で無効であること、決定日、理由。料金の事実は確認日と出典つきで書き、費用が現に発生しているとは書かない。
   - PR を出す前とマージの前に、手元で実行する検証。コマンドは `ci.yml` と同じにする。`ci.yml` は毎回すべてを実行するが、手元では変更した場所の分だけを実行する、という違いも書く。
     - `client`: `npm ci`、`npm run verify`
     - `collab-worker`: `npm ci`、`npm run typecheck`、`npm test`。`client` のテストが Worker の定数を読むので、`client` の検証も実行する。
     - `docs/setup/share-setup.md` と `docs/setup/*.sql`: `client` のテストが SQL を読むので、`client` の検証を実行する。文書だけの変更の免除から除く。
     - `.github/workflows/` または `scripts/` の CI 方針検査: `ruby scripts/check_ci_policy.rb` と `ruby scripts/test_ci_policy.rb`。Ruby が要ることと、手元に無ければ Docker の `ruby:3.4-slim` で実行できることを書く。
     - `.nvmrc` のように両方のパッケージに効く変更: `client` と `collab-worker` の両方
     - 文書だけの変更: 上の検証は不要。PR の本文に「文書だけの変更のため該当なし」と書けば、マージの条件を満たす。この免除は CI の代わりの確認だけに効く。`AGENTS.md` が実装計画の完了時に求める `npm run verify` は変えず、その旨を 1.4 にも書く。
     - どの場所にも当てはまらない変更（`.github/dependabot.yml` など）: PR の本文に「該当する検証なし」と理由を書けば、マージの条件を満たす。
   - Node.js は `.nvmrc` の版を使うこと。版が違っても `npm ci` は警告だけで止まらないこと。手元の OS と CI の `ubuntu-24.04` の差は、この検証では確かめられないこと。
   - 実行した検証と結果、検証したコミットの ID、`node -v` の版を PR の本文に書くこと。
   - マージの条件は、最新の `origin/main` を取り込んだ、マージする時点の PR の内容で成功していること。検証の後に PR か `main` のコードが変わったら再実行する。文書だけの追加の変更（上の `docs/setup/` のファイルを除く）では再実行しなくてよい。
   - 自分以外が作った PR（Dependabot を含む）は、検証が PR のコードを手元の権限で実行するので、先に差分を読むこと。外部の人の PR は、認証情報や `.env.local` の無い使い捨ての環境で実行すること。
   - `ci.yml` は、再開に備えて残すこと。再開するかは所有者が決めること。
2. 次の記述を、正本へのリンクまたはローカル検証に置き換える。
   - `developer-guide.md` の 1.3 の末尾の、PR と main への push で Actions が実行するという段落（削除し、内容は 1.4 に移す）
   - `client/README.md` の `npm run verify` の説明の「CI / コミット前に」
   - `collab-worker/README.md` の「依存の更新」の、Dependabot の PR で CI が走るという行。断片 PR は手元の `npm ci` の ERESOLVE で分かることを残す。
   - `SECURITY.md` の next-auth の更新手順 6（英語）
   - `docs/setup/share-setup.md` の「実 DO が無い CI はモック契約テストで固定します」（CI に依存しない「実 DO が無い環境の自動テスト」という文にする）
3. マージの条件に「CI の `client` と `collab-worker` のどちらか一方でも成功していないとき（チェックが無い場合を含む）は、1.4 のローカル検証の条件を満たすことを確かめる」を足す。`AGENTS.md` と `.github/copilot-instructions.md` の両方を同じ意味にする。
4. `ROADMAP.md` の「現在地」と「最終更新」を更新し、現在地から外した内容を `docs/roadmap-history.md` に移す。

## 対象外

- Actions の設定、`ci.yml`、検査スクリプト、`dependabot.yml` の変更
- ブランチの保護（#210）、CodeQL の導入
- 「CI と同じ」と書いた Node.js の版の行（`ci.yml` が `.nvmrc` を読むので今も正しい）
- 過去の記録（`docs/roadmap-history.md` の既存の行、`docs/superpowers/` の過去の設計書とプラン）

## 決めたこと

- 理由・日付・手順は `developer-guide.md` だけに書き、ほかはリンクにする（L-355）。
- 漏れの確認の grep は、過去の記録を除いて実行し、残る行を 1 件ずつ見る（L-1926）。
- 手順には、ファイルの削除や上書きをするコマンドを新しく書かない（L-072）。
- 文書だけの変更なので自動テストは足さない。書いたコマンドを実際に実行して確かめる。
