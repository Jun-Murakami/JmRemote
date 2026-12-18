# protocol/ — JmRemote プロトコル v1 の正（Source of Truth）

ハブ（Rust）・スマホ UI（TypeScript）・プラグイン側クライアント（C++）が守るメッセージの形を、ここで一元管理する（ADR-06）。設計意図と振る舞い（参照カウント・タイムアウト・エコー抑制）は [docs/02-protocol.md](../docs/02-protocol.md) を参照。

## 構成

```
protocol/
  schema/messages.schema.json   # JSON Schema (draft-07)。全メッセージ・ペイロード・製品状態・コマンド
  fixtures/
    valid/<channel>/*.json      # 送ってよいメッセージの実例
    invalid/<channel>/*.json    # 受信側が必ず捨てるメッセージ（JSON として壊れているものを含む）
    binary/valid/*.json         # メーター用バイナリフレーム（hex）と期待するデコード結果
    binary/invalid/*.json       # 捨てるべきバイナリフレームと、捨てる側（rejectedBy）
    crypto/*.json               # 覚えた端末の照合コードと再接続署名の固定値（docs/02 §4.1。架空の鍵）
```

`<channel>` は送信方向を表す。

| ディレクトリ | WebSocket | 送信側 → 受信側 | スキーマの共用体 |
| :--- | :--- | :--- | :--- |
| `plugin-to-hub` | `/plugin` | C++ クライアント → ハブ | `PluginToHubMessage` |
| `hub-to-plugin` | `/plugin` | ハブ → C++ クライアント | `HubToPluginMessage` |
| `client-to-hub` | `/client` | スマホ → ハブ | `ClientToHubMessage` |
| `hub-to-client` | `/client` | ハブ → スマホ | `HubToClientMessage` |

## 各実装のテストが保証すること

| 実装 | テスト | 保証すること |
| :--- | :--- | :--- |
| Web（`web/`） | Vitest | 全フィクスチャがスキーマどおり（valid は適合、invalid は不適合）。TypeScript の型がスキーマから生成された最新のものである。バイナリデコーダが `binary/` の期待どおりに動く。照合コードと署名が `crypto/` の固定値と一致する |
| ハブ（`hub/`） | `cargo test` | `client-to-hub` / `plugin-to-hub` の valid をすべて受理し、invalid をすべて拒否する。ハブが組み立てる送信メッセージの型が `hub-to-client` / `hub-to-plugin` のフィクスチャと一致し、スキーマに適合する。バイナリヘッダ検査が `rejectedBy` に `hub` を含むものを拒否する。照合コードと署名の検証が `crypto/` の固定値と一致する |
| C++（`cpp/jmremote-client/`） | CTest | `hub-to-plugin` の valid をすべて正しく復号し、invalid ではコールバックを呼ばない。送信メッセージ（`plugin-to-hub`）の符号化結果がフィクスチャと一致する。C++ が作る FrameType 1（Level）の符号化結果が `binary/valid/level-*.json` とバイト単位で一致する（FrameType 2 は Phase 3 の ZeroEQ で対応、`binary/invalid/` はプラグインが受信しないので対象外） |

3 つの実装が同じフィクスチャで検査されるので、どこか 1 か所だけ形を変えると他の実装のテストが落ちる。

## 互換性ルール（要約）

詳細は [docs/02-protocol.md §7](../docs/02-protocol.md)。

- スキーマは送信側を厳密に検査する（`additionalProperties: false`）。受信側の実装は知らないフィールド・知らないメッセージ型を無視する。
- 送信側は**重複キーを出さない**。受信側は重複キーを含むメッセージを拒否してよい（C++ クライアントは拒否する。JSON Schema では表現できないためフィクスチャはない）。
- 受信上限: `/client` は 64 KiB・ネスト深さ 16、`/plugin` は 512 KiB・ネスト深さ 32（製品の状態 JSON を 2 段下に埋め込むため）。
- 任意フィールド・新しいメッセージ型・新しいコマンドの追加では `v` を上げない。既存フィールドの意味・単位・必須性を変えるときだけ上げる。

## 変更の手順

1. `schema/messages.schema.json` を更新する。
2. `fixtures/` に実例を追加・更新する（正常系と、拒否すべき異常系の両方）。
3. Web で型を再生成し、3 つの実装のテストを走らせて、落ちたところを直す。
4. 振る舞いが変わる場合は [docs/02-protocol.md](../docs/02-protocol.md) も更新する。

### 製品固有コマンドを追加するとき

- `definitions` に `<Product><Name>Command`（`command` は `"<pluginType>.<name>"` の `const`、`args` は専用のオブジェクト）を追加し、`CommandInvokePayload.oneOf` に加える。
- ハブのコマンドホワイトリストはこの `oneOf` と一致させる（ハブのテストで照合する）。
- 製品側のハンドラは製品のリポジトリの製品結線層に実装する（ADR-08）。

### 製品固有の状態を追加するとき

- `definitions` に `<Product>State` を追加する（例: `MixCompareState`）。`instance.snapshot.state` / `state.update.patch` はスキーマ上は任意のオブジェクトだが、製品ビューはこの型を使う。
- 個人情報・ファイルのフルパスは絶対に含めない（[docs/03-security.md](../docs/03-security.md) §1）。

## フィクスチャを書くときの注意

- 値は JSON として正確に表せるものを使う（バイナリの float32 は 0.5 や -18.0 のように誤差なく表せる値）。
- `valid/hub-to-plugin/command.invoke.select-track-tricky.json` は、キー順が通常と違い、文字列値の中にエスケープされた引用符・キー名に見える文字列・`\u` エスケープ・サロゲートペアを含む。キー名を文字列検索するパーサや、キー順を前提にするパーサを検出するためのもの。
- `invalid/` には JSON として壊れたもの（途中で切れている・`NaN`・小数点がカンマ）も含む。受信側は JSON の解析失敗も「拒否」として扱う。
