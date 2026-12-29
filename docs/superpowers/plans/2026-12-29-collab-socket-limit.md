# 利用者ごとの同時接続に上限を設ける実装計画

**目的**　[かんばん #213](https://scrum-board-ajs5phscdq-an.a.run.app/items/213?project=5) の同時接続上限を Worker で強制する。[設計](../specs/2026-12-29-collab-socket-limit-design.md) のとおり、利用者枠とソケット数を別々に扱う。

**構成**　TypeScript、Durable Objects、Jest。認証後の同期的な判断を既存の接続管理に集約し、テスト用クライアントも同じ規則に従う。

## Global Constraints

- ルームごと、認証された利用者ごとに 4 本まで。リンクやチケットによらず集計する（L-1492）。通常の 2 タブとその再接続を許す（L-049）。管理用の人数は従来のまま。
- 超過は新しい接続だけを拒否し、既存の 429 と 4429 を使う。認証経路から検証する（L-7820）。認証待ちの上限、猶予、配信、送信レートを変えない。
- 既存の設計とテストを参照し、テスト失敗を先に確認する。実装者はコミットせず、レビュー後に設計・接続制御とそのテスト・履歴を分けて記録する。

## Review Focus

1. 上限に達した際も既存接続は維持され、拒否した接続の終了で空きが増えず、他の参加者の猶予切れ通知が滞らないこと。
2. 同じ利用者の部分切断、全切断、猶予内の復帰を区別し、他の利用者の枠に影響しないこと。

### Task 1: 認証済みの接続数を制限する

**Files**　`collab-worker/src/{constants,roomCore}.ts`、`collab-worker/tests/{roomCore,CollabRoom}.test.ts`、`collab-worker/README.md`、`client/src/server/collab/` の `collabRoomClient.ts`、`testing/memoryCollabRoomClient.ts`、`__tests__/memoryCollabRoomClient.test.ts`、`client/src/domain/collab/__tests__/collabRoomPolicy.sync.test.ts`。

**Interfaces**　両パッケージに `export const COLLAB_MAX_SOCKETS_PER_USER = 4` を設ける。`connect(userId: string): RoomConnectResult` とクライアントの既存の戻り値型は維持する。

- [x] `client/AGENTS.md`、同梱の Next.js テストガイド、既存の接続・認証テストを読む。単体テストで 4 回の成功、5 回目の `{ok:false, reason:"too-many-connections", status:429}`、1 本分の再利用、最後の切断後の猶予内復帰、8 人時の別タブと別利用者を検証する。テスト用クライアントにも同じ境界とリンクをまたぐ場合のテストを加える。
- [x] Worker の既存の認証補助を通して、別々の有効なチケットで上限に到達し、次は 4429 で閉じ、拒否した接続を閉じても枠は増えず、既存ソケットは同期または配信を続けることを確かめる。別の利用者の猶予が切れた直後、アラームより先に 5 本目を拒否してもその期限が残り、アラームで脱落通知が 1 回だけ届くことを検査する。定数同期テストでは Worker の実ファイルを読む。
- [x] Worker で `npm test -- --runTestsByPath tests/roomCore.test.ts tests/CollabRoom.test.ts`、client で `npm test -- --runInBand --runTestsByPath src/server/collab/__tests__/memoryCollabRoomClient.test.ts src/domain/collab/__tests__/collabRoomPolicy.sync.test.ts` を実行し、超過を受け入れる失敗を確認する。
- [x] 既存の `COLLAB_MAX_CONNECTIONS` と並べて定数を定義し、両者を区別して説明する。Worker では `dropExpiredGrace()` の前に `liveSockets` を確認し、メモリ版は `links.push` の直前に確認する。上限以上なら既存の超過結果を返す。新しいカウンターや待機処理は増やさない。README に人数とソケット数、超過時の動作を記す。
- [x] 上記テストを再実行して成功を確認する。Worker では `npm run typecheck` も通す。

#### 再接続が上限で拒否されたタブの猶予満了

**Files**　`client/src/services/collab/collabWsSession.ts`、`collabSessionRuntime.ts`、`client/src/hooks/useMapEditorCollab.ts`、`client/src/domain/collab/collabRoomPolicy.ts`、`collab-worker/src/constants.ts`、`collab-worker/src/CollabRoom.ts` と同じ機能のテスト（特に `client/src/hooks/__tests__/useMapEditorCollab.initialSync.test.tsx` と必要なサービス単体テスト）。

**Interfaces**　既存の `onStateChange` に再接続中の close コードを任意の引数で渡し、世代検査を通った 4429 だけを現在の再接続期間に記録する。同期完了で記録を解除する。猶予満了時の UI リセットを保ったまま、この期間に上限で拒否されたときだけ自動の `leaveSession` を省く。

- [x] 既存のフックとテストを読み、同期完了後の切断、再発行、再接続時の 4429 を再現する。猶予内に再試行できることと、上限で拒否されたまま猶予が切れた場合に `dropped-grace` になり `leaveSession` を呼ばないことを検証する。続く別の通信エラーで印を失わず、同期回復後の次の通常切断では印を持ち越さないことも確認する。
- [x] client で `npm test -- --runInBand useMapEditorCollab.initialSync` を実行し、共有行の削除要求が出る失敗を確認する。
- [x] 古い世代の通知を無視し、識別子や close の理由本文は保持しない。4429 は再試行可能なままにし、初回未受理の扱い、再試行の間隔、通常の猶予切れと明示的な退出を維持する。自動退出だけを抑止し、共有行は最後のソケットの切断を把握できる Worker が必要に応じて削除する。
- [x] 上記と `npm test -- --runInBand useMapEditorCollab collabWsSession collabSessionRuntime`、`npm run typecheck` が成功することを確認する。
- [x] 上限拒否の終了コードは Worker の constants と client の collabRoomPolicy で定数化し、既存の同期テストで両方の実値を照合する。Worker の拒否時と client の再接続時にこの定数を使い、実際の終了コードが 4429 であることもテストで固定する。

### Task 2: 接続上限と現在地を記録する

**Files**　`ROADMAP.md`、`docs/roadmap-history.md`、`docs/architecture/collaboration.md`。

**Interfaces**　タスク 1 で検証した 1 人 4 本、8 人、4429、切断時の動作を引き継ぐ。

- [x] 履歴に #213 の結果と参照先を記録し、現在地と最終更新日を更新する。#205 の実績と保留事項を失わず、各 Phase と次の未完了項目を維持する。Phase 39 と共同編集の設計文書にも、利用者数とソケット数の違いを明記する。未計測の性能は断定しない。
- [x] 文書の相対リンクと `git diff --check` を確認する。親が Worker の `npm ci`、`npm run typecheck`、`npm test` と client の `npm ci`、`npm run verify` を実行し、すべての成功を確認する。
