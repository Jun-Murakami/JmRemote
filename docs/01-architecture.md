# 01. 全体アーキテクチャ設計（v1.2）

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
| **`jmremote-hub`** | **Tauri アプリ（配布物）＋ Rust CLI（開発専用・配布しない）** | ・`jmremote-hub-core` をラップする独立実行ファイル<br>・Tauri 版: トレイ常駐、QR 表示、接続承認、接続端末一覧・切断（ADR-04 改訂）<br>・CLI 版: QR をターミナルに描き、接続承認・端末一覧・切断もターミナルで行う開発用ランチャー（ADR-12） |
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
    apps/hub-cli/          # 開発専用 CLI ランチャー（ターミナルで QR・承認。配布しない）
    apps/hub-tauri/        # 配布用 Tauri アプリ（トレイ常駐 & 承認 UI、Phase 1 で導入）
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
2. **ハブ起動**: ユーザーが `jmremote-hub` を起動（Tauri 版はトレイ常駐・OS ログイン時の自動起動を任意で選べる）すると：
   - ユーザー単位の排他ロック（`hub.json` と同じフォルダの `hub.lock` に OS のファイルロック：Windows は LockFileEx、Unix は flock）を取得して二重起動を防止。Tauri 版と CLI 版の同時起動も防ぐ。プロセスが落ちればロックは OS が解放する。Tauri 版は加えて single-instance プラグインで 2 つ目の起動を既存ウィンドウへ引き渡す。
   - `127.0.0.1:<loopback_port>`（探索レンジ `18765–18785`）および選択された単一プライベート IPv4 `<lan_ip>:<lan_port>`（探索レンジ `8765–8785`）に明示バインド（`0.0.0.0` / `[::]` 禁止）。
   - ユーザー専用ディレクトリ（`0700`）へ原子的 `rename` で `hub.json` を書き出す。
   - ハブ ID は `hub-id` に永続化し、起動のたびに同じ値を使う（Tauri 版と CLI 版で共通）。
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
| **対応 OS** | PC: Windows 10/11, macOS 10.15+（プラグインと同じ。Linux は任意） / スマホ: iOS Safari 16+, Android Chrome |
| **NIC 選定** | デフォルトルート側プライベート IPv4（RFC 1918）を自動優先しつつ、ハブ UI で手動切替可能（VPN・Docker・WSL 仮想 NIC は自動選択から除外） |

---

## 6. Architecture Decision Records (ADR)

- **ADR-01（独立ローカルハブ方式）**: プラグイン内蔵サーバではなく独立ハブを採用。AAX/AU サンドボックス制約・バイナリ肥大・ポート競合を回避し、1 回の QR で全 6 製品を横断制御できる。子プロセス自動起動も不採用。
- **ADR-02（WebSocket 統一）**: OSC over UDP ではなく WebSocket（制御 JSON + メーター Binary）を採用し、Web アプリと将来 Capacitor アプリで通信層を 100% 共有。
- **ADR-03（ローカル HTTP 配信 → 将来 Capacitor 移行パス）**: PoV はクラウド不要・外部通信ゼロのローカル HTTP 配信で実施。プロトコルに `hubId` / `capabilities` / KV 形式 QR フラグメントを備え、将来の Capacitor 化（`wss://` 証明書ピニング + mDNS）を非破壊で実現。
- **ADR-04（ハブ実装: Rust + Tauri）** — *v1.2 で改訂*: 最初から Rust（`axum` + `tokio`）で `hub-core` を実装し、二重実装を回避。当初は「必要になれば Tauri でラップ」としていたが、**本開発の初期（Phase 1）で Tauri アプリ化する**。理由: (1) 一般ユーザーに配る形がコンソール画面では成立しない、(2) 承認・QR・接続端末一覧は配布形態に強く依存し、後から載せ替えると UI とライフサイクル（起動・終了・二重起動防止・ロックファイル削除）を作り直すことになる、(3) 署名・公証・インストーラを早期に通しておくと、製品化直前のリスクが減る。制約: 外部通信ゼロの原則（[03](03-security.md) §1）を守るため、**Tauri の自動アップデータは使わない**（更新は配布サイトからの手動ダウンロード）。CLI は `hub-core` の統合テストと開発用に残す。
- **ADR-05（プラグイン側クライアント: ゼロ外部依存自前 WS）**: `127.0.0.1` 平文 `ws://` 専用のため、`IXWebSocket` 等の外部依存を避け C++17 約 500 行の最小 RFC 6455 クライアントを自前実装する。
- **ADR-06（プロトコルの単一ソース）** — *v1.2*: プロトコル v1 の正は [`protocol/`](../protocol/README.md) の JSON Schema とフィクスチャとし、[02](02-protocol.md) は解説文書と位置付ける。Rust（hub）・TypeScript（web）・C++（jmremote-client）は**同じフィクスチャを読むテスト**で整合を保証する。PoV では 3 言語で別々に手書きしており、C++ はキー名の文字列検索で JSON を読んでいた（構造を見ないため、入れ子に同名キーがあると誤読する）。6 製品 × 3 言語に広げる前に契約を一本化する。C++ の JSON 処理は `jmremote::detail` 内の自前最小パーサとし、nlohmann/json 等は同梱しない（ヘッダを PIMPL で隠しても、同じバイナリ内で Synth-80 同梱の別バージョンとリンクされると ODR 違反になりうるため）。
- **ADR-07（各製品のフレームワーク）** — *v1.2*: MixCompare / ZeroEQ / ZeroComp / ZeroLimit は **JUCE を継続**する（いずれも OSS として公開しているため、JUCE のライセンス条件と両立する）。Synth-80 / Synth81Z は iPlug2。MixCompare の `iPlug2-migration` ブランチは JmRemote の前提にしない。したがって**先に作り込むアダプタは JUCE 用**で、MixCompare で固めたものを Zero シリーズへそのまま展開し、iPlug2 アダプタは Synth 統合時（Phase 4）に作る。
- **ADR-08（プラグイン統合の 3 層構造）** — *v1.2*: プラグイン側を (1) 通信層 `cpp/jmremote-client`（フレームワーク非依存）、(2) フレームワーク層 `cpp/adapters/{juce,iplug2}`（パラメータ監視・スレッド受け渡し・ライフタイム）、(3) **製品結線層（各プラグインのリポジトリ側）**（公開パラメータ・固有コマンド・状態 JSON・メーター構成）に分ける。製品の内部構造に触れるコードは (3) にだけ置き、JmRemote には持ち込まない。取り込みは `FetchContent`（タグ固定）とし、手元の開発時は `-DFETCHCONTENT_SOURCE_DIR_JMREMOTE=<JmRemote のパス>` で差し替える（リリースビルドの再現性と手元の編集ループを両立）。PoV の `add_subdirectory(../JmRemote/...)` は廃止する。
- **ADR-10（ハブ管理画面は `web/` の別エントリ）** — *v1.2*: Tauri 版ハブの管理画面（QR・承認・端末管理）は、スマホ UI と同じ `web/` に別エントリ `admin.html` として置き、`web/dist-admin` に別ビルドして Tauri に埋め込む。理由: (1) React 19 + MUI + TypeScript strict の同じ技術・テーマ・生成型をそのまま使え、別の JS プロジェクトを増やさない、(2) ビルド出力を分けることで、管理画面が LAN に配信されることはない。画面のデータは `hub-core::admin` から同じプロセス内で取る（HTTP は使わない。ADR-12）。
- **ADR-11（UI のデザインシステムと言語）** — *v1.2*: JmRemote の UI はすべて **MixCompare を含む Zero シリーズのデザインシステムを踏襲**する（スレートのウィンドウ背景、暗いパネル、細い製品名ヘッダー、大文字の小見出し、Jost / Red Hat Mono、primary `#4fc3f7`・accent `#ffab00`）。トークンと部品は `web/src/design/` に集約し、製品の `webui/src/theme/index.ts` と同じ値を保つ。**UI は英語のみ**：ハブアプリ（Tauri 版の管理画面・トレイ・エラーメッセージ、開発用 CLI の表示）も、スマホ UI（ペアリング・一覧・操作画面・エラー）も英語で書く（スマホ UI は 2026-12-18 に決定。`index.html` も `lang="en"`）。トラック名やプレイリストの曲名など利用者のデータは、そのまま表示する（和文フォールバックのフォントは残す）。
- **ADR-13（覚えた端末は QR なしで再接続・秘密の値を流さない）** — *v1.2*: PC で「Remember this device」を選んで承認した端末は、次からページを開くだけでつながる（QR も PC の承認もいらない）。スマホが Ed25519 の鍵を持ち、ハブは公開鍵だけを `devices.json` に覚える。ペアリングでは公開鍵だけを送り、照合コードはハブが先に約束した乱数（`auth.challenge.pairCommitment` → `auth.pending.hubNonce`）と公開鍵から作るので、途中で鍵をすり替えるとコードが食い違う。再接続は接続ごとの challenge への署名。理由: 起動のたびの QR 読み取りが手間で、長く使える合言葉をそのまま送る方式（ベアラートークン）では盗聴で乗っ取られるため。http のページでは WebCrypto が使えないので、署名とハッシュは `@noble` の純 JS 実装で行う。秘密鍵をブラウザに置く点は 03 の「`sessionToken` はメモリだけ」の例外で、PC 側の Forget と 30 日での自動忘却で抑える（docs/02 §4.1、03 §2）。
- **ADR-14（ライセンスは MIT・第三者の表記は本文ごと同梱）** — *v1.2、改訂*: JmRemote（ハブ・C++ クライアント・JUCE / iPlug2 アダプタ・スマホ UI）は **MIT License** で公開する（リポジトリ直下の `LICENSE`）。最初は Zero シリーズや MixCompare と揃えて AGPL-3.0-or-later にしたが、公開前に MIT へ改めた。C++ クライアントとアダプタはクローズドソースの Synth-80 / Synth81Z にも組み込むため、AGPL だとその About に AGPL のコードとして載り、配布条件の説明が要る。MIT なら AGPL の製品（Zero シリーズ・MixCompare・TinyVU・TestTone）にもクローズドの製品にも、ふつうの許諾表示だけで入れられる。スマホ UI の製品ビューは作者自身のプラグイン（AGPL の製品と Synth-80）の画面を作者が作り直したもので、JmRemote のリポジトリの著作者も作者だけなので、作者の判断で MIT にした（外部からの貢献を受け入れるときは、その条件を先に決める）。ハブの配布物には、依存パッケージ（npm）と Rust クレートの著作権表示とライセンス本文を埋め込み、管理画面のクレジットから開くダイアログで読めるようにする。一覧は `web/scripts/generate-licenses.ts` がビルドのたびに作る（Synth-80 の方式。`license-checker` は更新が止まっているので使わない）。Synth-80 は自分の台帳（`third-party-licenses.json`）に「JmRemote client — MIT」として載せる。
- **ADR-12（HTTP の管理 API を持たない・CLI は開発専用）** — *v1.2*: ハブは**管理機能を HTTP で公開しない**。ループバック（127.0.0.1）で待ち受けるのはプラグイン用の `/plugin` だけにする。Tauri 版は管理画面から同じプロセス内の関数を呼び、開発用 CLI は QR をターミナルに描いて承認もターミナルのキー入力で行う。理由: Phase 1-C で塞いだ DNS リバインディング・CSRF の穴は、CLI 用に用意したループバックの管理 API（`/admin/*`）のものだった。Tauri 版はこの API を使っていないのに同じものを公開しており、検査で守るより入口そのものをなくす方が確実。CLI は WebView のビルド環境なしで動かせる開発・デバッグ用、Tauri 版が未確認の OS での逃げ道として残すが、**インストーラや署名の対象にせず配布しない**。テスト用に承認を省くオプションも付けない。
- **ADR-09（製品専用 UI を主役にする）** — *v1.2*: PoV で最も評価が高かったのは「製品専用のタッチ UI で直感的に操作でき、結果が手元の画面に直接返ってくる」点（[07](07-pov-report.md)）。スマホ UI は**製品ごとの専用ビューを第一級**とし、パラメータ記述から自動生成する汎用ビューは「専用ビュー未実装の製品・新パラメータ」のための**フォールバック**に留める。専用ビューは製品非依存のコア（プロトコル・状態管理・ジェスチャー・エコー抑制・メーター描画）の上に薄く載せ、コア側の改善が全製品に効く構造にする。
