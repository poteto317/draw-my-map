# Phase 39 見送り: エンドツーエンド暗号 — 設計（#82）

対象: [かんばん #82](https://scrum-board-ajs5phscdq-an.a.run.app/items/82?project=5)  
親: Phase 39（#44）。親設計: `docs/superpowers/specs/2026-11-27-phase39-realtime-collab-design.md`

## 決めたこと

1. **非採用の文書正本化のみ。** Yjs 文書・awareness のクライアント間 E2E 暗号（サーバー DO が平文を見ない方式）は **実装しない**。転送は **TLS** のみ（親設計 決めたこと 10 どおり）。
2. **コード変更なし。** `npm run verify`。
3. **非目標**: #66–#83 再クローズ、#89／#90、099／100 再実装。

## 文書更新

1. `features.md` 41.4 **#82 行のみ**（ホスト `ajs5phscdq`）:  
   `- エンドツーエンド暗号（[#82](https://scrum-board-ajs5phscdq-an.a.run.app/items/82?project=5)）— **非採用**（かんばん #82 クローズ）。Yjs／awareness の E2E 暗号は実装しない。転送は TLS。設計は \`docs/superpowers/specs/2026-12-01-phase39-e2e-crypto-defer-design.md\``
2. `ROADMAP.md` — #81 直後に `#82` 行。54/55/536: Phase 39 見送り **#80–#82 はすべて非採用クローズ済み**（未実装見送りなし）。
3. `overview.md` — `#82 見送り` を **#82 クローズ**へ（#81 クローズと同居に戻さない）。
4. `share-setup.md` — #82 非採用雛形。
5. AR 前提 — `#82` クローズ済み、Phase 39 見送り対象外。
6. `README.md` — Phase 39 見送り完了（#80–#82 クローズ済み）。
7. 親設計 — #82 クローズ。§2・§15（E2E 暗号は #82 **クローズ**・TLS のみ）。