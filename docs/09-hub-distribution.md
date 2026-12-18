# 09. ハブ（Tauri アプリ）のビルドと配布（v1.2）

ロードマップ Phase 1-B（[08](08-roadmap.md)）で作った Tauri 版ハブ `hub/apps/hub-tauri` のビルド方法と、配布に向けた署名・公証の手順をまとめる。**署名付きの配布パイプラインはまだ作っていない**（本書は調査結果と手順の記録）。

## 1. 構成

| 部分 | 場所 | 内容 |
| :--- | :--- | :--- |
| アプリ本体 | `hub/apps/hub-tauri/` | Tauri v2。`hub-core` を同一プロセスで起動し、トレイ・管理ウィンドウ・単一起動・終了順序を担当 |
| 管理画面 | `web/admin.html` + `web/src/admin/` | React 19 + MUI。`bun run build:admin` で `web/dist-admin/` に出力し、Tauri がアプリに埋め込む |
| スマホ UI | `web/index.html` + `web/src/` | `bun run build` で `web/dist/` に出力し、`hub-core` が埋め込んで LAN に配信する |

管理画面とスマホ UI は**ビルド出力先を分けている**（OQ-09 の決定）。管理画面は LAN に配信されないので、スマホやほかの端末から開かれることはない。

## 2. 開発時のビルドと起動

```powershell
cd web
bun install
bun run build         # スマホ UI → web/dist（hub-core が埋め込む）
bun run build:admin   # 管理画面 → web/dist-admin（Tauri が埋め込む）
cd ../hub
cargo build -p jmremote-hub-tauri
./target/debug/jmremote-hub.exe
```

- **開発用 CLI**（`cargo run -p jmremote-hub-cli`）: Tauri や WebView なしでハブを動かせる。QR はターミナルに描かれ、接続要求には `y` で答える。`r` = QR の更新、`s` = スマホとプラグインの一覧、`d <番号>` = スマホの切断、`q` = 終了。**配布物には含めない**（ADR-12）。Tauri 版とは同時に動かない。
- `hub/` のワークスペースは `default-members` に Tauri アプリを含めていない。`cargo build` / `cargo test` / `cargo clippy` を素で実行するとコアと CLI だけが対象になる（WebView のビルド環境と `web/dist-admin` を要求しないため）。Tauri アプリは `-p jmremote-hub-tauri` で明示する。
- デバッグビルドはコンソールが開き、ログが見える（`RUST_LOG=debug` で詳細）。リリースビルドはコンソールなし（`windows_subsystem = "windows"`）。
- 管理画面だけを直すときは `bun run build:admin` のあと Tauri アプリを再ビルドする（`frontendDist` はコンパイル時に埋め込まれる）。
- **見た目の確認は Tauri アプリを起動せずにできる**: `cd web && bun run dev:admin-preview` で `http://localhost:5180/admin.html` を開くと、Tauri の API をサンプルデータのモック（`web/src/admin/preview/mockTauri.ts`）に差し替えた管理画面がブラウザで動く。ボタンも操作できる。本番ビルドには含まれない。

## 3. アプリの振る舞い（docs/01 §4 の実装）

| 項目 | 実装 |
| :--- | :--- |
| 二重起動防止 | (1) Tauri の single-instance プラグイン：2 つ目の起動は既存ウィンドウを前面に出して終了する。(2) `hub-core` のユーザー単位の排他ロック（`hub.lock` に OS のファイルロック）：Tauri 版と CLI 版も同時には動かない（後から起動した方が「別の JmRemote Hub が起動しています」で止まる） |
| ハブ ID | `hub-id` ファイルに永続化。Tauri 版と CLI 版で共通（Windows / macOS は `hub.json` と同じフォルダ、Linux は `$XDG_CONFIG_HOME/jmremote`） |
| 管理ウィンドウ | 880×680 の 2 カラム。左にペアリング（QR と説明・待ち受け先・ネットワーク選択を横並び）、デバイス一覧、接続の注意書き。右にプラグイン一覧（トラック色・プラグイン名・トラック名・フォーマット・短縮 ID）。並び順はスマホでドラッグした順（ハブが `instance-order.json` に保存。最初は接続した順）。承認依頼が来ると QR の枠を承認カードに差し替える（QR はその時点で使用済み）。左右は等分。デバイス一覧は左カラムの空きを埋め、多いときは一覧の中だけがスクロールする。終了ボタンはどのスクロール領域にも入らないフッターの右端。幅 720px 未満では 1 列に積み、フッターの上だけがスクロールする。表記は「Device」（スマホに限らずタブレットも使うため） |
| ウィンドウを閉じる | 非表示にするだけ（トレイに常駐し、ハブは動き続ける） |
| トレイ | 左クリックでウィンドウ表示。メニュー：Show Window / Renew QR Code / Quit JmRemote Hub |
| 言語・見た目 | 英語のみ。Zero シリーズのデザインシステム（`web/src/design/`、ADR-11） |
| ペアリングコード | QR の横に「Or enter this code on the device」と 8 文字のコード（`4F7K-9QX2`）を出す。ホーム画面に追加した JmRemote のページなど、QR を読めない端末用。QR と同じく 1 回限りで、使用済みになると打ち消し線で薄く表示し、QR の更新で新しくなる。開発用 CLI は QR の URL の下に出す |
| 承認依頼 | 新しい依頼が来ると、非表示でもウィンドウを前面に出し、タスクバーで注意を引く。承認カードの「Remember this device」（既定でオン）を付けて承認すると、その端末は次から QR も承認もなしでつながる（ADR-13）。同じ端末の古い記録（同じ名前・同じ IP で、今はつながっていない覚えた端末）があると、その下に「Replace its older entry (seen 3 days ago)」（既定でオン、Remember がオフなら無効）を出し、承認で古い記録を消す。CLI は `y` で置き換えも行う。古いページから来た依頼（公開鍵なし）では出さない |
| 覚えた端末 | Devices 一覧の先頭に「Remembered」の印付きで出す（つながっていれば IP、なければ「Seen 3 days ago」）。Forget で忘れさせる（つながっていれば切れ、次は QR が必要）。保存先はハブ ID の隣の `devices.json`（公開鍵・名前・日時だけ。秘密の値はない）。開発用 CLI では承認時に `y`（覚える）/ `o`（今回だけ）、`f <番号>` で忘れさせる |
| ネットワークの切り替え | ハブを同じプロセス内で再起動する（スマホとプラグインはいったん切断。プラグインは自動再接続）。選択はアプリの設定フォルダの `settings.json` に保存 |
| 自動選択 | デフォルトルート側のプライベート IPv4 を優先し、VMware / VirtualBox などの仮想アダプタは後ろに回す。VPN・Docker・WSL のインターフェースは候補に出さない |
| 終了 | 全接続を閉じてリスナーを止める → `hub.json` を削除 → ロックを解放 → 終了（3 秒の猶予つき。実測は 1 ミリ秒未満） |
| 外部通信 | なし。自動アップデータは入れていない（ADR-04） |

## 4. 配布用ビルド（未実施・手順）

Tauri の配布物（インストーラ・`.app`・`.dmg` など）は Tauri CLI で作る。CLI はまだ依存に入れていない。

```powershell
cd hub/apps/hub-tauri
bunx @tauri-apps/cli@2 build    # web の 2 つのビルドを済ませてから
```

- アイコンは `hub/apps/hub-tauri/icons/`（仮のデザイン。正式なアイコンができたら `tauri icon` で一式を作り直す）。
- `tauri.conf.json` の `bundle.targets` は `"all"`。Windows は NSIS / MSI、macOS は `.app` / `.dmg`、Linux は `.deb` / AppImage など。

### Windows（Authenticode）

既存プラグインの `build_windows.ps1` と同じ Azure Key Vault の証明書を、同じ `azuresigntool` で使う。Tauri は `bundle.windows.signCommand` に書いたコマンドを、署名する各ファイル（`%1`）に対して実行する。

```json
{
  "bundle": {
    "windows": {
      "signCommand": "azuresigntool sign -kvu %AZURE_KEYVAULT_URL% -kvc %AZURE_CERT_NAME% -kvm -tr http://timestamp.digicert.com -td sha256 -fd sha256 %1"
    }
  }
}
```

- 認証は既存スクリプトと同じく `-kvm`（`AZURE_CLIENT_ID` / `AZURE_TENANT_ID` / `AZURE_CLIENT_SECRET`、または `az login`）。秘密情報は設定ファイルに書かない。
- 環境変数の展開がこの書き方で効くかは、配布パイプラインを作るときに確認する（効かなければ `signCommand` から小さな PowerShell スクリプトを呼ぶ）。

### macOS（署名・公証）

- 署名 ID は `bundle.macOS.signingIdentity` か環境変数 `APPLE_SIGNING_IDENTITY`（`security find-identity -v -p codesigning` で確認）。
- 公証は App Store Connect API（`APPLE_API_ISSUER` / `APPLE_API_KEY` / `APPLE_API_KEY_PATH`）か Apple ID（`APPLE_ID` / `APPLE_PASSWORD`（アプリ固有パスワード）/ `APPLE_TEAM_ID`）を環境変数で渡すと、`tauri build` が行う。既存プラグインの `build_macos.zsh` の notarytool 設定と揃える。
- 初回起動時にローカルネットワーク／着信接続の許可ダイアログが出る（管理画面の説明文に記載済み）。

## 5. 未確認・未実装

- macOS / Linux でのビルドと動作（Windows 11 でのみ確認）。
- 配布用バンドルの作成と署名・公証（本書 §4 の手順は未実行）。
- OS ログイン時の自動起動（設計上は任意。未実装）。
- 正式なアプリアイコン。
