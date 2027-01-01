# Next.js の公開先の試験記録（[かんばん #204](https://scrum-board-ajs5phscdq-an.a.run.app/items/204?project=5)）

2026-12-29 の試験結果から、**Next.js の公開先は Vercel を採用する**。Workers Free では配備サイズと `proxy.ts` の動作は条件を満たしたが、必須 6 経路で CPU 時間を取得できた 87 件のうち 61 件が 10 ms を超えた。共同編集用の Worker は今回の選定対象に含めない。

## 試験条件

コミット `36e895cb` の追跡済み `client/`（`.env.example` を除く）だけを Docker の Node.js 24.24.0 環境に取り出した。Next.js は 16.5.3。アプリに秘密、実データ、外部サービスの接続情報は渡していない。共有と共同編集には無効な試験用識別子を使った。

1. `npm ci` の後、`npm install --no-save @opennextjs/cloudflare@1.21.2 wrangler@4.177.0` で試験用の依存を追加した。
2. OpenNext は `defineCloudflareConfig()` を使用した。Wrangler の `compatibility_date` は `2026-12-01`、フラグは `nodejs_compat` と `global_fetch_strictly_public`、バインディングは静的ファイル用の `ASSETS` と自己参照用の `WORKER_SELF_REFERENCE` とした。
3. `opennextjs-cloudflare build` は成功したが、Node.js middleware が experimental という警告が出た。続いて `wrangler deploy --dry-run --outdir /tmp/bundled` で配備サイズを確認した。

## 配備サイズ

試験日の [Cloudflare Workers の公式上限](https://developers.cloudflare.com/workers/platform/limits/) と照合した。

| 項目 | 実測 | Workers Free 上限 |
| --- | ---: | ---: |
| Worker（非圧縮） | 11,243.87 KiB（`worker.js` は 11,513,720 bytes） | 64 MiB |
| 静的ファイル数 | 99 個 | 20,000 個 |
| 静的ファイルの最大サイズ | 677,024 bytes | 25 MiB |

Wrangler の `Total Upload` は dry-run と実際の配備で一致した。gzip 後の 2,288.50 KiB は参考値で、圧縮後のサイズ制限はない。読み取り件数 104 にはディレクトリも含まれる。通常ファイル 99 個のうち 2 か所の favicon は同じ内容で、実際にアップロードしたのは 98 個だった。

## ローカルの workerd

`node_modules/.bin/wrangler dev --local --ip 127.0.0.1 --port 8787 --no-show-interactive-dev-session` で起動した。`http://127.0.0.1:8787` の各経路に `Origin: http://127.0.0.1:8787` と `Sec-Fetch-Site: same-origin` を付けて GET リクエストを送った。

表は各経路の初回の結果。CSP は `Content-Security-Policy-Report-Only` を指す。

| 経路 | HTTP と応答 | CSP |
| --- | --- | --- |
| `/`、`/help`、`/share/[token]`、`/collab/[token]` | 各 200、HTML | あり |
| `/api/stt/status`、`/api/ai-assist/status` | 各 200、JSON で `available: false` | なし |
| `/api/share/maps`（参考） | 503、共有機能の設定なし | なし |
| `/favicon.ico`（除外の確認） | 200、アイコン | なし |

画面だけに CSP が付き、API とアイコンには付かなかった。ローカルの経過時間は CPU 時間の評価に使わない。

503 の理由を確かめるため、ローカルで `/api/share/maps` だけを同じ条件でもう 1 回呼び出した。HTTP 503 と `{"ok":false,"reason":"not-configured"}` は、共有機能の設定が不足したときに [shareRoutes.ts](../../client/src/server/share/shareRoutes.ts) が返す `notConfiguredResponse()` と一致した。この応答は正常系の評価から除く。

## Workers Free での実測

利用者が Workers Free の契約を確認し、一時 Worker の作成と削除を事前に了承した。Linux の dry-run で生成した `worker.js` と静的ファイルを、同じ一時名で Windows の Wrangler 4.177.0 から配備した。

- `wrangler deploy --no-bundle --no-install-skills` を使い、`upload_source_maps` と `preview_urls` を無効、`workers_dev` と `observability.enabled` を有効にした。
- `STT_ALLOWED_HOSTS` と `AI_ASSIST_ALLOWED_HOSTS` には試験用のホスト名だけを指定した。各 GET には試験先のオリジンを `Origin` として設定し、`Sec-Fetch-Site: same-origin` と識別用の `probe` クエリを付けた。
- 2026-12-29 05:21〜05:26 UTC に 7 経路を 7 巡ずつ 3 セット測定した。応答後の待ち時間は順に約 220、1,550、1,400 ms。`/favicon.ico` は最初の 7 巡だけ確認した。

### HTTP 応答と proxy.ts

画面 4 経路の全 84 件が HTTP 200 の HTML で、すべてに `report-uri /api/csp-report` を含む `Content-Security-Policy-Report-Only` が付いた。次の除外対象には 1 件も付かず、`proxy.ts` は想定どおり動作した。

- 状態確認 API 2 経路は全 42 件が HTTP 200 で `available: false`。
- `/favicon.ico` は全 7 件が HTTP 200。
- 参考の `/api/share/maps` は全 21 件が HTTP 503。後半 14 件の本文で `reason: "not-configured"` を確認した。共有 API は公開先の判定から除いた。

### リクエストごとの CPU 時間

[Cloudflare のリアルタイムログ](https://developers.cloudflare.com/workers/observability/logs/real-time-logs/) を Tail API（`trace-v1`、`wrangler tail --format json` 相当）で取得した。試験キー、経路、`CF-Ray`、HTTP ステータスを照合し、`cpuTime` を集計した。`wallTime` と配備時の `Startup Time`（294 ms）は含めていない。

CPU 時間の単位は ms。初回は各経路の最初の 1 件で、コールドスタートとは限らない。反復 20 件のうち CPU 時間を取得できた件数を「有効」とし、欠測を中央値と最大値の計算から除いた。

| 経路 | 初回 | 反復の有効件数 | 反復の中央値 | 反復の最大値 | 欠測件数 |
| --- | ---: | ---: | ---: | ---: | ---: |
| `/` | 197 | 17 | 23 | 257 | 3 |
| `/help` | 26 | 12 | 18.5 | 486 | 8 |
| `/share/[token]` | 28 | 16 | 15 | 480 | 4 |
| `/collab/[token]` | 39 | 11 | 14 | 325 | 9 |
| `/api/stt/status` | 27 | 13 | 6 | 64 | 7 |
| `/api/ai-assist/status` | 7 | 12 | 6 | 138 | 8 |
| `/api/share/maps`（参考） | 24 | 11 | 8 | 121 | 9 |

参考 API を含む 147 件のうち、CPU 時間を取得できたのはセット順に 27、23、49 件の計 99 件。欠測 48 件はすべて最初の 2 セットで、最終セットは 49 件すべてを取得した。必須経路に限ると 126 件中 87 件が有効だった。

## 判定と後続作業

取得したログの `outcome` はすべて `ok` で、Cloudflare のエラー 1102 に相当する応答もなかった。ただし、[Workers Free の CPU 上限](https://developers.cloudflare.com/workers/platform/limits/) は 1 リクエストあたり 10 ms で、一時的な超過が許容される。

[事前の判定基準](../superpowers/specs/2026-12-29-workers-trial-design.md) では、必須経路の初回と反復を通じて最大 10 ms 以下を採用条件とした。画面 4 経路すべてで反復時の中央値が 10 ms を超え、最大値は `/help` の 486 ms だった。このため、Next.js の公開先には Vercel を選んだ。

[Vercel Hobby](https://vercel.com/pricing) は個人・非商用での利用が前提。2026-12-29 に [#205](https://scrum-board-ajs5phscdq-an.a.run.app/items/205?project=5) で本番 URL `https://draw-my-map.vercel.app` の割り当てを確認した。Google OAuth に登録するリダイレクト URI は `https://draw-my-map.vercel.app/api/auth/callback/google`。

2027-01-01 に、Next.js を `TRUSTED_IP_HEADER` だけを設定して本番へ配備した（値は `x-real-ip`。秘密は未設定）。ヘッダーの前提と未確認の点は [API 仕様](../specifications/api.md) の 7.3 節に従う。秘密設定、共同編集 Worker の配備、配備の記録は [#206](https://scrum-board-ajs5phscdq-an.a.run.app/items/206?project=5)、本番の動作確認は [#207](https://scrum-board-ajs5phscdq-an.a.run.app/items/207?project=5) で行う。

## 後片付け

Tail Worker は作成していない。ログ接続が 0 件になったことを確認し、一時 Worker の名前、バインディング、バージョンを照合して削除した。削除後、一覧に存在せず、設定 API も HTTP 404 を返すことを確認した。ローカル試験用の Docker コンテナも削除した。
