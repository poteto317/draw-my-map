# Phase 30 候補070 マインドマップ取込 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** XMind（優先・`content.json`）と FreeMind `.mm` を既存交換取込パイプラインへ取り込み、候補070／かんばん #57 を完了する。

**Architecture:** `ExchangeFormatEntry` に `xmind` / `freemind` を追加。XMind は ArrayBuffer→ZIP から **`content.json` エントリのみ選択展開**（ZIP 全体をメモリに載せない）→`ForestItem[]`。FreeMind はテキスト XML。UI／Undo／追加先は OPML 同型。

**Tech Stack:** TypeScript, Jest, `fflate`（新規依存）, 既存 `useExchangeImport` / `insertForest`

**Spec:** `docs/superpowers/specs/2026-11-29-phase30-mindmap-import-design.md`

**知見:** L-001, L-002, 上限順（バイト→content.json 未圧縮/展開長→件数）, note truncate=`NODE_NOTE_MAX_LENGTH`

---

## File map

| File | Role |
|------|------|
| `client/package.json` | `fflate` 依存 |
| `client/src/domain/exchange/xmindCodec.ts` | ZIP→content.json→ForestItem（選択展開） |
| `client/src/domain/exchange/freemindCodec.ts` | .mm→ForestItem |
| `client/src/domain/exchange/parseExchangeContent.ts` | entry 拡張。`parseExchangeContent(text,…)` は text 形式のみ。`parseExchangeXmind(bytes)` を並列 API として追加（ZIP を text に載せない） |
| `client/src/services/exchange/readExchangeFileBytes.ts` | バイト読取＋サイズ |
| `client/src/domain/exchange/exchangeMessages.ts` | エラー／lossy 文言 |
| `client/src/hooks/useExchangeImport.ts` | xmind は bytes 経路 |
| `ExchangeImportControl/Dialog/InputScreen` | 入口・accept・ラベル |
| `MapEditor.tsx` | 配線 |
| `features.md` / `ROADMAP.md` | 070 完了（「対象外」否定文も更新） |

---

### Task 0: FreeMind codec（テキスト・軽い）

**Files:**
- Create: `client/src/domain/exchange/freemindCodec.ts`
- Create: `client/src/domain/exchange/__tests__/freemindCodec.test.ts`

- [x] **Step 1: RED**
  - 親子 `<node TEXT>` → items + parentIndex
  - `<map>` に `<node>` 無し／収集 0 件 → `empty`（OPML の outline 語は使わない）
  - `richcontent TYPE="NOTE"` → note
  - note > `NODE_NOTE_MAX_LENGTH` → truncate＋warning
  - 件数超過は **parse 層**（`parseExchangeContent` / 後続の freemind 振り分け）で `too-many-items`（codec は items を返し、既存 OPML と同型）

- [x] **Step 2: GREEN** — `decodeFreemind(text)`

- [x] **Step 3:** テスト PASS。コミットしない。

---

### Task 1: XMind codec（bytes + fflate・選択展開）

**Files:**
- Modify: `client/package.json` / lock — `fflate`
- Create: `xmindCodec.ts` + `__tests__/xmindCodec.test.ts`
- Fixture helper: 最小 `content.json` を zip（他エントリを巨大にしても `content.json` だけ読むこと）

- [x] **Step 1: RED**
  - 1 sheet / 2 topics → items（`title`→label）
  - `title` 欠落・非文字列 → 空ラベルのノードとして収集（空木全体なら別ケース）
  - 複数 sheet → 先頭のみ＋warning
  - 根形不正（配列でも `{sheets}` でもない）→ fail
  - `content.json` 無し → 旧形式エラー reason
  - sheets 空 / rootTopic 無し / items 0 → `empty`
  - detached / summary 無視（attached のみ）
  - `notes.plain.content` → note；HTML notes のみ → note 無し（lossy）
  - note 超長 → truncate＋warning
  - 展開後文字列 > `EXCHANGE_MAX_TEXT_LENGTH` → too-long
  - エントリ未圧縮バイト > `EXCHANGE_MAX_FILE_BYTES` → file-too-large
  - 件数超過は **`parseExchangeXmind`（parse 層）** の RED（codec は items を返すだけ。展開長 too-long は codec）
  - （回帰）巨大ダミー ZIP エントリが同居しても content.json だけ展開して成功する／OOM しない意図のテスト（可能な範囲で）

- [x] **Step 2: GREEN** — 選択展開（`content.json` のみ）。ZIP 全体をメモリに載せない。

- [x] **Step 3:** PASS。コミットしない。

---

### Task 2: parse / 読取 / メッセージ

**Files:**
- `parseExchangeContent.ts` — `"xmind"|"freemind"`。`parseExchangeXmind(bytes)` 明示 API（text に ZIP 禁止）
- `readExchangeFileBytes.ts`
- `exchangeMessages.ts`
- Tests

- [x] **Step 1: RED 列挙**
  - `readExchangeFileBytes`: file-too-large（> `EXCHANGE_MAX_FILE_BYTES`）
  - freemind 振り分け（text → decodeFreemind）＋件数超過
  - `parseExchangeXmind(bytes)` 成功／旧形式／too-long／too-many
  - `parseExchangeContent(text, "xmind", …)` は **明示 reject**（ZIP を text 扱いに落とさない）
  - 旧形式 reason 文言が formatExchangeDecodeError で利用者向けになる
  - opml / csv-tsv 既存テスト非回帰

- [x] **Step 2–3: GREEN→PASS**

---

### Task 3: hook + UI + MapEditor

**Files:** Control / Dialog / InputScreen / useExchangeImport / MapEditor + tests

- [x] **Step 1: RED 列挙**
  - 入口ラベル「XMind取り込み」「FreeMind取り込み」
  - accept: `.xmind` / `.mm`（および妥当な MIME）
  - xmind: `setFileBytes(ArrayBuffer)`（または同等）＋ `requestPreview` が `parseExchangeXmind` を呼ぶ。`fileText.trim()===""` だけでは empty に倒さない（L-002）
  - freemind/opml/csv: 既存 text 経路維持
  - lossy プレビュー表示
  - decode 失敗時マップ非変更・insert しない（L-001）
  - 追加先・disabled は OPML 同型
  - 既存 opml/csv ボタン維持

- [x] **Step 2–3: GREEN→PASS**

---

### Task 4: docs + verify

- [x] **Step 1:** `features.md` — §35 周辺に 070 追記。Phase 概要・「070 対象外／Freemind 等は非目標」の**否定・更新**（L92・L3257・L3288 相当）を直す
- [x] **Step 2:** `ROADMAP.md` — 候補070 `[x]`、現在地・最終更新
- [x] **Step 3:** `cd client && npm run verify`。コミットしない

---

## Global Constraints

- 書き出し・content.xml・他形式は非目標
- opml/csv-tsv の挙動を変えない
- ZIP は `content.json` のみ選択展開（全体をメモリに載せない）
- `/feature` 中はコミットしない
- サブエージェント駆動・タスク逐次
