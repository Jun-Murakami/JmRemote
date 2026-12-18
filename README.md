# JmRemote — 設計・仕様書（v1.1 / 実装着手可能版）

**JmRemote** は、ローカル LAN 経由でスマートフォン（まずはインストール不要の Web アプリ、将来的に Capacitor 化も可能な設計）から以下のオーディオプラグイン群を双方向リアルタイム制御するためのリモートコントロール基盤です。

> **改訂履歴**:
> - `v1.0` (2026-12-18): 初版作成
> - `v1.1` (2026-12-18): 4 ロールのマルチエージェントレビュー指摘（全 Blocker / Major）および OQ-01〜OQ-07 の意思決定を反映

## 対象プラグイン（6 製品）

| 製品 | フレームワーク | 主なリモート用途 |
| :--- | :--- | :--- |
| **MixCompare** | JUCE 8 + WebView | **PoV 最優先対象**。リスニング位置からの HOST/WAV 切替、再生/停止、シーク、トラック選択、HOST/WAV ゲイン・LPF、レベルメーター |
| **ZeroEQ** | JUCE 8 + WebView | 8 バンド EQ の微調整、バイパス、Pre/Post スペクトラム・Momentary LKFS 表示 |
| **ZeroComp** | JUCE 8 + WebView | コンプレッサー主要パラメータ調整、GR メーター表示 |
| **ZeroLimit** | JUCE 8 + WebView | リミッター主要パラメータ調整、出力・GR メーター表示 |
| **Synth-80** | iPlug2 + WebView | パフォーマンス用マクロ/主要ノブ（Cutoff, Reso, Env, LFO）、プリセット切替、FX バイパス、簡易鍵盤/XY パッド |
| **Synth81Z** | iPlug2 + WebView | パフォーマンス用主要ノブ、プリセット切替、FX バイパス、簡易鍵盤/XY パッド |

## 確定した基本方針（v1.1）

- **ハブ実装**: 独立した **Rust (`axum` + `tokio`)** アプリ（コアロジックを Rust crate に分離し、トレイ常駐・ネイティブ承認 UI が必要になれば **Tauri** を被せられる構成）。プラグインからの子プロセス自動起動は行わない。
- **プラグイン側クライアント**: ゼロ外部依存の自前最小 RFC 6455 クライアント（C++17・平文 `ws://127.0.0.1` 専用・PIMPL 隠蔽）。各プラグインからは CMake `FetchContent`（コミット/タグ固定）で取り込む。
- **セキュリティ**: 単一プライベート IPv4 明示バインド（`0.0.0.0` 禁止）、ユーザー専用領域への原子的ロックファイル配置、256-bit `pairToken`＋PC 側承認、`sessionToken` は JS メモリ限定＋同時 1 接続・再接続時ローテーション。

## ドキュメント一覧

| ファイル | 内容 | 主な担当ロール |
| :--- | :--- | :--- |
| [docs/01-architecture.md](docs/01-architecture.md) | 全体アーキテクチャ、独立ハブ構成（Rust / Tauri 拡張）、モノレポ構成、ADR | Architect / Tech Lead |
| [docs/02-protocol.md](docs/02-protocol.md) | WebSocket プロトコル v1（JSON 制御 + Binary メーター）、全メッセージスキーマ、ジェスチャー参照カウント | Architect / Backend / Frontend |
| [docs/03-security.md](docs/03-security.md) | 脅威モデル、認証・トークンローテーション、Origin/Host 検証、最小権限、誠実なユーザー説明文言 | Security Reviewer |
| [docs/04-plugin-integration.md](docs/04-plugin-integration.md) | C++ 自前 WS クライアント、Single-Consumer 解消、MixCompare 実 APVTS 整合、iPlug2 同期、RT 安全性 | C++ / Audio DSP Engineer |
| [docs/05-frontend-pov.md](docs/05-frontend-pov.md) | スマホ Web アプリ PoV UI/UX、iOS Safari 非 Secure Context 対策、Canvas 最適化、Capacitor 移行パス | Frontend / UX Engineer |
| [docs/06-review-checklist.md](docs/06-review-checklist.md) | マルチエージェント・レビューチェックリスト、OQ-01〜07 決定記録、レビューログ | All Reviewers / QA |
