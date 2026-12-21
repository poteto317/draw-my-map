# #150 PNG寸法制限
## Global Constraints
同名設計書を満たす。clientでテストを先に追加してRED確認、実装後に関連Jestと型検査。既存のRangeErrorメッセージ（Number.MAX_VALUEの乗算オーバーフローを含む）と実寸照合を維持する。SVG単独の出力に影響させない。
## Task 1 出力寸法と事前検査
- services/imageExport の mapCanvasPngEncoder と共通の寸法判定で、各辺と面積の等号、小数切り上げ、超過、非正・非有限、倍率と描画、確保前の拒否をテストして実装する。
- createMapSvgExport の範囲取得を活用しPNG専用経路ではSVG生成前にも共通判定を行う。hooks/useMapPngExport で上限超過専用のエラーを区別し理由とSVGを案内する。既存注入経路を保ち、超過時の後続処理抑止、再実行、通常エラーとSVG単独を検証する。
- Interfaces: PNGの通常2倍と1倍への切り替え、超過時の案内。既存の外部APIは維持。寸法計算・エンコードと事前検査・表示を各テストと共に分けてコミットする。
## Task 2 記録
Task 1 の実装範囲と上限値を ROADMAP.md の現在地・該当項目に記録し、最終更新日、進行中Phaseと次項目を照合。親が client で npm run verify を行う。
