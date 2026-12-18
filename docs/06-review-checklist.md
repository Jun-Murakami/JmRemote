# 06. マルチエージェント・レビューチェックリスト & 未決事項

複数エージェントで本設計書をレビューする際の観点別チェックリストと、実装前に合意すべき未決事項（Open Questions）です。各エージェントは指摘・提案を該当セクションへ追記してください。

---

## 1. 観点別レビューチェックリスト

### A. Architect Agent（全体設計・プロトコル）
- [ ] `jmremote-hub` のポート競合・クラッシュ時のリカバリ手順に抜け漏れはないか
- [ ] `plugin.register` 時に送る `params` スキーマは、Synth-80 の約 200 パラメータ規模でも登録遅延やメモリ負荷が問題にならないか
- [ ] 複数スマホが同じプラグインの同じパラメータを同時に触った場合の挙動（Last-Write-Wins でよいか、排他ロックが要るか）は妥当か
- [ ] 将来 Capacitor 化（`wss://` ピニング＋mDNS）するときに、プロトコル v1 に破壊的変更が発生しないか

### B. Security Agent（セキュリティ・信頼性）
- [ ] `127.0.0.1` のロックファイル（`jmremote-hub.json`）のパーミッション設定（Windows ACL / macOS `0600`）は十分か
- [ ] `pairToken` のライフタイム（5 分・1 回限り）と `sessionToken` の失効条件（ハブ終了・手動切断・無操作タイムアウト）に抜け穴はないか
- [ ] `Host` / `Origin` 検証は、IPv6 リンクローカルや `.local` ホスト名（将来の mDNS）にも対応できる設計か
- [ ] スマホ側の `command.invoke` ホワイトリスト設計に、パストラバーサルや任意 ID インジェクションの余地はないか
- [ ] ユーザー向け説明（ファイアウォール許可・「保護されていない通信」表示）に誤解や誇張がないか

### C. C++ / Audio Agent（JUCE / iPlug2 実装）
- [ ] プラグインエディタ（WebView）を閉じた状態でも、`AudioProcessor` / `Plugin` インスタンスが生きていればリモート制御が継続できるか
- [ ] **JUCE**: `MessageManager::callAsync` が DAW 終了やプラグイン破棄と競合したときのダングリングポインタ対策は万全か
- [ ] **iPlug2**: エディタ非表示時に `BeginInformHostOfParamChangeFromUI` / `SendParameterValueFromUI` を呼んでも全フォーマット（VST3 / AU / AAX / CLAP）で安全か
- [ ] **AAX / Pro Tools / Logic AU**: `jmremote-client` が `127.0.0.1` へ外向き TCP 接続すること自体が、macOS App Sandbox や Pro Tools 環境でブロックされないか
- [ ] ライセンス自動スキャン（`scan-native-licenses.ts`）と `third-party-licenses.json` への影響は最小か

### D. Frontend / UX Agent（スマホ Web アプリ）
- [ ] iOS Safari で `http://`（非 Secure Context）環境下でも利用するすべての Web API（WebSocket, Canvas 2D, Pointer Events, `history.replaceState`）が問題なく動くか
- [ ] `crypto.randomUUID()` など Secure Context 必須 API をうっかり使わないガードがあるか
- [ ] 画面スリープ復帰後の WebSocket 再接続と状態再同期（`instance.snapshot`）で UI が固まらないか
- [ ] React 19 規約（`useSyncExternalStore` 優先、`useEffect` 最小化、メーターの Canvas 直接描画）が守られているか

### E. QA / Test Agent（検証・異常系）
- [ ] Wi-Fi 一時切断 → 復帰時に `param.begin` の開きっぱなしが残らないか（ハブ代理 `param.end` のテスト）
- [ ] DAW セッションを閉じる・プラグインをバイパス/削除したときにスマホ側のリストが即座に更新されるか
- [ ] 同一トラックや別トラックに MixCompare / ZeroEQ を複数挿したとき、スマホ側でどれがどのインスタンスか見分けられるか（DAW からトラック名が取れない場合の識別方法）
- [ ] 30Hz メーター送信中にオーディオドロップアウト（xrun）や DAW UI のカクつきが起きないか

---

## 2. 未決事項（Open Questions）— v1.1 にて全件決定済み

1. **OQ-01（ハブの PoV 実装言語）** → **【決定】最初から Rust（`axum` + `tokio`）で `hub-core` を実装し、UI やトレイ常駐が必要になれば Tauri でラップする**（`01-architecture.md` 反映済み）。
2. **OQ-02（トラック名が取得できない DAW でのインスタンス識別）** → **【決定】任意ニックネーム（DAW セッション保存）＋共通コマンド `ui.identify`（PC 側プラグイン枠点滅）を併用**（`02-protocol.md` / `04` / `05` 反映済み）。
3. **OQ-03（ハブの自動起動 vs 手動起動）** → **【決定】独立ハブアプリ（PoV は手動起動、将来は任意トレイ常駐）。プラグインからの子プロセス自動起動は不採用**（`01` / `04` 反映済み）。
4. **OQ-04（PC 側承認ダイアログの出し方）** → **【決定】ハブ自身の最小 UI（PoV はローカル管理画面 / 将来は Tauri ウィンドウ）で承認・端末管理を行う**（`01` / `03` 反映済み）。
5. **OQ-05（リポジトリ配置）** → **【決定】`JmRemote` 独立モノレポとし、各プラグインからは CMake `FetchContent`（コミット/タグ固定）で `jmremote-client` を参照**（`01` / `04` 反映済み）。
6. **OQ-06（`sessionToken` のブラウザ保持方針）** → **【決定】JS メモリ限定（`localStorage` / `sessionStorage` 禁止）＋タブ再読込等で切れた場合は明快な QR 再スキャン案内へ遷移**（`03` / `05` 反映済み）。
7. **OQ-07（`jmremote-client` の WS 実装方針）** → **【決定】ゼロ外部依存の自前最小 RFC 6455 クライアント（C++17 / 約 500 行、PIMPL 隠蔽）を採用**（`01` / `04` 反映済み）。

> v1.2 で新たに出た未決事項（OQ-08 ハブの配布方法、OQ-09 Tauri 版管理画面の実装）は [08-roadmap.md](08-roadmap.md) の末尾で管理する。

---

## 3. レビューログ（エージェント追記欄）

> 各レビューエージェントは以下に `### [Role] 日付` の形式で所見・指摘・修正提案を追記してください。

### [Architect & Protocol Reviewer] 2026-12-18

- **[Blocker] 複数スマホ同時操作時の DAW ジェスチャー不整合**: 2 台同時操作で二重 `param.begin` や片方の `param.end` によるジェスチャー早期終了が起きる。ハブ側で `(instanceId, paramId)` ごとに操作中クライアント集合（参照カウント）を管理し、`0→1` で `begin`、`1→0` で `end` を 1 回だけプラグインへ転送する。
- **[Blocker] プロトコル v1 の必須メッセージ定義欠落・数値スキーマ不整合**: `instance.snapshot` / `instance.unsubscribe` / `plugin.register.ack` / Hub→Plugin のメーター ON/OFF 制御スキーマが未定義。また `plugin.register` 例で `default` が実値（dB）と normalized `[0,1]` で混在。normalized（`value`, `defaultNorm`）と実値（`minReal`, `maxReal`）をフィールド名で明確分離する。
- **[Blocker] オンデマンド起動競合・ロックファイル陳腐化・サンドボックス分離**: 多重ハブ起動競合、異常終了後の `jmremote-hub.json` 残留、macOS AU サンドボックスでの `$TMPDIR` 分離が未対策。OS 排他ロック＋ユーザー専用領域配置＋`ECONNREFUSED` 時のステール判定が必要（C++ レビューの「子プロセス自動起動廃止」とも整合させること）。
- **[Major] バイナリフレームのエンディアン不整合・メタデータ欠落**: Magic `0x4A4D` を `uint16` LE とするとバイト列が `"MJ"` になるため `uint8[2] = [0x4A, 0x4D]` に修正。`instance.snapshot` に `meterLayout` を含め、`seq` 比較は `(int32)(seq - lastSeq) > 0`＋再購読時リセット、`payloadBytes` 上限チェックを規定する。
- **[Major] `instanceShortId` の採番主体・非再利用ルール未定義**: ハブが `plugin.register` 受理時に 1 からの単調増加 `uint32`（非再利用）を採番し、`plugin.register.ack` と `instances.list` / `instance.snapshot` の双方へ通知する。
- **[Major] マルチ DAW 時の「Remote OFF」スコープ曖昧さ・半開接続のゾンビ化**: 「自インスタンス切断」と「ハブ全体停止」を分離し、ハブ↔プラグイン間にも Ping/Pong（15 秒タイムアウト）を設ける。
- **[Major] 将来 Capacitor 化時の拡張性不足**: `auth.ok` に永続 `hubId` と `capabilities` を追加し、QR フラグメントを `#v=1&pair=<token>&hub=<hubId>` の KV 形式にする。
- **[Minor] Synth-80（約 200 パラメータ）切替時の `snapshot` 転送最適化**: 静的パラメータ定義に `schemaHash` を導入し、キャッシュ済みなら現在値配列のみ送る。
- **[Minor] 複数 NIC 環境の `<lan_ip>` 選定とポート探索レンジ未定義**: デフォルトルート側 NIC 優先＋手動切替可とし、ポート探索レンジと枯渇時エラーを明記。
- **OQ 推奨**: OQ-01=最初から Rust、OQ-02=任意ニックネーム＋`ui.identify`（枠点滅）併用、OQ-03=PoV 初期は手動起動、OQ-04=ハブ自身の最小 UI、OQ-05=独立モノレポ＋CMake `FetchContent`。

### [Security Auditor] 2026-12-18

- **[Blocker] 共有テンポラリ（`%TEMP%` / `$TMPDIR`）配置による TOCTOU / シンボリックリンク攻撃**: `/tmp` フォールバック時に共有端末の他ユーザーによるファイル破壊や `localSecret` 窃取が可能。ユーザー専用ディレクトリ（`0700` / Windows 現ユーザー SID 限定 DACL）へ配置し、`O_CREAT | O_EXCL | O_NOFOLLOW`・`0600` の原子的 `rename` で書き出す。
- **[Blocker] 平文 `ws://` 上のトークン盗聴によるセッションハイジャック（脅威モデルの過小評価）**: 平文の `pairToken` / `sessionToken` が盗聴・リプレイされると PC 側承認をバイパスして DAW を不正操作可能。脅威モデルの記述を正確に修正し、`sessionToken` は **1 トークン＝同時 1 接続**（重複検知で双方遮断＋PC 側警告）かつ再接続時ローテーションを導入する。
- **[Blocker] `0.0.0.0` / `[::]` バインド未禁止による VPN・マルチ NIC 誤露出**: Tailscale / WireGuard / 企業 VPN や Docker へ待ち受けが露出するリスク。単一のプライベート IPv4（RFC 1918）`<lan_ip>:<lan_port>` に明示バインドし、`0.0.0.0` / `[::]` を禁止。接続元 IP の同一サブネット検証も行う。
- **[Major] `sessionToken` ライフサイクル・保管ルール未定義**: 256-bit CSPRNG・定数時間比較、無操作タイムアウト（30–60 分）＋絶対上限（8–12 時間）、個別 Revoke を仕様化。
- **[Major] PC 側承認フローの承認疲労・`deviceName` 偽装 / XSS**: `pairToken` 検証成功時に即「使用済み/審査中」とし 1 トークン＝承認待ち最大 1 件（60 秒自動拒否）。`deviceName` は最大 64 文字・制御/BiDi 文字除去・完全エスケープ＋接続元 IP 併記。IP ごとの失敗レート制限（5 回で 60 秒ブロック）。
- **[Major] `Host` / `Origin` 検証の抜け道**: 全 HTTP リクエストと WS で `Host` 完全一致強制（`X-Forwarded-*` 無視）。`/client` は `Origin` 完全一致必須（`null` 拒否）。`/plugin` は **`Origin` ヘッダが存在するリクエストを無条件拒否** し、`Host: 127.0.0.1:<port>` 完全一致のみ許可。
- **[Major] 接続維持したままの `param.begin` 放置（Zombie Gesture DoS）**: クライアントごとの同時アクティブジェスチャー上限（最大 4 本）と無更新タイムアウト（5–10 秒で自動 `param.end`）を追加。
- **[Major] 入力検証不足**: `param.set` の `NaN` / `Infinity` / `[0,1]` 範囲外をハブ・C++ 双方で破棄、`meterHz` を `1..30` クランプ、`command.invoke` の `args` スキーマ検証、JSON ネスト深さ制限（16）、`/client`→Hub の Binary Frame 全面拒否。
- **[Major] ユーザー向け「保護されていない通信」説明の過小表現**: 「ローカル接続のため暗号化（HTTPS）を使っておらず警告が出る。外部送信・音声送信は一切ないが、同一 Wi-Fi 上で見られる可能性があるため信頼できるプライベート Wi-Fi のみで利用してほしい」と正確に伝える文言へ修正する。
- **[Minor]** `/plugin` の 5 秒認証タイムアウト・固定絶対パス起動、Windows/macOS のファイアウォール案内出し分け、HTTP セキュリティヘッダ（CSP / `X-Frame-Options: DENY` / `nosniff` / `no-referrer`）付与、PC 側 UI での接続中端末 IP 常時可視化。

### [C++ Audio Plugin Reviewer] 2026-12-18

- **[Blocker] メーター／スペクトラムの破壊的読み出し（Single-Consumer 競合）**: 実コードの `MixCompare`（`getTruePeakLevelAndDecay()`）と `ZeroEQ`（`readAndDecayMax()`, `drainAndCompute()`）は読み出しごとに状態変更する Single-Consumer 設計。Editor と Remote が独立に読むと減衰速度と FFT フレームが壊れる。`AudioProcessor` 側の単一タイマーで読み取り専用スナップショットを生成し、Editor と Remote で共有する構造へ改める。`Synth80` も `mScope.setActive(localScopeActive || remoteScopeSubscribed)` とする。
- **[Blocker] macOS App Sandbox 下での `$TMPDIR` 隔離と子プロセス起動不可**: サンドボックス化 AU（GarageBand / AUHostingService）では `$TMPDIR` がコンテナ隔離され、プラグインからの外部バイナリ `fork/exec` もブロックされる。Pro Tools AAX でも EDR 誤検知リスクが高い。**プラグインからのハブ自動子プロセス起動は廃止し、独立ハブアプリ（手動起動 / 任意常駐）を正規経路** とし、固定ループバックポート直接接続＋未起動時案内へ見直す。
- **[Major] JUCE パラメータ通知コールバックの RT 安全性**: DAW オートメーション再生中は `APVTS::Listener` 等がオーディオスレッドから呼ばれる。リスナー内はパラメータ index 固定の `std::atomic<bool>` 配列（またはビットセット）のセットのみとし、値読み出し・`getCurrentValueAsText()`・JSON 生成はすべて Message Thread の 30–60Hz タイマー側で行う。
- **[Major] MixCompare 設計記述と実コードの乖離**: 実 APVTS ID は `HOST_GAIN` / `PLAYLIST_GAIN`、トランスポートも非オートメーション APVTS（`TRANSPORT_PLAYING`, `TRANSPORT_SEEK_NORM`, `PLAYLIST_CURRENT_INDEX_NORM` 等）直結済み。また `handlePlaylistAction` や `metering_reset` が `PluginEditor` に依存しているため、`PluginProcessor` 側へ抽出してエディタ閉でも実行可能にする。
- **[Major] iPlug2 アダプタのスレッド配送欠落と PC WebView ミラー同期漏れ**: Network Thread から `SendParameterValueFromUI` を直接呼ばず、受信キュー経由で `Synth80::OnIdle()`（`mIdleReady` 門番通過後）にドレインする。また PC WebView ミラー同期のため `SendParameterValueFromDelegate(paramIdx, norm, true)` も併せて呼ぶ。
- **[Major] `MessageManager::callAsync` のライフタイム安全**: `AudioProcessor` は非 `Component` のため `Component::SafePointer` は不可。`std::shared_ptr<std::atomic<bool>> alive` を持ち、`~JuceRemoteBridge()` 先頭で Network Thread `stop()+join()` → `alive=false` とし、`AudioProcessor` デストラクタ最初期で `remoteBridge.reset()` する。スキャン時即破棄対策でコンストラクタではスレッド起動せず遅延起動とする。
- **[Major] `scan-native-licenses.ts` とビルド依存衝突**: `../JmRemote` 参照だと `Synth80` のライセンス自動スキャンから漏れるため `FetchContent` / submodule 必須。Linux `.so` 用 `POSITION_INDEPENDENT_CODE ON`、パブリックヘッダでの `nlohmann/json` 隠蔽（PIMPL）が必要。
- **[Suggestion] ゼロ外部依存の自前最小 WS クライアント**: `127.0.0.1` 平文 `ws://` 専用のため、C++17 約 500 行の RFC 6455 クライアントにすれば `IXWebSocket` のビルド設定・PIC・ライセンス台帳追加を一括回避できる。

### [Frontend & QA Reviewer] 2026-12-18

- **[Blocker] `default` 値のスケール不整合**: `OUTPUT_GAIN` 例で `default` が実値（`0.0`）と正規化値（`0.75`）で混在。ダブルタップリセットで `-60 dB` に急変する危険があるため、`defaultNorm` として正規化 `[0.0, 1.0]` に統一する。
- **[Blocker] ブラウザ WS の Ping/Pong 不可 & iOS スリープ復帰時の 15 秒ハング**: ブラウザ WS はプロトコル層 Ping/Pong を検知できないため、アプリ層 `sys.ping` / `sys.pong` を必須化。`visibilitychange` / `pageshow` / `online` で即座に短タイムアウト（1–2 秒）疎通確認または即時再接続を行う。
- **[Major] `sessionToken` 保持とリロード詰み**: `#pair=` 即時消去＋メモリ限定保持だと iOS Safari の自動リロード（jetsam）で毎回 QR 再スキャンになる（OQ-06 として要方針決定）。
- **[Major] 非 Secure Context 禁止 API のガード**: `crypto.randomUUID()` 等を Biome / 静的チェックで禁止し、単調増加 ID や `crypto.getRandomValues` を使用。
- **[Major] `100vh` 崩れ・Safe Area・Pull-to-Refresh 誤爆**: `100dvh`、`viewport-fit=cover`、`env(safe-area-inset-*)`、`overscroll-behavior: none` を必須化。
- **[Major] `pointercancel` 未発火時の `param.end` 送信漏れ**: `lostpointercapture` / `visibilitychange(hidden)` / `pagehide` / `window.blur` でも `activeGestures` の `param.end` をフラッシュ送信する。
- **[Major] ダブルタップリセットの誤爆防止 & マルチタッチ `pointerId` 競合**: `touch-action: manipulation`（ドラッグは `none`）、`-webkit-touch-callout: none`、300ms 以内＆移動 10px 未満のカスタム判定、操作子ごとの `activePointerId` 厳密照合。
- **[Major] `displayText` 仕様矛盾・150ms 抑制期間中の DAW スナップバック取りこぼし・rAF 最終値落ち**: `displayText` は常時反映し `value` のみ抑制。抑制期間中の最新更新は `pendingUpdate` に退避し期限後に適用（trailing reconciliation）。`pointerup` 時は未送信 `param.set` を同期フラッシュしてから `param.end` を送る。
- **[Major] QA 異常系テスト追加**: 操作中インスタンス消失時の `/instance/:id` 挙動、ハブ再起動（`AUTH_INVALID`）時の無限再接続防止、複数台同時接続エッジケース、Demo Mode の完全オフライン＋30Hz モックバイナリ検証。
- **[Minor]** `ws.binaryType = "arraybuffer"` 必須化、Canvas の DPR 上限 `2` クランプ＆非表示時 rAF 停止。

---

## 4. 指摘とハブのテストの対応（Phase 1-C、2026-12-18）

ハブが担う指摘を、`hub/crates/hub-core/tests/` のテストに 1 対 1 で対応させた。テスト名で検索すれば該当箇所に辿れる。タイムアウトは `HubTimings` で短縮して検査している（既定値は設計値のまま）。C++ / Web 側の指摘は各実装のテスト（`protocol/` のフィクスチャ）と Phase 2 で扱う。

| 指摘（レビューログ） | 守っているテスト | 備考 |
| :--- | :--- | :--- |
| Architect Blocker: 複数スマホの同時操作でジェスチャーが崩れる | `sec_limits::two_phones_on_one_parameter_make_one_daw_gesture` | |
| Architect Blocker: プロトコルの必須メッセージ欠落・数値スキーマ不整合 | `protocol_fixtures::*`（Phase 1-A） | |
| Architect Blocker: 多重起動・ロックファイル | `security::test_instance_lock_is_exclusive_and_released_on_drop`, `lifecycle::*` | Phase 1-B |
| Architect Major: バイナリフレームのエンディアン・上限 | `protocol_fixtures::binary_fixtures` | |
| Architect Major: `instanceShortId` を再利用しない | `sec_limits::instance_short_ids_are_never_reused` | |
| Architect Major: 半開接続のゾンビ化 | `sec_limits::a_silent_plugin_is_dropped_and_phones_see_it_go` | |
| Architect Major: 将来のネイティブアプリ化に備えた `hubId` / `capabilities` / QR の KV 形式 | `sec_pairing::qr_and_auth_ok_carry_what_a_future_native_app_needs` | |
| Security Blocker: `0.0.0.0` / 公開アドレスでの待ち受け | `sec_http::hub_never_listens_on_all_interfaces_or_a_public_address`, `sec_http::the_lan_listener_is_bound_to_the_chosen_address_only`, `sec_http::phones_outside_the_lan_subnet_are_refused` | 1-C で起動時の検査を追加。サブネット判定のループバック特例を削除 |
| Security Blocker: 平文トークンの盗聴・リプレイ | `sec_sessions::reconnecting_rotates_the_session_token`, `sec_sessions::using_a_live_session_twice_revokes_both_connections`, `sec_pairing::pair_token_works_once_even_while_the_first_request_is_pending` | |
| Security Blocker: 共有 tmp の TOCTOU | `security::test_hub_id_is_created_once_and_reused`（同じ書き込み方式） | `hub.json` の配置はユーザー専用フォルダ（コードレビューで確認） |
| Security Major: `sessionToken` の寿命（無操作 60 分・絶対 12 時間・個別失効） | `sec_sessions::a_disconnected_session_expires_after_the_idle_lifetime`, `sec_sessions::a_connected_session_ends_at_the_absolute_lifetime`, `sec_sessions::a_revoked_session_cannot_come_back`, `lifecycle::revoking_a_phone_tells_it_and_closes_the_connection_at_once`, `sec_sessions::session_tokens_are_256_bit_and_unique` | 1-C で修正: 期限切れを再接続時にしか見ていなかった（接続中は 12 時間を過ぎても切れず、切断済みのセッションも残っていた） |
| Security Major: 承認疲労・`deviceName` 偽装 | `sec_pairing::pairing_waits_for_pc_approval_with_a_matching_code`, `sec_pairing::rejected_pairing_is_refused`, `sec_pairing::unanswered_pairing_is_refused_after_the_approval_timeout`, `sec_pairing::pair_token_expires_and_a_renewed_qr_works`, `sec_pairing::device_name_is_sanitized_before_the_pc_shows_it`, `sec_pairing::repeated_failures_block_the_address_for_a_while` | |
| Security Major: `Host` / `Origin` 検証の抜け道 | `sec_http::phone_websocket_needs_the_exact_origin_and_host`, `sec_http::plugin_websocket_refuses_any_browser_and_foreign_host`, `sec_http::phone_page_is_served_only_for_the_exact_host_with_security_headers`, `sec_http::loopback_listener_has_no_management_interface` | **1-C で見つかった穴: ループバックの管理 API（`/admin/*`）が Host も Origin も検査していなかった**（DNS リバインディングでペアトークンの読み取り、CSRF で全切断・QR 更新が可能だった）。いったん検査を足して塞ぎ、その後 API ごと削除した（ADR-12）。テストは「ループバックに管理機能が存在しない」ことを確認する |
| Security Major: Zombie Gesture DoS | `sec_limits::a_phone_may_hold_at_most_four_gestures`, `sec_limits::a_gesture_left_open_is_ended_by_the_hub` | |
| Security Major: 入力検証（NaN・範囲外・`meterHz`・`args`・深さ・バイナリ） | `sec_limits::invalid_parameter_values_never_reach_the_plugin`, `sec_limits::meter_rate_requests_are_clamped_to_1_to_30_hz`, `sec_limits::oversized_and_binary_messages_from_a_phone_end_its_connection`, `protocol_fixtures::*_invalid_fixtures_are_rejected` | 1-C で修正: 拒否理由の `sys.error` を送る前に接続を切っていた（送信キューを流してから閉じるように） |
| Security Minor: `/plugin` の 5 秒認証タイムアウト・`localSecret` | `sec_limits::a_plugin_needs_the_local_secret_and_must_register_in_time` | |
| Security Minor: 未認証接続の上限（全体 8・同一 IP 2・5 秒） | `sec_limits::unauthenticated_connections_are_limited_per_address_and_never_leak`, `sec_pairing::the_first_message_must_be_a_timely_auth_hello` | 1-C で修正: アップグレードが完了しなかった接続の枠が解放されず、枯渇しえた |
| Security Minor: HTTP セキュリティヘッダ・クリックジャッキング | `sec_http::phone_page_is_served_only_for_the_exact_host_with_security_headers` | 管理画面は HTTP で配信しないので対象外（ADR-12） |
| QA Major: Wi-Fi 切断時に `param.begin` が開きっぱなし | `sec_limits::a_dropped_phone_releases_its_gestures_and_meters` | |
| QA Major: インスタンス消失時の一覧更新 | `sec_limits::a_silent_plugin_is_dropped_and_phones_see_it_go`, `lifecycle::shutdown_closes_connections_and_listeners` | |
| （追加）別インスタンスを名乗る更新 | `sec_limits::a_plugin_cannot_speak_for_another_instance` | Phase 1-A で実装した制限の回帰テスト |

### まだテストで守れていないもの

- **HTTP 読み取りの 5 秒タイムアウト（Slowloris 対策）**: `axum::serve` の既定に任せており、明示的なヘッダ読み取りタイムアウトはない。
- **重複セッション検知時の PC 側への警告表示**: 両方の接続は切るが、PC の管理画面には何も出ない。
- **IPv6 リンクローカル・`.local` ホスト名**（将来の mDNS）での `Host` / `Origin` 検証: 未対応（チェックリスト B の論点）。
