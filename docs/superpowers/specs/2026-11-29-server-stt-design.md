# サーバー STT（かんばん #60 / Phase 36 見送り・候補090 代替 2B）

## 背景

Phase 36（#41）は Web Speech API で候補090を完了した。設計上の見送りだった **代替 2B＝サーバー側 STT** を #60 として実装する。取込契約（`insertForest`・1 Undo・子／ルート規則）は変えない。認識の供給源だけを拡張する。

## 決めたこと（ユーザー確認済み・推奨採用）

1. **フォールバック**: Web Speech が使えるブラウザでは現状どおり Web Speech。**非対応、または認識開始／実行が失敗したときだけ**サーバー STT に切り替える（常時サーバー・UI 切替は非目標）。
2. **プロバイダー**: OpenAI Whisper。モデル ID は **`whisper-1`**（固定。env で上書き可なら `STT_OPENAI_MODEL`、省略時 `whisper-1`）。
3. **プライバシ**: 音声・文字起こしをサーバーに**保存しない**（処理後破棄。アプリログに音声バイナリや全文 transcript を載せない）。
4. **認証・上限**:
   - 未ログイン可（ローカル編集と同型）。
   - 音声本文の上限: **`STT_MAX_AUDIO_BYTES = 25 * 1024 * 1024`（25 MiB）**（L-133: バイトで判定）。
   - レート制限: **アプリ内の簡易ウィンドウ**（例: 同一 IP 相当キーで 20 回／分）。ai-assist には無いため **STT 新設**（collab／share のレート制限パターンを参考）。origin 許可は ai-assist の Host 許可と同型（`STT_ALLOWED_HOSTS`、未設定時は localhost 系既定）。
5. **UX**:
   - サーバー経路でもトグル ON の間は **発話単位ループ**（録音→POST→確定追加→再録音）を維持。OFF／排他停止で終了。
   - **interim なし**（確定テキストのみ）。
   - #61 はスコープ外。
6. **言語・共同編集**: `ja-JP` 固定。共同編集中は `resolveCollabEntryBlocked("voice")`（MapEditor）で拒否（#79 見送り維持）。Phase 36 inventory に共同編集行は無いので、本設計では collab ガードを明示する。
7. **スキーマ**: MapDocument V3 変更なし。新しい localStorage キーなし。`listening` はメモリのみ。
8. **文書**:
   - `features.md` **第38章（Phase 36・音声）**＋概要表 Phase 36 行。
   - `docs/specifications/api.md` に `/api/stt/status`・`/api/stt/transcribe` を追記。
   - `client/.env.example` に `OPENAI_API_KEY`／任意 `STT_*` を注記（既存 OpenAI 鍵と共有可）。
   - Phase 36 inventory（`docs/superpowers/specs/2026-11-26-phase36-voice-tablet-mobile-inventory.md`）の「未対応ブラウザ拒否」行を、**Web Speech なしでも STT configured なら開始可**に更新。
   - ROADMAP に #60 完了注記。`overview.md`／browser-test-cases の大規模更新は任意（features＋api＋inventory を必須）。
9. **検証**: Jest でアダプタ切替・API・hook。`npm run verify`。実キー無しはモック。

## 開始可否・`speechSupported`（必須変更）

現行の `speechSupported`／`resolveVoiceStartBlocked` は Web Speech プローブのみで開始拒否するため、サーバーのみ経路と矛盾する。本機能では:

- **`voiceInputAvailable`**: Web Speech あり **または** サーバー STT が利用可能。
- **`GET /api/stt/status`**: 応答は ai-assist に合わせ **`{ available: boolean }`**（鍵は返さない。未設定・無効は `false`）。Origin 拒否は **403**（本文は `{ error: "forbidden" }` 等、ai-assist と同型の error コード表を api.md に書く）。
- **status 取得前**: トグルは Web Speech のみで仮判定し、status 取得後に `available` を OR して更新。取得失敗（ネットワーク／403）は `available=false` 扱い（サーバー経路なし）。再取得はマウント時＋listening 開始前の 1 回で足りる。
- 開始拒否: Web Speech も STT も不可のときだけ未対応／未設定系 reason。inventory／`mapVoiceGuards` の他条件は維持し、**「Web Speech 必須」判定だけ差し替え**。

## フォールバック詳細

1. 開始時: Web Speech コンストラクタあり → Web Speech。無し → status.`available` ならサーバー。どちらも不可 → 開始失敗 notice（L-001）。
2. Web Speech 実行中の切替: 開始例外、および `onerror` の **`not-allowed` 以外**（`service-not-allowed` / `network` / `audio-capture` 等）。`not-allowed` はサーバーへ落とさず OFF＋案内。
3. 切替は同一 listening 内で **一度だけ**（Web Speech → Server）。Server 失敗後は Web Speech に戻さず OFF＋error。
4. `aborted`／ユーザー stop は切替しない。

## サーバー録音契約（MediaRecorder）

- MIME: ブラウザが使えるものから優先（例: `audio/webm;codecs=opus` → `audio/webm` → `audio/mp4`）。選択した type を multipart の Content-Type／ファイル名拡張子に合わせる。
- 1 発話の終了: **無音検知は本版非目標**。代わりに **最大録音長 15 秒**で自動 stop→POST。ユーザーがトグル OFF したときもその時点のバッファを捨てて終了（部分 POST しない）。
- Whisper が拒否する形式: API が 4xx／error を返したら listening OFF＋日本語 notice（マップ非変更）。再エンコードは非目標。

## transcribe → insert（L-001）

- POST 失敗・空／空白のみ transcript・`insertForest` 拒否は **いずれもノード非追加**。既存 Web Speech と同様に notice／`suppressedAfterFailure` 相当を共有。成功時だけ 1 Undo。

## 非目標

- 常時サーバー STT／エンジン切替 UI
- #61、ストリーミング interim、常時聞き取り、多言語 UI、他プロバイダ同時対応
- 共同編集中音声（#79）、音声の永続化、クライアントから OpenAI 直叩き

## アーキテクチャ（概要）

```
VoiceInputControl / palette
  → useVoiceInput
       ├─ Web Speech adapter（優先）
       └─ 失敗／非対応 → ServerSttSession（MediaRecorder ループ → POST）
              → normalizeVoiceTranscript → insertForest
```

- サーバー配置の正本: **`client/src/server/stt/`**（`client/src/server/aiAssist/` と同階層）。
- ルート: `GET /api/stt/status` → `{ available: boolean }`；`POST /api/stt/transcribe` → 成功 `{ transcript: string }`、失敗 `{ error: <code> }`（未設定・大きすぎ・レート・forbidden・upstream 等を api.md に列挙）。
- env: `OPENAI_API_KEY`、任意 `STT_OPENAI_MODEL`（既定 `whisper-1`）、`STT_ALLOWED_HOSTS`。

## 受け入れ

1. Web Speech 対応＋従来どおりノード追加。
2. Web Speech 非対応でも `GET /api/stt/status` が configured ならサーバー経路で同じ `insertForest` 契約。
3. 未設定時はサーバー経路を始めず、失敗案内（マップ非変更）。
4. 25 MiB 超過・レート超過は拒否＋日本語 reason。
5. 共同編集中は `resolveCollabEntryBlocked("voice")` で拒否。その他 inventory 拒否は Phase 36 どおり。
6. サーバーが音声を永続化しない。
7. features 第38章・ROADMAP 更新。`npm run verify` 成功。

## 知見（手順 4）

- L-001 / L-133（バイト上限）
- ai-assist の origin・設定欠如・鍵をクライアントに出さない
- `mapVoiceGuards` の Web Speech 専用条件のみ差し替え
