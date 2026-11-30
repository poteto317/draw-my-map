# 共有保存先の他スタック — 設計（#65）

対象: [かんばん #65](https://scrum-board-ajs5phscdq-an.a.run.app/items/65?project=5)  
親: Phase 37（#42）候補094 の代替 **3B・3C・3D**

## 決めたこと

1. **3B Supabase／Firebase・3C 自前 Postgres・3D リンク内巨大スナップショットは実装しない**（見送りのままクローズ）。
2. **共有保存先の正本は既存どおり** Next.js Route Handlers から **Cloudflare D1（メタ）＋ R2（スナップショット）**。
3. **コード変更なし。** features / ROADMAP / 親設計で非採用を正本化。
4. **非目標**: 他 BaaS への移植、URL 埋め込みのフル MapDocument、自前 DB 運用。

## 根拠

- 共有メタ／本体は既存の D1 HTTP API・R2 S3 互換（`CF_SHARE_*`）。`client` に Supabase／Firebase／自前 Postgres クライアントは無い。
- 3B/3C/3D は **Phase 37 文脈**の字母（Phase 36 の 3B/3C＝音声取り込み先とは別）。
- Workers バインディング／OpenNext 移設は親設計の別非目標であり、本カード（他 BaaS）に含めない。

## 文書更新

1. `docs/specifications/features.md` Phase 37 に 3B/3C/3D 非採用（#65 クローズ）。
2. `docs/superpowers/specs/2026-11-26-phase37-share-view-link-design.md` 見送り・決めたこと・非目標を #65 クローズに更新。
3. `ROADMAP.md` で #65 完了。次の見送り #66。
4. `docs/architecture/overview.md` の Phase 37 非目標を追随。
5. `docs/setup/share-setup.md`・`browser-test-cases.md` AP 前提の見送り表記を更新。
6. `cd client && npm run verify`。
