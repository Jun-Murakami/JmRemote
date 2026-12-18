# 05. フロントエンド設計（スマホ Web アプリ — v1.2）

## 1. 技術スタック & 非 Secure Context ガード

既存 6 製品の `webui` と完全に揃え、デザイントークン・コンポーネント資産を再利用する。

- **ビルド / 言語**: Vite + TypeScript（`strict`、`any` 禁止）
- **UI**: React 19 + MUI。**デザインシステムは MixCompare を含む Zero シリーズを踏襲する**（ADR-11）。共通モジュール `web/src/design/`（`zeroTheme`・色トークン・`ProductHeader` / `Panel` / `SectionLabel`・`zero.css`）は各製品の `webui/src/theme/index.ts` と `App.css` を写したもの（ウィンドウ背景 `#606F77` / パネル `#252525` / primary `#4fc3f7` / accent `#ffab00` / Jost・Red Hat Mono / 角丸 8）。製品側のテーマが変わったらここも直す。ハブ管理画面は適用済み、スマホ UI はこれから組む段階で順次載せ替える
- **フォント**: `@fontsource/jost`（ラベル）、`@fontsource/red-hat-mono`（数値表示）
- **状態管理**: Zustand + `useSyncExternalStore`（WS 購読に `useEffect` を乱用しない）
- **Lint / Format**: Biome（**`crypto.randomUUID` / `crypto.subtle` / `navigator.clipboard` / `navigator.wakeLock` 等の Secure Context 必須 API を静的ルールで禁止**し、コマンド ID は単調増加カウンタ `cmd-${++seq}` を使用）
- **テスト**: Vitest（プロトコル変換・エコーバック抑制・trailing reconciliation・バイナリデコーダ・Demo Mode）

---

## 2. 画面構成 & モバイルレイアウト要件

### iOS Safari / Android Chrome 必須レイアウト設定
- ビューポート高さは `100vh` ではなく **`100dvh`** を使用（アドレスバー伸縮による崩れ防止）。
- `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">` と `env(safe-area-inset-*)` でノッチ・ホームバー回避。
- ルート要素に **`overscroll-behavior: none`** を適用し、フェーダー下ドラッグ時の Pull-to-Refresh（リロード＝セッション消滅）を防止。

### 画面一覧
1. **接続 / ペアリング画面 (`/`)**
   - QR URL（`#v=1&pair=<token>&hub=<hubId>`）からパラメータを読み取り、即座に `history.replaceState` で URL をクリーン化。
   - `sessionToken` は **JS メモリのみに保持**（`localStorage` / `sessionStorage` 禁止）。iOS Safari の自動リロードや致命的認証エラー（`AUTH_INVALID` / `AUTH_REJECTED` / `SESSION_CONFLICT`）時は無限リトライせず、「セッションが終了しました。PC の QR コードを再度読み取ってください」と明快に表示する。
   - PC 側承認待ち時は 6 桁の照合コードを表示。
   - **「Demo Mode（モック接続）」** ボタンを常設（ハブ未起動で全製品ビュー・30Hz モックバイナリメーターを検証可能）。
2. **インスタンス一覧画面 (`/instances`)**
   - 起動中の対応プラグイン一覧（プラグイン名、トラック名 / ニックネーム、フォーマット）＋各カードに **Identify ボタン**（`ui.identify` で PC 側プラグイン枠を点滅）。
   - 遷移時に `instance.subscribe`、一覧へ戻る際に `instance.unsubscribe` を確実に送信。
3. **製品別コントロール画面 (`/instance/:id`)**
   - **ヘッダ（共通）**: 戻る、プラグイン名・ニックネーム、接続状態インジケータ、Identify、バイパス。
   - **操作中インスタンス消失時の挙動**: DAW 終了やプラグイン削除で対象が消えたら、操作子を即ロック＋rAF 停止＋「プラグインが閉じられました」バナーを表示して一覧へ戻る導線を提示。
   - **MixCompare ビュー（Phase 1 最優先・1 画面非スクロール＋プレイリスト部のみ独立スクロール）**:
     - 大型 **HOST / WAV 切替トグル**
     - トランスポート（Play/Pause、シークバー、ループ切替、現在時間/総時間）
     - レベルメーター（Canvas 2D、`devicePixelRatio` 上限 `2` クランプ、`document.hidden` 時 rAF 完全停止）
     - プレイリスト一覧（タップで `mixcompare.selectTrack`）
     - `HOST_GAIN` / `PLAYLIST_GAIN` フェーダー、LPF ON/OFF・カットオフ
   - **ZeroEQ / ZeroComp / ZeroLimit ビュー（Phase 2）**
   - **Synth-80 / Synth81Z Performance View（Phase 3）**

---

## 3. タッチ操作 UX・WebSocket 同期ルール

- **WS 初期設定**: 生成直後に必ず **`ws.binaryType = "arraybuffer"`** を設定（デフォルト `"blob"` による非同期変換・GC 負荷・順序逆転を回避）。
- **誤ジェスチャー防止**:
  - ドラッグ操作子に `touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;`、ボタンに `touch-action: manipulation;` を適用。
  - Pointer Events（`setPointerCapture`）で統一し、開始時の **`activePointerId` を厳密照合**（マルチタッチ時の別指 `pointerup` 誤終了防止。鍵盤は `Map<pointerId, note>` で管理）。
- **ダブルタップリセット（誤爆防止）**:
  - `dblclick` に頼らず、カスタム Pointer 判定で「**300ms 以内かつ移動量 10px 未満**」のときのみ `param.begin` → `param.set(defaultNorm)` → `param.end` を送信。
- **`param.end` 送信漏れ防止 & 最終値フラッシュ**:
  - `pointerup` / `pointercancel` 時は、rAF スロットリングキュー内の未送信 `param.set` を **同期フラッシュしてから `param.end`** を送信。
  - さらに `lostpointercapture` / `visibilitychange(hidden)` / `pagehide` / `window.blur` 時にも `activeGestures` の全パラメータへ `param.end` をフラッシュ送信する。
- **エコーバック抑制 & Trailing Reconciliation**:
  - 操作中・終了後 150ms・`originClientId === self` は `value` を上書きしないが **`displayText` は常時反映**。
  - 150ms 抑制期間中に届いた他者/DAW 起因の最新 `param.update` は `pendingUpdate` に退避し、150ms 経過後に再操作されていなければ確定値として適用する。
- **iOS スリープ復帰対策**:
  - 5 秒間隔のアプリ層 `sys.ping` / `sys.pong` を実装。`visibilitychange(visible)` / `pageshow(persisted)` / `online` 発火時に即座に `sys.ping` を送り、1.5 秒無応答なら即座に再接続＋`instance.snapshot` 再取得（`lastSeq` リセット）。

---

## 4. 本開発でのフロントエンド構成（v1.2）

- **製品専用ビューが主役（ADR-09）**: PoV で評価された「専用タッチ UI＋手元への即時フィードバック」を全製品で再現する。自動生成の汎用ビューは、専用ビューのない製品・新パラメータ用のフォールバックに限る。
- **ディレクトリ構成**: 製品非依存の `src/core/`（プロトコル・store・接続管理・ジェスチャー・エコー抑制・メーター描画）と、製品ごとの `src/products/<pluginType>/`（専用ビュー）に分ける。製品ビューは core の hooks / コンポーネントだけを使い、WebSocket に直接触れない。
- **型**: プロトコルの型は `protocol/schema/` から生成し、手書きしない（ADR-06）。
- **Lint**: Biome を導入し、Secure Context 必須 API の禁止ルールを有効にする（§1）。

## 5. PoV マイルストーン（v1.1 時点の計画・参考）

> 本開発のフェーズと順序は [08-roadmap.md](08-roadmap.md) を正とする。下表は PoV 計画時の記録。

| Phase | スコープ | 成功基準 |
| :--- | :--- | :--- |
| **Phase 1（最小 PoV）** | `hub-core` + `hub-cli`（Rust）+ `jmremote-client`（自前 C++ WS + JUCE アダプタ）+ **MixCompare** + `jmremote-web`（接続・一覧・MixCompare UI・Demo Mode） | ・QR 読み取り → ハブ承認 → MixCompare を遅延感なく双方向操作できる<br>・`MeterSnapshot` 共有で Editor と Remote のメーターが競合しない<br>・DAW オートメーション正常記録・オーディオドロップアウトゼロ・iOS スリープ復帰後に自動再接続 |
| **Phase 2** | **ZeroEQ / ZeroComp / ZeroLimit** 統合 + Binary FrameType `2`（スペクトラム）+ 必要に応じ `hub-tauri`（トレイ常駐・ネイティブ承認 UI） | ・複数プラグイン同時起動時に 1 画面から切替・Identify できる<br>・ZeroEQ の 256-bin スペクトラムが 20–30Hz で滑らかに描画される |
| **Phase 3** | `IPlug2Adapter` + **Synth-80 / Synth81Z** 統合（Performance View + 簡易 MIDI） | ・`SPVFD` ミラー同期、`mIdleReady` 遵守、`scan-native-licenses.ts` 通過 |
| **Phase 4（任意）** | **Capacitor ラップ**（mDNS 自動検出、KeepAwake、Haptics、証明書ピニング `wss://`、TestFlight） | ・PoV の手応え次第で判断 |
