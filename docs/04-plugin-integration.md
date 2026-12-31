# 04. プラグイン統合設計（C++ / JUCE / iPlug2 — v1.2）

## 1. 共通方針（ゼロ外部依存・CMake `FetchContent`）

6 製品（JUCE 4 製品 + iPlug2 2 製品）への組み込みコスト・ビルド設定・ライセンス台帳負荷を最小化するため、**ゼロ外部依存の自前最小 RFC 6455 クライアント（C++17 / 約 500 行）** を `jmremote-client` として実装する。

- **自前 WS クライアントの根拠**: プラグイン側が喋るのは `127.0.0.1` の平文 `ws://` のみ（TLS・圧縮・プロキシ不要）。WinSock2 / POSIX socket + HTTP Upgrade + SHA-1/Base64 + マスク付き Text/Binary/Ping/Pong/Close の最小実装に絞ることで、`IXWebSocket` に伴う OpenSSL/zlib 除外・MSVC ランタイム整合・サードパーティライセンス追加を一括回避できる。
- **PIMPL 隠蔽**: パブリックヘッダ（`include/jmremote/*.h`）には JSON ライブラリ型や OS ソケットヘッダを一切露出しない（Synth-80 同梱の `nlohmann/json` 等との ODR / バージョン衝突防止）。
- **ビルド・ライセンス台帳要件**:
  - 8 製品とも、リモートは**既定で有効**（`<製品>_ENABLE_REMOTE`、既定 ON。2026-12-25 に各製品の `main`（TinyVU は `master`）へマージ）。
  - 各プラグインからは **CMake `FetchContent`** で取り込む。取得元は次の順で決まる。
    1. `-DFETCHCONTENT_SOURCE_DIR_JMREMOTE=<JmRemote のパス>` を指定した場所
    2. 製品の隣に JmRemote の作業コピー（`../JmRemote`）があれば、それ（`../JuceMasterPatches` のパッチの同期と同じ考え方。CMakeLists.txt が 1 の変数に入れる）
    3. どちらもなければ、GitHub のタグ（`<製品>_JMREMOTE_GIT_TAG`、既定 `v1.0.0`）
  - 隣に JmRemote がない人は 3 になるので、**製品の `main` を push する前に、JmRemote の `main` とタグ `v1.0.0` を GitHub に push しておく**。タグがないと configure が止まる。
  - Synth80 / Synth81Z の `scan-native-licenses.ts` は、台帳（`third-party-licenses.json`）の `paths` にある場所ならリポジトリの外でも照合する。JmRemote は `@build/_deps/jmremote-src` と `../JmRemote` の両方を登録してあり、どの取得元でも About に載る。
  - PoV では MixCompare が `add_subdirectory(../JmRemote/cpp/jmremote-client)` で参照していた。Phase 2 でこの方式に置き換える。
  - Linux の VST3 / LV2 / CLAP（`.so`）リンクに備え、ターゲットに `POSITION_INDEPENDENT_CODE ON` を設定する。

```
JmRemote/cpp/
  jmremote-client/            # ゼロ外部依存 C++17 WS クライアント (CMake target)
    include/jmremote/
      Client.h                # PIMPL 公開インタフェース
      Types.h
    src/
      Rfc6455.cpp             # HTTP Upgrade / フレーム処理 / SHA-1・Base64 / メーター用バイナリ符号化
      Json.h / Json.cpp       # jmremote::detail の最小 JSON パーサ・ライタ（ロケール非依存、重複キー拒否）
      Protocol.h / Protocol.cpp  # hub→plugin の復号と検証、plugin→hub の符号化（protocol/ のフィクスチャでテスト）
      ClientImpl.cpp          # 接続・再接続・送信キュー・ハブ発見（hub.json）
    tests/                    # CTest。protocol/fixtures を直接読む
  adapters/
    juce/                     # MixCompare / ZeroEQ / ZeroComp / ZeroLimit / ZeroGate / ZeroStrip / TinyVU / TestTone 用
      JuceRemoteBridge.h/.cpp
    iplug2/                   # Synth-80 / Synth81Z 用
      IPlug2RemoteBridge.h/.cpp
```

---

### 3 層構造と置き場所（ADR-08）

| 層 | 置き場所 | 責務 | 製品の内部に触れるか |
| :--- | :--- | :--- | :--- |
| 通信層 | JmRemote `cpp/jmremote-client` | WebSocket・再接続・プロトコルの符号化/復号・ハブ発見 | 触れない |
| フレームワーク層 | JmRemote `cpp/adapters/{juce,iplug2}` | パラメータ監視（RT 安全）、Message Thread / `OnIdle` への受け渡し、ライフタイム管理、ジェスチャー変換 | 触れない（APVTS / `IParam` の一般 API のみ） |
| 製品結線層 | **各プラグインのリポジトリ** | 公開するパラメータの選別、固有コマンド（例: `mixcompare.selectTrack`）、状態 JSON（プレイリスト等）、メーター構成 | 触れる |

- 製品結線層は「どのパラメータ・コマンド・状態をスマホに見せるか」の宣言と、そのハンドラだけを持つ。製品の Processor に直接ぶら下げず、`RemoteBinding` のような独立したクラスにまとめると、製品側の差分が 1 か所に収まる（MixCompare の実例は下記）。
- **取り込み（Phase 2-B で実装）**: JmRemote の `cpp/CMakeLists.txt` が入口で、`jmremote::client`（通信層）と `jmremote::juce_adapter`（JUCE アダプタ、ヘッダオンリーの INTERFACE ターゲット）を提供する。製品側は `FetchContent_Declare(jmremote GIT_REPOSITORY … GIT_TAG <タグ> SOURCE_SUBDIR cpp)` → `FetchContent_MakeAvailable(jmremote)` → `target_link_libraries(<plugin> PRIVATE jmremote::juce_adapter)`。手元では `-DFETCHCONTENT_SOURCE_DIR_JMREMOTE=<JmRemote>` で差し替える。
- **製品結線層の共通部品 `jmremote::JuceRemoteSession`（`cpp/adapters/juce/JuceRemoteSession.h`、TinyVU で導入）**: MixCompare の Processor に個別に書いていた「自動接続（生成から 1.5 秒後、約 2 秒ごとに `hub.json` を確認）」「利用者の OFF とインスタンス ID の保存（プラグイン状態の子ノード `Remote`）」「トラック名・色の受け渡し」「メーターの購読と要求 Hz での送信」「状態の送信（`markStateDirty`、または `pollState` で 10Hz ごとに作り、文字列が変わったときだけ送る。ハブへ再接続したら送り直す）」「`ui.identify`（Editor の枠点滅用に `consumeIdentifyRequest`）」をまとめたクラス。製品は `Product`（`pluginType`・表示名・版、公開パラメータ、`meterLayout` と `readMeters`、`buildStateJson`、固有コマンドのハンドラ）を渡すだけでよい。任意で `onMeterSubscription`（メーターを送り始めた / 止めたときの通知。必ず対になる。MixCompare は共有メータースナップショットの参照カウントに使う）と `pollStatePatch`（10Hz ごとに小さな部分更新を返す。MixCompare の再生位置）を持てる。Processor はコンストラクタで作り（通信はハブを見つけるまで始まらない）、デストラクタの最初に破棄する。`getStateInformation` / `setStateInformation` で `saveTo` / `restoreFrom`、`updateTrackProperties` で `setTrackProperties` を呼ぶ。MixCompare と TinyVU がこのクラスを使う。
- **Identify でエディタを開く（`JuceHostEditorRequest.h`）**: `ui.identify` を受けたときエディタが閉じていれば、DAW にエディタを開くよう頼む。頼めるのは VST3（`IComponentHandler2::requestOpenEditor`）と CLAP（`clap_host_gui::request_show`）だけで、AU / AAX / Standalone にはそういう依頼がない。開くかどうかは DAW 次第。
  - VST3: JUCE はホストの `IComponentHandler` を `VST3ClientExtensions::setIComponentHandler` で渡す。製品の Processor は `getVST3ClientExtensions()` を上書きしてセッションの `vst3ClientExtensions()` を返す（既定の動作は JUCE が拡張なしのときと同じ）。VST3 SDK のヘッダは `IComponentHandler2_iid`（TUID）だけを使い、`iid` の定義（FUID）には依存しない。
  - CLAP: clap-juce-extensions はホストの `clap_host` を Processor の生成中だけ非公開の static（`clapHostStatic`）に置く。`JuceHostEditorRequest.cpp`（`jmremote::juce_adapter` の INTERFACE ソース）が明示的インスタンス化の規則でそれを読み、セッション（= Processor のコンストラクタ内で作られる）が保持する。clap-juce-extensions を更新してこのメンバーがなくなれば、コンパイルが通らなくなる。
  - 点滅: Identify の依頼は 5 秒だけ有効（DAW が開かなかったとき、あとで手で開いた画面が点滅しないように）。DAW が画面を開いた直後は WebUI の読み込み中で合図が届かないので、Editor は WebUI が Remote の状態を一度問い合わせる（`remote_action`）まで点滅の合図を取っておく。
  - `command.result` の `data` に `editorRequested: true` が付く（DAW に依頼したとき）。
- **パラメータの単位**: アダプタは float パラメータの `getLabel()`（例: `dB`、`dBFS`）を `unit` として送る（16 文字まで）。
- **JUCE アダプタの製品側オプション（`jmremote::JuceBridgeOptions`）**: `exposedParamIds`（スマホに見せるパラメータ ID と並び順。指定外のパラメータはハブから届いても無視される。空なら全パラメータ＝非推奨）と `instanceId`（プラグイン状態に保存した ID。再読込後も同じインスタンスとしてスマホに見せる。`instanceId()` で取得して保存する）。
- 固有コマンド名と `args` は `protocol/` のスキーマに登録してから実装する（ハブのホワイトリストもスキーマと一致させる）。

## 2. オーディオスレッド安全性（全製品共通・厳守事項）

- **`processBlock` / `ProcessBlock` / `OnParamChange` / `APVTS::Listener`（audio thread 呼び出し時）からロック・ヒープ確保・I/O・ネットワーク送信・`callAsync` を一切行わない。**
- **パラメータ変更通知の RT 安全パターン**:
  - `APVTS::Listener` / `AudioProcessorParameter::Listener` 内では **パラメータ index 固定の `std::atomic<bool>` 配列（または `std::atomic<uint64_t>` ビットセット）のセットのみ** を行う。
  - 実値の読み出し、`getCurrentValueAsText()`（`juce::String` 確保）、JSON 生成はすべて **Message Thread の 30–60 Hz タイマー** でまとめて行う。
- **Single-Consumer メーター競合の解消（重要）**:
  - 既存の `MixCompare::getTruePeakLevelAndDecay()` および `ZeroEQ::readAndDecayMax()` / `drainAndCompute()` は呼び出しごとに状態を変更する破壊的読み出し。
  - Editor と Remote が別々に呼ぶと減衰速度や FFT フレームが壊れるため、**`AudioProcessor` 側の単一タイマー（Editor 開 OR Remote メーター購読中のみ稼働）で読み取り専用 `MeterSnapshot` を生成し、Editor と `JuceRemoteBridge` の双方が同一スナップショットを参照**する構造へ改める。
  - `Synth80` も `mScope.setActive(localScopeActive || remoteScopeSubscribed)` とし、エディタ閉でもスマホ向けスコープ配信を維持する。

---

## 3. JUCE アダプタ設計（MixCompare / Zero シリーズ）

### ライフタイム安全とスキャン時即破棄対策
- `JuceRemoteBridge` はエディタ閉でも動作を継続するため **`AudioProcessor` 所有** とする（`Component::SafePointer` は非 `Component` のため使用不可）。
- **破棄ガード**: `std::shared_ptr<std::atomic<bool>> alive` を保持し、
  1. `~JuceRemoteBridge()` 先頭で **Network Thread を `stop()` + `join()`**
  2. 直後に **`*alive = false`**（Message Thread キューに残った `callAsync` を安全に no-op 化）
  3. `AudioProcessor` デストラクタの **最初期**（APVTS リスナー解除・各マネージャ破棄より前）に `remoteBridge.reset()` を呼ぶ。
- **遅延起動と自動接続**: `AudioProcessor` コンストラクタではスレッド起動・ソケット接続を行わない（AAX `Describe` / ホストスキャン時の生成→即破棄で無駄なスレッド生成を避ける）。既定では JmRemote Hub が動いていれば自動でつながる。生成から 1.5 秒たってから、既存のメッセージスレッドのタイマーで約 2 秒ごとに `hub.json` を読み、見つけた時点で初めて接続処理（スレッド）を作る。スキャンで一瞬だけ作られるインスタンスはつながらず、ハブを後から起動しても開いているインスタンスがつながる。利用者が Remote を OFF にしたインスタンスは自動でつながず、その選択をプラグイン状態に保存する。

### スマホ → プラグイン反映
- `juce::MessageManager::callAsync`（`alive` ガード付き）経由で以下を実行（ハブ・C++ 双方で有限値かつ `[0.0, 1.0]` を検証済みの値のみ適用）：
  - `param.begin` → `param->beginChangeGesture()`
  - `param.set` → `param->setValueNotifyingHost(normalizedValue)`
  - `param.end` → `param->endChangeGesture()`
- 操作元の `clientId` をパラメータごとに記録し、次の変更通知（30Hz）で、そのパラメータの変更にだけ `originClientId` を付与する。記録は値が変わらなくても通知のたびに消す（iPlug2 アダプタの `pendingOrigin` と同じ）。スマホは自分の ID が付いた通知を自分の操作のこだまとして捨てるので、記録が残るとプラグイン側の次の変更がスマホに届かなくなる（以前は全パラメータで 1 つの記録を持ち、同じ値の `param.set` では消えず、ON / OFF がスマホとプラグインで逆に見えることがあった）。

### バイパス（JUCE の 8 製品共通）
スマホの一覧と操作画面のボタンと、DAW のバイパスが、同じパラメータ `BYPASS`（Bool、既定 Off）を動かす。スマホとハブはこの ID だけを見るので、ボタンを出したい製品はこの ID のパラメータを公開する（公開しない製品にはボタンが出ない）。

- `AudioProcessor::getBypassParameter()` でこのパラメータを返す。これで VST3 は `kIsBypass`、CLAP は `CLAP_PARAM_IS_BYPASS`、AU と AAX もそれぞれのバイパスとして DAW に見える。**LV2 では `nullptr` を返す**（LV2 のラッパーは `lv2:enabled` の値を毎ブロック書き込むので、スマホからの操作が打ち消される）。その場合もふつうのパラメータとしては残る。
- この形にすると、DAW がバイパスにしても `processBlockBypassed` ではなく `processBlock` が呼ばれる。素通しは自分で行う（各製品の `plugin/src/util/BypassSwitch.h`、内容は共通。10ms のクロスフェードで切り替え、そのあとは入力と 1 ビットも違わない）。7 製品とも遅延が 0 なので、入力を遅らせて揃える必要はない。
- **バイパス中も本体の処理は続ける**。コンプの包絡・フィルターの状態・曲の再生位置が止まらず、外した瞬間から、ずっと動いていたのと同じ音に戻る。メーターは出ていく音を測る（ZeroComp / ZeroLimit / ZeroGate の GR は 0、TinyVU は測るのをやめて針が落ちる）。
- DAW のバイパスボタンとの連動は DAW しだい（2026-12-27、Linux で確認）。Bitwig の VST3 / CLAP と REAPER の CLAP は、DAW のボタンとスマホのボタンが互いに連動する。**REAPER の VST3 / LV2 は、REAPER が自分で音を素通しにし、プラグインには知らせない**ので、スマホのボタンは変わらない（パラメータの `Bypass` は連動する）。
- REAPER の CLAP は、値を変えた直後のブロックで変更前の値を送り返してくる。そのままだとスマホの ON がときどき打ち消され、REAPER だけがバイパス中になるので、CLAP のラッパーに直しを入れてある（`JuceMasterPatches/juce-9/clap-juce-extensions-windows-dpi.patch` の `bypassSentToHost`）。
- あとから足したパラメータなので、`ParameterID` のバージョンヒントは 2（ZeroEQ は前からあったので 1 のまま。ZeroGate は最初の版からあるので 1）。
- VST3 では、以前 JUCE が自動で用意していたバイパス（ID `'byps'`）がこのパラメータに置き換わり、ID が変わる。以前のバージョンで保存したプロジェクトの、DAW 側のバイパスの状態とオートメーションは引き継がれない見込み（ソースからの判断。DAW では未確認）。
- iPlug2 の 3 製品は対象外（iPlug2 のバイパスは DAW 専用で、プラグインから DAW へ伝える手段がない）。

### DAW のトラック名・色
スマホのインスタンス一覧で、同じプラグインの複数インスタンスを見分けるために使う（`plugin.register` の `trackName` / `trackColor` と `track.update`、[02 §3.1・§3.3](02-protocol.md)）。

- JUCE は DAW から知らせがあると `AudioProcessor::updateTrackProperties(const TrackProperties&)` を呼ぶ。製品はこれを上書きし、`JuceRemoteBridge::setTrackProperties` に渡す。アダプタは `AudioProcessor` の仮想関数を横取りできないため、この 1 行は製品側に必要。
- アダプタは受け取った名前と色を以後の登録すべてに載せ、リモート ON の間は `track.update` で即座に送る。色は `colourARGB` から `#rrggbb` に直す（アルファは捨てる。`0` は「色なし」とみなす）。C++ クライアントは `setTrackInfo` と登録の送信を同じロックで順序付けるので、再接続の直前に名前が変わっても取りこぼさない。
- `updateTrackProperties` はリモートを ON にする前（プラグインの読み込み時）に届くことが多い。製品は最新の値を保持しておき、`RemoteBinding` を作った直後、最初の登録より前に渡す。
- 何が届くかはフォーマットで異なる（JUCE 8.0.13 と clap-juce-extensions のラッパーで確認）。実際に送るかどうかは DAW 次第で、未確認（2-E で確認する）。

| フォーマット | トラック名 | 色 | DAW からの知らせ |
| :--- | :---: | :---: | :--- |
| VST3 | ○ | ○ | `IInfoListener::setChannelContextInfos`（チャンネル名・色） |
| CLAP | ○ | ○ | `clap.track-info` 拡張 |
| AU | ○ | × | `kAudioUnitProperty_ContextName` |
| AAX | ○ | × | `AAX_eNotificationEvent_TrackNameChanged` |

- インサートの何番目に挿さっているかは、どの規格でも分からない。VST3 はトラック番号とフェーダー前後の位置も定義しているが、JUCE はプラグインに渡さない。CLAP はリターン・バス・マスターのどれかを伝えるが、今は使っていない。

### MixCompare 実コード整合（第 1 ターゲット・JUCE 継続 — ADR-07）
実コード（`MixCompare/plugin/src/ParameterIDs.h`, `PluginEditor.cpp`）に合わせて以下を整備する：
- **公開パラメータ（Phase 2-C で実装）**: `SOURCE_SELECT`, `HOST_GAIN`, `PLAYLIST_GAIN`, `LPF_ENABLED`, `LPF_FREQ`, `TRANSPORT_PLAYING`, `TRANSPORT_LOOP_ENABLED`, `TRANSPORT_SEEK_NORM`, `LOOP_START_NORM`, `LOOP_END_NORM`, `METERING_MODE`（Peak / RMS / Momentary）, `HOST_SYNC_ENABLED`（Sync to Host）, `BYPASS`。`HOST_SYNC_CAPABLE`・`PLAYLIST_CURRENT_INDEX_NORM` などは出さない（Sync が使えるかは状態の `hostSyncCapable`、選曲は `mixcompare.selectTrack` コマンド）。
- **メーターの並び（`meterLayout.levelFields`）**: `hostPeakL, hostPeakR, playlistPeakL, playlistPeakR`（共有スナップショットの True Peak、線形ゲイン）、`hostRmsL, hostRmsR, playlistRmsL, playlistRmsR`（線形ゲイン）、`hostMomentary, playlistMomentary, hostMomentaryHold, playlistMomentaryHold`（LKFS）。RMS と Momentary は `MeteringService::getMeterValues`（読み取り専用。Editor の meterUpdate と同じ出どころ）。スマホはフィールド名で引くので、並びが変わっても古い版と共存できる。
- **状態の再生位置**: `MixCompareState.positionSec`（`TransportManager::getPosition`）を、再生中は 10Hz の `state.update` で単独の patch として送る（止まっているときは 0.05 秒以上変わったときだけ）。プラグインの Editor は位置をイベントで受けているが、スマホへはパラメータにせず状態で送る（シーク用の `TRANSPORT_SEEK_NORM` を動かすとホストのオートメーションに書き込まれるため）。`hostSyncCapable`（`HOST_SYNC_CAPABLE` パラメータの値）は変化したときに全体の状態と一緒に送る。
- **共有メータースナップショット（Phase 2-A で実装）**: `MeteringService::getTruePeakLevelAndDecay` は読むたびに減衰を進めるため、Processor の 60Hz タイマー（`juce::TimedCallback`）だけが呼び、結果を Editor とリモートで共有する。タイマーは読み手がいる間だけ動く（`acquireMeterSnapshot` / `releaseMeterSnapshot` の参照カウント）。メータリングのリセットも `PluginProcessor::resetMetering(type)` に集約した。`handlePlaylistAction` はファイルダイアログ以外すでに Processor 呼び出しだったため、選曲だけを製品結線層から `selectPlaylistItem` で行う。
- **製品結線層 `plugin/src/remote/RemoteBinding`（Phase 2-C で実装、`JuceRemoteSession` へ移行済み）**: `JuceRemoteSession` を持ち、`Product` を組み立てる。コマンド `mixcompare.selectTrack` / `mixcompare.meteringReset` / `mixcompare.seek`（`PluginProcessor::requestSeek`。`TRANSPORT_SEEK_NORM` は APVTS が同じ値の再設定を通知しないため、同じ位置へのシークを繰り返せない。コマンドは毎回シークし、Sync to Host 中はパラメータ経由と同じく無視する。プラグイン本体の画面の「In へ戻る」とシークバーも、同じ理由で native 関数 `transport_seek` から `requestSeek` を呼ぶ）。`ui.identify` はセッションが処理する。状態 `MixCompareState` は `PlaylistManager::Listener` で `markStateDirty`（10Hz 以下にまとめて送る。ハブへ再接続したときも今の状態を送り直す）、再生位置と Sync to Host の可否は `pollStatePatch` で変わったときだけ部分更新。メーターは購読中だけ（`onMeterSubscription` で共有スナップショットを動かし）要求 Hz で 12 項目を送る。Processor はコンストラクタの最後（各マネージャを作ったあと）に `RemoteBinding` を作り、デストラクタの最初に破棄する。作るだけでは通信しない（ハブを見つけてから）。利用者が OFF にしたこと（`userOff`）とインスタンス ID はプラグイン状態の `Remote` 子ノードに保存する（形式は移行前と同じなので、移行前のテストビルドで保存したプロジェクトもそのまま読める）。Editor の Remote ボタンは OFF（利用者が切った）/ Auto（ハブ待ち）/ Waiting（接続中。OFF と同じ薄い枠で、目立たせない）/ ON（接続済み。背景は隣のクレジットと同じ `text.secondary`）を出し分ける。押したときは native 関数 `remote_action("check_hub")` でハブが動いているかを確かめ（`hub.json` を読むだけ）、Waiting ならハブの有無に関わらずその場で OFF にする（`set false`）。それ以外は、ハブが動いていれば ON / OFF を切り替える。動いていなければ切り替えず、「Remote control from an external device requires the JmRemote Hub app.」のダイアログ（Download / Cancel）を出す。Download はハブの入手ページ（`https://jun-murakami.web.app/apps/remotehub`）を OS のブラウザで開き、利用者が OFF にしていたら自動接続に戻す（ハブを起動すればそのままつながる）。TinyVU も同じ。ビルドは `MIXCOMPARE_ENABLE_REMOTE`（既定 ON、2026-12-25 から）。
- **トラック名・色**: `PluginProcessor::updateTrackProperties` からセッションの `setTrackProperties` に渡す（どのスレッドから届いてもセッションがメッセージスレッドで適用し、最初の登録からトラック名が載る）。
- **識別（OQ-02）**: 任意ニックネーム（ValueTree / セッション保存）と、`ui.identify` 受信時の PC エディタ枠点滅をサポート。エディタが閉じていれば DAW に開くよう頼む（下の「Identify でエディタを開く」）。

### TinyVU（JUCE。2 製品目）
- **製品結線層 `plugin/src/remote/TinyVuRemote`**: `JuceRemoteSession::Product` を組み立てるだけ。公開パラメータは `REFERENCE_LEVEL`（-24〜0 dBFS、1 dB 刻み）と `THEME`（Dark / Light）と `BYPASS`。メーターは `rmsDbL, rmsDbR`（`TinyVUAudioProcessor::getLatestDbFS` の値そのまま。atomic の読み出しだけなので Editor の 120Hz 読み出しと干渉しない）。状態は `TinyVuState`（`getMainBusNumOutputChannels` を 10Hz で見て、変わったときだけ送る）。固有コマンドはない。
- **プラグインの画面**: タイトル行のクレジットの左に Remote ボタン（MixCompare と同じ 4 状態・同じ色）。中央の操作子と重ならないよう、ウィンドウ幅 580px 未満では出さない（ハブが動いていれば、ボタンがなくても自動でつながる）。スマホの Identify でウィンドウの枠が点滅する。
- **ビルド**: `TINYVU_ENABLE_REMOTE`（既定 ON）。取り込み方はほかの製品と同じ（§1）。
- **ビルド時の注意（作業用ツリー）**: TinyVU / MixCompare の CMake は configure のたびに共有の `D:\Synching\code\JUCE\JuceMasterPatches` から JUCE パッチを同期し、当たらなければ JUCE の該当ファイルを元に戻して当て直す。作業用ツリーの `JUCE` を利用者のチェックアウトへのジャンクションにすると、利用者の JUCE が書き換わる。作業用ツリーには同じコミットの JUCE を別に用意する（`git clone --shared <repo>/.git/modules/JUCE` → 同じコミットを checkout）。

### ZeroLimit（JUCE。3 製品目）
- **製品結線層 `plugin/src/remote/ZeroLimitRemote`**: `JuceRemoteSession::Product` を組み立てるだけ。公開パラメータは `THRESHOLD` / `OUTPUT_GAIN` / `LINK` / `AUTO_RELEASE` / `RELEASE_MS` / `MODE` / `BAND_COUNT` / `METERING_MODE` / `DISPLAY_MODE` / `BYPASS`。状態と固有コマンドはない。
- **メーター（36 項目）**: `inPeakL/R`・`outPeakL/R`・`inRmsL/R`・`outRmsL/R`（dBFS、下限 -60）、`inMomentary`・`outMomentary`（LKFS）、`grDb`（0 以上）、`wfCount` と `wfPeak0..11`（リニア振幅）・`wfGr0..11`（dB）。波形 slice は Editor の `waveformUpdate` と同じ約 200Hz で、1 フレームに最大 12 個（30Hz なら平均 7 個弱）。
- **共有メータースナップショット（MixCompare 2-A と同じ考え方）**: ZeroLimit の区間最大（`inPeakAccum*` など）は「読むたびに減衰を進める」作りで、以前は Editor の 60Hz タイマーが読んでいた。読み手が 2 つになっても減衰の速さが変わらないよう、Processor の 60Hz タイマー（`updateMeterSnapshot`、係数は従来どおり 0.965）だけが読み、Editor とリモートは結果（`getMeterSnapshot`）を読む。タイマーは読み手がいる間だけ動く（Editor は生成時に `acquireMeterSnapshot`、リモートは `onMeterSubscription`）。
- **波形の 2 本目の読み口**: Editor 用の `waveformFifo` は読むと空になるので、audio thread はリモートがメーターを受信している間だけ同じ slice を `remoteWaveformFifo` にも書く（RT 安全。バッファは生成時に確保）。受信開始時に前回の残りを消費側で読み捨て、溜まりすぎたら古い分を捨ててスマホの表示が遅れないようにする（`readRemoteWaveform`）。
- **プラグインの画面**: タイトル行のクレジットの左に Remote ボタン（MixCompare / TinyVU と同じ。ハブが動いていなければ入手を案内）。スマホの Identify でウィンドウの枠が点滅する。
- **ビルド**: `ZEROLIMIT_ENABLE_REMOTE`（既定 ON）。

### ZeroComp（JUCE。4 製品目）
- ZeroLimit と同じ作り（同じ作者の同じ系統のコードなので、変更もほぼ同じ）。製品結線層 `plugin/src/remote/ZeroCompRemote`、共有メータースナップショット、波形の 2 本目の読み口、Remote ボタンと入手案内、Identify でエディタを開く依頼。
- 公開パラメータは `THRESHOLD` / `RATIO` / `KNEE_DB` / `ATTACK_MS` / `RELEASE_MS` / `OUTPUT_GAIN` / `AUTO_MAKEUP` / `SIDECHAIN` / `SC_HPF_HZ` / `SC_HPF_SLOPE` / `SC_LPF_HZ` / `SC_LPF_SLOPE` / `MODE` / `METERING_MODE` / `DISPLAY_MODE` / `BYPASS`。メーターは ZeroLimit と同じ 36 項目・同じ名前（スマホの `ZeroIoMeterBlock` をそのまま使える）。状態と固有コマンドはない。
- ビルド: `ZEROCOMP_ENABLE_REMOTE`（既定 ON）。

### ZeroEQ（JUCE。5 製品目）
- 作り方は ZeroComp と同じ（製品結線層 `plugin/src/remote/ZeroEQRemote`、共有メータースナップショット、Remote ボタンと入手案内、Identify でエディタを開く依頼）。ZeroEQ には GR と波形がないので、その部分はない。
- 公開パラメータは `BYPASS` / `OUTPUT_GAIN` / `ANALYZER_MODE` / `EQ_DB_RANGE` と、11 バンドそれぞれの `BAND{i}_ON` / `_FREQ` / `_GAIN` / `_Q` / `_SLOPE`（計 59）。`BAND{i}_TYPE`（バンドごとに固定）と `BOTTOM_PANEL_OPEN`（画面の開閉）は出さない。
- メーターは 10 項目（`inPeakL/R`・`outPeakL/R`・`inRmsL/R`・`outRmsL/R`・`inMomentary`・`outMomentary`。名前と単位は ZeroComp / ZeroLimit と同じ）。
- **共有スペクトラムスナップショット**: Analyzer（`drainAndCompute`）は読むと FIFO が空になり、スムージングも呼ぶたびに進む。そこで Processor の 60Hz タイマー（メーターと同じ 1 本）だけが Pre / Post を計算して保存し、更新ごとに世代番号を進める。Editor とリモートはそれぞれ最後に送った世代と比べ、新しいフレームのときだけ送る（Editor の `spectrumUpdate` の中身は以前と同じ）。タイマーはメーターかスペクトラムの読み手がいる間だけ動く。
- **スペクトラムの送信**: `meterLayout.spectrumBins = 256`（Analyzer の表示ビン数と同じなので並べ替えずに詰める。数が変わればビルドが止まる `static_assert`）。ビンは 20 Hz〜min(22 kHz, ナイキスト) の対数等分で、スマホのグラフの横軸（20 Hz〜22 kHz）と同じ。
- **固有コマンド**: `zeroeq.resetAll`（メッセージスレッドで、既定値と違うパラメータだけをジェスチャー付きで戻す）。状態（`state`）はない。
- ビルド: `ZEROEQ_ENABLE_REMOTE`（既定 ON）。

### TestTone（JUCE。6 製品目）
- 作り方は TinyVU と同じ（製品結線層 `plugin/src/remote/TestToneRemote`、Remote ボタンと入手案内、Identify でエディタを開く依頼）。
- 公開パラメータは `TONE_TYPE` / `FREQUENCY` / `DBFS` / `ON` / `CH_L` / `CH_R` / `BYPASS`（全部）。メーターはない（`levelFields` は空、`readMeters` も持たない。JUCE アダプタは登録の `capabilities` から `meters` を外す）。固有コマンドもない。
- 状態は `{ "numChannels": 1 | 2 }`（`TestToneState`）。Editor の `channelLayoutChanged` と同じ `getMainBusNumOutputChannels()` を `buildStateJson` で作り、`pollState` でメッセージスレッドから 10Hz で見て、変わったときだけ送る。
- Editor のタイマーは 30Hz なので、Remote の状態の確認は約 4Hz（8 回に 1 回）にした。Remote ボタンは 450px 幅の固定ウィンドウのタイトル行にそのまま収まる（いちばん長い「Remote: Waiting」でも右に 160px 余る）。
- ビルド: `TESTTONE_ENABLE_REMOTE`（既定 ON）。

### ZeroGate（JUCE。7 製品目）
- ZeroComp から作ったゲート / ダッカーなので、結線も同じ（製品結線層 `plugin/src/remote/ZeroGateRemote`、共有メータースナップショット、波形の 2 本目の読み口、Remote ボタンと入手案内、Identify でエディタを開く依頼）。
- 公開パラメータは `MODE`（Gate / Duck）/ `THRESHOLD`（-80 dB は OFF）/ `RATIO` / `RANGE_DB` / `HYSTERESIS_DB` / `KNEE_DB` / `ATTACK_MS` / `HOLD_MS` / `RELEASE_MS` / `OUTPUT_GAIN` / `SIDECHAIN` / `SC_HPF_HZ` / `SC_HPF_SLOPE` / `SC_LPF_HZ` / `SC_LPF_SLOPE` / `SC_LISTEN` / `METERING_MODE` / `DISPLAY_MODE` / `BYPASS`（全部、計 19）。
- メーターは ZeroComp と同じ 36 項目と、`grDb` の次の `detectorDb`（しきい値と比べているレベル。無音は -120 dB）の計 37。ゲートは入力メーターの値ではなく、サイドチェーンとフィルターを通った検波の値で開閉するので、カーブの点はこの値で描く。範囲は -80 dB まで（ほかの Zero シリーズは -30 か -60 dB まで）。
- 状態と固有コマンドはない。
- ビルド: `ZEROGATE_ENABLE_REMOTE`（既定 ON）。

### ZeroStrip（JUCE。8 製品目）
- 5 つのスロットに Gate・Comp・EQ・Limit（それぞれ ZeroGate・ZeroComp・ZeroEQ・ZeroLimit と同じ音声処理）を差す。1 台のエフェクトを「ユニット」と呼び、4 種 × 5 台の 20 台ぶんのパラメータを最初から持つ。
- **パラメータはスロットではなくユニットに付く**：`GATE1_THRESHOLD`・`EQ2_BAND0_FREQ` のように、`<種類><番号>_` の後ろは元の製品の ID と同じ。並べ替えても、描いたオートメーションは同じエフェクトを動かす。`SLOT_1`〜`SLOT_5` の値は 0 = Empty、1〜5 = Gate、6〜10 = Comp、11〜15 = EQ、16〜20 = Limit。同じユニットが 2 つのスロットにあるときは前の方だけが効く（後ろは空とみなす）。
- 公開パラメータは、全体の `BYPASS` / `OUTPUT_GAIN` / `VU_REFERENCE`、スロット、全ユニットの分で約 530。画面だけの `ACTIVE_SLOT` と EQ の下段の開閉、変えられない EQ の `TYPE` は出さない。
- メーターは 193 項目：`vuL` / `vuR`（出力の後の RMS、dBFS。TinyVU と同じ測り方）、`vuChannels`（1 = モノラル）、続けてスロットごとに `s1.`〜`s5.` を頭に付けた 38 項目（`unit` = 差さっているユニットの番号、空は -1。あとは ZeroGate と同じ並び。EQ と空のスロットの余る項目は 0）。
- スペクトラムは EQ ごと（[02](02-protocol.md) §5）。
- 差し替えと並べ替えは固有コマンドで行う（[02](02-protocol.md) §4）。`SLOT_n` を 1 つずつ書くと、途中で同じユニットが 2 か所に入るため。空いている一番小さい番号のユニットを既定値にして差すのもプラグイン側。スマホから差しても、プラグイン画面で開いているスロットは変わらない。
- ビルド: `ZEROSTRIP_ENABLE_REMOTE`（既定 ON）。

---

## 4. iPlug2 アダプタ設計（Synth-80 / Synth81Z — Phase 4）

`cpp/adapters/iplug2/`（ヘッダオンリー、JUCE 非依存。CMake ターゲット `jmremote::iplug2_adapter`）。JUCE アダプタと同じく「ブリッジ（低レベル）」と「セッション（製品が使う窓口）」の 2 段。

- **`IPlug2RemoteBridge`**: 通信スレッドは mutex で守った受信キューに積むだけ。プラグインの `OnIdle`（UI スレッド）から呼ぶ `processIdle()` が順番に反映する。iPlug2 には `MessageManager::callAsync` が無いため。
  - `param.begin` → `BeginInformHostOfParamChangeFromUI(paramIdx)`
  - `param.set` → `SendParameterValueFromUI(paramIdx, norm)` **＋ `SendParameterValueFromDelegate(paramIdx, norm, true)`**（`SendParameterValueFromUI` だけでは開いている PC の WebView のノブが追従しない）
  - `param.end` → `EndInformHostOfParamChangeFromUI(paramIdx)`
  - `Plugin`（`IPlugAPIBase`）に直接呼ぶので、エディタが閉じていても全フォーマットで動く。
  - ホスト・エディタ・オートメーションの変化は、公開している IParam の `GetNormalized()` を接続中だけ最短 33 ms ごとに見比べ、変わったものだけ送る（`displayText` は `GetDisplay()`）。`OnParamChangeUI` を使わないので、どこから変わっても拾える。オーディオスレッドでは何もしない。
  - 記述子: `kTypeEnum` → enum（`GetDisplayText` で値ごとのラベル）、`kTypeBool` → bool、それ以外 → float（`GetMin` / `GetMax`、単位は `GetLabel()`）。`defaultNorm` は `GetDefault(true)`。
  - JUCE アダプタに無い守り: 切断やリモート OFF のときに開いたままのジェスチャーを閉じる。2 台目のスマホが同じパラメータに `begin` しても無視する（ホストのジェスチャーが崩れない）。再接続のたびに公開パラメータを全部送り直す。`OnIdle` が止まったときは `param.set` を 4096 件で打ち切る。
  - 公開するパラメータは製品が `{id, paramIdx}` の並びで明示する（範囲外の番号・重複 ID は捨てる）。
  - 読み値（`displayText`）は既定で `IParam::GetDisplay()`。製品が自分の書き方で出したいとき（エディタの画面と同じ「4.0k Hz」など）は `IPlug2BridgeOptions::displayText` / `Product::displayText`（`(paramIdx, const IParam&) → string`、UI スレッド）で差し替える。登録と毎回の `param.update` に使う。
  - 数値入力（`param.parseText`、[02](02-protocol.md)）はアダプタが自分で答える（`commandHandler` には渡さない）。打ち込まれた文字を normalized にして `{"value": …}` を返すだけで、値は変えない（スマホが `param.begin` / `set` / `end` で設定する）。既定の読み方は `parseTextDefault()`：enum / bool はラベル（大文字小文字は問わない）、それ以外は数値（`+` / `-`、`k` = ×1000、後ろに単位を付けてもよい。`1/8` や `3 4` は数値ではない）を IParam の値として値域に収め、`IParam::ToNormalized()`（IParam の曲線）で直す。読み値を自分の書き方で出す製品は `IPlug2BridgeOptions::parseText` / `Product::parseText`（`(paramIdx, const IParam&, text) → optional<double>`、nullopt = 読めない）で、その書き方で読む。
    - Synth-80 / Synth81Z: エディタの数値入力（`ValueInputPopper`、`valueEntry.ts` の `parseValueEntry`）と同じ読み方を C++ に写した `SynthParamParseText`（`SynthRemoteParams.cpp`）。読み値の生成元と同じヒントの表（`ParamDisplayHints.h`）を使う：Synth-80 は displayNormalized（0..1 そのまま）、displayAs（ENV-1 Decay / Release の表示の曲線を二分法で逆に解く）、enumLabels（ラベル）。Synth81Z は displayOffset（Detune などの表示値）、MASTER TUNE（整数 -64..+63、範囲外は読めない）、Patch Volume（dB）、セレクタのラベル。ヒントの無いパラメータとエフェクトの汎用ノブ・種類は既定の読み方（エフェクトのノブはスマホが fxMeta で値に直して `param.set` で送るので、この経路を使わない）。製品のテストは、全パラメータの 21 点の読み値を打ち込んで同じ読み値に戻ることを確かめる。
- **`IPlug2RemoteSession`**: JUCE の `JuceRemoteSession` と同じ役割と定数（読み込みから 1.5 秒待ってからハブを探す、2 秒ごとのハブ確認、状態は 100 ms 間隔、メーターはスマホの要求 Hz で `OnIdle` の範囲（約 50 Hz）まで）。
  - `Product` は JUCE 版と同じ項目（pluginType / Name / Version、meterLayout、readMeters、readSpectrum、buildStateJson、pollState、pollStatePatch、onMeterSubscription、commandHandler）で、`exposedParams` は `{id, paramIdx}` の並び。任意で `displayText` と `parseText`（上）。
  - UI スレッドから: `onIdle()`、`setUserEnabled()`、`info()`（enabled / running / connected / status）、`consumeIdentifyRequest()`（5 秒以内の Identify だけ）、`markStateDirty()`。
  - どのスレッドからでも: `persistedState()` / `restorePersistedState()`（次の `onIdle` で反映）、`setTrackInfo()`。
  - DAW のトラック名・色: iPlug2 はホストから届いた値を持っているだけで変化を知らせないので、製品が `OnIdle` から `IPlug2TrackInfo.h` で読み（Synth-80 FX は約 0.5〜1 秒ごと）、変わったときだけ `setTrackInfo()` に渡す。VST3 はチャンネルコンテキスト（`GetTrackName()` と `mChannelColor` の ARGB）、AU・AAX は名前だけ（`GetTrackName()`）。CLAP は iPlug2 がホストの track-info を読まないので、`readClapTrackInfo(_host)` でホストに直接聞く。色の扱いは JUCE 版と同じ（`#rrggbb`、`0` は色なし）。Standalone には無い。
  - `isHubRunning()`、`formatNameFor(plugin)`（"APP" は "Standalone" と名乗る）。
  - Identify は `{"identified":true}` と返し、エディタの点滅の合図を立て、`Product::onIdentify`（UI スレッド）を呼ぶ。閉じたエディタを開く依頼は `IPlug2HostEditorRequest.h`：VST3 は `requestVst3OpenEditor(plugin)`（`IComponentHandler2::requestOpenEditor`）、CLAP は `requestClapGuiShow(_host)`（`gui.request_show`。ホストが gui 拡張を持つときだけ。iPlug2 は `GetClapHost()` を private にしているので、プラグインのクラスから clap-helpers の `_host`（protected）を渡す）。AU・AAX・Standalone には頼む手段が無い。プラグインのラッパーの型はプラグイン自身の .cpp でしか見えないので、製品がそこから呼ぶ（JUCE 版の `JuceHostEditorRequest` にあたる）。
- **`OnIdle` 門番ルール**: 製品側のメンバは `Synth80.h` の `mIdleReady` / `mInIdle` より後に置き、セッションはコンストラクタの最後（`mIdleReady = true` の直前）で作り、デストラクタの最初で壊す。
- **iPlug2 submodule は改造しない**: `iPlug2/` へのパッチは足していない。
- **テスト**: `cpp/adapters/iplug2/tests/` に iPlug2 の API の小さな偽物（`stub/IPlugAPIBase.h`）を置き、iPlug2 無しでブリッジを試す（14 ケース）。`cmake -S cpp -B build -DJMREMOTE_BUILD_TESTS=ON` → `ctest`（クライアントのテストも一緒に走る）。

### Synth-80 FX（iPlug2。Phase 4 の 1 製品目）

- CMake オプション `SYNTH80_ENABLE_REMOTE`（既定 ON）で、**FX 版のターゲット（Synth80FX-vst3 / clap / aax / au / app）だけ**にリモートを入れる。本体シンセにはリモートのコードが一切入らない（入れようとすると `#error`）。
- JmRemote は `FetchContent`（`SYNTH80_JMREMOTE_GIT_REPOSITORY` / `_GIT_TAG`。取得元の決まり方は §1）。`iPlug2.cmake` の後に読むので、クライアントも iPlug2 と同じ静的ランタイム（/MT）になる。取ってきた JmRemote に iPlug2 アダプタが無ければ、configure が理由を出して止まる。
- 製品の結線は `plugin/remote/FxRemote.*`: pluginType `synth80fx`、公開パラメータ 53 個（MASTER_VOLUME、PATCH_VOLUME、FX_MASTER_BYPASS、スロットごとに TYPE・P0〜P7・BYPASS）、メーター `outPeakL` / `outPeakR`（エディタのメーターに送っているのと同じ dB 値）、状態は `Synth80FxState`（エフェクト定義）。製品コマンドは無い。
- エフェクト定義（`plugin/remote/FxMetaJson.h`）は Synth-80 の WebUI の `synth80-effects.ts` から `npm run generate-remote-fx-meta` で作ってコミットする（MSVC の文字列リテラルの上限のため 4000 文字ずつの分割）。ずれたらテスト（`webui/src/remote/fx-meta.test.ts`）が落ちる。JmRemote 側に定義の写しは持たない。
- リモートの設定（インスタンス ID と「利用者が OFF にした」）は chunk の拡張 JSON の `"remote"` キーに保存する。凍結したパラメータ配置（362 スロット）は変えておらず、IParam も足していない。キーが無い chunk を読んでも今の設定のまま。
- Identify: エディタが閉じていれば（`mEditorWindowOpen`）ホストに開くよう頼む（VST3 は `requestVst3OpenEditor(*this)`、CLAP は `requestClapGuiShow(_host)`）。開いた画面は WebUI が Remote の状態を問い合わせた後（5 秒以内）に枠を点滅させる。
- エディタとの間は新しい任意メッセージ: `kMsgRemoteAction=228`（WebUI → C++。status / toggle / set / checkHub）、`kMsgRemoteStatus=229`（C++ → WebUI）、`kMsgRemoteIdentify=230`（C++ → WebUI。画面の枠を点滅）。FX 版のクレジットの左に Remote ボタン（ハブが動いていなければ入手案内。英語と日本語）。リモートの無いビルドは返事をしないので、ボタンは出ない。
- 確認済み: FX Standalone をリモートあり・なしでビルド（どちらも Synth80 のテスト 404 件が通る）、Synth-80 の WebUI のテスト、ブリッジのテスト、本物のエフェクト定義（13 種類、約 8.5 KB）が JmRemote のスキーマに合い、スマホ側で読めること。
- 未確認: 実際のハブとスマホでの動作全般（登録、パラメータの往復と PC の WebView の追従、メーター、再接続、Identify、設定の保存と復元）、Remote ボタンとダイアログの見た目、VST3 / CLAP / AAX / AU と macOS のビルド、各 DAW での begin / set / end の扱い。

### Synth-80（シンセ本体。Phase 4 の 2 製品目：プリセットブラウザとエディタ）

- `SYNTH80_ENABLE_REMOTE` はシンセ本体（Synth80-vst3 / clap / aax / au / app）にも効く。共通の窓口は `plugin/remote/PluginRemote.*`（Remote ボタンの状態・Identify・トラック名・chunk の `"remote"`・メーター）で、製品ごとに `RemoteProduct` を渡す（FX は `FxRemote`、本体は `SynthRemote`）。pluginType `synth80`、メーターは `outPeakL` / `outPeakR`。
- **エディタのパラメータ**（`plugin/remote/SynthRemoteParams.*`）: RevSelect 以外のシンセのパラメータ全部とエフェクトラック、196 個。ID と並びは JmRemote の `web/src/products/synth80/params.ts` の `allParamIds()` が正本で、その出力を `tests/remote-synth80-param-ids.txt` に置いて C++ の表と突き合わせる（params.ts を変えたら作り直す。手順はファイルの先頭）。Upper / Lower の組はマクロで 1 つの名前から作るので取り違えない。「RevSelect 以外を 1 回ずつ」はコンパイル時に確かめる。
  - 読み値はエディタのパネルと同じ書き方（`SynthParamDisplayText`。`RemoteProduct::displayText` を通してアダプタのフックに渡す）。規則（単位・小数桁・Hz の k 表記・displayNormalized・enumLabels・displayAs）は Synth-80 の `PARAM_DISPLAY` から `npm run generate-remote-param-display` で `plugin/remote/ParamDisplayHints.h` を作ってコミットする（ずれたら `param-display.test.ts` が落ちる）。小数の丸めは JavaScript の `toFixed` と同じ（`JsToFixed`）。ENV-1 の DECAY / RELEASE の displayAs は ENV-2 の IParam と同じ曲線。TS の書き方と C++ の結果は、ヒントのある 88 個 × 21 点の 1848 通りと境目の 27 通りで一致を確かめた（`tests/test_synth_remote_params.cpp`）。ヒントの無い enum・bool とエフェクトラックは IParam の表示のまま。
  - `fxMeta`：FX と同じエフェクト定義（`FxMetaJson.h`）を全体の状態に入れる（部分更新は無い）。
  - スマホからの値はエディタの操作と同じ経路（`SendParameterValueFromUI` → `OnParamChange`、`SendParameterValueFromDelegate` で開いているエディタも追従）。C++ に「エディタからの書き込みだけ」を前提にしたところは無い。Upper / Lower の同期（Whole・LINK）、エフェクトの種類の切り替え・並べ替え、VCO RANGE の KNOB を入れたときの半音の位置合わせは WebUI がやっていることなので、スマホも自分でやる。
  - 登録の大きさは約 50 KB 増える（記述子 196 個と fxMeta）。ライブラリが上限いっぱいでも 512 KiB に収まる見込み。
- `plugin/remote/SynthRemote.*`：`Synth80State`（[02](02-protocol.md)）とコマンド 9 つ。iPlug2 / JmRemote に依存せず、プラグインには関数（Hooks）でだけ触る（Catch2 のテスト `tests/test_synth_remote.cpp`）。
  - `presetMeta` は `plugin/remote/PresetMetaJson.h`（`npm run generate-remote-preset-meta` で `presetTags.ts` などの定数から生成してコミット。ずれたら `preset-meta.test.ts` が落ちる）。
  - `library`：どの経路の走査（エディタを開く・更新・保存・一括取り込み・CC の◀▶）も `ScanPresetLibraryPayload` を通り、結果をスマホ用にも取っておく。エディタを一度も開いていなければ、最初の接続で走査する（エディタと同じくファクトリーの不足分の追加も行う）。setTags はその 1 件だけ直す。532 件で約 60 KB。上限 8192 件 / 320 KiB。
  - `current`：接続中は 100 ms ごとに今のパッチ（`mCurrentPatchPath`、無ければ bankState の参照）を見て、変わったら送る。エディタ・◀▶・MIDI CC・スマホのどこから読み込んでも追従する。
  - `favorites` / `recent`：preferences.json（`mUIPrefsJson`）から。スマホの ★ / 最近は preferences.json を読み直してから足し引きし、開いているエディタにもそのキーだけを `kMsgUIPrefs` で送る。別のインスタンスが書いた分は、接続中 2 秒ごとにファイルの更新時刻を見て取り込む。
- コマンドの実行：loadPatch / loadTone / setTags / setNavScope はエディタと同じ `HandlePresetAction` を通し、結果はスマホへ返す（成功は開いているエディタにも送って表示を追従させ、失敗はエディタにダイアログを出さない）。エディタのファイルダイアログが開いている間（保存の途中など）は断る。Restore はスマホ専用の復帰ポイント（音色・bankState・今のパッチ）で、戻すとエディタには `remoteRestore` の結果を送り、名前・パス・未保存の印まで戻す。
- エディタ（`App.tsx`）：クレジットの左に Remote ボタン（ハブの入手案内つき）、Identify で枠を点滅。プラグイン側から値が届いたとき（スマホや MIDI CC での読み込み）は読み込み中の印を立ててから反映する（「最近」に早く入ったり `*` が点滅したりしないように）。
- エラーコード：プラグインは `INVALID_ARGS` / `NOT_FOUND` / `FAILED` を返すが、プロトコルの `ErrorCode` に無いのでクライアントが `INVALID_PAYLOAD` にまとめて送る（スマホは今エラーの中身を出さない）。
- 確認済み：シンセ本体の app / vst3 / clap と FX の app をリモートあり、本体の app をリモートなしでビルド（Synth-80 のテスト 420 件）。Synth-80 の WebUI のテスト（1015 件）。本物のファクトリープリセット 532 件で、スマホの絞り込みの仕組み（タグ・出どころ・フォルダ・接頭辞・Key Mode・同名の区別）が Synth-80 の `presetBrowserModel.ts` と同じ結果になること、`presetMeta` とライブラリが JmRemote のスキーマに合うこと。
- 未確認：実際のハブとスマホでの動作全般、エディタの Remote ボタンと点滅の見た目、AU / AAX と macOS（macOS では、エディタを開く前でもハブが見つかった時点で書類フォルダを読むので、アクセス許可の確認が出る場合がある）。

### Synth81Z（iPlug2。Phase 4 の 3 製品目：まずプリセットブラウザ）

- Synth-80 本体と同じ作り：`plugin/remote/PluginRemote.*`（Remote ボタン・Identify・トラック名・chunk の `"remote"`・メーター）、`SynthRemote.*`（状態とコマンド）、`SynthRemoteParams.*`（パラメータと読み値）。CMake の `SYNTH81Z_ENABLE_REMOTE`（既定 ON）。pluginType `synth81z`。
- **状態**（`Synth81zState`。[02](02-protocol.md)）：`mode` は Performance が有効か（`mHasStoredPerformanceState`。MIDI の Program Change での切り替えにも追従）。`voices` / `performances` はエディタのブラウザと同じ走査（タグ付き。最初の接続で走査し、以後はタグ付きの走査の結果を取っておく）。上限は Voice 288 KiB・Performance 64 KiB（組み込みは必ず残す）。`current.voice` はエディタの bankState の参照（無ければ `mCurrentVoicePath`）、`current.performance` は有効または保持中の Performance（組み込みならそのパス、ファイルならライブラリ相対のパス、どちらでもなければ path null と PCED の名前）。★ / 最近は preferences.json の `favoriteVoices` / `favoritePerformances` / `recentVoices` / `recentPerformances`。
- **コマンド**：selectMode は `selectSingle` / `selectPerformance`、loadPreset は `loadVoice` / `loadPerformance` をエディタと同じ `HandlePresetAction` に通す（実機 TX81Z へのミラーとモードの切り替えもエディタと同じ）。読み込みの前にパスを確かめる（組み込みは可、`- Initialize/` の組み込み以外は拒否、ライブラリの外・`..`・違う拡張子は拒否、無いファイルは `NOT_FOUND`）。setFavorite / addRecent は preferences.json に書き、開いているエディタに `kMsgUIPrefs` で送る（組み込みは最近に入れない）。Restore はスマホ専用の復帰ポイントで、エディタのブラウザの Restore と同じ取得・適用の処理（`CaptureRestorePoint` / `ApplyRestorePoint`）を使う。モードが違えば拒む。エディタでファイルダイアログが開いている間（`mModalActionDepth`。プリセットの操作と MIDI マップの保存・読み込み）と、実機からの Performance の読み込み中は断る。
- **パラメータ**：161 個すべて（`tests/remote-synth81z-param-ids.txt` を JmRemote の `web/src/products/synth81z/params.ts` の `allParamIds()` と突き合わせる）。読み値はパネルと同じ（TX81Z の値は `PARAM_DISPLAY` のラベルと表示のずれ、Fixed は Ratio / Fixed、Fixed Range は 1kHz など、エフェクトのノブは今の種類の定義で書く）。規則は Synth81Z の TS から生成して `ParamDisplayHints.h` に入れ、TS の書き方と C++ の結果の一致をテストで確かめる。種類はアダプタの既定（TX81Z の値は float）。
- 確認済み：リモートありで app / vst3 / clap、リモートなしで vst3 / app をビルド（警告なし、プラグインのインストール先へのコピーなし）。Synth81Z の C++ テスト 588 件（リモートの 16 件を含む）、WebUI のテスト 612 件・型チェック・Biome。生成した `presetMeta`（タグ 11 語）と `fxMeta`（13 種類）が JmRemote のスキーマに合うこと。
- 未確認・残り：実際のハブとスマホ・DAW・実機 TX81Z での動作全般。エフェクトの種類を変えたとき、値が同じままのスロットのパラメータは読み値を送り直さない（アダプタは正規化値の変化でしか送らない。スマホの液晶のノブは fxMeta から自分で書くので見た目には出ない）。Synth81Z が取ってくる JmRemote の既定のタグ `v1.0.0` はまだ無い（Synth-80 と同じ）。ネイティブのライセンス確認（`scan-native-licenses.ts`）はまだ走らせていない。

---

## 5. ハブ接続・サンドボックス耐性

- プラグインはユーザー専用ディレクトリの `hub.json` を読み込み（自動接続ではその有無でハブの起動を判断する）、`127.0.0.1:<loopbackPort>` へ接続する（ファイル未存在・`ECONNREFUSED` 時は「JmRemote Hub を起動してください」と非致命的表示）。
- **macOS App Sandbox（AU）対応**: コンテナ隔離により `hub.json` が読めない／`127.0.0.1` 接続が拒否された場合もクラッシュさせず、UI に非致命的ステータスを表示して通常プラグイン動作を継続する。
