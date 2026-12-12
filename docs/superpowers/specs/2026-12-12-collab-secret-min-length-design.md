# 共同編集の共有秘密に最小長を課す（設計）

- かんばん: #118「セキュリティ[低] 共同編集の共有秘密に最小長を課す」
- 作成日: 2026-12-12

## 背景と現状

- 共同編集には、Worker と Next が同じ値を持つ共有秘密が 2 組ある。
  - チケット署名: Worker の `TICKET_SECRET` と Next の `CF_COLLAB_TICKET_SECRET`。
  - 管理 API・コールバックの Bearer 認証: Worker の `SERVICE_SECRET` と Next の `CF_COLLAB_SERVICE_SECRET`。
- **Worker 側**: `collab-worker/src/secret.ts:2-4` の `isUsableSecret` は「文字列で、`trim()` した長さが 0 より大きい」だけを見る。#98 で未設定・空・空白だけを拒否するようにしたが、最小長は外した（本番の秘密の長さが確認できなかったため）。呼び出し元と、使えないときの挙動は次のとおり。
  - `requireServiceAuth`（`collab-worker/src/CollabRoom.ts:92-99`）。`/rooms/:sessionId/*` の管理 API（seed・export・connections・destroy）の入口（`:165-167`）。使えないときは `service-secret-missing` をログに出して false を返し、呼び出し側が `401 Unauthorized` を返す。比較は `timingSafeEqualStr`（`:85-90`）で、長さが違えば即 false、同じ長さなら XOR の合算で比べる。
  - WebSocket のチケット認証（`:324-327`）。使えないときは `rejectUnauthenticated(session, "ticket-secret-missing")`（WS の close 4401。ドキュメントは `collab-worker/README.md:24-27`）。
  - `verifyCollabTicket`（`collab-worker/src/ticket.ts:62`）。使えないときは署名を計算せずに `null`。
  - 参加者削除の送信（`CollabRoom.ts:555-559`）と TTL 退避の送信（`:616-620`）。使えないときは送信せず `service-secret-missing` をログに出す。
- **Next 側**: 最小長の検査は無い。
  - `readCollabEnvConfig`（`client/src/server/collab/collabConfig.ts:35-50`）が `ticketSecret` を `readDedicatedSecret(env, "CF_COLLAB_TICKET_SECRET")` で読む（`client/src/server/secrets/dedicatedSecret.ts:19-33`。`trim()` が空なら未設定、値は trim しない）。`ticketSecret` が無ければ設定全体が `null` になり、各ルートが `notConfiguredResponse`（503 `not-configured`）を返す（`createCollabApiDeps.ts:35-52,61-65`）。
  - `serviceSecret` は `nonEmpty(env.CF_COLLAB_SERVICE_SECRET)`（`collabConfig.ts:23-27,48`。空文字だけを未設定にする）。`null` のとき、`/api/collab/evacuate`・`/api/collab/drop-participant` は 503（`evacuate/route.ts:18`、`drop-participant/route.ts:17`）、Worker へ向かう room クライアントは未実装のプレースホルダになる（`createCollabApiDeps.ts:21-33`）。
  - 値の使い手は、チケット署名の `issueCollabTicket`（`collabTicket.ts:30-`。HMAC-SHA256）、Worker 管理 API 呼び出しの `httpCollabRoomClient.ts`（`Authorization: Bearer`）、コールバックの検証 `authorizeCollabServiceSecret`（`collabServiceAuth.ts:7-17`。`timingSafeEqual`）。これらは秘密を引数で受け取り、秘密の読み出しは `collabConfig.ts` に集まっている。
- **開発とテストのフォールバック**: `CF_COLLAB_TICKET_SECRET` が空のとき、`NODE_ENV` が `development` か `test` なら `AUTH_SECRET` を使う（`dedicatedSecret.ts:1-2,27-32`、`docs/setup/share-setup.md:276`）。`CF_COLLAB_SERVICE_SECRET` にフォールバックは無い。
- **同期の仕組みが無い**: Worker と Next は別パッケージで互いに import できない。秘密の検査も別々に書かれている。
- **本番の秘密の長さは不明**: Cloudflare の Worker の秘密は書き込み専用で読み出せない。`wrangler` はこのセッションでログインしていない。`client/.env.local` には値が無い。Next のホスティングと本番の env も、リポジトリからは読み取れない。
- **Next のホスティングとデプロイ（リポジトリで確かめた範囲）**:
  - Worker は `collab-worker/package.json:10` の `deploy`（`wrangler deploy`）で手動デプロイする。`.github/workflows/ci.yml` は `client` の `npm run verify` と `collab-worker` のテストだけで、デプロイのジョブは無い。
  - Next は、`vercel.json`・`.vercel`・デプロイのワークフローが無く、`README.md`・`docs/setup/*.md` にもホスティング先の名前が無い。`share-setup.md` は「本番のホスト」の環境変数（`:394-426`）としか書いていない。**ホスティング先、env の設定場所、反映方法（再デプロイか再起動か）は不明**。運用者が確認する。

## 決めたこと

1. **本番の秘密の長さは不明で、短い可能性がある。誰もこのセッションでは読めない。** そのため、最小長の検査を実装して Pull Request まで出すが、**運用者が本番の秘密を確認（または再生成）するまでマージしない**。かんばんのカードは Review のままにする。`ROADMAP.md` の「現在地」には「実装は PR まで・本番の秘密の確認待ち（完了にしていない）」という状態の行を書き、完了の行は書かない。マージの停止は、文書の記述だけに頼らず、PR の形（下書き PR と本文の警告）・実装プランの終わり方・フローの状態の記録で強制する（要件 15）。`AGENTS.md` の開発フローは `pr-review-loop` の次に確認なしで `pr-merge` へ進むので、プランに明示の停止が無いと自動でマージされる。
2. **最小長は 32 文字**。長さの定義は `secret.trim().length >= 32`（UTF-16 のコード単位。バイト数ではない）。比較に使う値は今までどおり trim しない（前後の空白を含めて、そのまま署名と Bearer に使う）。空白で水増しした 31 文字（例: 31 文字 + 空白）は、trim 後の長さが 31 なので拒否される。
   - `openssl rand -base64 32` は 44 文字、`openssl rand -hex 32` は 64 文字なので、どちらも満たす。
   - 理由: 32 バイト（256 ビット）相当の乱数を base64 / hex にすると 32 文字を超える。HMAC-SHA256 の鍵の長さの目安に合う。32 文字未満の英数字でも総当たりは現実的でないが、カードの例（32 文字以上）に従い、`README` の推奨の作り方（`openssl rand -base64 32`）と揃える。
   - 文字種の検査・エントロピーの推定はしない（長さだけ。人が選んだ弱い 32 文字は防げないことを docs に書く）。
3. **ルールの置き場所は、パッケージごとに 1 つの定数と関数**。
   - Worker: `collab-worker/src/secret.ts` に `MIN_SECRET_LENGTH = 32` を置き、`isUsableSecret` の条件に含める。呼び出し元は今のまま（5 か所）で、すべて fail-closed に倒れる。
   - Next: 新規の `client/src/server/collab/collabSecret.ts` に次を置く。
     - `MIN_COLLAB_SECRET_LENGTH = 32`。
     - `type CollabSecretName = "CF_COLLAB_TICKET_SECRET" | "CF_COLLAB_SERVICE_SECRET" | "AUTH_SECRET"`（ログに出してよい名前の許可リスト。任意の文字列を渡せない形にして、名前の引数から値がログに漏れないようにする）。
     - `readCollabSecret(value: string | undefined, name: CollabSecretName): string | null`。`trim()` が空（未設定・空・空白だけ）なら、警告を出さずに `null`。`trim()` 後の長さが 32 未満なら、警告を出して `null`。足りていれば値を trim せずに返す。
     - 警告済みの名前の状態は、`collabSecret.ts` のモジュール内の `Set<CollabSecretName>` に持つ（1 プロセスにつき名前ごとに 1 回）。テスト用に `resetCollabSecretWarnings()` を export して、この `Set` を空にする。
     - `collabConfig.ts` の `ticketSecret` と `serviceSecret` の両方がこれを通る。`readDedicatedSecret` は短い専用の秘密もそのまま返す（長さを見ない）ので、長さの検査とログは `collabConfig.ts` が新しいヘルパーで行う。`readDedicatedSecret` 自体には最小長を入れない（`CF_SHARE_TOKEN_SECRET` と共有のヘルパーで、対象外。下記）。
     - `ticketSecret` の読み出し: `readDedicatedSecret` の結果が `null` なら設定全体を `null`（今までどおり）。値があれば、その値が `env.CF_COLLAB_TICKET_SECRET` と同じ文字列なら名前は `CF_COLLAB_TICKET_SECRET`、そうでなければ `AUTH_SECRET` フォールバックで読んだ値なので名前は `AUTH_SECRET` として、`readCollabSecret` に渡す。
   - 低レベルの関数（`issueCollabTicket`・`authorizeCollabServiceSecret`・`createHttpCollabRoomClient`）は変えない。秘密を引数で受け取る形のまま、設定の境界（`collabConfig.ts`）で検査する。これらは短い秘密のテスト値を多くのテストが使っており、変えると影響が大きい。
   - **2 つの定数を同期させる方法**: パッケージをまたぐ import はできないので、各パッケージのテストで `toBe(32)` を固定し、定数の隣のコメントに「相手側のファイル名と同じ値にする」と書く。値を変えるときはどちらかのテストが落ちて、気付く形にする（自動の突き合わせは作らない）。
4. **開発とテストにも同じルールを適用する（`NODE_ENV` で分けない）**。
   - 理由: 規則が 1 つなら、本番だけ通らない・開発では通る、という差が出ない。`NODE_ENV` で緩めると、`NODE_ENV` の設定ミスが検査の迂回になる（`docs/setup/share-setup.md:276` が既に警告している経路）。
   - `AUTH_SECRET` へのフォールバックは `development`・`test` で残るが、フォールバックした値にも最小長を課す。開発で `AUTH_SECRET` が 32 文字未満なら、共同編集 API は 503 になる。このときのログの名前は、**実際に読んだ変数の名前 `AUTH_SECRET`**（`CF_COLLAB_TICKET_SECRET` の代替という書き方はせず、直すべき変数そのもの）にする。`CF_COLLAB_TICKET_SECRET` が短いまま設定されている場合は、`AUTH_SECRET` へ倒れず、名前は `CF_COLLAB_TICKET_SECRET`。`AUTH_SECRET` は `share-setup.md:394` で「十分な長さの乱数」と書かれており、`openssl rand -base64 32`（44 文字）で作れる。
   - 費用（フィクスチャの更新。実際のテストファイルから数えた）:
     - **Worker 側は 6 ファイル・秘密のリテラル 9 個と `secret.test.ts` の表 2 行**。`CollabRoom.test.ts` の冒頭の 2 定数（`SERVICE_SECRET = "service"`・`TICKET_SECRET = "ticket"`）、`CollabRoomEmptyUpdate.test.ts` の 2 個（`TICKET_SECRET: "ticket"`・`SERVICE_SECRET: "service"`）、`index.test.ts` の 2 個（`SERVICE_SECRET: "service"`・`TICKET_SECRET: "ticket"`）、`ticket.test.ts` の 2 個（`"shared-ticket-secret"`、2 つの `describe` に 1 つずつ。20 文字で、`verifyCollabTicket` が `isUsableSecret` を通るので変更が必要）、`ticketInterop.test.ts` の 1 個（`"interop-secret"`）、`secret.test.ts` の表（`["service", true]` を 32 文字以上へ、`[" padded ", true]` を false 側へ）。`ticket.test.ts` の `"real-secret"`（`issueCollabTicket` の署名用だけ）、`CollabRoom.test.ts` の `"other-secret"`（拒否される側の署名用）、`participantDrop.test.ts` の `"svc"` は低レベルの関数にしか渡らないので変更しない。
     - **Next 側は 2 ファイル**。`collabConfig.test.ts` の 7 テスト・11 か所: `baseShareEnv.AUTH_SECRET: "auth-secret"`（`:9`。11 文字。フォールバックのテストが使う）、`CF_COLLAB_TICKET_SECRET: "ticket"` の入力が 6 か所（`:24,32,41,52,71,81`）、`CF_COLLAB_SERVICE_SECRET: "svc"` の入力が 1 か所（`:43`）、期待値が 3 か所（`:45` の `"svc"`、`:73` の `"ticket"`、`:93` の `"auth-secret"`）。`routes.test.ts` は `configuredEnv` の 2 個の値（`"test-ticket-secret"` 18 文字、`"test-service-secret"` 19 文字。期待値は `configuredEnv` を参照するので値だけ変えればよい）。
     - **`dedicatedSecret.test.ts` は変更しない**（最小長は `readDedicatedSecret` に入れないので、短い専用の秘密が今までどおり返ることを、そのテストが引き続き保証する）。
     - いずれも定数への置き換えで済み、安い。低レベルの関数のテスト（`collabTicket.test.ts`・`httpCollabRoomClient.test.ts`・`memoryCollabRoomClient.test.ts`・`collabService.test.ts`・`createCollabRoomClientFromConfig.test.ts`）は設定の境界を通らないので、変更しない。
5. **エラーの出し方**。
   - 呼び出し側（認証なし）には、短い・未設定を区別しない。Worker は今の「未設定」と同じ応答（管理 API は 401、WS は 4401、送信はしない）。Next は今の「未設定」と同じ 503 `not-configured`。
   - サーバー側のログでは区別する。Worker は、`service-secret-missing`（未設定・空）に加えて `service-secret-too-short`、`ticket-secret-missing` に加えて `ticket-secret-too-short` を出す。Next は設定の読み出し（`readCollabSecret`）で、環境変数の名前だけを `console.warn` で 1 プロセスにつき名前ごとに 1 回出す（例: `collab-secret-too-short CF_COLLAB_SERVICE_SECRET`。名前は `CollabSecretName` の 3 つのどれか。`AUTH_SECRET` フォールバックが短いときは `AUTH_SECRET`）。空・空白だけ（未設定扱い）は警告しない。**値も長さもログに出さない**（長さは定数 32 と、「足りない」ことで十分で、実際の長さは攻撃者にも運用者にも不要）。
   - 理由: 運用者は 503・401 の原因が「短い」と分かれば直せる。応答の違いは認証前の相手に設定の状態を教えるので出さない（L-085）。
   - Worker の判定は `secretUnusableReason(secret): "missing" | "too-short" | null` を新設し、`isUsableSecret` は `reason === null` を返す形にする。呼び出し元はログの文字列を理由で分ける。
6. **比較は変えない**。Worker の `timingSafeEqualStr` と Next の `timingSafeEqual` は今のまま。長さの検査は設定の読み出し（比較より前）で行い、比較の前後に新しい分岐を入れない。
7. 却下した案:
   - **`NODE_ENV=production` のときだけ検査する**: 上の理由（迂回の経路が増える）。
   - **短い秘密を警告だけにして受け入れる**: カードの完了条件（拒否するテスト）を満たさない。
   - **`readDedicatedSecret` に最小長を入れる**: `CF_SHARE_TOKEN_SECRET` の挙動が変わり、カードの範囲を超える。
   - **本番の秘密を確認できるまで実装しない**: 確認の手段が無く、実装を止めると他の作業も止まる。実装と PR は進め、マージだけを確認の後にする（決めたこと 1）。

## 要件

1. Worker: `isUsableSecret` は、文字列で、`trim()` した長さが 32 以上のときだけ true を返す。`undefined`・`null`・数値・空・空白だけ・31 文字は false。32 文字は true。前後に空白を足して `trim()` 後に 31 文字のままのものは false。
2. Worker: `SERVICE_SECRET` が 31 文字のとき、管理 API（seed・export・connections・destroy）はすべて 401 を返す。正しい `Bearer` ヘッダ（31 文字の同じ値）を付けても 401。32 文字では、正しいヘッダで通り、間違ったヘッダでは 401。ログは `service-secret-too-short`。
3. Worker: `TICKET_SECRET` が 31 文字のとき、31 文字の同じ値で署名したチケットでも、WS 認証は 4401 で閉じ、ログは `ws-auth-failed reason=ticket-secret-too-short`。32 文字では、そのチケットで認証できる。`verifyCollabTicket` は 31 文字の秘密で `null`、32 文字で通る。
4. Worker: `SERVICE_SECRET` が 31 文字のとき、参加者削除の送信と TTL 退避の送信は行われず（`fetch` が呼ばれない）、ログは `service-secret-too-short`。TTL 退避は（`ARTIFACT_EVACUATE_URL` があっても）Durable Object の storage への保存（`evacuate-stored`）に回る。取り出す API は無い（`collab-worker/README.md`）ので、実質的に失われる（リスクと緩和）。
5. Worker: 未設定・空・空白だけのときの既存の挙動とログ（`service-secret-missing`・`ticket-secret-missing`）は変えない。
6. Next: `readCollabEnvConfig` は、`CF_COLLAB_TICKET_SECRET` が 31 文字なら（`AUTH_SECRET` が 32 文字以上でも）`null` を返す（未設定と同じ。短い値の後に `AUTH_SECRET` へは倒れない）。32 文字なら `ticketSecret` にその値をそのまま入れる。
7. Next: `CF_COLLAB_SERVICE_SECRET` が 31 文字なら `serviceSecret` は `null`（未設定と同じ）。32 文字なら値をそのまま入れる。`/api/collab/evacuate`・`/api/collab/drop-participant` は 31 文字で 503 `not-configured`、ハンドラは呼ばれない。
8. Next: `NODE_ENV` が `development`・`test` のときも同じ検査をする。`AUTH_SECRET` へのフォールバックの値が 31 文字なら `ticketSecret` は得られず、設定は `null`。32 文字以上なら使える。このときのログの名前は `AUTH_SECRET`（`CF_COLLAB_TICKET_SECRET` ではない）。`CF_COLLAB_TICKET_SECRET` が 31 文字で設定されていれば、名前は `CF_COLLAB_TICKET_SECRET`。
9. Next: 前後に空白を足して `trim()` 後に 31 文字の値は拒否する。32 文字の値に空白が付いている場合は、trim しない値をそのまま返す（今までと同じ）。
10. Next: 短い秘密のとき、環境変数の名前（`CF_COLLAB_TICKET_SECRET`・`CF_COLLAB_SERVICE_SECRET`・フォールバックのときは `AUTH_SECRET`）だけを含むログを 1 プロセスにつき名前ごとに 1 回出す。ログに値・長さを含めない。未設定・空・空白だけでは出さない。`resetCollabSecretWarnings()` で警告済みの状態を戻せる。応答は未設定と同じ 503 で、本文に「短い」を示す語を含まない。
10-2. Next: **挙動の変更**。`CF_COLLAB_SERVICE_SECRET` が空白だけ（例: `"   "`）のとき、今は `nonEmpty` が「空文字だけ」を未設定にするので、空白だけの値が `serviceSecret` として受け入れられる。新しい検査では `trim()` が空なので `null`（未設定と同じ）になり、`/api/collab/evacuate`・`/api/collab/drop-participant` は 503 になる。`CF_COLLAB_WS_ORIGIN` 用の `nonEmpty` は変えない。
11. 2 つのパッケージの最小長の定数が 32 であることを、それぞれのテストで固定する。
12. 既存の低レベルの関数（`issueCollabTicket`・`authorizeCollabServiceSecret`・`createHttpCollabRoomClient`・メモリ room クライアント）の挙動と、`CF_SHARE_TOKEN_SECRET` の挙動は変えない。
13. ドキュメントは、最小長（32 文字）、推奨の作り方（`openssl rand -base64 32`）、運用者の確認・更新の手順を、実装と同じ変更で更新する。
14. `ROADMAP.md` には、完了の行ではなく、「実装は PR まで・本番の秘密の確認待ち（完了にしていない）」という状態の行を書く。この行には解除条件も書く（要件 15）。
15. **マージ禁止の関門**（L-7705）。実装後の流れが `pr-merge` へ自動で進まないようにする。
    - PR は下書きで作る（`gh pr create --draft`）。本文の先頭に、目立つ注意として「本番の秘密の確認まで マージ禁止」を書き、解除する手順（運用者の手順 6）を指す。
    - 実装プランの最後のタスクは、PR のレビューループ（`pr-review-loop`）を終えたところで終わる。`pr-merge`・`review-digest` 以降へは進めない。プランに「到達できない・確認できないときは、マージせず未完了として報告する」を、他の停止条件と同列に書く。
    - フローの状態（`.claude/dev-flow/state.json`）に、停止した地点（`pr-merge` の手前で、本番の秘密の確認待ち）を記録する。`completed` に `pr-merge` を入れない。
    - `ROADMAP.md` の状態の行に、解除条件を書く: 運用者が両側（Worker と Next）の 2 組の秘密がどちらも 32 文字以上であることを確認する、または手順に従って再生成する。解除は、運用者がこの条件を確認して、下書きを解除してマージを判断する。
16. **境界のテストを空にしない**。31 文字と 32 文字の対は、定数ではなくリテラル `"a".repeat(31)` と `"a".repeat(32)` で書く。対の 2 つは長さだけが違い、ほかは同じにする（同じ秘密から作った署名・Bearer、同じリクエスト）。定数が 32 であることを確かめるテストだけでは、境界の証拠として認めない。

## 運用者の手順（本番の秘密の確認と更新）

秘密の値は、リポジトリ・ログ・チャット・画面共有に出さない。長さの確認も、値を表示せず長さだけを表示する。

1. **今の長さを確かめる（できる範囲で）**。Worker の秘密は読み出せない（`npx wrangler secret list` は名前だけ）。Next の env は、ホスティング先の画面か、実行環境のシェルで `printf %s "$CF_COLLAB_TICKET_SECRET" | wc -c`（長さだけ）で確かめる。ホスティング先と方法は不明なので、運用者が決める。Worker 側の長さは確かめられないので、**確認できなければ再生成する**。
2. **再生成する場合**。ペアごとに新しい値を 1 つ作り、**両側に同じ値**を入れる。
   ```bash
   openssl rand -base64 32   # 44 文字。チケット用と管理 API 用で別々に 1 回ずつ実行する
   ```
   2 つの秘密には別の値を使う（`AUTH_SECRET`・`CF_SHARE_TOKEN_SECRET` とも別）。値の前後に改行や空白を入れない（貼り付けの末尾の改行に注意。Next と Worker で値が食い違う原因になる）。
3. **更新の順序（両側が食い違う時間を短くする）**。ペアごとに、先に Next 側の新しい値を「準備」し（ホスティング先に設定するが、反映は後。反映の仕方は不明）、次に Worker の秘密を更新し、すぐに Next を反映する。
   ```bash
   cd collab-worker
   npx wrangler secret put TICKET_SECRET     # プロンプトに新しい値を貼る
   npx wrangler secret put SERVICE_SECRET
   ```
   - 先にチケット（`TICKET_SECRET` / `CF_COLLAB_TICKET_SECRET`）、次に管理 API（`SERVICE_SECRET` / `CF_COLLAB_SERVICE_SECRET`）の順にする。チケットの食い違いは影響が小さい（下記）ので、手順に慣れてから管理 API を更新する。**管理 API の秘密（`SERVICE_SECRET` / `CF_COLLAB_SERVICE_SECRET`）は、共同編集の参加者がいない時間帯に更新する**（下記の退避の損失を避けるため）。食い違いの時間は、準備を先に済ませて、できるだけ短くする。
4. **食い違いの間に起きること**。
   - チケット: Next が発行した参加チケットを Worker が拒否する。**新しい接続・再接続が 4401 で閉じる**（チケットの有効期限は 60 秒）。すでに認証済みの接続には影響しない（確認済み: `CollabRoom.ts` のチケットの検証は `!session.authed` の接続だけで走り、認証後に再認証する経路は無い。確立済みの接続は食い違いの間も動き続け、失敗するのは新規の接続と再接続だけ）。両側が揃った後は、クライアントの再接続でチケットが再発行され、回復する。
   - 管理 API: Next → Worker の seed・export・connections・destroy が 401 で失敗する（共同編集の開始・終了が失敗する）。Worker → Next の参加者削除（drop-participant）も 401 で失敗する。
   - **TTL 退避は、食い違いの間は編集が失われる**。`evacuateAndDestroy` は、`SERVICE_SECRET` が使える（Worker 側が 32 文字以上）ときは Next へ `fetch` する。Next は、Bearer が食い違えば 401 を、Next 側の秘密が使えない（未設定・32 文字未満）ときは 503 を返す（`evacuate/route.ts:18`）。どちらの失敗でも、Worker は `evacuate-failed` をログに出すだけで、何も保存せず、再試行もせずに、そのままルームを破棄する（`destroyRoom("room-ttl")`）。storage に保存する経路（`evacuate-stored`）に入るのは、秘密が使えない（未設定・短い）ときか、送信先 URL が無いときだけで、食い違い（Worker の秘密は使えるが Next と一致しない）では入らない。したがって、そのルームの未保存の編集は失われる。
   - この退避は、**最後の接続が閉じてから 5 分後（`COLLAB_EMPTY_ROOM_TTL_MS`）に、操作と関係なく自動で動く**（再接続猶予の 2 分は数えず、生きた接続が 0 になった時点から 5 分）。「終了操作をしない」ことでは防げない。
   - 緩和: 管理 API の秘密は、参加者がいない時間帯に更新し、食い違いの時間を最短にする。いま参加者がいるルームを調べる運用の道具は無い（`connections` の管理 API は sessionId を指定する個別の確認で、一覧ではない）。そのため、参加者がいないことは、事前の周知、利用の少ない時間帯の選択、Worker のログ（`wrangler tail`）で接続の有無を見ることで確かめるしかなく、**確実に保証する手段は無い**。
5. **新しいコードのデプロイは、両側が 32 文字以上になってから**行う。順序は、(a) 両側の秘密を更新して反映、(b) 共同編集が動くことを確認（セッションの作成・参加・退避）、(c) Worker を `npm run deploy`、Next をホスティング先の手順でデプロイ、(d) もう一度確認。先に新しいコードを出すと、短い秘密のままの側で共同編集が止まる（Next は 503、Worker は 401・4401）。
6. **確認**。Worker の新しいコードで WS が 4401 になっていない（短ければ 4401 になる）、Next の `/api/collab/*` が 503 になっていないことを確かめる。Worker のログに `service-secret-too-short`・`ticket-secret-too-short` が出ていない。これらが確認できたら、運用者が下書きの Pull Request を解除してマージし、カードの完了を判断する。**この手順 6（と手順 1〜2 の長さの確認または再生成）が、マージ禁止の関門を解除する条件**（要件 15）。
7. **本番が短い秘密のままデプロイされてしまった場合の復旧**。次の症状は、秘密が短いことを疑う手がかり: Worker のログの `service-secret-too-short`・`ticket-secret-too-short`、Next の共同編集 API（`/api/collab/*`）の 503、Worker の 401（管理 API）・WS の 4401。まず秘密の食い違いと長さを疑う。復旧は 2 つの経路がある。
   - **経路 A（秘密を直す）**: 両側に 32 文字以上の新しい値を入れる（ペアごとに同じ値。手順 2・3）。
   - **経路 B（コードを戻す）**: Worker は `cd collab-worker && npx wrangler rollback` で前のバージョンへ戻す。Next は前のビルドを再デプロイする（Next のホスティング先は、リポジトリからは分からない。運用者が確認する）。
   - **選び方**: 急ぐなら、先に Worker のコードを戻す（コマンド 1 つ）。Worker が短い `SERVICE_SECRET` のままだと、最後の接続が閉じてから 5 分後の TTL 退避が Durable Object の storage にしか保存されず、取り出す API が無いので編集が失われる（リスクと緩和）。コードを戻して止血してから、経路 A で秘密を直し、新しいコードを出し直す。急がないなら、経路 A だけでよい。どちらの経路でも、両側を同じ値にする。

## 対象外

- **`CF_SHARE_TOKEN_SECRET`**（閲覧トークンの keyed hash）: カードの対象は共同編集の 2 組の秘密。`readDedicatedSecret` を共有しているが、最小長を入れると既存の閲覧リンクの扱いに影響する可能性があり、別カードで扱う。
- **`AUTH_SECRET`**（Auth.js のセッション署名）: Auth.js が管理する。共同編集のフォールバックとしては最小長の検査を通す（決めたこと 4）が、`AUTH_SECRET` 自体への検査は入れない。
- 秘密の文字種・エントロピーの検査、秘密のローテーションの自動化、複数の鍵（旧鍵を許す猶予期間）の対応: 別の論点。
- 本番の秘密の長さの確認・再生成そのもの: 運用者の作業（このセッションでは不可能）。
- Next のホスティング先・デプロイ方法のドキュメント化: 不明のまま。別途、運用者の確認の後で扱う。
- 低レベルの関数（`issueCollabTicket` など）への検査の追加。

## テスト方針

- TDD: 実装より先に、次のテストを書き、RED（31 文字がまだ通る）を確かめる。
- **Worker**（`collab-worker/tests/`、`npm test`）:
  - `secret.test.ts`: `isUsableSecret` の真偽表を更新する。31 文字は false、32 文字は true、前後の空白で水増しした 31 文字は false、既存の `" padded "` は false に変える。`MIN_SECRET_LENGTH` が 32（要件 11）。`secretUnusableReason` の戻り値（`"missing"`・`"too-short"`・`null`）。
  - `CollabRoom.test.ts`: 「秘密が使えないとき」の節（`:593-`）に、31 文字のケースを足す。管理 API 4 つ（seed・export・connections・destroy）が正しいヘッダでも 401 で、32 文字では通る（要件 2）。WS 認証が 31 文字で 4401、32 文字で通る（要件 3）。参加者削除・TTL 退避が送られない（要件 4）。ログの文字列（`*-too-short`）を確かめる。既存の `undefined`・`""`・`"   "` のケースは、ログが `*-missing` のまま変わらないことを確かめる（要件 5）。
  - `ticket.test.ts`: `verifyCollabTicket` が 31 文字で `null`、32 文字で通る。
  - **境界の書き方**（要件 16）: 31 文字と 32 文字は `"a".repeat(31)` と `"a".repeat(32)` のリテラルで書き、`MIN_SECRET_LENGTH` を使って作らない。対の 2 つは長さだけが違い、署名・Bearer は同じ秘密から作って、リクエストも同じにする（秘密の長さの違いだけが結果の差になる）。`MIN_SECRET_LENGTH` が 32 であることを確かめるテストだけでは、境界のテストとして認めない。
  - **ログに秘密を出さないテスト**（L-027）: 短い理由（`service-secret-too-short`・`ticket-secret-too-short`）を出すすべての経路で、ログに渡された引数が、秘密の値も実際の長さ（数値でも文字列でも）も含まないことを確かめる。経路は、管理 API の 4 つ（seed・export・connections・destroy）、WS のチケット認証、参加者削除の送信、TTL 退避の送信。秘密には判別しやすい値（例: `"a".repeat(31)`）を使い、ログの引数を JSON にした文字列に、その値と `"31"` が含まれないことを見る（定数 32 は出してよい）。
  - フィクスチャの更新（9 個のリテラルと表 2 行。決めたこと 4 の費用の内訳）: `CollabRoom.test.ts`（冒頭の 2 定数）、`CollabRoomEmptyUpdate.test.ts`（2）、`index.test.ts`（2）、`ticket.test.ts`（`"shared-ticket-secret"` の 2）、`ticketInterop.test.ts`（1）、`secret.test.ts`（表）の短い秘密を 32 文字以上に置き換える。`"real-secret"`・`"other-secret"`・`participantDrop.test.ts` の `"svc"` は変えない。
- **Next**（`client`、`npm run verify` を含む）:
  - 新規 `client/src/server/collab/__tests__/collabSecret.test.ts`: `readCollabSecret` の境界（31・32・undefined・空・空白だけ・trim 後 31 文字になる水増し・32 文字 + 空白は trim しない値を返す）と、定数が 32（要件 11）。警告は、短いときだけ名前つきで 1 回（同じ名前を 2 回呼んでも 1 回、別の名前は別に 1 回）、未設定・空・空白だけでは出ない。各テストの前に `resetCollabSecretWarnings()` を呼ぶ。
  - 境界は要件 16 に従う。`collabSecret.test.ts`・`collabConfig.test.ts`・`routes.test.ts` の 31/32 の対は、`"a".repeat(31)` と `"a".repeat(32)` のリテラルで書き、定数から作らない。対は長さだけが違う。
  - `collabConfig.test.ts`: `CF_COLLAB_TICKET_SECRET` 31 文字で `null`（`AUTH_SECRET` が長くても。要件 6）、32 文字で使える。`CF_COLLAB_SERVICE_SECRET` 31 文字で `serviceSecret: null`、32 文字で使える（要件 7）。`NODE_ENV=test` の `AUTH_SECRET` フォールバックが 31 文字で `null`、32 文字で使える（要件 8）。ログに名前だけが出て、値・長さが出ない（要件 10。`console.warn` をスパイして、渡された引数に秘密の値の文字列が含まれないことを確かめる。`beforeEach` で `resetCollabSecretWarnings()` を呼ぶ）。`AUTH_SECRET` フォールバックが 31 文字なら名前は `AUTH_SECRET`、`CF_COLLAB_TICKET_SECRET` が 31 文字なら名前は `CF_COLLAB_TICKET_SECRET`（要件 8）。`CF_COLLAB_SERVICE_SECRET` が空白だけ（`"   "`）のとき `serviceSecret` が `null`（要件 10-2。今は受け入れられていた値）。既存の 7 テスト・11 か所のリテラル（`AUTH_SECRET` のフィクスチャ 1、`CF_COLLAB_TICKET_SECRET` の入力 6、`CF_COLLAB_SERVICE_SECRET` の入力 1、期待値 3）を 32 文字以上に更新する。
  - `client/src/server/secrets/__tests__/dedicatedSecret.test.ts`: **変更しない**（短い専用の秘密を `readDedicatedSecret` が返すことは、最小長を入れない根拠として残る）。
  - `routes.test.ts`（`client/src/app/api/collab/__tests__/`）: `configuredEnv` の 2 つの値を 32 文字以上に更新する。`CF_COLLAB_SERVICE_SECRET` が 31 文字のとき、evacuate・drop-participant が 503 でハンドラが呼ばれない（既存の「空」のテスト `:95-103` の隣）。ticket 秘密が 31 文字のとき、全ルートが 503（要件 7）。
- Worker は `collab-worker` で `npm test` と型チェック、Next は `client` で `npm run verify` を通す。
- 本番の秘密の長さの確認は、自動テストでは確かめられない。完了条件の「本番の秘密が条件を満たしていることを確認済み」は、運用者の確認の後に、かんばんと `ROADMAP.md` に記録する。

## 更新するドキュメント（実装時）

- `collab-worker/README.md`（`:15-34`）: 秘密の表に「32 文字以上」を足し、推奨の作り方（`openssl rand -base64 32`）を「例」ではなく推奨に揃える。fail-closed の説明に「短い場合も同じ」と、ログの `service-secret-too-short`・`ticket-secret-too-short` を足す。
- `docs/setup/share-setup.md`: `:259-260` の表と `:261-265` のコマンドの近くに、最小長・生成コマンド・「両方で同じ値」・「2 つの秘密は別の値」を足す。`:276` の段落に、`AUTH_SECRET` のフォールバックにも最小長がかかることを足す。`:278-283` の移行の注意に、短い秘密の運用者の手順（上の節の要約）を足す。`:421-424` の表の 2 行に「32 文字以上」を足す。
- `client/.env.example`（`:33-40` のコメント）: 32 文字以上と生成コマンドを足す。
- `docs/architecture/overview.md`（`:1232`・`:1243` 付近の専用の秘密・共同編集の設定の説明）と `docs/specifications/features.md`（`:3857` 付近）: 最小長と、短い秘密は未設定と同じ fail-closed になることを足す。実装時に `grep -n "isUsableSecret\|SERVICE_SECRET"` で記述の場所を確かめて揃える。
- `README.md`: 共同編集の秘密の記述が無いことを確かめる（現状は該当なし）。
- `ROADMAP.md`（「現在地」）: #118 の行を、「実装は PR まで・本番の秘密の確認待ち（完了にしていない）」として書く。チェックボックスは付けない。「最終更新」の日付を更新する。

## 適用する知見

- L-002: 「無い」「失敗」を「空」として扱い保護をすり抜ける（短い値の後に `AUTH_SECRET` へ倒さない。要件 6）。
- L-044: 受け付けない入力が黙ってフォールバックに流れる（短い秘密を警告だけで受け入れない。決めたこと 7）。
- L-462: 設定漏れで認証が迂回される（`NODE_ENV` で検査を緩めない。決めたこと 4）。
- L-017 / L-031 / L-029: 秘密を含む値をログ・報告に出さない（ログに名前だけ、値と長さは出さない。調査で値を表示しない）。
- L-027: 秘密の漏洩を確かめるテストが一部の失敗経路だけを通す（ログのテストを、すべての呼び出し経路（管理 API・WS・2 種類の送信・Next の 2 つの秘密）で通す。Worker 側にも同じテストを置き、値と実際の長さを含まないことを確かめる）。
- L-085: 認証の失敗が存在・設定の手がかりを与える（応答は未設定と同じにして、「短い」を応答で区別しない）。
- L-1004: 秘密を平文の環境変数に載せ、設定閲覧権限で読まれる（運用手順で、値を表示・貼り付ける場所に注意を書く。値そのものを書かない）。
- L-7705: 手動の本番作業に到達できない場合の停止分岐が実装プランに無く、未実施のまま完了として進む（プランの終わりを PR のレビューループまでにして `pr-merge` へ進めず、下書き PR と状態の記録で止める。要件 15）。
- docs・ROADMAP の同期: 実装と同じ変更でドキュメントと `ROADMAP.md` を更新し、**未確認の本番の条件を完了にしない**（`AGENTS.md` の「実装していない項目は完了にしない」）。該当する専用の知見 ID は見つからなかったので、ID は挙げない。

## リスクと緩和

- **本番の秘密が短いままデプロイすると、共同編集が止まる**（Worker は 401・4401、Next は 503）。緩和: 運用者が確認・更新するまで Pull Request をマージしない（決めたこと 1）。下書き PR・本文の警告・プランの停止・状態の記録で強制する（要件 15）。手順（復旧を含む）を `docs/setup/share-setup.md` に置く。
- **更新の間の食い違い**: チケットの拒否（新規・再接続だけ。確立済みの接続は影響しない）と、管理 API の失敗が起きる。管理 API の秘密の食い違いの間に TTL 退避が走ると、401 で失敗してルームが破棄され、未保存の編集が失われる（再試行なし）。緩和: 手順の順序、管理 API の秘密は参加者がいない時間帯に更新、食い違いの時間を最短にする（運用者の手順 3・4）。参加者がいないことを保証する手段は無い。
- **新しいコードが、短い `SERVICE_SECRET` のままの Worker にデプロイされる**: Worker は秘密を使えないと判断し、TTL 退避は Durable Object の storage への保存（`evacuate-stored`）に回る。`collab-worker/README.md` のとおり取り出す API は無いので、実質的に失われる。これが、**本番の秘密が確認されるまで Pull Request をマージ・デプロイしてはいけない**理由の 1 つ（決めたこと 1）。
- **値の末尾の改行・空白による食い違い**: 長さは満たしても Next と Worker で値が一致しない可能性がある。緩和: 手順 2 の注意、更新後の動作確認（手順 5・6）。実装は値を trim しないので、どちらかが trim すると食い違う点は既存の挙動のまま。
- **2 つの定数の食い違い**: 緩和: 各パッケージのテストで 32 を固定し、コメントで相手を指す（決めたこと 3）。
- **開発環境の `AUTH_SECRET` が短いと共同編集が 503 になる**: 緩和: `share-setup.md` と `.env.example` に 32 文字以上を明記し、Next のログに名前を出す。
- **Next のホスティングが不明なため、手順の「反映」の部分が具体的でない**: 緩和: 不明と明記し、運用者が確認する。分かった後に `share-setup.md` へ追記する（対象外）。
- **ログの追加がレートの高い経路で多くなる**: Worker の `logSafe` は呼び出しごとに出る（既存の `service-secret-missing` と同じ頻度）。Next は 1 プロセス 1 回に抑える。
