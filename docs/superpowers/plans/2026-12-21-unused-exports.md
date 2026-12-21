# #164 未使用定義の整理
## Global Constraints
同名の設計書に従う。削除前後に各識別子・パスを git grep で文字列も検索する。削除対象の不在を検査する一時テストで削除前のREDを確認し、移行先テストを先に準備。対象Jest・型検査・lint と差分を確認。現役の仕様不変、その他の公開定義は利用先を確認するだけ。依存追加なし。親が全体verifyと責務別コミットを担当。
## Task 1
client/src の設計書記載9件のみ削除。不要になる専用の型とimportを整理し、旧V1の読み込みを維持。旧2ファイルは後続。
Interfaces: 削除結果と関連検証を報告。
## Task 2
client/src/domain/nodes/resolveLayoutSpacing.ts を削除。テストを nodeMapLayoutContext に移して全ケース維持。hooks/useMapStoragePersistence.ts は旧テスト全ケースの検証条件を棚卸し、現役useMapPersistence等で検証する。特にV1→V3、破損時のflush保護、登録解除、明示保存を保持。現役のテストを準備・実行後に旧フックと旧専用テストを削除。
Interfaces: テスト対応と検証結果を報告。
## Task 3
docs/architecture と docs/specifications 等の現行説明を更新。V1互換仕様を残す。AGENTS.md に沿って ROADMAP.md 現在地・履歴・チェック・日付・進行中Phase・次項目を確認し更新する。旧履歴は改変しない。
