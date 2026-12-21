# #166 共有APIルート
前提の #114 は完了。client/src/server/share に共有ルートの高階関数を置く。app/api/share 配下の route.ts は1ファイル20行以下にし、同じパス、名前付きHTTPメソッドと dynamic = "force-dynamic" を維持する。各ルートに対応するハンドラと所有者・トークン等の引数が分かるようにする。
GET は読み取り、POST・PATCH・DELETE は必ず checkMutationRequest で検査し、返された Response はそのまま返す。メソッドの種類はルート定義で決める。検査した Request でリクエストごとに依存を生成し、未設定なら既存の notConfiguredResponse、設定済みのときだけ params を解決しハンドラを呼ぶ。params なしも従来どおり。キャッシュ制御・応答・本文と引数順は不変。既存 app/api テストは一切変更しない。新規テストは server/share で行い、既存の全 API テストと client の npm run verify を通す。
