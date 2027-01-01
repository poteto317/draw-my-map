# api.md 7.3 節の Vercel の行を更新する

カード: [#233](https://scrum-board-ajs5phscdq-an.a.run.app/items/233?project=5)

## 目的

`docs/specifications/api.md` 7.3 節の経路ごとの設定表で、Vercel の行が「未確認」のままになっている。公式文書の確認結果で更新する。文書のみの変更で、コードと環境変数は変えない。

## Global Constraints

- 公式文書（https://vercel.com/docs/headers/request-headers 、ページの最終更新 2026-11-20、2027-01-01 に取得）で確認できた事実と、未確認の点を区別して書く。
  - `x-forwarded-for`: "The public IP address of the client that made the request."
  - `x-real-ip`: "This header is identical to the `x-forwarded-for` header."
  - "If you are trying to use Vercel behind a proxy, we currently overwrite the X-Forwarded-For header and do not forward external IPs. This restriction is in place to prevent IP spoofing."
  - "Trusted Proxy is available on Enterprise plan."
  - プロキシ無しの直接アクセスで、クライアントが付けた値を上書きすることは明記が無い。
- 値は `x-real-ip`。実装（`client/src/server/clientIp/trustedClientIp.ts`）が受け付ける値の一つ。

## Task 1: 表の行と前置きを直す

- [x] Vercel の行を `x-real-ip` / `—` と、上の事実と未確認の点に書き換える。
- [x] 表の前置きの「本番の配信経路は未定です」を、公開先が Vercel である記述（`docs/setup/workers-trial.md` の決定）に合わせる。
- [x] `git diff --check` が通ることを確かめる。

テスト: 文書のみなので追加しない（TDD の対象となるコードが無い）。

## Task 2: ROADMAP の確認

- [x] 該当するチェックボックスは無い。`ROADMAP.md` の「現在地」に #233 の完了と、Vercel への配備の現状（#206 は未完了）を書き、「最終更新」を 2027-01-01 にする。直前の #225 の記述は `docs/roadmap-history.md` に記録済みなので移さない。`docs/setup/workers-trial.md` の「判定と後続作業」の「本番配備は未実施」も同じ現状に直す。
