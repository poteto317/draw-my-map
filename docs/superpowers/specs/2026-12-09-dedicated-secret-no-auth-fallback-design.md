# 共有トークンと共同編集チケットの秘密を、本番で AUTH_SECRET へフォールバックさせない（設計）

- カード: https://scrum-board-ajs5phscdq-an.a.run.app/items/105?project=5
- 種別: セキュリティ（重要度 低）。env の秘密の読み方の修正
- 参照知見:
  - L-462（未設定時のフォールバックが本番の設定漏れで fail-open になる。旧変数へのフォールバックを残さない。空白だけの秘密を設定済みと扱わない）。この設計書では、本番では専用の秘密が無いときに `AUTH_SECRET` へ倒さず設定エラー（`null`）にすること、空白だけの値を未設定と扱うこと、欠如のテストを「専用の秘密だけ空・`AUTH_SECRET` はあり」の形で固定することの根拠にする。
  - L-044（認識できない値を黙ってフォールバックへ流さない）。この設計書では、フォールバックを許す条件を「`NODE_ENV` が `development` か `test`」の許可リストにし、`production` 以外の未知の値や未設定でもフォールバックしないことの根拠にする。
  - L-752（env の秘密の空白）。この設計書では、空白だけの値を未設定と扱う根拠にする。値そのものは trim しない（既存の値で作ったハッシュが変わらないように）。
  - L-591・L-355（同じ事実の写しが一部古いまま残る）。この設計書では、`AUTH_SECRET` へのフォールバックを書いている文書の全箇所を grep の台帳で洗い出して直すことの根拠にする。

## 背景

- `readShareEnvConfig`（`client/src/server/share/shareConfig.ts:36-66`）は、`CF_SHARE_TOKEN_SECRET` が空なら `AUTH_SECRET` を閲覧トークンの keyed hash の秘密に使う。
- `readCollabEnvConfig`（`client/src/server/collab/collabConfig.ts:30-48`）は、`CF_COLLAB_TICKET_SECRET` が空なら `AUTH_SECRET` を参加チケットの署名の秘密に使う。参加チケットは collab-worker（Cloudflare Worker）でも検証するので、Worker の `TICKET_SECRET` に同じ値を置く。フォールバックのまま本番を動かすと、Auth.js のセッションの秘密（`AUTH_SECRET`）が Worker 側にも置かれ、そこから漏れるとログインセッションまで偽造できる。
- どちらの関数も、値が無いときは `null` を返し、呼び出し側（`createShareApiDepsFromEnv`・`createCollabApiDepsFromEnv`、collab の `evacuate`・`drop-participant` の route）は 503（`not-configured`）を返す。
- 文書のフォールバックの記述:
  - `collab-worker/README.md:16`（`TICKET_SECRET` は「`CF_COLLAB_TICKET_SECRET`（または `AUTH_SECRET`）と同一」）
  - `docs/setup/share-setup.md:258`・`:275`・`:310`・`:325`
  - `docs/architecture/overview.md:1212`・`:1234`
  - `client/.env.example:19`・`:32`
- テストのうち、`AUTH_SECRET` のフォールバックに頼っているのは `client/src/server/collab/__tests__/collabConfig.test.ts`（`baseShareEnv` に `AUTH_SECRET` だけを入れ、`CF_SHARE_TOKEN_SECRET` を入れていない。`baseShareEnv` を使う既存のテストはすべて、共有の `tokenSecret` をフォールバックで得ている。`CF_COLLAB_TICKET_SECRET` は各テストで明示している）。client のテストで `AUTH_SECRET` を使うのはこのファイルだけ（`grep -rn AUTH_SECRET client/src --include=*.test.ts` で確認済み）。どのテストも `process.env` ではなく env のリテラルを渡している。
- `readCollabEnvConfig` は先に `readShareEnvConfig(env)` を呼び、共有の設定が `null` ならそれだけで `null` を返す（`collabConfig.ts:33-37`）。共同編集は共有の設定（`CF_SHARE_TOKEN_SECRET` を含む）にも依存する。
- `client/src/server/share/__tests__/shareConfig.test.ts` は `readShareEmailEnvConfig`・`isShareEmailDeliveryEnabled`・`resolveSharePublicOrigin` のテストだけで、`readShareEnvConfig` は import もテストもしていない。route のテスト（`client/src/app/api/share/__tests__/routes.test.ts:90`・`client/src/app/api/collab/__tests__/routes.test.ts:34`）と `client/src/server/share/__tests__/createShareApiDeps.test.ts:433` は `CF_SHARE_TOKEN_SECRET` を明示している。
- `client/src/server/` には機能ごとのディレクトリ（`aiAssist`・`clientIp`・`collab`・`illustration`・`share`・`stt`）がある。`collab` は `share/shareConfig` を import している。
- 本番の env の実際の値は確かめていない（カードの「未確認の点」）。

## 要件

1. 専用の秘密（`CF_SHARE_TOKEN_SECRET`・`CF_COLLAB_TICKET_SECRET`）が設定されていれば、その値をそのまま使う（trim しない）。
2. 専用の秘密が未設定（`undefined`・空文字・空白だけ）のとき:
   - `NODE_ENV` が `development` または `test` なら、これまでどおり `AUTH_SECRET` を使う（`AUTH_SECRET` も空白だけなら未設定）。
   - それ以外（`production`・未設定・未知の値）なら `AUTH_SECRET` を使わず、未設定として扱う。`readShareEnvConfig`・`readCollabEnvConfig` は `null` を返し、共有 API・共同編集 API は 503（`not-configured`）になる。
3. `NODE_ENV` は引数の `env` から読む（`process.env` を直接読まない。テストで渡せるように）。
4. 完了条件: `NODE_ENV=production` で、共有の必須 env（`CF_SHARE_TOKEN_SECRET` を含む）と `CF_COLLAB_WS_ORIGIN` をすべて設定し、`CF_COLLAB_TICKET_SECRET` だけが無く `AUTH_SECRET` があるとき、`readCollabEnvConfig` が `null` を返す（共同編集が無効）テストがある。同じ env に `CF_COLLAB_TICKET_SECRET` を足すと `null` でなくなることも確かめる（共有側の欠如で `null` になる偽陽性を避ける）。`CF_SHARE_TOKEN_SECRET` も、ほかの必須 env をすべてそろえて `CF_SHARE_TOKEN_SECRET` だけを欠く同じ形のテストがある。
5. `collab-worker/README.md` の `TICKET_SECRET` の案内を、`CF_COLLAB_TICKET_SECRET` と同一の専用の秘密だけにする（「または `AUTH_SECRET`」を消す）。
6. ほかの文書（背景の一覧）も、本番では専用の秘密が必須でフォールバックは開発とテストだけと書き直す。`docs/setup/share-setup.md` には、本番でフォールバックに頼っていた場合の移行の注意（後述。共同編集が共有の設定にも依存することを含む）を書く。
7. `ROADMAP.md` の「現在地」に「ロードマップ外・かんばん #105」の行を足し、「最終更新」の日付を更新する（#101〜#104 と同じ扱い）。
8. `client` で `npm run verify` が通る。

## 方針

### モジュール

- 新しいモジュール `client/src/server/secrets/dedicatedSecret.ts` を作る。share と collab の両方の設定から使うので、関心ごとのディレクトリ `secrets/` を足す（#104 の `clientIp/` と同じ考え方）。テストは `client/src/server/secrets/__tests__/dedicatedSecret.test.ts`（`/** @jest-environment node */`）。
- 公開する関数:

  ```ts
  /**
   * 専用の秘密を読む。未設定のときに AUTH_SECRET へ倒すのは
   * NODE_ENV が development か test のときだけ（本番の設定漏れで fail-open にしない）。
   * 値は trim しない。空文字・空白だけは未設定。
   */
  export function readDedicatedSecret(
    env: Record<string, string | undefined>,
    name: "CF_SHARE_TOKEN_SECRET" | "CF_COLLAB_TICKET_SECRET",
  ): string | null;
  ```

  - `name` を 2 つの文字列のユニオンにし、任意の env 名を渡せないようにする。
  - 「設定済み」の判定は「文字列で、trim した長さが 0 でない」。返す値は trim 前の値。
  - フォールバックを許す `NODE_ENV` の一覧は、モジュール内の定数（`"development"`・`"test"`）にする。比べるのは env の値そのもの（trim・小文字化しない。Next と Jest が設定する値はこの 2 つの綴りのため）。
- `shareConfig.ts` の `tokenSecret` と `collabConfig.ts` の `ticketSecret` を `readDedicatedSecret` で読む。ほかの項目（D1・R2・WS origin・service secret）の読み方は変えない（空白だけの扱いもこのカードでは変えない）。
- ログは出さない。欠落時の扱いは、ほかの必須の env の欠落と同じ（`null` → 503 `not-configured`）。

### 移行の注意（文書に書く）

- 本番で `CF_SHARE_TOKEN_SECRET` を設定せず `AUTH_SECRET` のフォールバックで動かしていた場合、この変更のデプロイ後は共有 API が 503 になる。`CF_SHARE_TOKEN_SECRET` を設定する。
  - 新しいランダムな値にすると、既存の閲覧リンク（トークンの keyed hash を D1 に保存している）は無効になる。既存のリンクを残したい場合は、暫定として、いったん今の `AUTH_SECRET` と同じ値を `CF_SHARE_TOKEN_SECRET` に設定し、後で必ず別のランダムな値へ変えてリンクを発行し直す（同じ値のままにしない）。どちらにするかは運用者が決める。
- 本番で `CF_COLLAB_TICKET_SECRET` を設定していなかった場合、共同編集 API が 503 になる。共同編集は共有の設定（`CF_SHARE_TOKEN_SECRET` を含む）も必要なので、上の共有の移行も済ませること。新しいランダムな値を `CF_COLLAB_TICKET_SECRET` と Worker の `TICKET_SECRET` の両方に設定する。参加チケットは短命なので、値を変えても既存のデータには影響しない（接続中の参加者は再接続でチケットを取り直す）。Worker の `TICKET_SECRET` に `AUTH_SECRET` と同じ値を置いていた場合は、必ず新しい値へ変える。
- 専用の秘密を設定してもデプロイ後に共有 API・共同編集 API が 503 のままなら、秘密が実行環境に届いているか、ほかの必須の env（`CF_SHARE_*`・`CF_COLLAB_WS_ORIGIN`）が揃っているかを確かめる。`NODE_ENV` が `development`・`test` 以外なら `AUTH_SECRET` へは倒れない。
- 本番のホストで `NODE_ENV` を `development`・`test` にしない（フォールバックが効いてしまう）。

### テスト

- `dedicatedSecret.test.ts`（表の形）:
  - 専用の秘密があれば、`NODE_ENV` が `production`・`development`・`test`・未設定のどれでもその値を返す。前後に空白のある値はそのまま返す。
  - 専用の秘密が `undefined`・`""`・`"   "` のとき、`NODE_ENV` が `development`・`test` なら `AUTH_SECRET` を返す。
  - 同じく `NODE_ENV` が `production`・未設定・未知の値（`"staging"`・`"Production"`）なら `null`。
  - `AUTH_SECRET` も `undefined`・`""`・`"   "` なら、どの `NODE_ENV` でも `null`。
  - 2 つの名前（`CF_SHARE_TOKEN_SECRET`・`CF_COLLAB_TICKET_SECRET`）それぞれで、もう一方の専用の秘密を読まないこと。
- `shareConfig.test.ts`（既存のファイルに、`readShareEnvConfig` の import と、必須の `CF_SHARE_*` をすべてそろえたベース env を新設して足す）: ほかの必須 env がすべてある状態で、`NODE_ENV=production`・`CF_SHARE_TOKEN_SECRET` なし・`AUTH_SECRET` ありなら `null`、同じ env に `CF_SHARE_TOKEN_SECRET` を足すと `null` でない。`NODE_ENV=test` では `AUTH_SECRET` を `tokenSecret` に使う。
- `collabConfig.test.ts`: 既存のテストの `baseShareEnv` に `CF_SHARE_TOKEN_SECRET` を足し、既存のテストをフォールバックに頼らない形にする（`NODE_ENV` は足さない）。そのうえで新しいテストを足す。
  - 完了条件: `baseShareEnv`（`CF_SHARE_TOKEN_SECRET` あり）＋`CF_COLLAB_WS_ORIGIN`＋`AUTH_SECRET`＋`NODE_ENV=production` で `CF_COLLAB_TICKET_SECRET` なしなら `null`。同じ env に `CF_COLLAB_TICKET_SECRET` を足すと `null` でない。
  - `NODE_ENV=test` で `CF_COLLAB_TICKET_SECRET` なしなら、`AUTH_SECRET` を `ticketSecret` に使う（フォールバックの確認はこの新しいテストだけに持たせる）。
- route のテストは env に `CF_SHARE_TOKEN_SECRET` を明示しているので変えない。
- 変更の前に、新しいテストが今のコードで落ちることを確かめる（TDD の RED）。

### 文書

- 直す箇所は背景の一覧の全部。作業の最後に リポジトリ全体を `grep -rn --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=.worktrees --exclude-dir=superpowers --exclude-dir=.next "AUTH_SECRET" .` で、フォールバックを無条件に書いた記述が残っていないことを確かめる。
- `client/.env.example` の 2 行のコメントは「本番では必須。空のとき `AUTH_SECRET` を使うのは開発とテストだけ」の趣旨にする。

## 決めたこと

- フォールバックを許す条件は、カードの「`NODE_ENV === "production"` ではフォールバックしない」より狭い「`development` か `test` のときだけ許す」にした（L-044。未設定・未知の値で fail-open にしない）。
- 開発とテストのフォールバックは残す（ローカルで `AUTH_SECRET` だけで動かせる今の手順を壊さない）。
- 専用の秘密は trim しない（既存の値で作ったトークンのハッシュが変わらないように）。空白だけは未設定。
- 欠落時のログは足さない（ほかの必須 env の欠落と同じ扱い。リクエストごとに読むのでログが毎回出るのを避ける）。
- 移行の方針（既存の閲覧リンクを残すか）は運用者が決める。文書に両方の手順を書く。
