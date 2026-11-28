# サーバー STT（#60）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development。本リポジトリではタスクごとにサブエージェント。コミットしない。

**Goal:** Web Speech 非対応／失敗時に OpenAI Whisper サーバー STT へフォールバックし、既存 `insertForest` 契約でノード追加する（かんばん #60）。

**Architecture:** `client/src/server/stt/` に status／transcribe。クライアントは STT available OR Web Speech。Web Speech 優先。

**Tech Stack:** Next.js Route Handlers, OpenAI Whisper API, MediaRecorder, Jest

**Spec:** `docs/superpowers/specs/2026-11-29-server-stt-design.md`

## Global Constraints

- Web Speech 優先。常時サーバー／切替 UI／#61／interim／共同編集中音声は非目標。
- モデル既定 `whisper-1`。音声上限 25 MiB（バイト・ストリーム読取で L-133／ai-assist `readBodyWithinLimit` 相当）。未ログイン可。非永続化。
- L-001: 失敗でノード追加しない。openai SDK は `server/stt` 内のみ（sdkImportBoundary）。
- Origin: ai-assist の `checkAiAssistRequestOrigin`／Host ヘルパーを**再利用**（L-1034）。
- レート: `createShareRateLimiter` 相当を再利用可。IP は既存 `clientIpFromRequest`（`cf-connecting-ip` 優先）。既定 20/分。
- error コード名は ai-assist に合わせる: `forbidden` | `not-configured` | `too-large` | `rate-limited` | `upstream` | `invalid-request`。
- 公開 UI フラグ: 既存 `speechSupported` を **「音声入力利用可」** の意味に拡張（Web Speech OR sttAvailable）。フィールド改名は必須ではないが、guards／`useVoiceInput.start`／`useMapEditorVoice` が同じ OR 済み値を見る。未設定専用文言があれば `MAP_VOICE_MESSAGES` を更新。
- コミット禁止。最終 `npm run verify`。

---

## File map

| File | Role |
|------|------|
| `client/src/server/stt/*` | config, rate, whisper, handle, sdk boundary test |
| `client/src/app/api/stt/status|transcribe/route.ts` | 薄包装 |
| `client/src/services/stt/sttClient.ts` | fetch |
| domain voice guards + hooks | available OR・フォールバック |
| features / api.md / inventory / ROADMAP / .env.example | 文書 |

---

### Task 1: サーバー層

**Interfaces:**
```ts
STT_MAX_AUDIO_BYTES = 25 * 1024 * 1024
readSttConfig(env) => { apiKey, model, allowedHosts } | null
type SttRouteDeps = { env; rateLimiter; transcriber; now?: () => number }
handleSttStatusRequest(req, deps): Response  // { available } | 403 { error: "forbidden" }
handleSttTranscribeRequest(req, deps): Promise<Response>
// multipart field name: "audio"。本文は上限付きストリーム読取。
// Whisper language 既定 "ja"。openai は本ディレクトリのみ import。
```

- [x] **RED:** available true/false；Host/Origin 403（L-1034）；too-large（length＋本文）；rate-limited；not-configured POST；upstream；invalid-request（非 multipart 等）；成功＋ja；sdk boundary
- [x] **GREEN→PASS**

---

### Task 2: routes + sttClient

```ts
fetchSttStatus(): Promise<{ available: boolean }> // ネットワーク/403 → available:false（throw しない）
transcribeSttAudio(blob, mimeType): Promise<{ ok:true, transcript } | { ok:false, error: SttClientErrorKind }>
```

- [x] **RED→GREEN**

---

### Task 3: availability + guards + editor

- OR 済み値を `speechSupported`（または同等 prop）として `resolveVoiceStartBlocked` / `useVoiceInput` / `useMapEditorVoice` に渡す
- status: マウント＋start 前。失敗→false
- 両方不可の拒否文言（未対応／未設定）
- collab `resolveCollabEntryBlocked("voice")` 回帰
- inventory 更新
- [x] **RED→GREEN**

---

### Task 4: ServerStt + useVoiceInput フォールバック

- MIME 優先；15s stop→POST；OFF はバッファ破棄
- 切替: `not-allowed` は落とさない；`network` / `service-not-allowed` / `audio-capture` / 開始例外は一度だけ Server；`aborted`/stop は切替なし
- Server 失敗・空 transcript → OFF＋notice・非追加
- start() も OR 済み available を見る（Task3 と一致）
- [x] **RED→GREEN**

---

### Task 5: docs + verify

- features §38、api.md（error 表）、ROADMAP、`.env.example`、inventory
- `npm run verify`
- [x]
