# #132 イラスト生成の送信元確認

POST /api/illustrations は AI 支援と同じ Host 許可リスト、Origin の host と Host の一致（ポート含む）、Sec-Fetch-Site があれば same-origin、Content-Type は application/json の検査を行う。Origin・Sec-Fetch-Site なしのローカル利用と charset 付き JSON を維持する。許可外は本文を読む前、資格情報や翻訳・画像生成の処理前に403 forbidden。許可された要求は既存のエラーと成功形式を保つ。

AI 支援・音声認識・イラストで検査関数を共通化する。許可先は既定 localhost・127.0.0.1・[::1]。音声認識と同様、追加は専用の ILLUSTRATION_ALLOWED_HOSTS で指定し、他 API の許可先は暗黙に引き継がない。既存の AI 支援と音声認識の挙動は変えない。L-1034 と L-1150 に従い Host と Origin の一致だけで許可しない。

認証とレート制限は対象外。SECURITY.md と API 仕様に検査範囲と公開禁止の注意を明記。実際の生成・外部送信はしない。
クライアントは403を送信元の拒否として案内する。client/README.md と client/.env.example も更新する。
