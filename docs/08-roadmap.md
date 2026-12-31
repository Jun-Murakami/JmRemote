# 08. 本開発ロードマップ（v1.2）

PoV（[07](07-pov-report.md)）を受けて本開発へ移行する。メンテナンス性を優先し、**契約（プロトコル）と土台（ハブの配布形態・テスト・CI）を先に固め、MixCompare で一通り製品化してから他製品へ広げる**。

## 進め方の原則

1. **プロトコルを一本化する前に製品を増やさない。** 3 言語の手書き実装のずれは、製品を増やすほど直す箇所が増える（ADR-06）。
2. **1 製品を配布品質まで仕上げてから横に広げる。** 2 製品目（Zero シリーズ）で共通部分の無理が見えるので、そこで一度 API を見直す。
3. **製品の内部に触れるコードは製品のリポジトリに置く**（ADR-08）。JmRemote は製品を知らない。
4. **PoV で評価された体験（[07](07-pov-report.md) §3）を各フェーズの完了条件に含める。**

## 現在地（2026-12-25、ZeroGate は 2026-12-30、ZeroStrip は 2026-12-31）

- 8 製品のリモート対応（`jmremote` / `phase2/jmremote`）と軽量化（`perf/*`）を、各製品の `main`（TinyVU は `master`）にマージした。**以下の本文に出てくる作業用ツリー（`*-remote`・`*-perf`・`MixCompare-phase2`）とそのブランチは、マージ前のもの**。
- リモートは既定で有効。JmRemote の取り込み方は [04](04-plugin-integration.md) §1。
- 製品の版は 1.5.0（MixCompare は 3.5.0）。JmRemote（ハブと C++ クライアント）は 1.0.0。
- Windows の配布ビルド（8 製品とハブ）は署名まで完了。Linux は、6 製品とハブのコンテナビルドが通ることを WSL で確かめた（配布用は実機の Linux でビルドする）。
- 9 製品目の **ZeroGate**（1.5.0、JUCE）を足した。最初からリモートつきで、結線は ZeroComp と同じ（[04](04-plugin-integration.md) §3）。スマホに ZeroGate ビューと Demo Mode（[05](05-frontend-pov.md) §2）。プロトコルとハブの変更はない。
- 10 製品目の **ZeroStrip**（1.5.0、JUCE）を足した。Gate・Comp・EQ・Limit を 5 つのスロットに差すチャンネルストリップ。固有コマンド 3 つと、パラメータ・メーター項目の上限の引き上げがあるので、**ハブも作り直しが要る**（[02](02-protocol.md) §1・§4）。
- 残り：各 OS の DAW でのスモークテスト。公開は、JmRemote の `main` とタグ `v1.0.0` を先に push し、そのあとで製品を push する。

## フェーズ一覧

| Phase | 内容 | 主な作業場所 | 状態 |
| :--- | :--- | :--- | :--- |
| 0 | PoV の保全 | JmRemote / MixCompare | 完了 |
| 1 | 土台：プロトコル単一ソース・ハブの Tauri 化・ハブ統合テスト・ローカルの検証手順 | JmRemote | 1-A・1-B・1-C 完了、1-D はローカルで実施（GitHub Actions は使わない） |
| 2 | MixCompare の製品化（JUCE） | MixCompare / JmRemote | 2-A〜2-D 実装済み、2-E（実機確認・配布）中。トラック名・色の表示を追加（2-C 追補） |
| 3 | Zero シリーズ統合（ZeroEQ / ZeroComp / ZeroLimit、JUCE） | 各製品 / JmRemote | ZeroLimit・ZeroComp・ZeroEQ 実装済み（実機確認待ち） |
| 4 | Synth-80 / Synth81Z 統合（iPlug2） | 各製品 / JmRemote | Synth-80 FX・Synth-80 のプリセットブラウザとエディタ（フルモードと各ページ）実装済み（実機確認待ち）。Synth81Z もプリセットブラウザとエディタ（フルモードと各ページ）、PERFORMANCE のミキサー（MIXER・OPTION・EFFECT）実装済み（実機確認待ち）。3 製品とも数値入力ボックス実装済み（実機確認待ち） |
| 5（任意） | Capacitor アプリ化（mDNS・証明書ピニング `wss://`） | JmRemote | 未定 |

---

## Phase 0：PoV の保全（完了）

- JmRemote を git 管理下に置き、PoV をタグ `pov-0.1` で保存。
- MixCompare の PoV 差分をブランチ `feat/jmremote-pov` にコミット（`edf0350`）。PoV と無関係な作業中の変更（ビルドスクリプトの `.env` 優先化、Linux WebView パッチ、`licenses.json` の再生成差分）はコミットせず作業ツリーに残してある。
- PoV 結果を [07](07-pov-report.md) に記録。決定事項を ADR-04 改訂・ADR-06〜09（[01](01-architecture.md) §6）に記録。

## Phase 1：土台（JmRemote 内で完結）

### 1-A プロトコル単一ソース（ADR-06）— 完了（2026-12-18）

> 結果: `protocol/` にスキーマ（65 定義）とフィクスチャ（正常系 45・異常系 30・バイナリ 10）。Rust 19 件、Web 134 件、C++ 3 実行ファイルがすべて同じフィクスチャで通る。途中で見つかった不具合（ハブのコマンド ID の端末間衝突、`meter.control` の `hz: 0`、`null` の送出、Web のコンパクトスナップショットの取り扱い、C++ の WebSocket ハンドシェイクのロケール依存など）も修正済み。

- `protocol/schema/` に全メッセージの JSON Schema、`protocol/fixtures/` に正常系・異常系のフィクスチャ（JSON メッセージ、メーター用バイナリフレーム）を置く。
- Web: フィクスチャがスキーマに適合することを検査し、TypeScript の型をスキーマから生成する。
- Rust: 送受信する全メッセージを型付き struct で扱い、フィクスチャの読み込みと、ハブが組み立てたメッセージのスキーマ適合をテストする。
- C++: 文字列検索をやめ `jmremote::detail` の最小 JSON パーサに置き換え、ハブ → プラグイン方向の全フィクスチャの復号と、プラグイン → ハブ方向の符号化結果をフィクスチャと照合するテストを CTest に追加する。
- 互換性ルール（[02](02-protocol.md) §7）に従う。

### 1-B ハブの Tauri 化（ADR-04 改訂）— 完了（2026-12-18、署名パイプラインと macOS / Linux 確認を除く）

> 結果: `hub/apps/hub-tauri`（Tauri 2.13）。管理画面は `web/admin.html`（OQ-09 の決定、ADR-10）。Windows 11 で、QR 表示・承認（模擬スマホ＋画面のボタン）・モックプラグインの接続と操作・切断・ウィンドウを閉じてもトレイに残ること・2 つ目の起動が既存ウィンドウを前面に出すこと・CLI との同時起動が拒否されること・終了で `hub.json` が消えること・再起動で `hubId` が変わらないこと・ハブ再起動後にプラグインが自動再接続することを確認した。ビルドと振る舞いの詳細は [09](09-hub-distribution.md)。

- `hub/apps/hub-tauri/` を追加。`hub-core` を同一プロセスで起動する。
- 画面: トレイ常駐、QR 表示（LAN の NIC 切り替えを含む）、接続承認（照合コード・端末名・接続元 IP）、接続中端末の一覧と個別切断・全切断。
- 二重起動防止（Windows Named Mutex / POSIX `flock`）。終了時は「リスナー停止 → `hub.json` 削除 → 終了」の順（[01](01-architecture.md) §4）。
- 自動アップデータは使わない（外部通信ゼロ）。
- 配布: Windows は既存プラグインと同じ Authenticode 署名、macOS は署名＋公証。
- CLI（`apps/hub-cli`）は開発専用として残し、配布しない。HTTP の管理 API は削除し、CLI の QR 表示と承認はターミナルで行う（ADR-12）。

### 1-C ハブ統合テスト — 完了（2026-12-18）

> 結果: ハブのテストは 60 件（うちセキュリティ・振る舞いの統合テスト 35 件を新規追加、5 回連続で全件成功）。06 の指摘とテストの対応表は [06](06-review-checklist.md) §4。その後 ADR-12 で HTTP の管理 API を削除し、管理 API 向けの 2 件を「ループバックに管理機能がない」ことの確認 1 件に置き換えた（計 59 件）。タイムアウトを `HubTimings` で設定可能にし、テストでは短縮して期限切れを検査している。テストで見つかって直した問題: 管理 API に Host / Origin 検査がなかった（DNS リバインディング・CSRF）、未認証接続の枠が漏れえた、セッションの期限切れを再接続時にしか見ていなかった、拒否理由の `sys.error` が届く前に接続を切っていた、サブネット判定のループバック特例、公開アドレスでの待ち受けを拒否していなかった、存在しないパスに index.html を誤った MIME で返していた。

- [06](06-review-checklist.md) の Blocker / Major 指摘を 1 件ずつテストにする: ペアリング承認、`pairToken` の 1 回限り・有効期限、`sessionToken` のローテーションと重複接続の遮断、Origin / Host の拒否、ジェスチャー参照カウント（2 台同時操作）、10 秒無更新での `param.end` 補完、レート制限、JSON サイズ・深さ上限、`/client` からのバイナリ拒否。

### 1-D 検証はローカルで行う（GitHub Actions は使わない）

> 一度 `.github/workflows/ci.yml` を作ったが、ビルドと検証は常に手元で行う方針にしたので削除した（GitHub に push しても何も実行されない）。変更を入れる前に、手元で次を通す。

- Web: `bun run typecheck`・`bun run test:run`（スキーマ適合と生成型の最新性を含む）・`bun run lint`・`bun run build`。
- Rust: `cargo fmt --check`、`cargo clippy --all-targets -- -D warnings`、`cargo test`（`web/dist` を先にビルド）。Tauri アプリは `-p jmremote-hub-tauri` で clippy。
- C++: `cpp` をビルドして CTest（`cmake -S cpp -B build -DJMREMOTE_BUILD_TESTS=ON` → `cmake --build build` → `ctest --test-dir build -C Debug`）。クライアントのテストと iPlug2 アダプタのテストが走る。macOS / Linux は、その OS でハブやプラグインをビルドするときに合わせて確かめる。

**Phase 1 の完了条件**: 3 言語のテストがすべて同じフィクスチャで通る。Tauri 版ハブを署名付きでインストールし、PoV と同じ手順（QR → 承認 → 操作）で MixCompare（`feat/jmremote-pov`）を操作できる。手元の検証（1-D）がすべて通る。

## Phase 2：MixCompare の製品化（JUCE — ADR-07）

### 2-A MixCompare 側の前準備（リモートと無関係に正しい修正。`main` 向けの独立した PR）— 実装済み

> MixCompare の別ワークツリー（`D:\Synching\code\JUCE\MixCompare-phase2`、ブランチ `phase2/jmremote`、`main` から分岐）で実装。共有メータースナップショットとメータリングのリセットの集約。`main` 向け PR 用に 2-A だけの差分も分けて保存してある。VST3 Debug のビルドを確認。内容は [04](04-plugin-integration.md) §3。

- `handlePlaylistAction`（選曲など）と `metering_reset` を `PluginEditor` から `PluginProcessor` 側へ移す。
- メーター読み出しを Processor の単一タイマーが作るスナップショットに一本化し、Editor とリモートが同じ値を読む（破壊的読み出しの競合解消）。

### 2-B 取り込み方式 — 実装済み

> JmRemote に `cpp/CMakeLists.txt`（`jmremote::client` / `jmremote::juce_adapter`）を追加。MixCompare は `MIXCOMPARE_ENABLE_REMOTE` で FetchContent（`MIXCOMPARE_JMREMOTE_GIT_REPOSITORY` / `MIXCOMPARE_JMREMOTE_GIT_TAG`、既定 `v1.0.0`）。`FETCHCONTENT_SOURCE_DIR_JMREMOTE` での差し替えでビルドを確認。既定は、2026-12-25 に全製品で ON に変えた（公開の順番は上の「現在地」）。

- JmRemote にプラグインから使う CMake 入口（`jmremote::client` と JUCE アダプタのターゲット）を用意する。
- MixCompare は `FetchContent`（タグ固定）で取り込み、手元では `FETCHCONTENT_SOURCE_DIR_JMREMOTE` で差し替える。`../JmRemote` の直接参照を削除する。

### 2-C 製品結線層とアダプタの強化 — 実装済み（実機確認待ち）

> MixCompare に `plugin/src/remote/RemoteBinding`、Editor の `remote_action` と Identify の枠点滅、WebUI の Remote ボタン（状態は変化時だけイベントで届く）。JUCE アダプタに `JuceBridgeOptions`（公開パラメータの指定・インスタンス ID の固定）を追加。リモート ON / OFF の両方で VST3 Debug のビルドを確認。DAW とスマホでの実機確認は 2-E で行う。アダプタ単体のテスト（JUCE を含む）は未着手。

- MixCompare リポジトリに製品結線層（公開パラメータ・`mixcompare.*` コマンド・プレイリスト状態・メーター構成）を独立クラスとしてまとめる。
- JUCE アダプタのライフタイム・スレッド境界をテストで固める（Remote ON/OFF の連打、エディタ開閉、プラグイン削除中の受信など）。

### 2-D スマホ UI の整理（ADR-09）— 実装済み

> `web/src/core/`（接続・ストア・ジェスチャー・エコー抑制・メーター・共通部品・ペアリング・一覧・汎用ビュー）と `web/src/products/mixcompare/` に分割し、`pluginType` → ビューの登録表で切り替える。未対応の製品はパラメータ記述から作る汎用ビューで操作できる。スマホ UI も Zero シリーズのデザインモジュール（ADR-11）に載せ替え（レイアウト・文言はそのまま）。Biome を導入し、Secure Context 専用 API の禁止は GritQL のプラグインで実装（ルールが効いていることもテストで確認）。QR の `pairToken` の形式チェックも追加。Web のテストは 167 件。詳細は [05](05-frontend-pov.md) §4。

- `src/core/` と `src/products/mixcompare/` に分割。生成型を使用。Biome 導入。
- 専用ビューのない製品向けの汎用フォールバックビュー。

### 2-C 追補：DAW のトラック名・色 — 実装済み（DAW ごとの対応は 2-E で確認）

> 同じプラグインを複数挿したとき、スマホの一覧で Identify なしに見分けるため。プロトコルに任意の `trackColor` と新メッセージ `track.update` を追加（`v` は上げない、[02](02-protocol.md) §3.1・§3.3）。ハブは名前を無害化して保持し、変化したときだけ `instances.list` を配り直す（統合テスト 4 件）。C++ クライアントに `setTrackInfo`、JUCE アダプタに `setTrackProperties`、MixCompare は `updateTrackProperties` を上書きして渡す（[04](04-plugin-integration.md) §3「DAW のトラック名・色」）。スマホは一覧カードをトラック名・色の帯で表示し、操作画面のヘッダーにもトラックを出す（[05](05-frontend-pov.md) §2）。C++ のモックプラグインから CLI のハブまでの名前変更の伝達を確認済み。2026-12-18 のテストビルドには入っていない。

### 2-E 計測と配布
- [07](07-pov-report.md) §4 の項目を計測して記録する。
- ハブの配布方法（OQ-08）を決めて、MixCompare のリリースに合わせて公開する。

**Phase 2 の完了条件**: [07](07-pov-report.md) §3 の受け入れ基準をすべて満たす。計測値が記録されている。MixCompare の通常リリース手順（署名・インストーラ）に JmRemote 対応が乗っている。

## Phase 2.5：TinyVU（JUCE。2 製品目）— 実装済み（実機確認待ち）

- JUCE アダプタに `JuceRemoteSession`（自動接続・状態保存・トラック名・メーター・状態送信・Identify をまとめた共通部品）を追加し、TinyVU の製品結線層はこれに `Product` を渡すだけにした（[04](04-plugin-integration.md) §3）。2 製品目で、MixCompare の Processor に個別に書いていた処理が共通化できることを確かめた。
- プロトコルに `TinyVuState`（`numChannels`）を追加。メーターは `rmsDbL, rmsDbR`（dBFS）。
- スマホに TinyVU ビュー（[05](05-frontend-pov.md) §2）。Demo Mode に TinyVU を追加。
- TinyVU 側は作業用ツリー `TinyVU-remote`（ブランチ `jmremote`、`master` から分岐）。ビルドは `TINYVU_ENABLE_REMOTE`。
- そのあと MixCompare の結線層も `JuceRemoteSession` に移した。そのためにセッションへ `onMeterSubscription`（共有メータースナップショットの参照カウント用）と `pollStatePatch`（再生位置などの部分更新）を足した。Processor から自動接続・保存・トラック名の処理（約 170 行）が消え、`RemoteBinding` は MixCompare 固有の宣言とハンドラだけになった。保存形式（子ノード `Remote`）は変えていない。

## Phase 3.5：TestTone（JUCE）— 実装済み（実機確認待ち）

- 作業用ツリー `TestTone-remote`（ブランチ `jmremote`、`main` から分岐）。結線は TinyVU と同じ（`JuceRemoteSession`、Remote ボタンと入手案内、Identify でエディタを開く依頼。[04](04-plugin-integration.md) §3）。
- プロトコルに `TestToneState`（`numChannels`）。メーターは送らない（JUCE アダプタは、メーターのない製品では `capabilities` から `meters` を外すようにした）。
- スマホに TestTone ビュー（[05](05-frontend-pov.md) §2）。Demo Mode に TestTone を追加。

## Phase 3：Zero シリーズ統合（JUCE）

- **ZeroEQ — 実装済み（実機確認待ち）**: 作業用ツリー `ZeroEQ-remote`（ブランチ `jmremote`）。プラグイン側は ZeroComp と同じ作りに、共有スペクトラムスナップショットと Pre / Post スペクトラムの送信（FrameType 2）を足した（[04](04-plugin-integration.md) §3）。JmRemote 側は C++ クライアントの `sendSpectrum`、セッションの `readSpectrum`、コマンド `zeroeq.resetAll`、スマホの ZeroEQ ビューと共通部品 `ZeroKnob`（[05](05-frontend-pov.md) §2）。
- **ZeroComp — 実装済み（実機確認待ち）**: 作業用ツリー `ZeroComp-remote`（ブランチ `jmremote`）。プラグイン側は ZeroLimit と同じ。スマホは縦向きだけレイアウトを組み直した（[05](05-frontend-pov.md) §2）。
- **ZeroLimit — 実装済み（実機確認待ち）**: 作業用ツリー `ZeroLimit-remote`（ブランチ `jmremote`、`main` から分岐）。プラグイン側は共有メータースナップショットと波形の 2 本目の読み口を足し、結線は `JuceRemoteSession`（[04](04-plugin-integration.md) §3）。スマホに ZeroLimit ビューと共通部品 `ZeroGainReductionBar` / `ZeroWaveformView`（[05](05-frontend-pov.md) §2）。プロトコルの変更はない（波形 slice は FrameType 1 の `levelFields` で送る。[02](02-protocol.md) §5）。
- 複数インスタンスの見分け（ニックネーム・`ui.identify`）を実運用で確認する。
- **2 製品目に広げた時点で、JUCE アダプタと Web コアの API を見直す**（MixCompare 固有の前提が共通部分に紛れ込んでいないか）。

## Phase 4：Synth-80 / Synth81Z 統合（iPlug2）

- `cpp/adapters/iplug2/` を実装（`OnIdle` でのキュー受け渡し、`mIdleReady` 門番の遵守、`SendParameterValueFromDelegate` による PC WebView 同期。[04](04-plugin-integration.md) §4）。— **実装済み**
- **Synth-80 FX** — 実装済み（実機確認待ち）。Synth80 の `jmremote` ブランチ。スマホは LCD 風の FX ビュー（[05](05-frontend-pov.md)）、エフェクト定義はプラグインから送る（`Synth80FxState`）。残り:
  - JmRemote に iPlug2 アダプタを含むタグ `v1.0.0` を打って push する（8 製品の既定のタグ。まだ打っていない）。
  - ~~Synth-80 のライセンス一覧（OQ-10）~~ → JmRemote を MIT にし、Synth-80 の台帳に「JmRemote client — MIT」を足した（Synth80 `jmremote`）。
  - 実機（ハブ・スマホ・各 DAW）での確認、VST3 / CLAP / AAX / AU と macOS のビルド。
  - Identify で閉じたエディタを開く依頼（VST3 / CLAP）— 実装済み（`IPlug2HostEditorRequest.h`）。どの DAW が応えるかは未確認。
- **Synth-80（シンセ本体）のプリセットブラウザ** — 実装済み（実機確認待ち。[04](04-plugin-integration.md) §4）。シンセ本体のターゲットにもリモートを入れ、プリセットの一覧・★・最近・今のパッチ・Restore をスマホから扱う（`Synth80State`、コマンド 9 つ。[02](02-protocol.md)、[05](05-frontend-pov.md)）。残り:
  - 実機での確認（読み込み・★・最近・Restore・タグ編集・◀▶ の範囲・エディタとの同時操作）。
  - プラグインが返すエラーコード（`INVALID_ARGS` / `NOT_FOUND` / `FAILED`）をプロトコルの `ErrorCode` に足すか、既存のコードに寄せるか。
  - macOS で、エディタを開く前の走査が書類フォルダのアクセス許可の確認を出すか。
- **Synth-80 のエディタ（フルモード）** — 実装済み（実機確認待ち）。エディタの全パラメータ（196 個）を公開し、読み値はプラグインの画面と同じ書き方で送る（iPlug2 アダプタの `displayText` フック）。スマホはプラグインのパネルをほぼそのまま並べてスクロールしながら操作する（[05](05-frontend-pov.md)）。パッチ名のタップでプリセットブラウザへ。残り:
  - 実機での確認（指でのスクロールとフェーダー・ノブの両立、読み値、Whole の同期、エディタとの同時操作）。
  - ~~ページ分け~~ 実装済み: MOD（LFO-1・VCO MOD・PWM）、VCO（KEY FOLLOW・VCO-1/2・MIXER・SYNC）、VCF（HPF・VCF）、VCA（VCA・DYNAMICS・ENV-1/2）、EFFECT（FX・PATCH VOLUME・MASTER VOLUME・EFFECT LOCK）、GLOBAL（MASTER〜MOD & AFTER TOUCH・OVERSAMPLING・POLYPHONY）。マクロモードは作らない。
  - ~~値の直接入力~~ 実装済み: 値のタップか操作子の長押しで数値入力ボックス（0-100 と読み値の単位。プラグインが読む `param.parseText`。[02](02-protocol.md)、[05](05-frontend-pov.md)）。エフェクトのノブ・PATCH VOLUME・VOLUME も同じボックス（Synth-80 FX も）。
  - トーンの読み込み（PresetBar のトーンの ◀▶）、トーンの LINK はまだ無い。
- **Synth81Z のプリセットブラウザ** — 実装中。Voice / Performance の 2 系統と SINGLE / PERFORMANCE の切り替えを持つ `Synth81zState` とコマンド 9 つ（[02](02-protocol.md)）。スマホのブラウザは Synth-80 と共有（`products/presetBrowser/`。[05](05-frontend-pov.md)）。プラグイン側は Synth81Z の `jmremote` ブランチ（作業用ツリー `Synth81Z-remote`）。パラメータ 161 個も同時に公開する（エディタは次の段階）。残り:
  - ~~エディタの FULL~~ 実装済み（プラグインの画面をほぼそのまま。[05](05-frontend-pov.md)）。PERFORMANCE のときは音色の欄の代わりに案内を出す（パートのミキサーはスマホに無い）。
  - ~~エディタのページ~~ 実装済み: ALG（図の各 OP の箱に ON / OFF と Freq のノブ）・LFO・OP1〜OP4（ON / OFF と SOLO を重ねて置く）・GLOBAL・EFFECT（[05](05-frontend-pov.md)）。
  - ~~PERFORMANCE のミキサー~~ 実装済み: MIXER（8 パート。LFO・Rcv Ch・µTune は ＞ で右に表示）・OPTION（実機用の設定と効果）・EFFECT。`mixer` の状態とコマンド 4 つ（[02](02-protocol.md)）。パートの音色の選択（Open Browser / From Single / Edit in Single）も実装済み。残り: user 調律表・Chord 表・PC テーブルの編集、パートの音色の書き出し。
  - 実機での確認（指でのスクロールとフェーダー・ノブ・EG の点・周波数の欄の両立、読み値、アルゴリズムの選択、Hardware Params）。
  - ~~値の直接入力~~ 実装済み: Synth-80 と同じ数値入力ボックス（読み値の単位）。周波数の欄も（比か Hz、いちばん近い値）。MASTER TUNE も。
  - MIDI のホイール（BEND / MOD / VOL）はまだ無い。
  - `param.parseText` に JUCE アダプタも答えるか（JUCE の製品に数値入力ボックスを付けるとき）。
  - 実機での確認（モード切り替えと実機 TX81Z へのミラー、読み込み・★・最近・Restore・タグ編集・◀▶ の範囲）。
- Performance View（主要ノブ・プリセット切替・簡易鍵盤 / XY パッド）。`synth.noteOn` / `noteOff` は切断・タイムアウト時の自動 Note-Off を必須にする。
- `scan-native-licenses.ts` を通ることを確認する。

## Phase 5（任意）：Capacitor アプリ化

- [03](03-security.md) §4 の暗号化拡張（証明書ピニング `wss://`）、mDNS 自動検出、KeepAwake、ハプティクス。PoV の評価と利用状況を見て判断する。

---

## 既知の課題（Phase 1-A で見つかり、まだ直していないもの）

| 場所 | 内容 | 対応予定 |
| :--- | :--- | :--- |
| ~~ハブ~~ | ~~`hubId` が起動ごとに変わる~~ | 1-B で解消（`hub-id` に永続化、CLI と共通） |
| ~~ハブ~~ | ~~二重起動防止がない~~ | 1-B で解消（OS のファイルロック＋Tauri の単一起動） |
| ハブ | 承認の通知はウィンドウを前面に出すだけで、OS の通知センターは使っていない | 必要なら 2-E |
| ハブ | ネットワークの切り替え（ドロップダウン）は画面からは未確認（再起動処理はテストで確認済み） | 2-E の実機確認 |
| ハブ | Tauri 版は Windows でのみ動作確認。配布用バンドルと署名・公証は未実施（[09](09-hub-distribution.md) §4・§5）。macOS での確認の引き継ぎは [10](10-macos-handoff.md) | 2-E |
| ~~ハブ~~ | ~~アプリアイコンが仮デザイン~~ | 解消：インストーラーのアイコン（スイッチのレバー）。macOS は Apple の格子に合わせた icns と、メニューバー用のテンプレート画像（[09](09-hub-distribution.md) §4「アイコン」） |
| C++ | 分割（fragmented）された WebSocket フレームを扱えない（現在は安全に捨てる） | 2-C |
| C++ | 送信キューが 128 件で溢れると、テキスト（`command.result` 等）でも古いものから捨てる。メーターを優先して捨てるべき | 2-C |
| C++ | `sys.ping` を送るが `sys.pong` 無応答のタイムアウトがない | 2-C |
| ~~C++（macOS / Linux）~~ | ~~`jmremote-client` は `select()` で待つので、番号が 1024 以上のソケットを扱えない。DAW が 1000 個以上のファイルを開いていると、そのプラグインはつながらず、間を置かずにつなぎ直し続ける~~ | 解消：`poll()` で待つ（Windows の `select()` には番号の制限がないので、そのまま）。登録できないまま切れたときは、0.1 秒から最長 2 秒まで間を延ばしてつなぎ直す（登録後に切れたときは、これまでどおりすぐ）。macOS で、1 プロセスの 1100 台がすべてつながることを実測（直す前は 1021 台）。Linux と Windows ではビルドも動作も未確認。製品には、JmRemote を取り込んで作り直すと入る |
| C++ | `discoverLocalHub` が Windows で ANSI の環境変数・パス API を使う。ANSI コードページ外の文字を含むユーザープロファイルで `hub.json` を読めない | 2-C |
| ハブ | HTTP のヘッダ読み取りタイムアウト（Slowloris 対策）を明示していない | 2-E |
| ハブ | 複製したトラックのプラグインは同じ `instanceId` を保存しているので、プロジェクトを開き直すと、一覧で複製どうしの位置が入れ替わることがある（[02](02-protocol.md) §3.1。名前と操作先は正しい） | なくすなら、プラグインが別の ID を受け取って保存する |
| ハブ | 重複セッションを検知しても PC の管理画面に警告を出していない（両方の接続は切る） | 2-E |
| スキーマ | `auth.hello` の「`pairToken` か `sessionToken` のどちらか一方」がスキーマで表現されていない（ハブは検査している） | 次にスキーマを触るとき |
| スキーマ | `instance.snapshot` の `compact` と `params` の形、`command.result` の `ok` と `error` の組み合わせが条件付きで縛られていない | 同上 |
| ~~Web~~ | ~~QR の `pairToken` を送信前に形式チェックしていない~~ | 2-D で解消 |
| Web | 一覧へ戻った後に届いたコンパクトなスナップショットでパラメータ定義が失われる（`schemaHash` ごとのキャッシュがない）。戻った後に届いたスナップショットで画面が開き直る | 次にストアを触るとき |
| Web | 汎用ビューはメーターを表示しない（`levelFields` の意味が製品ごとに違うため）。スクロールするリストでフェーダーの上から縦スクロールできない | 必要になったら |
| MixCompare | JUCE アダプタ単体のテスト（JUCE を含むテストハーネス）がない | 2-C の残り |
| MixCompare | どの DAW がトラック名・色を送るかは未確認（JUCE のラッパーが受け取ることまではソースで確認） | 2-E の実機確認 |
| MixCompare | 自動接続はハブの起動を `hub.json` の有無だけで判断する。ハブが異常終了して `hub.json` が残ると、ハブがなくても接続処理が動き続ける（Remote: Waiting のまま、2 秒ごとに再試行） | `hub.json` に PID を載せて生存確認するなら 2-E |
| MixCompare | 自動接続（ハブがあれば Remote ON）は DAW 上で未確認。コンパイルのみ確認 | 2-E の実機確認 |
| ~~MixCompare~~ | ~~「In へ戻る」を続けて押すと 2 回目以降が効かない（シークを `TRANSPORT_SEEK_NORM` の値の変化で行っており、APVTS と `ParameterAttachment` が同じ値を捨てるため）~~ | 解消：スマホは `mixcompare.seek` コマンド、本体の画面とシークバーは native 関数 `transport_seek`。どちらも `PluginProcessor::requestSeek` で毎回シークする（Web デモはモックの `WebBridgeManager` で同じ関数を処理） |
| MixCompare | スマホの MixCompare 画面（プラグイン版の再現）に必要な送信（RMS・ソースごとの Momentary とホールド、再生位置、Sync to Host・メーター表示モード）は DAW 上で未確認。Demo Mode とコンパイルのみ確認 | 2-E の実機確認 |
| MixCompare | VST3 をビルドすると `COPY_PLUGIN_AFTER_BUILD` でシステムの VST3 フォルダへ必ずコピーされる。DAW が読み込み中だと失敗し、インストール済みの版を開発ビルドで上書きしうる | 必要なら CMake オプション化 |
| ~~MixCompare~~ | ~~結線層が `JuceRemoteSession` を使わず、同じ処理を Processor に個別に持っている~~ | 解消：`RemoteBinding` は `JuceRemoteSession` に `Product` を渡すだけになった（セッションに `onMeterSubscription` と `pollStatePatch` を追加）。DAW 上では未確認 |
| JUCE の 8 製品 | バイパス（`BYPASS` を DAW のバイパスとして見せる。[04](04-plugin-integration.md) §3）は、Linux の REAPER と Bitwig で確認済み。ほかの DAW と、以前のプロジェクトのバイパスの状態とオートメーションは未確認 | 実機確認 |
| MixCompare / TinyVU / ZeroLimit | Identify でエディタを開く依頼（VST3 `requestOpenEditor`・CLAP `request_show`）に、どの DAW が応えるかは未確認。CLAP のホストのポインタは clap-juce-extensions の非公開メンバーから読んでいる（更新で名前が変わればコンパイルエラーになる） | 実機確認 |
| ZeroComp | DAW・実機では未確認（メーター、カーブの点、波形、サイドチェーンのフィルター、Remote ボタン、Identify、プラグイン本体のメーターの見た目）。リモートあり（Standalone のリンクまで）・なしのコンパイルと Demo Mode のみ確認 | 実機確認 |
| ZeroGate | スマホの実機では未確認（ZeroGate ビューの表示と操作、Listen）。代役のハブとのやり取り（値の両方向、バイパス）は、Windows の REAPER と、Linux の REAPER・Bitwig・Carla で確認済み（2026-12-30）。macOS は未ビルド。Windows の Cubase・Live・FL Studio・Bitwig・Sonar と、AAX（PACE の設定待ち）も未確認 | 実機確認 |
| ZeroEQ | DAW・実機では未確認（スペクトラム、ノードとノブの操作、Reset All、Remote ボタン、Identify、共有スナップショットに変えたあとのプラグイン本体のメーターとスペクトラムの見た目）。リモートあり（Standalone のリンクまで）・なしのコンパイルと Demo Mode のみ確認。ノブの上下ドラッグと列の横スクロールの両立（`touch-action: pan-x`）は実機のタッチでしか確かめられない | 実機確認 |
| ZeroEQ | スマホ横向きではグラフが 100px 前後まで小さくなる（バンドの列を優先） | 実機で見て判断 |
| TestTone | DAW・実機では未確認（パラメータの操作、モノラル / ステレオの切り替え、Remote ボタン、Identify）。リモートあり（Standalone のリンクまで）・なしのコンパイルと Demo Mode のみ確認。モノラル表示（M だけ）は状態の読み取りのテストのみ | 実機確認 |
| ZeroLimit | DAW・実機では未確認（メーター、波形、Link、Release、Remote ボタン、Identify）。共有メータースナップショットへの切り替えで、プラグイン本体のメーターの見た目が変わっていないかも未確認。リモートあり・なしのコンパイルと Demo Mode のみ確認 | 実機確認 |
| ZeroLimit | 波形 slice は 1 フレーム最大 12 個。メーターフレームが落ちるとその分の波形が欠ける（表示は今に追いつく） | 必要なら FrameType 3 |
| TinyVU | DAW・実機では未確認（自動接続、メーター、モノラル / ステレオの切り替え、Remote ボタン、Identify）。リモートあり・なしのコンパイルと Demo Mode のみ確認 | 実機確認 |
| MixCompare / TinyVU | ハブが動いていないときに Remote ボタンを押すと案内するハブの入手ページ（`https://jun-murakami.web.app/apps/remotehub`）がまだない（404） | ハブの配布方法（OQ-08）と合わせて 2-E |
| TinyVU | プラグインの Remote ボタンはウィンドウ幅 580px 未満では出ない（TinyVU は小さく使うことが多い）。OFF にしたいときは一度ウィンドウを広げる必要がある | 使ってみて判断 |
| TinyVU | スマホの針は 30Hz 以下のメーターフレームから描くので、プラグインのウィンドウ（120Hz で受信）より細かい揺れは少ない（弾道で均されるため実用上の差は小さい） | 必要なら購読レートの見直し |
| Web / ハブ | 覚えた端末の鍵はページのアドレス（`http://<IP>:<port>`）ごとに保存されるので、PC の IP やハブのポートが変わると QR が必要になる。対策はルーターでの IP 固定、将来は `<PC名>.local`（mDNS） | mDNS を入れるとき |
| ~~Web~~ | ~~iOS のホーム画面の Web アプリは Safari と保存領域が別で、QR も読めないのでペアリングできない~~ | 解消：ハブの画面が QR の下に出すペアリングコードを入力する。ホーム画面用のマニフェストとアイコン（インストーラーアイコン）も追加 |
| Web | ホーム画面の Web アプリ（iOS）とショートカット（Android）を実機で未確認。in-app ブラウザでは、コード入力でのペアリング（小文字・ハイフン付きで入力）と、マニフェスト・アイコンの配信（`application/manifest+json`、`image/png`）を確認済み | 実機確認 |
| ~~Web~~ | ~~iOS 26 以降のホーム画面アプリで上端がぼやける（Liquid Glass のぼかし）~~ | 解消（iOS 27.2.1 の実機で確認）：`black-translucent` をやめ、上端に背景色の固定の帯を置いた。最初に追加し直したときに直らなかったのは、古いページ（`black-translucent` 付き）から追加されたためと見られる。ハブが HTML を毎回確認させ（`no-cache`）、古い指定のアイコンは画面で知らせるようにした |
| Web | http なので PWA のインストールと Service Worker は使えない。ハブが止まっているときにホーム画面のアイコンを開くと、ブラウザのエラー画面になる | HTTPS（Capacitor 化など）を入れるとき |
| Web | スマホの側から「このコンピュータを忘れる」操作がない（PC の Forget か、ブラウザのデータ削除で消える） | 要望次第 |
| 実機 | 覚えた端末の自動再接続を実機（iPhone / Android）で未確認。in-app ブラウザ（http・`crypto.subtle` なし）と開発用 CLI では、ペアリング・照合コードの一致・再読み込みでの自動接続・ハブ再起動後の接続・Forget を確認済み | 実機確認 |
| C++（macOS） | サンドボックスのホスト（GarageBand など）でハブを見つけられない見込みだった点は修正済み、実機では未確認。サンドボックスの中の `HOME` はコンテナ（`~/Library/Containers/<アプリ>/Data`）を指すので、`discoverLocalHub` はその場合だけ本当のホームの `hub.json` を見る（`homeOutsideContainer`）。読めるかどうかは、ホストのサンドボックスが許すかどうかによる | [10](10-macos-handoff.md) §5 の確認 |
| Synth80 / Synth81Z（macOS） | AU の `Info.plist` が `sandboxSafe: true` だけで、`resourceUsage`（`network.client`・`temporary-exception.files.all.read-write`）を宣言していない。Apple の説明（TN2247）では、`sandboxSafe` はファイルにもネットワークにも触らない AU のための宣言なので、実態と合わない。JUCE の 6 製品と同じ宣言に変えると、GarageBand で「セキュリティ設定を下げる」確認が新しく出ることがあり、`audio-unit-host` の権限を持たないサンドボックスのホストでは読み込めなくなるため、GarageBand で確かめてから決める。Logic では今の宣言で問題の報告はない。また、プリセットなどの保存先も `HOME` から作るので、GarageBand ではコンテナの中になり、ほかの DAW と共有されない見込み（未確認） | 同上 |

## 未決事項（v1.2 で新たに出たもの）

- **OQ-08（ハブの配布方法）**: 各プラグインのインストーラに同梱するか、単体で配布するか。同梱すると製品ごとにハブのバージョンが混在しうる（互換性ルール [02](02-protocol.md) §7 で吸収する前提）。Phase 2-E までに決める。
- ~~**OQ-10（Synth-80 に入る JmRemote のライセンス表記）**~~ → **【決定】JmRemote 全体を MIT にする**（ADR-14 改訂）。Synth-80 の About には、ほかの MIT のライブラリと同じく「JmRemote client — MIT」と出る。台帳の項目は `@build/_deps/jmremote-src` と `@build/_deps/jmremote-build`（配布ビルドはタグを FetchContent で取るのでこの場所に入る。手元の JmRemote を `FETCHCONTENT_SOURCE_DIR_JMREMOTE` で指したビルドでは、ソースがリポジトリの外なので本文が見つからず、ライセンス一覧の確認は通らない）。
- ~~**OQ-09（Tauri 版の管理画面の実装）**~~ → **【決定】`web/` の別エントリ（`admin.html`）として作り、`web/dist-admin` に別ビルドする**（ADR-10）。
