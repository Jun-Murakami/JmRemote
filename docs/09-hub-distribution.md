# 09. ハブ（Tauri アプリ）のビルドと配布（v1.3）

ロードマップ Phase 1-B（[08](08-roadmap.md)）で作った Tauri 版ハブ `hub/apps/hub-tauri` のビルド方法と、配布に向けた署名・公証の手順をまとめる。Windows の署名付きビルドは リポジトリのルートの `build_windows.ps1`、Linux のパッケージは `build_linux.sh`、macOS の署名・公証付きのインストーラーは `build_macos.zsh`（§4）。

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
| 管理ウィンドウ | 880×680 の 2 カラム。左にペアリング（QR と説明・待ち受け先・ネットワーク選択を横並び）、デバイス一覧、接続の注意書き。右にプラグイン一覧（トラック色・プラグイン名・トラック名・フォーマット・短縮 ID）。並び順はスマホかこの画面でドラッグした順（ハブが `instance-order.json` に保存し、どちらで変えても全スマホに送る。最初は接続した順）。Plugins の行は全体がドラッグハンドル（右端に ≡ の印。スマホの一覧と同じ dnd-kit。マウスは 5px 動かすと掴み、タッチは 200ms 押してから、キーボードは ≡ にフォーカスして Space）。離すと画面はすぐその順になり、アプリのコマンド `reorder_plugins`（`HubState::reorder_instances`、スマホの `instances.reorder` と同じ処理）で保存と送信をする。承認依頼が来ると QR の枠を承認カードに差し替える（QR はその時点で使用済み）。左右は等分。デバイス一覧は左カラムの空きを埋め、多いときは一覧の中だけがスクロールする。終了ボタンはどのスクロール領域にも入らないフッターの右端。幅 720px 未満では 1 列に積み、フッターの上だけがスクロールする。表記は「Device」（スマホに限らずタブレットも使うため） |
| ウィンドウを閉じる | 非表示にするだけ（トレイに常駐し、ハブは動き続ける）。Linux でトレイを表示しないデスクトップ（標準の GNOME など）では、隠すと戻す手段がなくなるので、代わりに最小化する。閉じるたびに調べる（D-Bus の `org.kde.StatusNotifierWatcher` にホストがいるか。GNOME は拡張機能で後から変わる）。もう一度起動しても、動いているハブのウィンドウが前に出る |
| トレイ | 左クリックでウィンドウ表示。メニュー：Show Window / Renew QR Code / Quit JmRemote Hub。アイコンは macOS ではテンプレート画像（白黒をメニューバーが塗り分ける）、Windows ではアプリのアイコン（§4「アイコン」）。Linux は共通の仕組み（StatusNotifierItem、`libayatana-appindicator3`）で出す。左クリックの扱いはデスクトップ次第なので、操作はメニューから。ライブラリがない環境では、トレイなしで起動する（ログに警告） |
| タイトルバー（macOS） | 描かない（`tauri.conf.json` の `titleBarStyle: "Overlay"`・`hiddenTitle: true`）。閉じる・しまう・拡大のボタンは管理画面のヘッダーの左に重なり、ヘッダーはその分（60px）左を空ける。ヘッダーをドラッグすると窓が動き、ダブルクリックで拡大する（`data-tauri-drag-region="deep"`、権限 `core:window:allow-start-dragging`）。クレジットはボタン扱いなのでドラッグにならない |
| タイトルバー（Windows） | macOS と同じく描かない（`main.rs` の `set_decorations(false)`。枠の影・角丸・端でのサイズ変更は残る）。しまう・最大化・閉じるのボタンは、画面がヘッダーの右端、クレジットの右に描く（`web/src/admin/WindowButtons.tsx`）。Windows のボタンは Web の画面に重ねられないので、OS のアイコン用フォント（Segoe Fluent Icons、Windows 10 は Segoe MDL2 Assets）と Windows 11 の寸法・色に合わせた。ヘッダーは CSS の `app-region: drag` で、WebView2 が OS にタイトルバーとして渡す（ドラッグとダブルクリックは OS が処理する）。権限は `capabilities/windows.json`。最大化ボタンに乗せたときのスナップレイアウトは出ない（WebView2 159 は `app-region: maximize` に未対応。Win+Z は OS の機能として残る）。Linux は OS のタイトルバーのまま |
| 言語・見た目 | 英語のみ。Zero シリーズのデザインシステム（`web/src/design/`、ADR-11）。OS の設定にかかわらず常にダーク（ウィンドウ枠は `tauri.conf.json` の `theme: "Dark"`、ページは `color-scheme: dark`。明るいタイトルバーの下だと灰色の地とクレジットが暗く沈んで見えるため） |
| クレジットとライセンス | 右上の「by Jun Murakami」で About／ライセンスダイアログを開く（プラグインと同じ）。ハブ自身（v、開発者、Made with Tauri、MIT License、ソースへのリンク、無保証の文言）、Backend Dependencies（アプリにリンクされる Rust クレート。入っている OS 付き）、Frontend Dependencies（2 つの web バンドルの npm パッケージ）。ライセンス名を押すと本文が開く（一度に 1 つ）。一覧はダイアログを初めて開いたときに読み込む（別チャンク）。リンクは `open_external` コマンドで OS のブラウザに開く（https のみ。ウィンドウ自身には opener の権限を与えていない） |
| ライセンス一覧の生成 | `web/scripts/generate-licenses.ts`（`bun run licenses`。`bun run build:admin` が先に実行する）。npm は `package.json` の `dependencies` から `node_modules` を Node と同じ規則でたどり、Rust は `cargo metadata` で `jmremote-hub-tauri` から通常の依存だけをたどる（ビルドスクリプト・dev 依存・proc macro はバイナリに入らないので除く。Windows / macOS / Linux それぞれのターゲットで）。各パッケージの LICENSE 系ファイル（`A AND B` なら全部）と NOTICE を本文として入れ、同じ本文は 1 回だけ保存する。crates.io の公開物にライセンスファイルがないクレート（objc2 系、webview2-com など）は、宣言されたライセンスの標準の本文（`web/scripts/license-texts/`、選べるなら MIT）に作者名の著作権行を付けて入れ、ダイアログでもその旨を出す。それ以外で本文が見つからなければ失敗する。出力 `web/src/admin/third-party-licenses.json` はコミットし、依存が変わったときだけ差分が出る（`--check` で古いかどうかを確かめられる） |
| ペアリングコード | QR の横に「Or enter this code on the device」と 8 文字のコード（`4F7K-9QX2`）を出す。ホーム画面に追加した JmRemote のページなど、QR を読めない端末用。QR と同じく 1 回限りで、使用済みになると打ち消し線で薄く表示し、QR の更新で新しくなる。開発用 CLI は QR の URL の下に出す |
| 承認依頼 | 新しい依頼が来ると、非表示でもウィンドウを前面に出し、タスクバーで注意を引く。承認カードの「Remember this device」（既定でオン）を付けて承認すると、その端末は次から QR も承認もなしでつながる（ADR-13）。同じ端末の古い記録（同じ名前・同じ IP で、今はつながっていない覚えた端末）があると、その下に「Replace its older entry (seen 3 days ago)」（既定でオン、Remember がオフなら無効）を出し、承認で古い記録を消す。CLI は `y` で置き換えも行う。古いページから来た依頼（公開鍵なし）では出さない |
| 覚えた端末 | Devices 一覧の先頭に「Remembered」の印付きで出す（つながっていれば IP、なければ「Seen 3 days ago」）。Forget で忘れさせる（つながっていれば切れ、次は QR が必要）。保存先はハブ ID の隣の `devices.json`（公開鍵・名前・日時だけ。秘密の値はない）。開発用 CLI では承認時に `y`（覚える）/ `o`（今回だけ）、`f <番号>` で忘れさせる |
| ネットワークの切り替え | ハブを同じプロセス内で再起動する（スマホとプラグインはいったん切断。プラグインは自動再接続）。選択はアプリの設定フォルダの `settings.json` に保存 |
| 自動選択 | デフォルトルート側のプライベート IPv4 を優先し、VMware / VirtualBox などの仮想アダプタは後ろに回す。VPN・Docker・WSL のインターフェースは候補に出さない |
| 終了 | 全接続を閉じてリスナーを止める → `hub.json` を削除 → ロックを解放 → 終了（3 秒の猶予つき。実測は 1 ミリ秒未満）。Linux ではログアウトや `kill` のシグナル（SIGTERM / SIGINT / SIGHUP）でも同じ順で終わる |
| Linux の描画 | WebKitGTK の GPU を使う描画経路は、ドライバによって空のウィンドウになるので使わない（プラグインと同じく `WEBKIT_DISABLE_DMABUF_RENDERER` と `WEBKIT_DISABLE_COMPOSITING_MODE` を立てる。利用者が値を決めていればそれを尊重する） |
| ログイン時の自動起動 | 左下の「Start at login」（既定はオフ）。詳細は §3.1 |
| ネットワークが後からつながる | ログイン直後は Wi-Fi より先にハブが起動しうる。プライベート IPv4 がなく `127.0.0.1` で待ち受けているとき、または利用者が選んだインターフェースがまだなくて別のもので動いているときは、3 秒ごとに調べ、現れたらハブをそこで起動し直す（後者はスマホがつながっていない間だけ）。手で起動した場合も同じ |
| 外部通信 | なし。自動アップデータは入れていない（ADR-04） |

### 3.1 ログイン時の自動起動（`src/login_start/`）

設定は OS が持ち、ハブの `settings.json` には書かない。画面は 2 秒ごとに OS の状態を読んで表示するので、OS の設定画面で変えればチェックも変わる。

| OS | 登録先 | 利用者が OS 側で切ったとき |
| :--- | :--- | :--- |
| Windows | `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` の値「JmRemote Hub」（パスは引用符付き、260 文字まで） | 設定 › アプリ › スタートアップ（タスクマネージャーと共通）のスイッチは `Explorer\StartupApproved\Run` に残る。チェックは付いたまま「Turned off in Windows Settings」と「Open Settings」（`ms-settings:startupapps`）を出す |
| macOS 13 以降 | `SMAppService.mainApp`（アプリ自身をログイン項目にする） | 状態が `requiresApproval` になる。「Not allowed in System Settings yet」と「Open Settings」（ログイン項目の設定を開く）を出す。macOS 12 以前ではチェックを無効にする |
| Linux | `$XDG_CONFIG_HOME/autostart/jmremote-hub.desktop`（既定は `~/.config`） | 利用者自身のファイルなので、`Hidden=true` などの印があればチェックなしと表示し、付け直せば書き直す |

- **OS 側で切った利用者の選択は上書きしない**。Windows の `StartupApproved` は形式が公開されていないので、読むだけにする（先頭バイトが奇数ならオフ）。パッケージ版アプリの API も、利用者が切った項目をアプリから有効に戻せない。
- **`tauri-plugin-autostart` を使わない理由**（2.7.0 / auto-launch 0.6.0 で確認）：Windows で有効にすると `StartupApproved` を「オン」に書き換える、パスを引用符で囲まない、macOS の「承認待ち」を単なるオフとして返す、Linux で `XDG_CONFIG_HOME` を見ない。
- **起動の仕方**：ログイン時はウィンドウを出さず、トレイだけで始める。ウィンドウは隠した状態で作り（`tauri.conf.json` の `visible: false`）、普段の起動では `setup` の最後に出す。ハブを開始できなかったときは、理由を見せるためにログイン時でも出す。見分け方は、Windows と Linux が引数 `--at-login`、macOS が起動イベント（ログイン項目には引数を渡せない）。
- **Linux のトレイ**：ログイン直後はハブがパネルより先に立ち上がることがあるので、20 秒まで待つ。それでもトレイがなければ、ウィンドウを最小化して出す。
- **アプリを移動したとき**：登録された実行ファイルがなくなっていれば、次に起動したハブが自分のパスに直す（リリースビルドだけ）。別の場所のハブがまだ存在するなら触らない。macOS はバンドル ID で探すので不要。
- **アンインストール**：Windows のインストーラーは、アンインストールのときに Run の値を消す（`installer.iss` の `[Registry]`。消えるのはアンインストールした利用者の分だけで、更新では残る）。Linux のパッケージはホームフォルダを触れないので、`.desktop` の `TryExec` で、本体がなければデスクトップが無視するようにしている。
- **Linux のパスの制限**：実行ファイルのパスに `%` か `=` があると、デスクトップの仕組みが起動できない。チェックを付けたときにエラーで知らせる。

## 4. 配布用ビルド

Tauri の配布物は Tauri CLI（`cargo install tauri-cli --version "^2"`）で作る。

### アイコン（`hub/apps/hub-tauri/icons/`）

Zero シリーズと MixCompare のインストーラーのアイコン（スイッチのレバー、各製品の `cmake/icon.png`、1024 px）を使う。元の絵は `icons/source/app-icon.png`。

| 用途 | ファイル | 作り方 |
| :--- | :--- | :--- |
| Windows・Linux のアプリ（exe のアイコン、タスクバー、トレイ） | `icon.ico`・`32x32.png`・`128x128.png`・`128x128@2x.png`・`icon.png` | 元の絵のまま `cargo tauri icon`（製品のインストーラーと同じ見た目） |
| macOS のアプリ（Dock・Finder） | `icon.icns` | `icons/source/app-icon-macos.png` を `cargo tauri icon` に通し、`icon.icns` だけを使う |
| macOS のメニューバー（トレイ） | `tray-template.png` | `icons/source/make-macos-icons.swift` が描く（下記） |

- **macOS のアプリアイコン**：macOS 26 以降は、アプリのアイコンをシステムの角丸（スクワークル）で切り抜く。形の合わないアイコン（REAPER など）は灰色の角丸の中に縮めて置かれる。元の絵はタイルの縁取りと外側の光を持つため、切り抜くと左右の端に縁取りの暗い線が残る。そこで、タイルの内側だけを Apple の格子（1024 の中央に 824 の角丸、角は連続曲率）に収めた `app-icon-macos.png` を作り、そこから `icon.icns` を作る。macOS 27.2 で、灰色の枠に入らず縁取りも出ないことを確かめた（NSWorkspace が描くアイコンで比較）。
- **macOS のメニューバー**：メニューバーのアイコンは白固定ではなく、黒と透明だけのテンプレート画像にする。macOS がメニューバーの明暗に合わせて白か黒で描く（`TrayIconBuilder::icon_templated`）。44×44 px（22pt。tray-icon は高さ 22pt を上限に「ピクセル数 ÷ 1」で描く）で、絵は 34 px（17pt。Human Interface Guidelines の目安は 16pt 前後）。タイルの枠（線 3 px）とレバーの塗りで描き、レバーの中に見える辺（面取りした左端の折れ目と、上の面と前の面の境目）を 2 px の透明な線で抜いている。形は元の絵から手で取り、小さく見せるために整えた（面取りは 45°、上辺と面の境目は平行、縦横の辺と折れ目は整数のピクセル）。
- **Windows のトレイ**：Windows はトレイのアイコンを塗り分けないので、アプリのアイコン（カラー）をそのまま使う（exe に埋め込んだ `icon.ico`）。

作り直すとき（`hub/apps/hub-tauri/` で。`make-macos-icons.swift` は Mac で動かす）：

```zsh
cargo tauri icon icons/source/app-icon.png              # Windows・Linux 用（icons/ を上書き）
swift icons/source/make-macos-icons.swift icons/source/app-icon.png icons/source --preview
mv icons/source/tray-template.png icons/              # tray-preview.png は確認用（コミットしない）
cargo tauri icon icons/source/app-icon-macos.png -o /tmp/hub-icons-macos
cp /tmp/hub-icons-macos/icon.icns icons/              # macOS 用は icns だけ
```

`cargo tauri icon` は Windows ストア・iOS・Android 用の画像も作る（`icons/` の `Square*Logo.png`・`StoreLogo.png`・`64x64.png`・`ios/`・`android/`）が、使わないのでコミットしない。

### Windows（`build_windows.ps1`）

インストーラーは 6 製品と同じ Inno Setup（6.6 以降）で作る。設定はルートの `installer.iss`。自動アップデータは持たない（ハブはインターネットに出ない。ADR-04）。

```powershell
.\build_windows.ps1                 # 署名付き
.\build_windows.ps1 -SkipCodeSign   # 署名なし（テスト用）
```

1. ツールの確認（bun / cargo / Tauri CLI / Inno Setup、署名するなら `azuresigntool` と Azure の認証情報）。
2. web のビルド：`bun install --frozen-lockfile` → `bun run build`（スマホ UI）→ `bun run build:admin`（ライセンス一覧の生成と管理画面）。一覧が変わったらコミットを促す。
3. `cargo tauri build --no-bundle` でアプリの exe だけを作る（Tauri のインストーラー作成と署名の機能は使わない）。
4. exe を `releases/<version>/JmRemoteHub_<version>_Windows_x64.exe` にコピーし、`hub/apps/hub-tauri/sign-azure.ps1` で署名する。
5. その exe を `installer.iss` で `JmRemoteHub_<version>_Windows_Setup.exe` にまとめる。インストーラーとアンインストーラーは、Inno Setup の `SignTool` が同じ `sign-azure.ps1` で署名する。最後に、exe とインストーラーの Authenticode を検証する。`-SkipCodeSign` では署名せず、ファイル名に `_unsigned` が付く。

- 認証は `-kvm`（`AZURE_CLIENT_ID` / `AZURE_TENANT_ID` / `AZURE_CLIENT_SECRET`、または `az login`）。秘密情報は設定ファイルに書かない。
- 普段の開発は §2 の `cargo build` で、インストーラーも署名も作らない。

インストーラーは次のことも受け持つ。

- WebView2 ランタイムがなければ、確認のうえ Microsoft から取得して入れる（ハブの画面に必要。Windows 11 には最初からある）。
- 動いているハブを終了させてから更新する。ハブはウィンドウを閉じてもトレイに残るので、`CloseApplications=force` にしてある。アンインストールでは `taskkill` で終了させ、残った `hub.json` も消す（プラグインがハブを探すファイル）。
- 1.0.0 の公開前に使っていた MSI 版のテストビルドが入っていれば、先に取り除く（同じフォルダーに入るため、残すと後のアンインストールで新しいファイルまで消える）。

2026-12-27 に Windows サンドボックス（Windows 11）で、新規・MSI 版からの入れ替え・ハブを動かしたままの更新と削除・WebView2 を取得できないときの案内を確認した。

### Linux（`build_linux.sh`）

```bash
./build_linux.sh            # 配布用。Ubuntu 22.04 のコンテナで作る（docker か podman）
./build_linux.sh --native   # この PC の環境で作る（テスト用）
```

`releases/<version>/` に次の 3 つを作る。

| ファイル | 対象 |
| :--- | :--- |
| `JmRemoteHub_<version>_Linux_x64.deb` | Ubuntu 22.04 以降、Debian 12 以降 |
| `JmRemoteHub_<version>_Linux_x64.rpm` | Fedora |
| `JmRemoteHub_<version>_Linux_x64.tar.gz` | そのほか（Arch など）。`~/.local` か `/usr/local` に展開する。WebKitGTK 4.1 は自分で入れる（トレイには libayatana-appindicator も） |

- 配布用は、必ずコンテナで作る。動かす場所は Linux の実機でも WSL でもよい（必要な glibc はコンテナで決まる）。Ubuntu 22.04 で作るので、必要な glibc は 2.34 以上。`--native` で作ったものは、その PC より古い環境で動かない。
- WSL では、Windows のドライブ（`/mnt/d` など）の上で作らない。ファイルの権限を保存できず、入れたファイルが誰でも書き換えられるものになる。スクリプトが最初に確かめて、エラーで止める。リポジトリを Linux 側（`~` の下など）に `git clone` してから作り、できたファイルを `releases/<version>/` に戻す。
- Linux だけの設定は `tauri.linux.conf.json` にある。`productName` を `jmremote-hub` にして、ランチャーを `jmremote-hub.desktop` という名前にする。KDE の Wayland は、窓の名前（実行ファイル名）と同じ名前の `.desktop` からタイトルバーのアイコンを取るため（違うと汎用のアイコンになる）。パッケージ名も `jmremote-hub` になる。メニューに出る名前「JmRemote Hub」は `linux/launcher.desktop` で決める。
- WebKitGTK は同梱せず、OS のものを使う（deb / rpm は依存として自動で入る）。AppImage は作らない。同梱した WebKitGTK が新しい OS の部品と合わず、空のウィンドウになるため。
- 使うポートは TCP 8765（LAN）。受信を止めるファイアウォールがある環境（openSUSE の既定、ufw を有効にした Ubuntu など）では、利用者が許可する必要がある。

### macOS（`build_macos.zsh`）

```zsh
zsh build_macos.zsh                   # 配布用（署名と公証付き）
zsh build_macos.zsh --skip-codesign   # この Mac で試すだけのビルド（Apple の資格情報なし）
```

`releases/<version>/` に `JmRemoteHub_<version>_macOS_universal.pkg`（`/Applications` に入れるインストーラー）と、アプリだけの `.zip` を作る（`--skip-codesign` は `_unsigned` 付き）。Apple Silicon と Intel の両方で動く 1 つのアプリで、プラグインと同じ macOS 10.15 以降が対象（`tauri.conf.json` の `minimumSystemVersion`）。

- Xcode 27 は macOS 12 より古い対象を作れないので、プラグインと同じ Xcode 16.4 を自分で選ぶ（`DEVELOPER_DIR` で変えられる）。
- 管理画面は OS の WebKit で動く。10.15 の Safari 13 で読めるように、`web/vite.admin.config.ts` の `target` で構文の下限を決めている。`inset` や `dvh` など、Safari 13 にない CSS は代わりの指定も書く（flex の `gap` は効かず、隙間が詰まるだけなので許容）。
- 10.15〜12 では「ログイン時に自動起動」だけが使えない（§3.1）。

1. ツール・証明書・公証の資格情報を先に確かめる（ビルドが終わってから失敗しないように）。Rust の 2 つのターゲットは、無ければ `rustup` で入れる。
2. web のビルド（Windows・Linux と同じ）と `cargo tauri build --target universal-apple-darwin --bundles app`。Tauri には署名も公証もさせない。インストーラーも含めて、スクリプトがまとめて行う。
3. アプリを Developer ID Application で署名（Hardened Runtime）し、両方のプロセッサ用のコードと版を確かめる。
4. インストーラーを作り、Developer ID Installer で署名する。
   - 起動中のハブがあれば、終了するよう求める（`must-close`）。
   - 入れる先は常に `/Applications`（`BundleIsRelocatable` を切る）。切らないと、開発機では `hub/target` にあるアプリのほうを更新してしまう。
5. インストーラーを公証に出し、Apple の証明をインストーラーとアプリの両方に付ける。拒否されたら Apple の理由を表示して止まる。`releases/` にある前回の成果物は残る。

資格情報は環境変数で渡す。名前はプラグインの `build_macos.zsh` と同じ（スクリプトの冒頭に一覧）。証明書は、指定がなければキーチェーンから探す。

- 初回起動時にローカルネットワーク／着信接続の許可ダイアログが出る（管理画面の説明文に記載済み）。

### オールインワン版（`build_all_in_one_windows.ps1`・`build_all_in_one_macos.zsh`）

ハブと JUCE の 8 製品（MixCompare・ZeroEQ・ZeroComp・ZeroLimit・ZeroGate・ZeroStrip・TinyVU・TestTone）を、製品と形式を選んでまとめて入れるインストーラー。シンセ 2 製品は含めない。

```powershell
.\build_all_in_one_windows.ps1                 # 署名付き
.\build_all_in_one_windows.ps1 -SkipCodeSign   # 署名なし（テスト用）
```

```zsh
zsh build_all_in_one_macos.zsh                   # 配布用（署名と公証付き）
zsh build_all_in_one_macos.zsh --skip-codesign   # この Mac で試すだけのビルド
```

- **何もビルドしない**。隣にある各製品のリポジトリの `VERSION` を読み、`releases/<version>/` にある配布用インストーラーを集めて 1 つにする。だから、先にハブと 8 製品の `build_windows.ps1`（`build_macos.zsh`）を済ませておく。足りない物や署名のない物があれば、最初に止まる。
- できる物：`releases/<ハブの version>/JmRemote_AllInOne_<version>_Windows_Setup.exe`（約 150 MB）と `JmRemote_AllInOne_<version>_macOS.pkg`。
- ライセンスはハブが MIT、プラグインが AGPL-3.0-or-later。同意画面には両方の全文と、各製品のソースコードの URL を出す。

選び方と、すでに入っている製品の扱いは、Windows と macOS で同じにしてある。

| 場合 | 動き |
| :--- | :--- |
| 形式の選択 | 選んだ製品すべてに同じ形式を適用する。最初は、その PC で使われている形式（何も入っていなければ全部）にチェックが付く |
| 古い版がある | 上書きして更新する。登録は製品ごとのままなので、あとで単独のインストーラーでも更新・削除できる |
| 選んだ製品に、選ばなかった形式の古い版がある | それも更新する（1 つの製品に 2 つの版が混ざらないように） |
| 同梱より新しい版がある | その製品は選べず、触らない |
| 標準と違うフォルダーに入れてある（Windows） | 同じ場所に上書きする |
| 「自分専用」で入れてある（macOS） | システム側に入れ、`~/Library`・`~/Applications` の古いほうはゴミ箱へ移す（ゴミ箱に書けなければ `~/Library/Audio/Plug-Ins/Replaced/`） |
| DAW が使っている（Windows） | 「やり直す」か「その製品を飛ばす」を選ぶ。飛ばした製品は最後の画面に出す。DAW を勝手に閉じることはない |

**Windows**：`installer_all_in_one.iss`（Inno Setup）が、選ばれた製品のインストーラーを画面なしで順に実行する。オールインワン版そのものは Windows の「インストールされているアプリ」に載らない。画面なしでも使える。

```powershell
JmRemote_AllInOne_1.0.0_Windows_Setup.exe /VERYSILENT /SUPPRESSMSGBOXES /PRODUCTS="hub,ZeroEQ" /FORMATS="vst3,clap"
```

- 指定を省くと、製品は全部、形式は画面と同じ初期値になる。入らなかった製品があれば終了コードは 1。
- 各製品の `installer.iss` も、このために次の 4 点を変えた（2026-12-31）。前回のフォルダーを覚える。使用中かどうかは何も消す前に調べる。画面なしの実行をメッセージで止めない。VC++ ランタイムの取得を断ってもエラーにしない。
- 製品の `AppId` を変えたら `installer_all_in_one.iss` も直す（食い違うとビルドが止まる）。

**macOS**：Apple の標準のインストーラーは選択画面を 1 枚しか持てないので、「Plug-ins」と「Formats」の 2 つのまとまりを並べる。製品 × 形式の 40 個のパッケージは見えない選択肢にして、この 2 つから決める。パッケージの中身と識別子は、各製品の pkg のまま。

## 5. 未確認・未実装

- `build_all_in_one_macos.zsh` の Mac での実行と、できた pkg の動作。Windows では、Mac 専用のコマンドを代役に置き換えて、本物の pkg を材料に流れを通し、選択の規則と古い版の片付けを模擬環境で確かめただけ。Mac で確かめる項目は [10](10-macos-handoff.md) §9。
- Linux の実機のデスクトップ（GNOME / KDE の Wayland セッション）でのトレイの見え方と操作。確認したのは、まっさらな Ubuntu 22.04 / 24.04、Debian 13、Fedora 45 へのインストールと起動（コンテナ + 仮想ディスプレイ）、Arch の Xfce でのトレイ（表示、メニュー、ウィンドウの出し入れ、終了）、Arch での 6 製品との連携。
- Linux の ARM64 版（x64 だけを作る）。
- macOS 10.15〜12 の実機での動作。画面は、Safari 13 にない機能を取り除いた新しい WebKit で表示だけを確かめた。
- `build_macos.zsh` の Mac での実行（署名・公証・インストール）と、Xcode 16.4 でビルドしたときのウィンドウの見た目（左上のボタンとタイトルの位置）。Windows では、Mac 専用のコマンドを代役に置き換えて流れだけを確かめた。
- `Source on GitHub` のリンク先（`https://github.com/Jun-Murakami/JmRemote`）はまだ公開されていない。
- ログイン時の自動起動のうち、実際にログインし直しての確認（全 OS）と、macOS での動作全般（型検査だけ。Mac で確かめる項目は [10](10-macos-handoff.md) §5）。
