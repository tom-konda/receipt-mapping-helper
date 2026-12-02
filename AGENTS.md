# Receipt Mapping Helper

## アプリ概要
現地でレシートの写真を撮り、GPS位置情報とメモをブラウザのIndexedDBに保存し、帰宅後にOSM（OpenStreetMap）マッピング時にレシートデータを参照するためのWebアプリ。

### 背景・課題
- 現地でのマッピングは時間的制約（友人との行動、駐車場利用など）により困難
- スマートフォンからの入力は難読漢字などで不便
- 後でマッピングしようとしても場所が思い出せない
- マッピング未実施のレシートが蓄積する

### ワークフロー
1. **現地**: レシート写真撮影 → GPS位置取得 → メモ記入 → IndexedDBに保存
2. **帰宅後**: 保存データを一覧表示 → 緯度経度・画像・メモを参照しながらOSMマッピング

## ビルド・実行
mise経由で pnpm コマンドを実行する（Node バージョン管理のため）。コマンドは package.json を参照。

## サブエージェント一覧
サブエージェントはレビュー専用（読み取りのみ）。実装はメインの会話が `.claude/skills/` のスキル（css / photo / implementation-rules）を参照して行う。

- **senior-engineer**: 品質レビューと修正計画の立案 → `.claude/agents/senior-engineer.md`
- **agent-md-reviewer**: AGENTS.md・サブエージェント定義の冗長記述レビュー → `.claude/agents/agent-md-reviewer.md`

## サブエージェント運用の教訓
- サブエージェントにファイル編集を依頼する場合、権限が拒否される可能性を想定しておく
- サブエージェントの出力は変更内容の仕様書として活用し、親エージェントが適用するフローが確実

## 参考資料
- プレゼン資料: https://www.docswell.com/s/tom-konda/5N1GY7-foss4g-hokkaido-LT-receipt-mapping
- リポジトリ: https://github.com/tom-konda/receipt-mapping-helper
