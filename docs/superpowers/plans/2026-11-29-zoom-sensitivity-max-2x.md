# ズーム感度上限 2 倍 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `MAX_WHEEL_ZOOM_SENSITIVITY` を `0.006` → `0.012` にし、試験・features・ROADMAP を設計どおり同期する（かんばん #54）。

**Architecture:** 上限定数 1 箇所を正本とし、clamp・スライダー・codec は既存の定数参照のまま追従。保存値のマイグレーションはしない。

**Tech Stack:** TypeScript, Jest, Next.js client

**Spec:** `docs/superpowers/specs/2026-11-29-zoom-sensitivity-max-2x-design.md`

**知見:** L-987（歴史比禁止）, L-991（範囲外 clamp+repaired）, L-988（features と定数一致）

---

## File map

| File | Role |
|------|------|
| `client/src/domain/uiPrefs/uiPrefsModel.ts` | `MAX_WHEEL_ZOOM_SENSITIVITY` |
| `client/src/domain/uiPrefs/__tests__/uiPrefsModel.test.ts` | 境界・clamp（定数参照なら追従） |
| `client/src/domain/uiPrefs/__tests__/uiPrefsCodec.test.ts` | 範囲外リテラルを新 max 超へ |
| `docs/specifications/features.md` | `0.0005`〜`0.012` |
| `ROADMAP.md` | #54 完了・現在地 |

UI（`WheelZoomSensitivityControl`）は `MAX_*` 参照のためコード変更不要（回帰は verify）。

---

### Task 1: 上限定数・試験・文書

**Files:**
- Modify: `client/src/domain/uiPrefs/uiPrefsModel.ts`
- Modify: `client/src/domain/uiPrefs/__tests__/uiPrefsCodec.test.ts`
- Modify: `docs/specifications/features.md`
- Modify: `ROADMAP.md`
- Test: `client/src/domain/uiPrefs/__tests__/uiPrefsModel.test.ts`（変更不要なら実行のみ）

- [x] **Step 1: RED — codec の範囲外期待を新上限前提に書き換えて失敗を確認**

`uiPrefsCodec.test.ts` の「範囲外の有限値」を、入力 `0.02`（または `1`）、**期待 `0.012` リテラル**にして定数がまだ `0.006` のままなら RED。あわせて **保存済み旧上限の維持**（設計受け入れ 4）: 入力 `0.006` → `repaired: false`・値が `0.006` のケースを追加（定数変更前でも GREEN 想定。変更後も落ちないことを Step 2 で再確認）。

```bash
cd client && npx jest src/domain/uiPrefs/__tests__/uiPrefsCodec.test.ts --no-coverage
```

- [x] **Step 2: GREEN — 定数を上げてから期待を `MAX_*` に寄せる**

1. `uiPrefsModel.ts` で `MAX_WHEEL_ZOOM_SENSITIVITY = 0.012`（これで Step1 の期待 `0.012` が GREEN）。
2. 続けて範囲外ケースの期待リテラルを `MAX_WHEEL_ZOOM_SENSITIVITY` 参照＋import に置換（L-988）。**先に `MAX_*` 化しない**（定数更新前に `expect(MAX)` すると RED が消える）。
3. 旧上限維持ケースはリテラル `0.006` のまま再実行して GREEN を確認。

- [x] **Step 3: `rg '0\\.006'` を client と `docs/specifications/features.md` に限定（L-991 / L-988）**

旧設計書（`docs/superpowers/specs/2026-11-22-…`）は **除外**。ヒットのうち **意図的な旧上限維持ケース（入力/期待 `0.006`）は残す**。それ以外の旧上限期待・features 範囲表記を `0.012` / `MAX_*` に同期。歴史比コメントは足さない（L-987 は既定不変のため追加作業なし。触る場合のみ積／現行感度）。

- [x] **Step 4: ROADMAP に #54 完了を追記（現在地・最終更新）**

- [x] **Step 5: verify**

```bash
cd client && npm run verify
```

Expected: PASS。コミットはしない（`/commit-ja`）。

---

## Global Constraints

- 既定・min・step を変えない
- 保存値の自動引き上げをしない
- `calculateWheelZoomRequest` を触らない
- `/feature` 中はコミットしない
