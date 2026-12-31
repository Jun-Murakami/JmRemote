# 10. macOS での実機確認の引き継ぎ（2026-12-21）

Windows 11 で作ってきたハブと 8 製品のリモート対応を「一旦完成」とし、macOS でビルドして実機で確かめる。この資料は、その作業を Mac 上の別のエージェントが始められるようにまとめたもの。確認項目そのものは [11](11-device-test-checklist.md)。

**今の状況**
- Windows では、テストビルド 2026-12-21-9（ハブ＋8 製品）まで作り、一部を実機で確かめた。
- macOS では、2026-12-21 に Apple Silicon の Mac でハブと 8 製品の開発ビルドを作り、自動テスト、ハブの画面、ZeroEQ の Standalone からの接続まで確かめた。スマホと DAW での確認は残っている。Mac に残した物の片付け方は §8。

## 1. 守ること（利用者との約束）

- 報告は日本語。コード内のコメントも日本語。コミットメッセージは、各リポジトリの既存の書き方に合わせる（JmRemote と JUCE の 8 製品は英語、Synth80 / Synth81Z は日本語）。
- **コミットと push は、利用者が指示したときだけ**。push は利用者が自分で行う。
- GitHub Actions などの CI は使わない。ビルドとテストは常にローカル。
- **利用者の作業コピー**（同期フォルダにある各リポジトリの本体：`MixCompare`・`ZeroEQ`・`ZeroComp`・`ZeroLimit`・`ZeroGate`・`ZeroStrip`・`TinyVU`・`TestTone`・`Synth80`・`Synth81Z`）は変更しない。ブランチの切り替えもしない。
- **AAX は作らない・入れない**。未署名の AAX が、利用者の署名済み AAX を上書きしないため。
- 次の生成ファイルはコミットしない。
  - `licenses.json`、`web_demos.json`、`core-licenses.json`、`routeTree.gen.ts`
  - `web/src/admin/third-party-licenses.json`（依存を変えたときだけコミットする）
- JUCE / clap のパッチは、製品の隣にクローンした `../JuceMasterPatches` だけで編集する。製品の `patches/` は configure がそこから上書きするので直接は直さず、
  **中身が変わったときだけ**製品側もコミットする（改行だけの差分はコミットしない）。
- 署名・公証の資格情報はファイルに書かない。環境変数か Keychain を使う。
- ハブの約束（[01](01-architecture.md) ADR-12）：
  - 外部とは通信しない。
  - HTTP の管理 API は持たない。
  - ハブとスマホの画面は英語のみで、Zero シリーズのデザインに揃える。
- 止めるのは、自分が起動したプロセスだけ。

## 2. コードの取り出し方

### 2.1 Syncthing で共有されている

- `D:\Synching\code` は Syncthing で Mac と共有している。`.git` も同期される。
- `node_modules`・`build*`・`dist`・`target` などは同期しない（`code/.stignore`）。
- 以下、Mac 側の `code/JUCE` の場所を `$SYNC` と書く。例：`~/Synching/code/JUCE`。実際の場所は Mac で確かめる。

### 2.2 同期フォルダでは git を使わない

- **同期フォルダのリポジトリで、`git worktree prune`・`git worktree add`・`git gc`・commit・checkout をしない**。Windows 側の作業用ツリーの記録が消えたり、両方の OS から `.git` を書いて壊れたりするおそれがある。
- 同期フォルダの `.git` は、clone と fetch で読むだけにする。

### 2.3 Mac 専用のクローンを作る（同期フォルダの外）

どのリポジトリも、`main`（TinyVU だけ `master`）を使う。リモート対応と軽量化は 2026-12-25 に全製品でマージ済みで、リモートは既定で有効。GitHub にはまだ push していないので、同期フォルダのリポジトリから clone する。

| リポジトリ | ブランチ | 版 |
| :--- | :--- | :--- |
| JmRemote | `main` | 1.0.0 |
| ZeroEQ・ZeroComp・ZeroLimit・ZeroGate・ZeroStrip・TestTone | `main` | 1.5.0 |
| TinyVU | `master` | 1.5.0 |
| MixCompare | `main` | 3.5.0 |
| Synth80・Synth81Z | `main` | 1.5.0 |

```zsh
SYNC=~/Synching/code/JUCE        # 実際の同期先に合わせる
WORK=~/JmRemoteMac               # 同期フォルダの外
mkdir -p "$WORK"

git clone "$SYNC/JmRemote" "$WORK/JmRemote"

# 製品（例：ZeroEQ）
git clone "$SYNC/ZeroEQ" "$WORK/ZeroEQ"
cd "$WORK/ZeroEQ"
git submodule update --init --recursive    # JUCE・clap-juce-extensions を GitHub から取得
cat VERSION                                # 表の版と同じか確かめる（違えば同期の途中）
```

- **JUCE と iPlug2 は、クローンごとに別に持つ**。シンボリックリンクなどで共有しない。CMake のパッチ適用が、共有先のチェックアウトを書き換えてしまうため。
- **Synth80 / Synth81Z の SDK**：iPlug2 の `Dependencies/IPlug/` の中身（VST3_SDK・CLAP_SDK・CLAP_HELPERS など）は git に入っていない。
  - 利用者の作業コピーから **`AAX_SDK` を除いて**コピーするか、各リポジトリの `docs/iplug2-websynth-setup.md` の手順で取得する。
  - コピーの例：`rsync -a --exclude AAX_SDK "$SYNC/Synth80/iPlug2/Dependencies/IPlug/" "$WORK/Synth80/iPlug2/Dependencies/IPlug/"`
- **JUCE の 8 製品の AAX SDK**：`aax-sdk/` はクローンに入らない。そのままにしておけば AAX は作られない。

### 2.4 修正を作るブランチ

- 修正は `git switch -c mac-fixes` で作ったブランチに入れる。§6 で渡す。
- Windows 側で更新があったときは `git fetch origin` で取り込む（同期フォルダは読むだけ）。

## 3. Mac に必要なもの

- Xcode と Command Line Tools、CMake 3.24 以上、git
  - プラグインは macOS 10.15 に対応するため **Xcode 16.4** でビルドする（Xcode 27 は 12.0 より古い対象を作れない）。`build_macos.zsh` は `/Applications/Xcode_16.4.app` を自分で選ぶ。`cmake` を直接使うときは、先に `export DEVELOPER_DIR=/Applications/Xcode_16.4.app/Contents/Developer` を実行する
- Node.js と npm（プラグインの `webui/`。`package-lock.json` があるので `npm ci`）
- bun（JmRemote の `web/`）
- Rust stable と Tauri CLI 2（`cargo install tauri-cli --version "^2"`）

## 4. ビルド

### 4.1 JmRemote（ハブ・スマホのページ・C++ クライアント）

```zsh
cd "$WORK/JmRemote/web"
bun install --frozen-lockfile
bun run test:run
bun run build          # スマホのページ（web/dist。hub-core が埋め込む）
bun run build:admin    # ハブの画面（web/dist-admin）。third-party-licenses.json を作り直す

cd "$WORK/JmRemote/hub"
cargo test             # 先に web の build が必要

cd "$WORK/JmRemote"
cmake -S cpp -B build -DJMREMOTE_BUILD_TESTS=ON
cmake --build build
ctest --test-dir build

cd "$WORK/JmRemote/hub/apps/hub-tauri"
cargo tauri build --bundles app    # → hub/target/release/bundle/macos/JmRemote Hub.app
```

- ハブを署名なしでビルドしても、この Mac で使うだけなら問題ない。配布用の署名と公証は、ルートの `build_macos.zsh` が行う（[09](09-hub-distribution.md) §4）。上のように直接ビルドするときも、先に §3 の `DEVELOPER_DIR` を設定する。
- `build:admin` のあとで `web/src/admin/third-party-licenses.json` に差分が出たら報告する。macOS 用のクレートも含めて作る設計なので、本来は差分が出ないはず。
- `cargo test` の `sec_http` のテストには、macOS では 127.0.0.2 に bind できないための分岐がある。失敗したらその内容を記録する。

### 4.2 プラグイン（この Mac で試すための開発ビルド）

JmRemote は、製品の隣のクローン（`$WORK/JmRemote`）が自動で使われる。隣にないと GitHub のタグ `v1.0.0` を取りに行くが、まだ打っていないので configure が止まる。

**JUCE の 8 製品（例：ZeroEQ）**

```zsh
cd "$WORK/ZeroEQ/webui" && npm ci && npm run build && cd ..   # plugin/ui/public に出力
cmake -S . -B build-remote -G Xcode \
  -DCMAKE_OSX_ARCHITECTURES="$(uname -m)"
cmake --build build-remote --config Release \
  --target ZeroEQ_VST3 ZeroEQ_AU ZeroEQ_CLAP ZeroEQ_Standalone
```

- 他の製品は、名前を変えて同じ手順で作る：`ZeroComp_*`・`ZeroLimit_*`・`ZeroGate_*`・`ZeroStrip_*`・`MixCompare_*`・`TinyVU_*`・`TestTone_*`（各製品の `build_macos.zsh` と同じターゲット）。
- `COPY_PLUGIN_AFTER_BUILD` が有効なので、VST3 と AU はビルド後に `~/Library/Audio/Plug-Ins/` へコピーされる。CLAP はコピーされない。手でコピーし、`codesign --force --sign - <CLAP のパス>` で署名し直す（開発ビルドの CLAP は署名が不整合。配布ビルドは `build_macos.zsh` が署名し直す）。
- 正式版が `/Library/Audio/Plug-Ins/` に入っていると、同じプラグインが 2 つある状態になる。どちらが読まれたかを、DAW のプラグイン情報やバージョンで確かめる。正式版をどけるなら利用者に確認する。

**Synth80 / Synth81Z（iPlug2）**

```zsh
cd "$WORK/Synth80"
scripts/generate_icons.zsh fx                                  # build_macos.zsh の Step 1.5（FX のアイコン）。Synth80 のみ
cd webui && npm ci && npm run build && cd ..
cmake -S . -B build-remote -G Xcode
cmake --build build-remote --config Release \
  --target Synth80-vst3 Synth80-au Synth80-clap Synth80-app \
           Synth80FX-vst3 Synth80FX-au Synth80FX-clap Synth80FX-app
```

- Synth81Z のターゲットは `Synth81Z-vst3 Synth81Z-au Synth81Z-clap Synth81Z-app`。
- iPlug2 の開発ビルドは、ビルド後に `/Library/Audio/Plug-Ins/` へ配置する（`S80_DEPLOY_TO_SYSTEM` / `S81Z_DEPLOY_TO_SYSTEM` が既定で ON）。
  - 正式版の pkg で入れた root 所有のバンドルがあると、上書きに失敗する。
  - 消すか所有者を変えるかは、**利用者に確認してから**行う（`sudo` が要る）。
- AAX SDK をコピーしていなければ、AAX は作られない。

### 4.3 pkg の形が要るとき

別の Mac に配るなど、インストーラーの形が要るときは、Windows と同じ方針で作る。

- 各製品の `build_macos.zsh` を一時的に複製する（例：`build_macos_remote_test.zsh`。コミットしない）。
- 複製では次を変える。
  - マニュアル PDF とライセンスの走査（`scan-native-licenses.ts`）を外す。
  - AAX を外す。
- 署名は Developer ID の証明書を自動で探す。公証の資格情報は、利用者の作業コピーの `.env`（git 管理外）にある。使ってよいか利用者に確認する。
- この Mac で試すだけなら、§4.2 の開発ビルドで足りる。

## 5. 確かめること

全体の確認項目は [11](11-device-test-checklist.md)。ここには、macOS だから確かめる必要があることを挙げる。結果は DAW × 形式（AU / VST3 / CLAP / Standalone）ごとに記録する。

**ハブ**
- 起動時：`~/Library/Application Support/JmRemote/` に次の 2 つができる。
  - `hub.json`（権限 0600）
  - `hub-id`
- 終了時：`hub.json` が消える。
- 受信接続の許可（アプリケーションファイアウォール）の確認が出るか。許可しないと、スマホから繋がらないか。
- macOS 15 以降の「ローカルネットワーク」のプライバシーの確認が出るか。拒否すると何が起きるか。ハブは待ち受けるだけで、自分からは接続しない。
- ネットワークの選択：Wi-Fi・有線・VPN・Thunderbolt Bridge などがあるとき、正しいプライベート IPv4 を選ぶか。ドロップダウンで切り替えられるか。
- メニューバーのトレイアイコン：
  - ライト / ダークの両方で見えるか。
  - クリックでウィンドウが出るか。
- ウィンドウを閉じても、ハブが動き続けるか。
- Dock のアイコン、`Cmd+Q` とトレイの Quit。
- 二重起動しないか：2 つ目を開くと、既存のウィンドウが前に出るか。
- ログイン時の自動起動（左下の「Start at login」。[09](09-hub-distribution.md) §3.1。Windows では型検査しかしていない）。`/Applications` に置いた署名付きのアプリで確かめる：
  - チェックを付けると、macOS の「ログイン項目が追加されました」の通知が出て、システム設定 › 一般 › ログイン項目と機能拡張に載るか。
  - ログインし直すと、ウィンドウを出さずにメニューバーだけで始まるか（起動イベントでの判定）。Dock のアイコンやほかのアプリの前面を奪わないか。
  - システム設定で外すと、チェックが外れるか、「Not allowed in System Settings yet」になるか。その後もう一度付けたときの状態とエラー文。「Open Settings」で正しい画面が開くか。
  - 未署名・ad hoc 署名のビルドや、`target/` から直接起動したときに何が出るか。
- Wi-Fi を切ってハブを起動し、あとからつなぐと、数秒で QR と待ち受け先が新しいアドレスに変わるか。
- スリープから戻ったあとも、スマホが繋がるか。
- 右上のクレジットから開くライセンスダイアログに、macOS 用のクレート（objc2 系など）が載っているか。

**プラグイン**
- サンドボックスのホストで動くか：GarageBand、Logic Pro で AU を別プロセスで動かす設定など。
  - `~/Library/Application Support/JmRemote/hub.json` を読めない、または `127.0.0.1` に繋がらない可能性がある。
  - その場合は「Remote: Auto」（`hub.json` が読めない）か「Remote: Waiting」（ハブは見つかったが接続できない）のまま変わらないはず。どちらだったかを記録する。
  - **GarageBand ではシンセ（Synth-80）を先に試す**。セキュリティ設定を下げるかどうかは GarageBand 全体の設定らしく、JUCE の製品で先に下げると、シンセの宣言だけで足りるかどうかが分からなくなる。ハブを起動しておき、次を記録する。
    1. Synth-80 を挿したとき、「セキュリティ設定を下げる」確認が出るか。
    2. Remote が ON になるか、Auto のままか。Auto のままなら、AU の宣言を JUCE の製品と同じにする（[08](08-roadmap.md) の「既知の課題」）。
    3. プリセットの一覧に、ほかの DAW で保存したものが出るか。
    4. 続けて ZeroEQ を挿し、1 と 2 を同じように見る。
- Remote ボタン：
  - OFF / Auto / Waiting / ON の表示と、押したときの動き。
  - ハブが動いていないときの入手案内のダイアログ。
  - Download を押すと、既定のブラウザが開くか。入手ページはまだ 404。
- Identify でエディタを開く依頼：VST3 と CLAP で、ホストが応えるか。AU にはその手段がないので、何も起きないのが正しい。
- トラック名と色が、何が届くか：Logic Pro（AU）、各 DAW の VST3 / CLAP。
- プラグイン本体の画面（WKWebView）：見た目と軽さ。
  - 軽量化のブランチで描き方を変えた：ZeroEQ のグラフの層、Synth-80 の見えないトーンのエディタの `content-visibility` など。
  - `content-visibility` は Safari 18 より前の WebKit では効かないが、壊れはしないはず。
- MixCompare：Finder から音声ファイルを何個かまとめてドロップできるか（JUCE へのパッチ `juce-9/juce-webview-external-drops.patch`。macOS ではまだビルドも動作確認もしていない）。Standalone と、AU / VST3 を挿した DAW の両方で：
  - 画面の上に来ると点線の枠が出て、外へ出ると消えるか。枠が出ない、またはページがファイルを開いてしまうなら、パッチが効いていない。
  - 落とすと名前順にリストの末尾へ入り、txt などは無視されるか。プレイリストの行の並べ替え（ページの中のドラッグ）が今までどおり動くか。
- Synth-80：プリセットの走査で、「書類」フォルダのアクセス許可の確認が出るか。
- Retina でキャンバスがぼやけないか。Apple Silicon と Intel の両方で確かめられるなら両方。
- 複数インスタンスを挿したとき、プロジェクトを保存して開き直したときの Remote の状態。

## 6. 結果と修正の渡し方

- **報告**：同期フォルダの `JmRemote/test-builds/macos/REPORT.md` に書く。
  - `test-builds/` は git の対象外で、Syncthing で Windows にも届く。
  - 中身は、ハブ・各製品の結果（DAW × 形式）、見つかった問題、再現手順。
- **修正**：
  - 直す前に、利用者に内容を確認する。
  - Mac のクローンで、`mac-fixes`（§2.4）に作る。
  - `git format-patch` で `JmRemote/test-builds/macos/patches/<リポジトリ名>/` に書き出す。
  - 取り込みは Windows のセッションが行う。同期フォルダのリポジトリに直接 commit・push しない（§2.2）。
- **Mac でしか確かめられない変更**（macOS 専用のコードなど）は、Mac でのビルドとテストの結果も報告に添える。

## 7. Mac のエージェントへの依頼文（コピー用）

> JmRemote（スマホから DAW プラグインを操作する仕組み）を macOS でビルドし、実機で確かめてください。手順と守ることは、同期フォルダの `JUCE/JmRemote/docs/10-macos-handoff.md` に、確認項目は `docs/11-device-test-checklist.md` にあります。まず 10 を最後まで読み、§2 のとおり同期フォルダの外に Mac 専用のクローンを作ってから始めてください。同期フォルダのリポジトリで git の書き込み（commit・checkout・worktree・gc）はしないこと、AAX は作らないこと、コミットと push は私が指示したときだけにすることを守ってください。報告は日本語で、結果は `JmRemote/test-builds/macos/REPORT.md` にまとめてください。

## 8. 2026-12-21 の確認で Mac に残した物と、片付け方

確認の報告書から、あとで要る内容を写した（報告書とパッチを置いていた `test-builds/` は、パッチがすべて `main` に入ったので 2026-12-26 に消した）。

| 残した物 | 場所 |
| :--- | :--- |
| 8 製品の開発ビルド（リモート有効、2026-12-21） | `~/Library/Audio/Plug-Ins/{VST3,Components,CLAP}/` |
| その前からあった 6 製品の 7 月の開発ビルド | `~/JmRemoteMac/_backup/user-Plug-Ins-before-mac-test/` |
| それまで入れていた正式版（root 所有） | `/Library/Audio/Plug-Ins-backup-jmremote/` |
| Mac 専用のクローンと、開発ビルドのハブ | `~/JmRemoteMac/` |

- **DAW で確かめる前に、`~/Library/Audio/Plug-Ins/` にある同じ名前のプラグインを片付ける**。残っていると、`/Library` に入れた正式版ではなく、そちらが読まれることがある。
- JUCE の 8 製品は、`build_macos.zsh` で配布ビルドを作ったときも、VST3 と AU が `~/Library/Audio/Plug-Ins/` にコピーされる（`COPY_PLUGIN_AFTER_BUILD`）。CLAP はコピーされないので、古いものが残り続ける。

まず中身を見る。

```zsh
ls -l ~/Library/Audio/Plug-Ins/{VST3,Components,CLAP}
ls -l /Library/Audio/Plug-Ins-backup-jmremote
```

開発ビルドを消す。

```zsh
for p in MixCompare TestTone TinyVU ZeroComp ZeroEQ ZeroLimit ZeroGate ZeroStrip Synth80 Synth80FX Synth81Z; do
  rm -rf ~/Library/Audio/Plug-Ins/VST3/$p.vst3 ~/Library/Audio/Plug-Ins/Components/$p.component ~/Library/Audio/Plug-Ins/CLAP/$p.clap
done
```

退避した正式版は 1.5.0（MixCompare は 3.5.0）より前の版なので、新しい pkg を入れるなら戻さない。入れたあとに `mv` で戻すと、既存のバンドルの中に入れ子になる。

## 9. オールインワン版のインストーラー（2026-12-31 追加、Mac では未確認）

ハブと 8 製品をまとめて入れる pkg。仕組みと規則は [09](09-hub-distribution.md) §4「オールインワン版」。配布用のビルドは、利用者の作業コピーで行う（§1 の「AAX は作らない」は、確認用のクローンの話）。

**作る前に**：ZeroStrip の macOS 版はまだ無い。ZeroGate とハブの macOS 版は、グラフの点の修正より前のもの。この 3 つを `build_macos.zsh` で作ってから、

```zsh
zsh build_all_in_one_macos.zsh
```

**確かめること**

- [ ] スクリプトが最後まで通る（`Check the choices` で 40 通り、公証が Accepted）。
- [ ] 選択画面に JmRemote Hub・Plug-ins・Formats の 3 つが並び、Plug-ins と Formats を開くと製品と形式が出る。製品 × 形式の見えない選択肢が画面に出ていない。
- [ ] 製品や形式のチェックを外すと、必要な容量が減る（見えない選択肢が連動している印）。戻すと元に戻る。
- [ ] 一部だけ（例：ハブと ZeroEQ、VST3 と AU）を選んで入れ、選んだ物だけが入る。
- [ ] 古い版（例：ZeroEQ 1.0.7 の VST3）を入れてから、Formats で VST3 を外して ZeroEQ を入れても、VST3 が 1.5.0 になる。
- [ ] 古い版を「自分専用」で入れてから実行すると、`/Library` に新しい版が入り、`~/Library` の古いほうがゴミ箱（書けなければ `~/Library/Audio/Plug-Ins/Replaced/`）へ移る。結果は `/var/log/install.log` に `Moved away:` と出る。
- [ ] ハブを動かしたまま入れると、終了を求められる。ハブのチェックを外したときは求められない。
- [ ] 新しい版が入っている製品は、チェックできない（試すなら、入れた `.vst3` の `Info.plist` の `CFBundleShortVersionString` を一時的に 9.0.0 に書き換え、確認後に入れ直す）。
- [ ] 入れたあと、単独の pkg でも更新できる。

選択だけを、何も入れずに見る方法：

```zsh
installer -pkg releases/1.0.0/JmRemote_AllInOne_1.0.0_macOS.pkg -target / -showChoicesXML | grep -A1 -E 'choiceIdentifier|choiceIsSelected'
```
