# JmRemote — 設計・仕様書（v1.2 / 本開発フェーズ）

> 開発資料の入口です。使い方（ユーザー向け、英語）は [リポジトリの README](../README.md) にあります。

**JmRemote** は、ローカル LAN 経由でスマートフォン（まずはインストール不要の Web アプリ、将来的に Capacitor 化も可能な設計）から以下のオーディオプラグイン群を双方向リアルタイム制御するためのリモートコントロール基盤です。

> **改訂履歴**:
> - `v1.0` (2026-12-18): 初版作成
> - `v1.1` (2026-12-18): 4 ロールのマルチエージェントレビュー指摘（全 Blocker / Major）および OQ-01〜OQ-07 の意思決定を反映
> - `v1.2` (2026-12-18): MixCompare での PoV 結果（[07](07-pov-report.md)）を受けて本開発へ移行。ADR-06〜09（プロトコル単一ソース・フレームワーク確定・統合 3 層構造・製品専用 UI 優先）と ADR-04 改訂（Tauri 早期導入）、ロードマップ（[08](08-roadmap.md)）を追加

## 対象プラグイン（当初の 6 製品と、あとから足した ZeroGate・ZeroStrip。ほかに TinyVU・TestTone・Synth-80 FX も対応）

| 製品 | フレームワーク | 主なリモート用途 |
| :--- | :--- | :--- |
| **MixCompare** | JUCE 8 + WebView | **PoV 最優先対象**。リスニング位置からの HOST/WAV 切替、再生/停止、シーク、トラック選択、HOST/WAV ゲイン・LPF、レベルメーター |
| **ZeroEQ** | JUCE 8 + WebView | 8 バンド EQ の微調整、バイパス、Pre/Post スペクトラム・Momentary LKFS 表示 |
| **ZeroComp** | JUCE 8 + WebView | コンプレッサー主要パラメータ調整、GR メーター表示 |
| **ZeroLimit** | JUCE 8 + WebView | リミッター主要パラメータ調整、出力・GR メーター表示 |
| **ZeroGate** | JUCE 9 + WebView | ゲート / ダッカーの主要パラメータ調整、カーブ・GR メーター表示（2026-12-30 に追加） |
| **ZeroStrip** | JUCE 9 + WebView | Gate・Comp・EQ・Limit を 5 つのスロットに差して並べ替えるチャンネルストリップ。スロットの操作、各エフェクトの操作、出力と VU（2026-12-31 に追加） |
| **Synth-80** | iPlug2 + WebView | パフォーマンス用マクロ/主要ノブ（Cutoff, Reso, Env, LFO）、プリセット切替、FX バイパス、簡易鍵盤/XY パッド |
| **Synth81Z** | iPlug2 + WebView | パフォーマンス用主要ノブ、プリセット切替、FX バイパス、簡易鍵盤/XY パッド |

## 確定した基本方針（v1.2）

- **ハブ実装**: 独立した **Rust (`axum` + `tokio`)** アプリ。コアロジックは UI 非依存の `hub-core` crate に置き、**本開発の初期段階で Tauri アプリ化**する（トレイ常駐・承認ウィンドウ・QR 表示）。CLI は開発専用として残し、配布しない（QR と承認はターミナルで行う）。管理機能は HTTP で公開しない（ADR-12）。プラグインからの子プロセス自動起動は行わない。
- **プロトコル**: [`protocol/`](../protocol/) の JSON Schema とフィクスチャを唯一の正とし、Rust / TypeScript / C++ の各実装は同じフィクスチャでテストする（ADR-06）。
- **フレームワーク**: MixCompare / ZeroEQ / ZeroComp / ZeroLimit / ZeroGate / ZeroStrip は **JUCE を継続**（OSS のため）、Synth-80 / Synth81Z は iPlug2（ADR-07）。
- **プラグイン側クライアント**: ゼロ外部依存の自前最小 RFC 6455 クライアント（C++17・平文 `ws://127.0.0.1` 専用・PIMPL 隠蔽）。各プラグインからは CMake `FetchContent`（タグ固定）で取り込み、手元の開発時だけ `FETCHCONTENT_SOURCE_DIR_JMREMOTE` でローカルの JmRemote に差し替える。製品固有の結線は各プラグインのリポジトリに置く（ADR-08）。
- **スマホ UI**: 製品ごとの専用 UI を主役とする（PoV で最も評価が高かった点。ADR-09）。
- **セキュリティ**: 単一プライベート IPv4 明示バインド（`0.0.0.0` 禁止）、ユーザー専用領域への原子的ロックファイル配置、256-bit `pairToken`＋PC 側承認、`sessionToken` は JS メモリ限定＋同時 1 接続・再接続時ローテーション。

## ドキュメント一覧

| ファイル | 内容 | 主な担当ロール |
| :--- | :--- | :--- |
| [01-architecture.md](01-architecture.md) | 全体アーキテクチャ、独立ハブ構成（Rust / Tauri 拡張）、モノレポ構成、ADR | Architect / Tech Lead |
| [02-protocol.md](02-protocol.md) | WebSocket プロトコル v1（JSON 制御 + Binary メーター）、全メッセージスキーマ、ジェスチャー参照カウント | Architect / Backend / Frontend |
| [03-security.md](03-security.md) | 脅威モデル、認証・トークンローテーション、Origin/Host 検証、最小権限、誠実なユーザー説明文言 | Security Reviewer |
| [04-plugin-integration.md](04-plugin-integration.md) | C++ 自前 WS クライアント、Single-Consumer 解消、MixCompare 実 APVTS 整合、iPlug2 同期、RT 安全性 | C++ / Audio DSP Engineer |
| [05-frontend-pov.md](05-frontend-pov.md) | スマホ Web アプリ PoV UI/UX、iOS Safari 非 Secure Context 対策、Canvas 最適化、Capacitor 移行パス | Frontend / UX Engineer |
| [06-review-checklist.md](06-review-checklist.md) | マルチエージェント・レビューチェックリスト、OQ-01〜07 決定記録、レビューログ | All Reviewers / QA |
| [07-pov-report.md](07-pov-report.md) | MixCompare での PoV 結果、守るべき体験、本開発の受け入れ基準、PoV コードの課題 | All |
| [08-roadmap.md](08-roadmap.md) | 本開発のフェーズ・作業順序・完了条件・既知の課題 | Tech Lead |
| [09-hub-distribution.md](09-hub-distribution.md) | Tauri 版ハブのビルド・振る舞い・署名と配布の手順 | Tech Lead / Release |
| [10-macos-handoff.md](10-macos-handoff.md) | macOS での実機確認の引き継ぎ（コードの取り出し方・ビルド・macOS 固有の確認項目・結果の渡し方） | Mac で作業するエージェント |
| [11-device-test-checklist.md](11-device-test-checklist.md) | ハブ・スマホ・8 製品の実機確認チェックリスト（2026-12-21-9 時点） | QA |
| [protocol/README.md](../protocol/README.md) | プロトコル v1 の正（JSON Schema・フィクスチャ）と互換性ルール | Architect / 全実装者 |

## リポジトリ構成とビルド

| ディレクトリ | 中身 | 主なコマンド |
| :--- | :--- | :--- |
| `protocol/` | JSON Schema（`schema/`）とフィクスチャ（`fixtures/`） | — （各実装のテストから参照） |
| `hub/` | Rust ワークスペース（`crates/hub-core`, `apps/hub-cli`, `apps/hub-tauri`） | `cargo test`（先に `web` で `bun run build`）。Tauri 版は `bun run build:admin` のあと `cargo build -p jmremote-hub-tauri`（[09](09-hub-distribution.md)） |
| `cpp/jmremote-client/` | C++17 WS クライアント | `cmake -S cpp -B build -DJMREMOTE_BUILD_TESTS=ON` → `cmake --build build` → `ctest --test-dir build -C Debug`（アダプタのテストも走る） |
| `cpp/adapters/juce/` | JUCE アダプタ（ヘッダオンリー） | 各プラグインのビルドで使用 |
| `cpp/adapters/iplug2/` | iPlug2 アダプタ（ヘッダオンリー。Synth-80 FX） | 各プラグインのビルドで使用。テストは上の `cpp` のビルドで走る |
| `web/` | スマホ向け React アプリ（`index.html`）とハブ管理画面（`admin.html`）。共通デザインは `src/design/`（Zero シリーズ準拠） | `bun install` → `bun run build` / `bun run build:admin` / `bun run test:run`。管理画面の見た目確認は `bun run dev:admin-preview` |

PoV 時点のスナップショットはタグ `pov-0.1` に残してある。

ハブの配布用ビルドは、Windows（署名付き）が `build_windows.ps1`、Linux（deb / rpm / tar.gz）が `build_linux.sh`、macOS（署名・公証付きの pkg / zip）が `build_macos.zsh`。ハブと JUCE の 8 製品をまとめて入れるオールインワン版は、`build_all_in_one_windows.ps1` と `build_all_in_one_macos.zsh`（[09](09-hub-distribution.md) §4）。

## ライセンス

MIT License（[LICENSE](../LICENSE)）。ハブが同梱する第三者のライセンス表記は、ハブの画面右上のクレジットから開くダイアログで読める（ADR-14）。
