# 02. 通信プロトコル仕様（v1.2）

> **正（Source of Truth）について（ADR-06）**: メッセージの形の正は [`protocol/schema/`](../protocol/schema/) の JSON Schema と [`protocol/fixtures/`](../protocol/fixtures/) のフィクスチャです。本書は設計意図と振る舞い（参照カウント、タイムアウト、エコー抑制など）の解説で、メッセージの形が本書とスキーマで食い違う場合はスキーマを正とし、本書を直します。

## 1. 接続エンドポイント & 発見規約

| 経路 | URL | バインド対象 |
| :--- | :--- | :--- |
| **プラグイン → ハブ** | `ws://127.0.0.1:<loopback_port>/plugin` | `127.0.0.1` 専用 |
| **スマホ → ハブ (HTTP)** | `http://<lan_ip>:<lan_port>/` | 単一プライベート IPv4 のみ（`0.0.0.0` 禁止） |
| **スマホ → ハブ (WS)** | `ws://<lan_ip>:<lan_port>/client` | 同上（認証・Origin 検証必須） |

### ポート探索と設定ファイル（`hub.json`）
- `<loopback_port>`: `18765–18785` の空きポート（枯渇時はエラー終了）。
- `<lan_port>`: `8765–8785` の空きポート（枯渇時はエラー終了）。
- 配置先（ユーザー専用 `0700` ディレクトリ、原子的 `rename` で書込）:
  - Windows: `%LOCALAPPDATA%\JmRemote\hub.json`（現ユーザー SID 限定 DACL）
  - macOS: `~/Library/Application Support/JmRemote/hub.json`
  - Linux: `$XDG_RUNTIME_DIR/jmremote/hub.json`
- 内容: `{ "pid": 12345, "loopbackPort": 18765, "localSecret": "<256bit hex>", "lanUrl": "http://192.168.1.10:8765", "hubId": "<uuid>" }`
- 同じフォルダに、二重起動防止用の `hub.lock`（OS のファイルロック）と、永続ハブ ID の `hub-id` がある（Linux の `hub-id` は `$XDG_CONFIG_HOME/jmremote/`）。プラグインが読むのは `hub.json` だけ。
- ※macOS App Sandbox 下でファイル参照できないプラグインは固定デフォルト `18765` への直接接続フォールバック経路を将来検討（詳細は [04-plugin-integration.md](04-plugin-integration.md)）。

---

## 2. 共通エンベロープ（JSON テキストフレーム）

```json
{
  "v": 1,
  "type": "param.set",
  "id": "cmd-1",
  "ts": 1734480000123,
  "payload": {}
}
```

- `v`: プロトコルバージョン（`1`）。
- 受信上限: `/client` 側 JSON 最大 **64 KiB**・ネスト深さ **16**、`/plugin` 側 JSON 最大 **512 KiB**（Synth-80 の約 200 パラメータ登録を余裕で収容）・ネスト深さ **32**（`initialState` / `patch` に製品の状態 JSON を 2 段下に埋め込むため。C++ クライアントは埋め込む状態を 30 段までに制限する）。
- 1 インスタンスの上限: パラメータ **1024** 個、`meterLayout.levelFields` **256** 項目、1 回の `param.update` の `changes` は **512** 件（C++ クライアントは分けて送る）。登録は C++ クライアントが上限で切り詰め、パラメータが多すぎる登録はハブが拒む。いちばん大きいのは ZeroStrip（公開パラメータ約 530、メーター 193 項目）で、そのために 2026-12-31 に 512 個・64 項目から広げた（それより前のハブは ZeroStrip を受け付けない）。
- 重複キー: 送信側は出さない。受信側は拒否してよい（C++ クライアントは拒否する）。

---

## 3. プラグイン ↔ ハブ間メッセージ

### 3.1 プラグイン登録（Plugin → Hub） & 応答（Hub → Plugin）
接続後 5 秒以内に送信必須。数値は **normalized `[0.0, 1.0]`**（`value`, `defaultNorm`）と **実値**（`minReal`, `maxReal`）をフィールド名で明確分離する。

```json
// Plugin → Hub
{
  "v": 1,
  "type": "plugin.register",
  "payload": {
    "minV": 1,
    "maxV": 1,
    "localSecret": "<hub.json の秘密トークン>",
    "instanceId": "uuid-v4",
    "pluginType": "mixcompare",
    "pluginName": "MixCompare",
    "pluginVersion": "3.0.10",
    "schemaHash": "sha256-prefix-or-version",
    "format": "VST3",
    "trackName": "Master",
    "trackColor": "#3e63dd",
    "nickname": "Master Ref",
    "capabilities": ["params", "meters", "commands", "identify"],
    "meterLayout": {
      "levelFields": ["hostPeakL", "hostPeakR", "playlistPeakL", "playlistPeakR", "lufsM"],
      "spectrumBins": 0
    },
    "params": [
      {
        "id": "SOURCE_SELECT",
        "name": "Source",
        "kind": "enum",
        "defaultNorm": 0.0,
        "value": 0.0,
        "labels": ["HOST", "WAV"],
        "displayText": "HOST"
      },
      {
        "id": "HOST_GAIN",
        "name": "Host Gain",
        "kind": "float",
        "minReal": -60.0,
        "maxReal": 6.0,
        "defaultNorm": 0.909,
        "value": 0.909,
        "unit": "dB",
        "displayText": "0.0 dB"
      }
    ],
    "initialState": {}
  }
}
```

```json
// Hub → Plugin (受理応答)
{
  "v": 1,
  "type": "plugin.register.ack",
  "payload": {
    "instanceId": "uuid-v4",
    "instanceShortId": 1,
    "hubId": "hub-persistent-uuid"
  }
}
```

- `instanceShortId`: ハブが `1` から単調増加で採番する `uint32`（**非再利用**）。プラグインが直接 Binary Frame ヘッダへ書き込むことで、ハブはゼロコピー転送できる。
- **同じ `instanceId` の 2 台目**: `instanceId` は DAW に保存される状態に入るので、トラックを複製すると同じ ID のプラグインが 2 台になる。ハブは、つながっているプラグインを後から来たもので置き換えない。
  - 登録しようとした ID がまだつながっていれば、最大 500 ms 待つ。その間に古い接続が切れれば、同じプラグインのつなぎ直しなので、元の ID で登録する。切れなければ複製とみなし、`<instanceId>#2`（使用中なら `#3`、`#4` …の空いている最小の番号）という別の ID で一覧に出す。
  - 別の ID を使うのはハブとスマホの間だけ。プラグインとの間では、応答も含めて、プラグインが登録した ID のままやり取りする（ハブが読み替える）。プラグイン側の対応は要らない。
  - 接続が切れたときは、その接続が登録した 1 台だけを一覧から消す。
- 同時に登録できるプラグインの数に上限は設けない。接続 1 本ごとにファイルを 1 つ開くので、ハブは起動時に、開けるファイル数の制限を 10240 まで引き上げる（macOS がアプリに許す既定は 256）。
- `trackName` / `trackColor`: DAW が伝えたトラック名（不明なら空文字列、最大 128 文字）と色（小文字の `#rrggbb`、色がなければフィールドごと省く）。スマホのインスタンス一覧で、同じプラグインの複数インスタンスを見分けるために使う。どの形式で何が届くかは [04 §3「DAW のトラック名・色」](04-plugin-integration.md) を参照。

### 3.2 メーター配信制御（Hub → Plugin）
購読中のスマホが `0→1` になったときに `enabled: true`、`1→0` になったときに `enabled: false` を送信する。

```json
{
  "v": 1,
  "type": "meter.control",
  "payload": {
    "instanceId": "uuid-v4",
    "enabled": true,
    "hz": 30
  }
}
```

### 3.3 パラメータ変更通知 & 状態更新（Plugin → Hub → Client）

```json
// パラメータ更新（バッチ）
{
  "v": 1,
  "type": "param.update",
  "payload": {
    "instanceId": "uuid-v4",
    "originClientId": "client-123",
    "changes": [
      { "id": "HOST_GAIN", "value": 0.85, "displayText": "-3.5 dB" }
    ]
  }
}
```

```json
// 構造化状態更新（例: MixCompare プレイリスト。フルパスは絶対に含めない）
{
  "v": 1,
  "type": "state.update",
  "payload": {
    "instanceId": "uuid-v4",
    "patch": {
      "playlist": [
        { "id": "trk_01", "title": "Reference_A.wav", "durationSec": 215.0 }
      ]
    }
  }
}
```

- `patch` の中身は製品ごとの State 定義に従う（スキーマの `MixCompareState` / `TinyVuState`）。ハブは中身を解釈せず、トップレベルのキー単位で上書きマージする（例外は一覧に出すシンセのプリセット名だけ。§4.2 の `presetName`）。
- TinyVU（`pluginType: "tinyvu"`）の状態は `{ "numChannels": 1 | 2 }` だけで、メインバスのチャンネル数が変わったときに送る。メーターは `levelFields` の `rmsDbL` / `rmsDbR`（短い窓の RMS、dBFS、無音は -120）で、VU の弾道はスマホ側で計算する。固有コマンドはない（`ui.identify` のみ）。
- Synth-80（シンセ本体、`pluginType: "synth80"`）の状態は `Synth80State`。プリセットブラウザの分と、エフェクトラックのノブ定義 `fxMeta`（Synth-80 FX と同じ `Synth80FxMeta`。古いプラグインには無い）。
  - パラメータはエディタの全部（196 個、並びと名前は `web/src/products/synth80/params.ts` の `allParamIds()`）。トーンのパラメータと演奏系（OCT SHIFT〜MOD & AFTER TOUCH）は `UPPER_<名前>` / `LOWER_<名前>`（例 `UPPER_VCF_CUTOFF`・`LOWER_ASSIGN_MODE`）、共通のものは `MASTER_VOLUME`・`KEY_MODE`・`OVERSAMPLING`・`EFFECT_LOCK` など、エフェクトラックは Synth-80 FX と同じ `SLOTn_*`・`FX_MASTER_BYPASS`・`PATCH_VOLUME`。
  - `displayText` はプラグインの画面と同じ書き方の読み値（値、空白、単位。例 `4.0k Hz`・`440.1 ms`・`0.70`・`-12.0 dB`・`1/8`）。スマホは最後の空白で値と単位に分けて 2 行に出す。書き方の規則は Synth-80 の `PARAM_DISPLAY` からビルド時に生成してプラグインが持つ（JmRemote には写さない）。
  - Upper / Lower の同期（KEY MODE Whole では演奏系の値を両方に、Whole に切り替えると Upper から Lower へ写す）は、プラグインの画面と同じくスマホがパラメータを書いて行う（プラグインは C++ では同期しない）。
  - `presetMeta`：タグの語彙と導出規則（`tags`・`folderAliases`・`prefixAliases`・`prefixPattern`・`artistFolderPrefix`・`keyModeLabels`・`assignModeLabels`・`recentLimit`）。Synth-80 の `webui/src/preset-browser` の定数からビルド時に生成してプラグインに埋め込む。実行中は変わらない。語彙は製品ごと（Synth81Z は別）なので JmRemote には写さず、スマホはこれでタグを導く（meta.tags → 深い方のフォルダ名 → 名前の接頭辞）。
  - `library.patches`：エディタのブラウザと同じ走査結果（名前・パス・Key Mode・Assign・meta.tags・ファクトリー / 組み込み / 読み取り専用の印）。`accessError` はプリセットのフォルダが読めなかったとき。
  - `current`（今のパッチの `path` と `name`）、`favorites` / `recent`（全インスタンス共通の preferences.json）、`restore`（スマホの復帰ポイントの名前。無ければ null）。
  - 接続後はトップレベルのキー単位で `state.update` が届く（ロードで `current`、★ で `favorites` など）。532 件のファクトリーで約 70 KB。
  - コマンド（すべて `CommandInvokePayload` に列挙。パスは 1〜1024 文字、プラグインがプリセットのフォルダの外を拒む）：
    - `synth80.loadPatch {path}`：エディタのブラウザでの読み込みと同じ（開いているエディタも追従）。
    - `synth80.loadTone {path, source, slot}`：そのパッチの Upper / Lower のトーンを今の音色の slot へ（LOAD TO: UPPER / LOWER）。
    - `synth80.setFavorite {path, favorite}`・`synth80.addRecent {path}`：★ と「最近」（スマホは読み込んで 15 秒そのままなら足す）。開いているエディタにも反映。
    - `synth80.captureRestore {}`・`synth80.restore {}`・`synth80.discardRestore {}`：スマホの画面を開いた時点の音色に戻す Restore（エディタのブラウザとは別の復帰ポイント）。
    - `synth80.setNavScope {paths | null}`：◀▶ と MIDI CC の巡回範囲（絞り込み結果の並び。64 KB に収まらないときは送らない）。
    - `synth80.setTags {path, tags | null}`：タグの書き換え（null でフォルダ / 名前からの導出に戻す）。
- Synth81Z（`pluginType: "synth81z"`）の状態は `Synth81zState`。Synth-80 と同じ仕組みのプリセットブラウザを、Voice（`.81v`）と Performance（`.81p`）の 2 系統で持つ。
  - `presetMeta`：Synth-80 と同じ形（Key Mode / Assign の表は無い）。Synth81Z の `webui/src/preset-browser` の定数からビルド時に生成する。語彙は Voice と Performance で共通。
  - `mode`：PresetBar の `single` / `performance`。スマホの一覧はプラグインと同じく、Single なら Voice、Performance なら Performance。
  - `voices` / `performances`：`{presets: [...], accessError?}`。エディタのブラウザと同じ走査結果（組み込みは Voice の `builtin:init` と Performance の `- Initialize/Init SINGLE.81p`）。
  - `current`：`{voice, performance}`。それぞれ `{path | null, name}`（Single 中の performance は保持中 = dormant のもの）。
  - `favorites` / `recent`：`{voice: [...], performance: [...]}`（全インスタンス共通の設定。recent は新しい順）。
  - `restore`：スマホの復帰ポイント `{kind, name}` または null。kind は作ったときのモードで、モードが違うと戻せない（プラグインのブラウザと同じ）。
  - `fxMeta`：エフェクトラックのノブ定義（`Synth80FxMeta`。Synth81Z の `synth81z-effects.ts` は Synth-80 と同じ定義）。
  - パラメータは 161 個すべて（`web/src/products/synth81z/params.ts` の `allParamIds()`）。TX81Z の音色は `OP1_<名前>`〜`OP4_<名前>`（例 `OP1_OUTPUT_LEVEL`・`OP3_OPERATOR_ENABLE`）とボイス単位の `ALGORITHM`・`FEEDBACK`・`LFO_SPEED` など（名前は `Tx81zParamTable.h` のキーを大文字にしたもの）、共通とエフェクトラックは Synth-80 と同じ名前（`MASTER_VOLUME`・`MASTER_TUNE`・`PATCH_VOLUME`・`EFFECT_LOCK`・`POLYPHONY`・`FX_MASTER_BYPASS`・`SLOTn_*`）と `OUTPUT_STAGE`。
  - `mixer`：PERFORMANCE の 8 パートのミキサー（`Synth81zMixer`。Performance が無い SINGLE では null）。`generation`（編集の世代）・`polyphony`・`overCapacity`（Max Notes の合計が polyphony を超えている）・`multiTimbral`（MIDI の All / Multi）・`solo`（-1 = 無し）・`parts`（8 個：`name`・`edited`・`path`（ライブラリの音色のパス、`builtin:init`、ライブラリ由来でなければ null）・`maxNotes`・`receiveChannel`（16 = OMNI）・`lowNote` / `highNote`・`detune`（7 = 0）・`noteShift`（24 = 0）・`pan`（-100〜+100）・`volume`・`mute`・`lfoSelect`・`lfoOwn`・`microTune`）・`common`（`microTuneTable`・`microTuneKey`・`assignMode`・`effectSelect`・`effectData` 55 バイト）。値はプラグインのミキサーと同じ PCED の raw 値。
  - コマンド（どれもエディタで同じ操作をしたときと同じ処理を通る）:
    - `synth81z.selectMode {mode}`：PresetBar の SINGLE / PERFORMANCE タブ。
    - `synth81z.loadPreset {kind, path}`：Voice / Performance の読み込み（Performance を読むと PERFORMANCE、Voice を読むと SINGLE になる）。
    - `synth81z.setFavorite {kind, path, favorite}`・`synth81z.addRecent {kind, path}`・`synth81z.setNavScope {kind, paths | null}`・`synth81z.setTags {kind, path, tags | null}`：Synth-80 の同名のコマンドを種類ごとにしたもの。
    - `synth81z.captureRestore {}`・`synth81z.restore {}`・`synth81z.discardRestore {}`：スマホの Restore（今のモードの音色。Performance は part の音色・ミキサー・ラックを含む全体）。
    - `synth81z.editPart {generation, part, field, value}`：ミキサーの 1 パートの値（プラグインの `editPerformancePart`）。field は maxNotes / receiveChannel / lowNote / highNote / detune / noteShift / volume / pan（0〜200 = pan + 100）/ mute・lfoOwn・microTune（0 / 1）/ lfoSelect。generation が今の Performance と違えば断る。
    - `synth81z.editCommon {generation, field, value, index?}`：Performance の実機用の設定（`editPerformanceCommon`）。field は microTuneTable / microTuneKey / assignMode / effectSelect / multiTimbral、effectData は index（0〜54）の 1 バイト。
    - `synth81z.setSolo {part}`：パートのソロ（実行時だけ。-1 = 解除）。
    - `synth81z.stepPartVoice {generation, part, direction}`：パートの音色を、同じフォルダの前 / 次の音色に入れ替える（プラグインのミキサーの ◀ ▶）。
    - `synth81z.loadPartVoice {generation, part, path}`：ライブラリの音色をパートに読み込む（Performance に埋め込む。プラグインの `loadPartVoice`）。
    - `synth81z.capturePartVoice {generation, part}`：SINGLE で編集中の音色をパートに取り込む（`capturePartVoice`。来歴は SINGLE の音色のパス）。
    - `synth81z.editPartVoiceInSingle {part}`：SINGLE に切り替え、パートの音色を SINGLE の音色にする（SINGLE の音色は置き換わる。Performance は保持される）。
- Synth-80 FX（`pluginType: "synth80fx"`）の状態は `{ "fxMeta": { "types": [...] } }`（`Synth80FxState`）。エフェクトの種類ごとのノブ定義で、Synth-80 の `webui/src/synth80-effects.ts`（`EFFECT_TYPE_DEFS`）からビルド時に生成してプラグインに埋め込み、登録時に送る（実行中は変わらない）。定義を JmRemote に写さないので、Synth-80 でエフェクトを足してもスマホ側の修正は要らない。パラメータは `MASTER_VOLUME` / `PATCH_VOLUME` / `FX_MASTER_BYPASS` と、スロット 1〜5 の `SLOTn_TYPE`（enum の位置 = エフェクトの id）/ `SLOTn_P0`〜`P7`（0..1、定義で実値に直す）/ `SLOTn_BYPASS`。固有コマンドはない：種類の切り替え（種類と、その種類の既定値）とスロットの並べ替え（動いたスロットの全パラメータを新しい順に）は、プラグイン画面と同じくスマホがパラメータを 1 つずつジェスチャー付きで書く。
- TestTone（`pluginType: "testtone"`）の状態も `{ "numChannels": 1 | 2 }`（`TestToneState`。1 = モノラルで R の切り替えは意味を持たない）。メーターは送らない（`meterLayout` は `levelFields: []`・`spectrumBins: 0`。JUCE アダプタはこのとき登録の `capabilities` から `meters` を外す）。固有コマンドはない。

```json
// トラック情報の更新（DAW でトラック名・色が変わったとき。全置き換え、trackColor 省略は「色なし」）
{
  "v": 1,
  "type": "track.update",
  "payload": { "instanceId": "uuid-v4", "trackName": "Lead Vocal", "trackColor": "#30a46c" }
}
```

- ハブは `track.update` を受けると保持しているトラック情報を置き換え、全スマホに `instances.list` を送り直す。内容が変わらなければ送らない（ホストは同じ情報を何度も送ってくる）。
- 他のインスタンスの `instanceId` を名乗る `track.update` は無視する（`param.update` / `state.update` と同じ）。
- ハブはトラック名から制御文字と BiDi 制御文字を取り除いてからスマホに見せる。色が `#rrggbb` の形でないメッセージは不正として捨てる。
- 知らないハブは `track.update` を無視する（§7）。古いハブではトラック名が登録時のまま変わらないだけで、他の機能には影響しない。

---

## 4. スマホ ↔ ハブ間メッセージ

### 4.1 ペアリング QR 形式 & 認証
- QR URL 形式（将来の証明書フィンガープリント `fp` 追加に耐える KV フラグメント）:
  - `http://<lan_ip>:<lan_port>/#v=1&pair=<256bit_hex>&hub=<hubId>`
- `/client` に接続すると、ハブが最初に `auth.challenge` を送る。スマホはそれを受け取ってから `auth.hello` を送る（接続から 5 秒以内）。
- 認証は 3 通り。**秘密の値をネットワークに流すのは「覚えていない端末」の `sessionToken` だけ**（下の 3）。

```json
// Hub → Client（接続直後。接続ごとに新しい乱数）
{
  "v": 1,
  "type": "auth.challenge",
  "payload": {
    "challenge": "<256bit hex：覚えた端末が署名する>",
    "pairCommitment": "<SHA-256(hubNonce) の hex：ペアリング用のハブの乱数への約束>"
  }
}
```

**1. ペアリング（QR から）**

```json
// Client → Hub
{
  "v": 1,
  "type": "auth.hello",
  "payload": {
    "minV": 1, "maxV": 1,
    "pairToken": "<#pair から取得>",
    "deviceName": "iPhone (Safari)",
    "devicePublicKey": "<スマホの Ed25519 公開鍵（32 バイト）の hex>"
  }
}

// Hub → Client（PC 側の承認待ち）。hubNonce を明かす
{ "v": 1, "type": "auth.pending", "payload": { "approvalCode": "730-471", "hubNonce": "<256bit hex>" } }
```

- **照合コード** = SHA-256(`"jmremote-pair-v1"` ‖ hubNonce(32) ‖ devicePublicKey(32)) の先頭 4 バイトを big-endian の整数にして 1,000,000 で割った余りを `ddd-ddd` に。
- スマホは SHA-256(hubNonce) が `pairCommitment` と一致することを確かめ（違えばペアリングをやめる）、**照合コードを自分で計算して表示する**（`approvalCode` は使わない）。ハブは同じ式で計算して PC の承認カードに出す。
- ハブは公開鍵を受け取る前に hubNonce に約束しているので、途中で公開鍵をすり替えると両方の画面のコードが（確率 1/1,000,000 を除いて）食い違い、利用者が拒否できる。すり替える側は hubNonce を後から選べないので、コードを合わせ込めない。
- PC で「Remember this device」を付けて承認すると、ハブは公開鍵を覚え、`auth.ok` に `deviceId`（`dev-` + 16 バイトの hex）を付ける。スマホは秘密鍵・`deviceId`・`hubId` を `localStorage` に保存する。付けずに承認したときは `deviceId` がなく、何も保存しない。
- `devicePublicKey` のないペアリング（古いページ）では、照合コードはハブの乱数で、端末は覚えられない。
- **QR を読めない場合のペアリングコード**：`pairToken` の代わりに `pairCode` を送ってもよい。ハブの画面（と開発用 CLI）が QR の下に出す 8 文字（大文字の Crockford base32。I・L・O・U は使わない。表示は `4F7K-9QX2`）。QR と同じペアリングの別の形なので、1 回限り・5 分で失効し、どちらかを使えばもう片方も使えなくなる。QR を更新すると新しいコードになる。スマホは大文字小文字・空白・ハイフンを無視し、O / I / L を 0 / 1 / 1 と読んで正規化してから送る。`pairToken` と `pairCode` を一緒に送ると不正なメッセージ。ホーム画面に追加した Web アプリ（http ではカメラの映像が使えず、カメラアプリで読んだ QR は保存領域が別の Safari で開く）のための入口。ホーム画面アプリでは QR の写真を撮って読むこともでき、そのときは QR のリンクと同じ `pairToken` を送る（`05-frontend-pov.md`）。

**2. 覚えた端末の再接続（QR も PC の承認もなし）**

```json
// Client → Hub
{
  "v": 1,
  "type": "auth.hello",
  "payload": {
    "minV": 1, "maxV": 1, "deviceName": "iPhone (Safari)",
    "deviceId": "dev-0123456789abcdef0123456789abcdef",
    "deviceSignature": "<Ed25519 署名（64 バイト）の hex>"
  }
}
```

- 署名する内容は `"jmremote-auth-v1"` ‖ 0x00 ‖ hubId ‖ 0x00 ‖ deviceId ‖ 0x00 ‖ challenge(32 バイト)。ハブは覚えた公開鍵で厳密に検証する（ed25519-dalek `verify_strict`）。challenge は接続ごとに違うので、盗み見た署名は使い回せない。
- 失敗（知らない端末・違う鍵・古い challenge の署名）は `AUTH_INVALID`。スマホは保存した鍵を消し、QR を読み直すよう表示する。
- 同じ端末の古い接続が残っていれば（ページの再読み込みなど）、ハブは古い方を `SESSION_CONFLICT` で閉じてから新しい接続を通す。
- **同じ端末の再ペアリング**：同じページ（同じ保存領域）で何度ペアリングしても、スマホは保存した鍵を使い回すので記録は増えない（ハブは同じ公開鍵の記録を上書きする）。保存領域が新しくなって鍵が作り直されたとき（ホーム画面のアイコンを追加し直した、サイトデータを消したなど）は、名前（`deviceName`）と接続元の IP が同じで、今つながっていない覚えた端末があれば、ハブは承認依頼にそれを「置き換え候補」として付ける。PC で置き換えを選んで（既定でオン）「覚える」付きで承認すると、新しい端末を覚えたあとで古い記録を忘れる。決めるのは PC の利用者で、つながっている端末は候補にしない。MAC アドレスは使わない（スマホは Wi-Fi ごとのランダムなアドレスを使い、Safari とホーム画面アプリは同じ MAC でも別の端末として扱う必要があるため）。そのため覚えた端末には最後の接続元 IP（`lastIp`）も記録する。
- PC で端末を忘れさせる（Forget）と、つながっていた接続は `AUTH_INVALID` で閉じる。30 日つながなかった端末は自動で忘れる。覚えられるのは 32 台まで（超えたら最後につないだのが一番古いものから忘れる）。
- 計算の正しさは `protocol/fixtures/crypto/` の固定値で、ハブ（Rust）とスマホ（TypeScript）の両方のテストが確かめる。

**3. 覚えていない端末の短い再接続**：`auth.hello` に `sessionToken` を付ける（従来どおり。メモリだけに持ち、再接続のたびに入れ替える）。覚えた端末は `sessionToken` を使わない。

```json
// Hub → Client（認証完了・再接続時は毎回新しい sessionToken を発行＝ローテーション）
{
  "v": 1,
  "type": "auth.ok",
  "payload": {
    "hubId": "hub-persistent-uuid",
    "hubVersion": "0.1.0",
    "clientId": "client-123",
    "sessionToken": "<256bit hex・再接続ごとに更新>",
    "capabilities": ["ws-v1", "binary-meters"],
    "deviceId": "<覚えた端末のときだけ>"
  }
}
```

### 4.2 インスタンス一覧・購読・スナップショット・購読解除

```json
// Hub → Client
{
  "v": 1,
  "type": "instances.list",
  "payload": {
    "instances": [
      {
        "instanceId": "uuid-v4",
        "instanceShortId": 1,
        "pluginType": "mixcompare",
        "pluginName": "MixCompare",
        "trackName": "Master",
        "trackColor": "#3e63dd",
        "nickname": "Master Ref",
        "format": "VST3",
        "schemaHash": "sha256-prefix-or-version"
      }
    ]
  }
}
```

- `trackColor` は DAW が色を伝えたときだけ付く。スマホは `#rrggbb` 以外の値を CSS に渡さない。
- `presetName` はシンセ（`synth80` / `synth81z`）が今読み込んでいるプリセットの名前。ハブが状態の `current` から取り（Synth81Z は `mode` の側）、トラック名と同じく制御文字と BiDi 制御文字を取り除く。プラグインは別に送らない。名前がないときと他の製品では付かない。ロードで変わると、画面を開いていないスマホにも `instances.list` を送り直す。
- `bypassed` は、共通の ID `BYPASS` のパラメータ（[04](04-plugin-integration.md) §3「バイパス」）を持つ製品だけに付き、その値が 0.5 以上なら `true`。ハブがパラメータの値から作るので、プラグインは別に送らない。スマホや DAW で切り替わると、画面を開いていないスマホにも `instances.list` を送り直す。スマホは一覧から、購読なしで `param.begin` → `param.set` → `param.end` を送って切り替える。

```json
// Client → Hub（購読開始）
{
  "v": 1,
  "type": "instance.subscribe",
  "payload": {
    "instanceId": "uuid-v4",
    "meters": true,
    "meterHz": 30,
    "knownSchemaHash": "sha256-prefix-or-version"
  }
}
```

```json
// Hub → Client（購読応答スナップショット）
{
  "v": 1,
  "type": "instance.snapshot",
  "payload": {
    "instanceId": "uuid-v4",
    "instanceShortId": 1,
    "schemaHash": "sha256-prefix-or-version",
    "meterLayout": { "levelFields": ["hostPeakL", "hostPeakR", "playlistPeakL", "playlistPeakR", "lufsM"], "spectrumBins": 0 },
    "params": [ /* knownSchemaHash 一致時は { id, value, displayText }[] のみ省略転送可 */ ],
    "state": {}
  }
}
```

```json
// Client → Hub（一覧画面へ戻ったときの購読解除）
{
  "v": 1,
  "type": "instance.unsubscribe",
  "payload": { "instanceId": "uuid-v4" }
}
```

```json
// Client → Hub（一覧の並べ替え。スマホでカードをドラッグした結果）
{
  "v": 1,
  "type": "instances.reorder",
  "payload": { "instanceIds": ["uuid-v4-b", "uuid-v4-a", "uuid-v4-c"] }
}
```

- 一覧の並び順はハブが持つ。ハブは順番を保存し（設定フォルダの `instance-order.json`。`hub-id` の隣）、全スマホに `instances.list` を送り直す。ハブの画面の一覧も同じ順になる。順番が変わらなければ何も送らない。
- ハブの画面（Plugins）でドラッグしても同じ処理になる（アプリのコマンド `reorder_plugins`。メッセージではない）。
- 今つながっていない ID は無視する。つながっているのに `instanceIds` にない ID（ドラッグ中につながったもの）は後ろに付く。保存した順番は今つながっていないプラグインの ID も覚えていて（最大 4096 件）、DAW のプロジェクトを開き直してプラグインが戻ってくると元の位置に入る。まだ順番を決めていないプラグインは後ろに、つながった順で並ぶ。
- 複製されたプラグイン（§3.1）の順番は `<instanceId>#2` などの ID で覚える。どちらが元の ID になるかはつながった順で決まるので、プロジェクトを開き直すと、同じ ID を持つプラグインどうしの位置が入れ替わることがある。
- `instanceIds` は 1〜1024 件・重複なし。違反は `INVALID_PAYLOAD`。
- `instances.list` は、変わるたびに 1 通ずつ届くとは限らない。前の送信が終わる前に何度か変わったときは、ハブは最新の一覧だけを送る。

### 4.3 パラメータ操作（3 段階ジェスチャー + ハブ参照カウント）

```json
// 1. タッチ開始
{ "v": 1, "type": "param.begin", "payload": { "instanceId": "uuid-v4", "paramId": "HOST_GAIN" } }
// 2. ドラッグ中（有限値かつ [0.0, 1.0] 必須）
{ "v": 1, "type": "param.set", "payload": { "instanceId": "uuid-v4", "paramId": "HOST_GAIN", "value": 0.85 } }
// 3. タッチ終了
{ "v": 1, "type": "param.end", "payload": { "instanceId": "uuid-v4", "paramId": "HOST_GAIN" } }
```

- **複数スマホ同時操作の整合**: ハブは `(instanceId, paramId)` ごとに操作中 `clientId` 集合を保持し、`0→1` で `param.begin`、`1→0` で `param.end` を 1 回だけプラグインへ転送する（値の競合は Last-Write-Wins）。
- **ゾンビジェスチャー防止**: クライアントごとの同時アクティブジェスチャー上限は **4 本**。切断時、または `param.set` が **10 秒** 途絶えた場合はハブが自動で `param.end` を補完する。

### 4.4 固有コマンド（ホワイトリスト制）

```json
// Client → Hub → Plugin
{
  "v": 1,
  "type": "command.invoke",
  "id": "cmd-1",
  "payload": {
    "instanceId": "uuid-v4",
    "command": "ui.identify",
    "args": {}
  }
}
```

- 共通コマンド:
  - `ui.identify`（PC 側プラグイン UI の枠を点滅させてインスタンスを視覚識別）。
  - `param.parseText`（`{ paramId, text }` → `data: { value }`）。スマホの数値入力ボックスに打ち込んだ文字を、プラグインが自分の読み値の書き方で normalized（0..1）に直して返す。text は 1〜64 文字で、読み値と同じ書き方（単位は付けても省いてもよい、`4k` = 4000、ラベルのパラメータはラベル）。値は変えない：スマホがこの値を `param.begin` / `set` / `end` で設定する（Whole モードで上下の音色を一緒に動かすなど、スマホ側の操作子の作りがそのまま効く）。読めない文字・公開していないパラメータは `ok: false`（プラグインは `INVALID_ARGS`、クライアントが `INVALID_PAYLOAD` にまとめる）。iPlug2 アダプタが自分で答える（[04](04-plugin-integration.md)）。JUCE アダプタはまだ答えない。
- 製品固有コマンド（例）: `mixcompare.selectTrack` (`{ trackId }`), `mixcompare.meteringReset`, `mixcompare.seek` (`{ positionSec }`。同じ位置でも毎回シークする。値が変わったときしか通知されないパラメータでは、ボタンを続けて押したときに 2 回目以降が効かないため), `zeroeq.resetAll`（引数は空の `{}` だけ。全 11 バンドの ON / FREQ / GAIN / Q / SLOPE をプラグイン画面の Reset All と同じ既定値へ戻す）, `zerostrip.insertEffect`（`{ slot, effect }`。`slot` は 0〜4、`effect` は `empty` / `gate` / `comp` / `eq` / `limit`）, `zerostrip.moveSlot`（`{ from, to }`。間のスロットは 1 つずつずれる）, `zerostrip.resetEq`（`{ slot }`。そのスロットの EQ だけを `zeroeq.resetAll` と同じ既定値へ戻す）, `synth.noteOn` / `synth.noteOff`（切断・タイムアウト時の自動 Note-Off 必須）。
- 応答: `command.result`（`{ "id": "cmd-1", "ok": true, "data": {} }` または `{ "ok": false, "error": "COMMAND_FORBIDDEN" }`）。

---

## 5. 高頻度メーター用バイナリフレーム仕様

- `/plugin` → Hub → `/client` の単方向のみ（`/client` → Hub の Binary Frame は全面拒否）。
- ヘッダ **16 bytes 固定**（Little-Endian、ただし Magic はバイト列固定）:

| Offset | Size | Type | 内容 |
| :--- | :--- | :--- | :--- |
| `0` | 2 | `uint8[2]` | Magic `[0x4A, 0x4D]` (`"JM"`) |
| `2` | 1 | `uint8` | Version (`1`) |
| `3` | 1 | `uint8` | FrameType (`1`: Level/GR, `2`: Spectrum256, `3`: ScopeWave) |
| `4` | 4 | `uint32` | `instanceShortId`（非再利用） |
| `8` | 4 | `uint32` | `seq`（連番。順序判定は `(int32)(seq - lastSeq) > 0`、`instance.snapshot` 受信・再接続時に `lastSeq` リセット） |
| `12` | 4 | `uint32` | `payloadBytes`（上限 `4096` bytes、実 WS フレーム長 `16 + payloadBytes` と一致必須） |

- **FrameType `1` (Level/GR)**: `float32[]`（各要素の意味は `instance.snapshot` の `meterLayout.levelFields` に従う）。
- **FrameType `2` (Spectrum256)**: `uint8[512]`（Pre 256 bin + Post 256 bin、`-100 dB .. 0 dB` を `0 .. 255` に線形量子化。`round((dB + 100) × 2.55)`、-100 以下と NaN は 0、0 以上は 255）。seq はレベルのフレームと同じカウンタを使う（受け手は 1 本の seq で順序を判定する）。C++ は `Client::sendSpectrum`（`jmremote::spectrumDbToByte` で量子化）、JUCE アダプタは `Product::readSpectrum` が新しいフレームのときだけ送る。ZeroEQ は表示しない側（ANALYZER_MODE が Pre だけなら Post）を 0 で埋め、モードが変わったときも 1 回送る（スマホ側の古い表示を消すため）。ZeroStrip は差さっている EQ の数だけ、この 512 bytes をスロットの順に並べて 1 フレームで送る（最大 5 つ = 2560 bytes。EQ が無いときは送らない）。
- **短い時系列を FrameType `1` で送る（ZeroLimit の波形）**: フレームごとに個数の違うデータ（約 200Hz の波形 slice）は、`levelFields` に「個数」と固定数の枠を並べて送る（ZeroLimit: `wfCount`, `wfPeak0..11`, `wfGr0..11`）。受け手は `levelFields` の名前で位置を引き、毎フレーム漏らさず読む（スマホの `subscribeLevelFrames`。描画用の最新値だけを読む `subscribeMeterFrames` では取りこぼす）。FrameType `3`（ScopeWave）は予約のまま使っていない。

---

## 6. アプリ層ハートビート・エコーバック抑制・エラーコード

- **アプリ層ハートビート（必須）**: ブラウザ WS はプロトコル層 Ping/Pong を検知できないため、5 秒間隔の `sys.ping` / `sys.pong` を実装する（15 秒無応答で切断判定）。スマホ画面復帰（`visibilitychange` / `pageshow` / `online`）時は即座に `sys.ping` を送り、1.5 秒応答がなければ即時再接続する。
- **エコーバック抑制（統一ルール）**:
  - `originClientId === self` または操作中・終了後 150ms 以内は `value` をローカル UI へ上書きしないが、**`displayText` は常時反映**する。
  - 150ms 抑制期間中に届いた他者/DAW 起因（`originClientId !== self`）の最新 `param.update` は `pendingUpdate` に退避し、150ms 経過後に再操作されていなければ確定値として適用する（trailing reconciliation）。
- **エラーコード**:
  - `AUTH_REQUIRED`, `AUTH_INVALID`, `AUTH_REJECTED`, `SESSION_CONFLICT`, `INSTANCE_NOT_FOUND`, `COMMAND_FORBIDDEN`, `RATE_LIMITED`, `INVALID_PAYLOAD`
  - 致命的認証エラー（`AUTH_INVALID`, `AUTH_REJECTED`, `SESSION_CONFLICT`）受信時は無限リトライせず、即座にペアリング画面へ遷移する。

---

## 7. 互換性ルール（v1.2 追加）

ハブ・プラグイン・スマホ UI は別々に更新される（例: 新しいハブ × 古いプラグイン）。次のルールで、バージョン違いが混在しても壊れないようにする。

1. **受信側は知らないフィールドを無視する**（エラーにしない）。スキーマは送信側の出力を厳密に検査するため `additionalProperties: false` にしているが、受信側の実装は寛容にする。
2. **知らない `type` のメッセージは無視する**（`/client` からの未知 `type` だけはハブが `INVALID_PAYLOAD` を返してよい）。
3. **任意フィールドの追加・新しいメッセージ型・新しいコマンドの追加では `v` を上げない**。追加したものは `capabilities` で有無を伝え、相手が対応していなければ使わない。
4. **既存フィールドの意味・単位・必須性を変えるときだけ `v` を上げる**。`plugin.register` / `auth.hello` の `minV` / `maxV` で両者が扱える最大の版を選ぶ。
5. 変更の手順は、スキーマとフィクスチャの更新 → 3 言語のテストが落ちることを確認 → 各実装を直す、の順で行う。
