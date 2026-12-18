# 01. 全体アーキテクチャ設計（v1.1）

## 1. PoV のゴールと基本方針

- **ゴール**: インストール不要・ストア審査不要の **ローカル Web アプリ** として、PC 上の DAW プラグインとスマートフォンを低遅延で双方向同期できることを実証する（Proof of Value）。
- **最優先検証シナリオ**: PC の DAW 上で動作する **MixCompare** を、リスニング位置からスマホブラウザで操作（HOST/WAV 切替、再生/停止、シーク、トラック選択、`HOST_GAIN` / `PLAYLIST_GAIN`、LPF、レベルメーター表示）する。
- **将来互換性**: 通信プロトコル（WebSocket）とフロントエンド（Vite + React 19）を共通設計とし、将来的に **Capacitor アプリ化**（mDNS 自動検出・ハプティクス・証明書ピニング暗号化・ストア配布）へ無痛で移行できるようにする。

---

## 2. システム構成（独立ローカルハブ方式）

DAW セッションでは複数のプラグイン・複数トラックが同時に起動するため、PC 側に独立した軽量 **ローカルハブ（`jmremote-hub`）** を 1 つ置き、各プラグインとスマホの中継点とする。

```mermaid
flowchart LR
    subgraph PC["PC (Windows / macOS / Linux)"]
        subgraph DAW["DAW Host (VST3 / AU / AAX / CLAP / Standalone)"]
            P1["MixCompare (JUCE)"]
            P2["ZeroEQ / Comp / Limit (JUCE)"]
            P3["Synth-80 / Synth81Z (iPlug2)"]
        end
        HUB["jmremote-hub (Rust / 将来 Tauri)\n(HTTP静的配信 + WSブローカー + 承認UI)"]
        P1 <-->|"ws://127.0.0.1:18765/plugin"| HUB
        P2 <-->|"ws://127.0.0.1:18765/plugin"| HUB
        P3 <-->|"ws://127.0.0.1:18765/plugin"| HUB
    end

    subgraph Mobile["Smartphone / Tablet (Same LAN)"]
        WEB["Mobile Browser (Safari / Chrome)\n※将来は Capacitor WebView"]
    end

    HUB <-->|"HTTP (UI配信) + WS (ws://LAN_IP:port/client)"| WEB
```

### 各コンポーネントの責務

| コンポーネント | 言語 / 技術 | 責務 |
| :--- | :--- | :--- |
| **`jmremote-hub-core`** | **Rust** (`axum` + `tokio` + `rust-embed`) | ・コアサーバ crate（UI 非依存）<br>・`127.0.0.1` で各プラグインからの登録・Ping/Pong・ジェスチャー参照カウント管理<br>・単一プライベート IPv4 でのスマホ WebUI 静的配信＋認証・セッション管理<br>・プラグイン ↔ スマホ間のメッセージルーティング・メーター購読制御 |
| **`jmremote-hub`** | **Rust CLI（PoV 初期）→ Tauri（トレイ・ネイティブ承認 UI 化時）** | ・`jmremote-hub-core` をラップする独立実行ファイル<br>・PoV 初期は CLI＋`127.0.0.1` ローカル管理画面で QR 表示・承認・接続端末一覧を提供<br>・配布品質のトレイ常駐・ネイティブ承認ダイアログが必要になった段階で Tauri シェルを追加 |
| **`jmremote-client`** | **C++17**（ゼロ外部依存の自前最小 RFC 6455 クライアント、PIMPL 隠蔽） | ・各プラグインから `127.0.0.1` のハブへ接続する薄いクライアント<br>・再接続、プロトコル変換、スレッド境界管理<br>・`JuceAdapter`（APVTS 連携）と `IPlug2Adapter`（`IParam` 連携）を提供 |
| **`jmremote-web`** | **Vite + React 19 + TypeScript (strict) + Zustand + MUI** | ・スマホ向けリモートコントローラー UI<br>・ビルド成果物を `jmremote-hub-core` に `rust-embed` で埋め込み配信<br>・オフラインの Demo Mode（開発・将来ストア審査兼用） |

---

## 3. リポジトリ構成（モノレポ）

`JmRemote` は独立した git リポジトリとし、各プラグインリポジトリからは **CMake `FetchContent`（コミット/タグ固定）** で `cpp/jmremote-client` を取り込む（`../JmRemote` 参照は `Synth80` の `scan-native-licenses.ts` が OS SDK 扱いで除外してしまうため禁止）。

```
JmRemote/
  docs/                    # 設計・仕様書
  protocol/                # JSON Schema / テストフィクスチャ
  hub/
    crates/hub-core/       # Rust コアサーバ (axum + tokio)
    apps/hub-cli/          # PoV 用 CLI ランチャー
    apps/hub-tauri/        # （任意・Phase 2+）トレイ常駐 & 承認 UI
  cpp/
    jmremote-client/       # ゼロ外部依存 C++17 WS クライアント (CMake target)
    adapters/juce/         # MixCompare / Zero 系アダプタ
    adapters/iplug2/       # Synth-80 / Synth81Z アダプタ
  web/                     # スマホ向け React 19 + Vite アプリ
```

---

## 4. ライフサイクルと独立ハブ運用

macOS App Sandbox（AUHostingService / GarageBand）での子プロセス起動ブロック・`$TMPDIR` 隔離および Pro Tools AAX での EDR 誤検知を避けるため、**プラグインからのハブ子プロセス自動起動は行わない**。

1. **通常時**: プラグインを起動しても LAN ポートは一切開かない。ユーザーが `jmremote-hub` を起動しない限りネットワーク待ち受けは存在しない。
2. **ハブ起動**: ユーザーが `jmremote-hub` を手動起動（将来は任意でトレイ常駐）すると：
   - OS 排他ロック（Windows Named Mutex / POSIX `flock`）を取得して二重起動を防止。
   - `127.0.0.1:<loopback_port>`（探索レンジ `18765–18785`）および選択された単一プライベート IPv4 `<lan_ip>:<lan_port>`（探索レンジ `8765–8785`）に明示バインド（`0.0.0.0` / `[::]` 禁止）。
   - ユーザー専用ディレクトリ（`0700`）へ原子的 `rename` で `hub.json` を書き出す。
3. **プラグイン合流**: プラグイン UI で「Remote ON」にすると `127.0.0.1` のハブへ接続・登録する。ハブ未起動時は UI に「JmRemote Hub を起動してください」と案内する（非致命的）。
4. **切断スコープの分離**:
   - プラグイン側の「Remote OFF」＝**自インスタンスのハブ切断のみ**（他トラックのプラグインやハブ本体は止めない）。
   - ハブ側の「停止 / 終了」＝**全スマホ切断＋LAN ポート閉鎖＋ロックファイル削除→終了**（リスナー停止 → ファイル削除 → 終了の順で TOCTOU を防止）。
5. **ゾンビ回収**: ハブ↔プラグイン間でも 5 秒間隔の Ping/Pong（15 秒タイムアウト）を行い、DAW クラッシュ時の半開接続を確実に回収する。

---

## 5. 非機能要件

| 項目 | 目標値 / 要件 |
| :--- | :--- |
| **操作レイテンシ** | スマホ操作 → DAW パラメータ反映まで LAN 内 **20ms 以下**（目標 5〜10ms） |
| **メーター更新レート** | **20〜30 Hz**（アクティブ表示中のインスタンスのみ購読、参照カウント管理） |
| **オーディオスレッド影響** | **完全ゼロ**（`processBlock` / `ProcessBlock` 内でのロック・確保・I/O 禁止） |
| **同時接続** | プラグイン最大 32 インスタンス、スマホクライアント最大 4 台を想定 |
| **対応 OS** | PC: Windows 10/11, macOS 13+（Linux は任意） / スマホ: iOS Safari 16+, Android Chrome |
| **NIC 選定** | デフォルトルート側プライベート IPv4（RFC 1918）を自動優先しつつ、ハブ UI で手動切替可能（VPN・Docker・WSL 仮想 NIC は自動選択から除外） |

---

## 6. Architecture Decision Records (ADR)

- **ADR-01（独立ローカルハブ方式）**: プラグイン内蔵サーバではなく独立ハブを採用。AAX/AU サンドボックス制約・バイナリ肥大・ポート競合を回避し、1 回の QR で全 6 製品を横断制御できる。子プロセス自動起動も不採用。
- **ADR-02（WebSocket 統一）**: OSC over UDP ではなく WebSocket（制御 JSON + メーター Binary）を採用し、Web アプリと将来 Capacitor アプリで通信層を 100% 共有。
- **ADR-03（ローカル HTTP 配信 → 将来 Capacitor 移行パス）**: PoV はクラウド不要・外部通信ゼロのローカル HTTP 配信で実施。プロトコルに `hubId` / `capabilities` / KV 形式 QR フラグメントを備え、将来の Capacitor 化（`wss://` 証明書ピニング + mDNS）を非破壊で実現。
- **ADR-04（ハブ実装: Rust + 必要時 Tauri）**: 最初から Rust（`axum` + `tokio`）で `hub-core` を実装し、二重実装を回避。トレイ常駐・ネイティブ承認 UI が必要になれば Tauri でラップする。
- **ADR-05（プラグイン側クライアント: ゼロ外部依存自前 WS）**: `127.0.0.1` 平文 `ws://` 専用のため、`IXWebSocket` 等の外部依存を避け C++17 約 500 行の最小 RFC 6455 クライアントを自前実装する。
