# 05. フロントエンド設計（スマホ Web アプリ — v1.2）

## 1. 技術スタック & 非 Secure Context ガード

既存の製品の `webui` と完全に揃え、デザイントークン・コンポーネント資産を再利用する。

- **ビルド / 言語**: Vite + TypeScript（`strict`、`any` 禁止）
- **UI**: React 19 + MUI。**デザインシステムは MixCompare を含む Zero シリーズを踏襲する**（ADR-11）。共通モジュール `web/src/design/`（`zeroTheme`・色トークン・`ProductHeader` / `Panel` / `SectionLabel`・`zero.css`）は各製品の `webui/src/theme/index.ts` と `App.css` を写したもの（ウィンドウ背景 `#606F77` / パネル `#252525` / primary `#4fc3f7` / accent `#ffab00` / Jost・Red Hat Mono / 角丸 8）。製品側のテーマが変わったらここも直す。ハブ管理画面とスマホ UI の両方が使う
- **フォント**: `@fontsource/jost`（ラベル）、`@fontsource/red-hat-mono`（数値表示）
- **状態管理**: Zustand + `useSyncExternalStore`（WS 購読に `useEffect` を乱用しない）
- **Lint / Format**: Biome（**`crypto.randomUUID` / `crypto.subtle` / `navigator.clipboard` / `navigator.wakeLock` 等の Secure Context 必須 API を静的ルールで禁止**し、コマンド ID は単調増加カウンタ `cmd-${++seq}` を使用）
- **テスト**: Vitest（プロトコル変換・エコーバック抑制・trailing reconciliation・バイナリデコーダ・Demo Mode）

---

## 2. 画面構成 & モバイルレイアウト要件

### iOS Safari / Android Chrome 必須レイアウト設定
- ビューポート高さは `100vh` ではなく **`100dvh`** を使用（アドレスバー伸縮による崩れ防止）。
- `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">` と `env(safe-area-inset-*)` でノッチ・ホームバー回避。`cover` は画面の端まで描く宣言なので、上下だけでなく左右も避ける（横向きの iPhone ではカメラ部分が左右に来る）。全画面の入れ物はペアリング（`PairingView`）・一覧（`InstanceListView`）・操作画面（`ControlScreen`。製品ビューと汎用ビューはこの中）の 3 つで、どれも 4 辺の余白を `max(既定の余白, env(safe-area-inset-*))` にしている。
- ルート要素に **`overscroll-behavior: none`** を適用し、フェーダー下ドラッグ時の Pull-to-Refresh（リロード＝セッション消滅）を防止。

### 画面一覧
1. **接続 / ペアリング画面 (`/`)**
   - QR URL（`#v=1&pair=<token>&hub=<hubId>`）からパラメータを読み取り、即座に `history.replaceState` で URL をクリーン化。
   - `sessionToken` は **JS メモリのみに保持**（`localStorage` / `sessionStorage` 禁止）。iOS Safari の自動リロードや致命的認証エラー（`AUTH_INVALID` / `AUTH_REJECTED` / `SESSION_CONFLICT`）時は無限リトライせず、「セッションが終了しました。PC の QR コードを再度読み取ってください」と明快に表示する。
   - **覚えた端末**（ADR-13、`core/deviceAuth.ts`）：ペアリングのたびに Ed25519 の鍵を作り（同じハブを覚えていればその鍵を使い回す）、`auth.hello` に公開鍵を付ける。照合コードは `auth.pending` の `hubNonce` が `auth.challenge` の `pairCommitment` と合うか確かめてから自分で計算する（合わなければペアリングをやめる）。`auth.ok` に `deviceId` があれば秘密鍵・`deviceId`・`hubId` を `localStorage`（`jmremote.device.v1`）に保存する。QR のない状態でページを開くと、保存した鍵があれば `auth.challenge` に署名して自動でつなぐ（`resumeRememberedDevice`）。接続が切れたときも、鍵があれば署名で再接続する（`sessionToken` は使わない）。`AUTH_INVALID` が返ったら鍵を消して「This device is no longer remembered…」と表示する。
   - **ペアリングコード**：ペアリング画面に「Pairing code」の入力欄を常に出す（`core/pairCode.ts` で正規化して `connectWithPairCode`）。ホーム画面の Web アプリとして開いたとき（`display-mode: standalone` / `navigator.standalone`）は、下の「Take a photo of the QR code」ボタンも出し、説明を「QR の写真を撮るか、QR の下のコードを入力」に変える。
   - **「Take a photo of the QR code」ボタン**（ホーム画面アプリだけ、`core/components/ScanQrButton.tsx` と `core/qrPhoto.ts`）：http のページではカメラの映像（`getUserMedia`）が使えないので、`<input type="file" accept="image/*" capture="environment">` で端末のカメラを開いて写真を 1 枚撮り、`qr` パッケージで読み取ってから、中の `pair` で QR のリンクと同じようにつなぐ（`connectWithPairToken`）。写真は端末の中だけで処理し、ハブには送らない。画像は `createImageBitmap` で開く（ハブの CSP が `img-src 'self' data:` なので `blob:` の画像は表示できない）。読めないときのために、大きさを変えて数回試す。QR のアドレス（ホストとポート）が開いているページと違うときは、トークンを送らずに「別のアドレスの QR」と表示する。Safari で開いたページには出さない（カメラアプリで QR を読めば同じ Safari で開くため）。カメラの画面は端末のもので文字を足せないため、ボタンのすぐ下にオレンジ（`secondary.main`）で「コードは自動で認識されない。シャッターボタンを押して撮る」と英語で出す。その下に「- OR -」を置き、コードの入力欄へ続ける。
   - **ホーム画面**：`public/manifest.webmanifest`（`display: standalone`、背景・テーマ色は Zero シリーズのウィンドウ色 `#606f77`）と、`index.html` の `apple-touch-icon` / `apple-mobile-web-app-*`。アイコンはハブのアイコン（`hub/apps/hub-tauri/icons/source/app-icon.png`、1024 px）から作る。`icon-*.png`（透過・影付きのまま）、iOS 用の `apple-touch-icon.png`（180 px）と Android 用の `maskable-*.png` は角丸の枠と影を除いた内側を背景色に重ねた正方形（iOS は角を自分で丸め、透過を黒で表示するため）。ステータスバーの指定（`apple-mobile-web-app-status-bar-style`）は付けない。iOS 26（Liquid Glass）以降のホーム画面アプリは、ステータスバーの部分にすりガラスのぼかし（WebKit の scroll pocket）をかけ、それが上端から 40pt ほどページの中まで届いて上の方がぼやける。`black-translucent` ではこのぼかしが消えず（Apple もホーム画面アプリはステータスバーの下への描画をサポートしないとしている）、`theme-color` も効かない。WebKit は上端中央にある固定表示の箱（全幅の 90% 以上、高さ 10px 超、不透明な単色）を見つけると、その色でステータスバーの後ろを塗ってぼかしをやめる。そこで `index.html` に、ウィンドウ色（`#606f77`）で高さ 12px・全幅・`position: fixed`・`pointer-events: none` の帯（`.status-bar-fill`）を HTML として置いている（背景と同じ色なので見えない。最初の表示から存在させるため JS では作らない）。ステータスバーの指定はホーム画面に追加した時点で、Safari がそのとき表示しているページから読み取られるので、変えたら Safari でページを再読み込みしてから、アイコンを削除して追加し直す（保存領域も消えるので、ペアリングをやり直す）。古いページを読まないよう、ハブは `index.html`・マニフェスト・アイコンを `Cache-Control: no-cache`（毎回確認）で返し、名前にハッシュの付いた `assets/` だけを長く（`immutable`）キャッシュさせる。ホーム画面アプリが縦向きでステータスバーの下まで描かれている（`env(safe-area-inset-top)` が 20px を超える）ときは、古い指定のまま追加されたアイコンなので、ペアリング画面と一覧に追加し直す手順を出す（`core/homeScreen.ts`、`StaleHomeScreenNotice`）。ホーム画面アプリのペアリング画面の一番下には「Home Screen app · top inset Npx」を小さく出す（確認用）。
   - **「Add to Home Screen」ボタン**：ページからホーム画面への追加を始める方法はない（Safari は `beforeinstallprompt` を持たず、Chrome のインストール案内と `navigator.share` は https が条件）。そこで、ペアリング画面（接続前・照合コードを表示して承認を待っている間・切断後）にだけボタンを置き、押すとその端末の手順を出す（`core/components/AddToHomeScreen.tsx`）。iPhone / iPad（デスクトップ表示の Safari でもタッチがあれば iPad とみなす）は「••• → 共有 → ホーム画面に追加（Web アプリとして開くはオン）→ ホーム画面から開いてコードでもう一度ペアリング」と「アクションを編集」の小ワザ、Android は「⋮ → ホーム画面に追加（Chrome で開くので保存領域は同じ）」。ホーム画面アプリとして開いているときとパソコンのブラウザでは出さない。使用中の画面（一覧・操作画面）には置かない（場所を取らないため）。参考: rexdotsh/ios-pwa-top-blur（WebKit のソースを読んだ第三者の解説）。http なので Service Worker と PWA のインストール（Android Chrome の「アプリをインストール」）は使えない。Android の「ホーム画面に追加」は Chrome のタブで開くショートカットなので Chrome と同じ保存領域、iOS のホーム画面の Web アプリは Safari と別の保存領域で、その中でペアリングコードを使って一度ペアリングする。
   - **端末名**（`auth.hello.deviceName`、`core/homeScreen.ts` の `describeDevice`）：「iPhone (Safari)」「iPhone (Home Screen)」「iPad (Safari)」「Android (Chrome)」のように、機種と開いている場所を入れる。Safari とホーム画面アプリは保存領域が別の端末として覚えられ、ハブは再ペアリングの置き換え候補を名前と IP で探すので、両者が同じ名前にならないようにしている。
   - http のページには WebCrypto（`crypto.subtle`）がないので、Ed25519 と SHA-2 は `@noble/ed25519` と `@noble/hashes` の同期 API で計算する（乱数は http でも使える `crypto.getRandomValues`）。
   - PC 側承認待ち時は 6 桁の照合コードを表示。
   - **「Try Demo Mode」** ボタンを、接続前・接続中・承認待ち・再接続待ち・切断後のどの表示にも出す（ハブ未起動で全製品ビュー・30Hz モックバイナリメーターを検証可能）。押すと、登録済みの全製品を 1 つずつ並べた一覧（DEMO の印と Exit ボタン付き）が開く。
     - 接続の状態（`phase`）とデモの表示（`demo`）は別に持ち、デモ中も裏で接続・再接続を続ける。つながったら（`auth.ok`）、製品の画面を開いていてもデモを終えて一覧に戻り、ハブのプラグインに差し替えて「Connected to JmRemote Hub. Demo Mode has ended.」と通知する（`listNotice`）。
     - Exit では、そのときの接続の表示（照合コードや「Reconnecting…」、切断の理由）に戻る。
     - つながっていてプラグインが 1 つもない一覧にも、説明文の下に同じボタンを出す（枠線だけ、文字は `text.secondary`）。ここから始めたデモは接続のあとなので、Exit を押すまで続く（`enterDemoMode` の `untilExit`）。プラグインが現れても、ハブが切れてつながり直しても終わらない。その間に届いた `instances.list` は取っておき、Exit でその一覧を出す。デモ中の操作はハブに送らない（`isLive`）。
2. **インスタンス一覧画面 (`/instances`)**
   - 起動中の対応プラグイン一覧＋各カードに **Identify ボタン**（`ui.identify` で PC 側プラグイン枠を点滅）。ボタンは文字なしのアイコン（MUI の `FilterCenterFocus`）で、操作画面のヘッダーも同じ。
   - エフェクト（`bypassed` が付く製品。[02](02-protocol.md) §4.2）には **バイパスボタン**。Cubase と同じ、四角の上に横棒のアイコン（`design/components.tsx` の `BypassIcon`、ボタンは `core/components/BypassButton.tsx`）。切ってあるときはアイコンだけ、バイパス中は黄色い四角（`zeroColors.bypass`）の上で色を反転する。一覧では左からバイパス・Identify・Open の順、操作画面のヘッダーでは Identify の右。シンセと Synth-80 FX にはないが、一覧ではバイパスが左端なので Identify と Open の位置は全製品で縦に揃い、空いた幅はプリセット名に回る。幅 374px 以下ではカード内の間隔を詰め、359px 以下では製品アイコンを省いて、製品名が切れないようにする。Demo Mode でも効き、一覧と操作画面で状態が続く。
   - カードの左に製品のアイコン（`design/ProductIcon.tsx`。ハブの画面の Plugins も同じ画像）。元の画像は `assets/Icons/`、書き出しは `swift assets/make-product-icons.swift`（JUCE 8 製品の `cmake/icon.*` と `webui/public/favicon.ico` も同時に作る）。製品を足すときは `ProductIcon.tsx` にも足す（なければ同じ大きさの空白）。
   - カードは大きくプラグイン名、その下に小さく「トラック名 · フォーマット」、左端にトラック色の帯（`core/instanceLabel.ts`）。プラグイン内のニックネームがあればトラック名より優先する。トラック名が来ない（空の）ときは「(No Track Name #短縮 ID) · VST3」のように斜体で示す。短縮 ID はハブが振る番号で、ハブが動いている間は一意。長いインスタンス ID は出さない。同じプラグインを複数挿しても Identify なしで見分けられる。シンセはプラグイン名の右に、今のプリセット名を小さめの文字（プライマリテキストの色）で出す（ハブの画面の Plugins も同じ。長い名前は末尾を省略し、プラグイン名は縮めない）。スマホではプリセット名を角の少し丸い枠で囲み、タップすると、エディタを経ずにそのシンセのプリセットブラウザが開く（`selectInstance(id, { presets: true })`。ブラウザの ‹ はエディタへ、上の ← Back は一覧へ）。文字が小さいので、タップの範囲は上下左右に広げてある。
   - **並べ替え**: カードはボタン以外の全体がドラッグハンドル（右端に ≡ の印）。タッチは 200ms 押してから動かす（すぐ動かせば一覧のスクロール）、マウスは 5px 動かすと掴む、キーボードは ≡ にフォーカスして Space。離すと一覧はすぐその順になり、`instances.reorder` をハブへ送る。ハブが順番を保存して全スマホとハブの画面に同じ順で出す（ハブの画面の Plugins でも同じ操作で並べ替えられ、スマホが追従する。[09](09-hub-distribution.md) §3）。カードをタップしても開かない（開くのは Open ボタン）。部品は MixCompare のプレイリストと同じ dnd-kit（`@dnd-kit/core` 6 / `sortable` 10）。
   - 画面の外側の余白（12px とセーフエリアの大きい方）、ヘッダーの高さ、ヘッダーと本体の間は、一覧と操作画面で同じ（`core/components/screenPadding.ts`）。行き来しても位置がずれない。一覧のスクロール位置は、プラグインを開いて戻っても、接続が切れてつながり直しても残る（`core/listScroll.ts`）。Demo Mode の出入りでは先頭に戻る。
   - 一覧と操作画面の切り替えは横に滑らせる（開くと右から重なり、戻ると右へ抜ける。340ms）。プラグインが閉じて自動で一覧に戻るときも同じ。切り替えは `core/screenTransition.ts` の `switchScreen` を通し、動きは `index.css` の `html[data-screen]` に書く。ブラウザの View Transitions を使い、古い画面は絵として残るので、ストアはすぐに切り替えてよい。操作画面は大きさを測ってから中身を描くものが多いので、開くときは中身が描かれて値が届くまで（最長 250ms）滑り出しを待つ。View Transitions のないブラウザ（iOS 18 より前の Safari）では、新しい画面が短く滑り込むだけ。「視差効果を減らす」では動かさない。
   - シンセ（Synth-80・Synth81Z）のページの切り替えは、新しいページを下から重ねる（300ms。前のページはその場で薄くなる。SINGLE と PERFORMANCE の切り替えも同じ）。部品は `core/components/PageSlide.tsx` で、前のページは覆われるまで残し、滑っている間もタブを押せる。ここで View Transitions を使わないのは、動いている間 Safari がタップをすべて `body` に送り、タブが反応しなくなるため。ページは自分の枠の下端から出す（画面の下端まで通すと、iOS 26 の Safari がその色をツールバーに付けたままにする）。画面を開いたとき、画面ごと横に滑っている間、「視差効果を減らす」では動かさない。プリセットブラウザの開閉と UPPER / LOWER の切り替えは滑らせない。
   - 操作画面のヘッダーにも、製品名の横にトラック色の丸とトラック名（なければ「No Track Name #短縮 ID」。狭い画面でも番号は省略しない）を出す。
   - スマホ UI の文言は英語のみ（ADR-11）。DAW で名前を変えると `instances.list` の再送で追従する。
   - トラック色は `#rrggbb` の形のときだけ CSS に渡す（`design/TrackColorMark.tsx` の `safeTrackColor`）。
   - 遷移時に `instance.subscribe`、一覧へ戻る際に `instance.unsubscribe` を確実に送信。
3. **製品別コントロール画面 (`/instance/:id`)**
   - **ヘッダ（共通）**: 戻る、プラグイン名・ニックネーム、接続状態インジケータ、Identify、バイパス。
   - **ページ自体はスクロールしない**: body を画面に固定し（`position: fixed`）、#root は `overflow: clip`（スクロール箱にならない）。iOS で一覧とエディタを行き来しながら縦横を切り替えると、文書が上にずれたまま戻せず、ヘッダと戻るボタンが隠れることがあったため。回転・サイズ変更のたび（すぐ、次のフレーム、0.45 秒後）と画面の切り替えのたびに、残ったスクロールを 0 に戻す（`core/pageScroll.ts`）。
   - **操作中インスタンス消失時の挙動**: DAW 終了やプラグイン削除で対象がハブの一覧から消えたら、操作子を即ロックし、少し待って（0.8 秒。`CLOSED_GRACE_MS`）まだ消えたままなら自動で一覧に戻る（購読も解除）。通知は一覧に戻ってから出す（下のスナックバー「<プラグイン名> (<トラック>) was closed in the DAW.」。6 秒で消え、× でも閉じる。別のプラグインを開くと消える）。待つ間にまた一覧に載れば画面はそのまま。スマホがつなぎ直した直後は、ハブを再起動した場合などにプラグインのつなぎ直しが遅れるので、接続から 6 秒（`RECONNECT_GRACE_MS`）までは戻らずに待つ。
   - **MixCompare ビュー**: プラグイン版のウィンドウ（MixCompare の `webui/src/App.tsx`）をほぼそのまま再現する。上から順に:
     - プレイリスト（ファイル名は拡張子を薄く、長さは等幅。選択中は `primary.dark`。タップで `mixcompare.selectTrack`）。ファイルの追加・保存・クリア・並べ替えは PC 側の操作なので出さない。
     - トランスポート: トラック名と「現在時間 / 総時間」（ループ中はループ範囲も）、ループ範囲を重ねたシークバー（タップした位置へ。指を離したときに 1 回だけシークする）。シークと「In へ戻る」は `mixcompare.seek` コマンドで送る（同じ位置でも毎回効く）、ボタンはプラグインと同じく 1 段（前の曲 / 再生・一時停止 / 次の曲、Loop・In へ戻る・In・Out のグループ、Sync to Host。大きさと間隔もプラグインのまま。幅 380px 以下では間隔を数 px 詰め、370px を切る端末では Sync to Host だけ次の行に回る）。Sync to Host 中は再生・ループ・シークを無効にする（プラグインと同じ）。
     - HOST (DAW) / PLAYLIST 切替: プラグインと同じ画像（`products/mixcompare/assets`、スマホ向けに幅 1100px へ縮小）。タップで切り替え。プラグインと同じく上端がプレイリストのパネルに 4px 重なる。
     - フェーダーとメーター: 左右に HOST / PLAYLIST のゲインフェーダー（中央で -15dB の指数カーブ）、中央に 4 本のメーターと目盛り、Peak / RMS / Momentary の切替ボタン。Peak・RMS は L/R とピークホールド（タップでリセット）、Momentary は LKFS 1 本とプラグインのホールド値（タップで `mixcompare.meteringReset`）。フェーダーの値とホールド値は、プラグインと違って操作子・メーターの上に置く（指で隠れないように。他のビューも同じ）。バーとフェーダーのレールは上下の端が揃う。
     - Low Pass Filter: スイッチ、カットオフ値（タップで入力。`2k` / `800` など）、500Hz を中央にした対数スライダー。
     - ローパスフィルターまで常に全部を表示し、プレイリストが残りの高さを使って伸びる（行は 32px 固定）。プレイリストに 3 曲分（106px）も残らない低い画面のときだけ、プレイリストを 3 曲分に保ったまま全体がスクロールする（幅 375px なら高さ約 664px 未満）。
   - **TinyVU ビュー**: プラグイン版のウィンドウ（TinyVU の `webui/src/App.tsx`）をほぼそのまま再現する。
     - 上に Reference Level の箱（「Ref -18 dB ▲▼」）と Dark / Light のスイッチ（太陽 / 月）。どちらも指で扱える大きさにした。Ref は値を上下にドラッグ（10px で 1 dB、1 つのジェスチャー）、値をタップして入力（正の数は負として扱う。数字キーにマイナスがない端末のため）、▲ / ▼ で 1 dB ずつ。テーマはプラグインのパラメータなので、PC のメーターの配色も切り替わる。
     - メーターのパネル: モノラルのバスなら 1 つ、ステレオなら L / R の VU。ステレオは縦向きの画面でも常に横に並べる（プラグインのウィンドウは大きく見える方を選んで縦に積むことがある）。パネルはダイヤルの大きさに合わせ、画面の上下中央に置く（横向きで高さが足りないときは操作子の下に収める）。
     - ダイヤル・針・ピークランプはプラグインと同じ描画（`products/tinyvu/VuDial.tsx`）。プラグインは短い窓の RMS（dBFS）を送り、針の弾道（T99 = 0.35 秒の 2 次系）とピークランプ（+2 VU 以上で点灯、1 秒保持のあと 5 秒で消える）はスマホ側で同じ式で計算する（`products/tinyvu/vu.ts`）。ランプはタップでリセット（そのスマホの表示だけ。プラグインの各ウィンドウも自分の表示だけをリセットするのと同じ）。
   - **ZeroLimit ビュー**: プラグイン版のウィンドウ（ZeroLimit の `webui/src/App.tsx`）をほぼそのまま再現する。
     - 左に THRESHOLD、右に OUTPUT のフェーダー（-30..0 dB）、中央の上に ‹ Link ›。Link が ON のときは片方を動かすともう片方も同じだけ動く（指を置いたときの Output - Threshold を保つ。端に当たった側は止まる）。プラグインの Link はプラグインの画面（WebUI）が行っているので、スマホも同じ規則で自分で両方を動かす（1 つのジェスチャーとして送る）。プラグインの画面が開いていても、同じ値を書こうとするだけなので打ち消し合わない。
     - 中央は表示モード（`DISPLAY_MODE`）で切り替え。Metering: IN（L/R）・GR・OUT（L/R）のメーター（-30..0 dB。Momentary は -60..0 LKFS の 1 本）、バーの上にホールド値（タップでリセット）、下に Peak / RMS / Momentary のボタン。フェーダーの値も上（タイトルとレールの間）で、レール・バー・波形の上下の端が揃う（`ZERO_FADER_RAIL_TOP` / `ZERO_METER_BARS_TOP`）。Waveform: 波形（`core/zero/ZeroWaveformView`。右端が今、約 7 秒分。Threshold 超えは灰色、ゲインリダクションは点線から下へ赤）と、細い GR・OUT。Waveform に入るときはプラグインと同じくメーターを Peak に戻す。
     - 描画の負荷: THRESHOLD・OUTPUT のフェーダーはそれぞれ自分のパラメータだけを購読する（LINK と相手のフェーダーはドラッグを始めたときに `useParamAccess` で読み、動かす）。‹ Link › のボタン、波形の閾値線（`ThresholdWaveform`）も自分の分だけ。フェーダーを動かしても画面全体・メーター・下の操作は描き直さない。デモで測った 1 回の変化あたりの React の時間（開発ビルド、PC）: THRESHOLD のドラッグ 14.1 → 2.1 ms。
     - 下の枠: Metering / Waveform、Multi-band のスイッチと Bands（3 / 4 / 5）、Release（Auto のスイッチ、値をタップして入力、0.01〜1000 ms の対数スライダー。Multi-band のときは無効）。
     - メーターとフェーダーは画面の高さに合わせて伸びる（下の枠を除いた残り。最小 120px）。375×667 でもスクロールしない。
   - **ZeroComp ビュー**: 横向き（幅 600px 以上）はプラグイン版のウィンドウ（ZeroComp の `webui/src/App.tsx`）のまま。THRESHOLD・RATIO（1:1 が上の逆向き）・カーブとメーター（Waveform では波形と細い GR / OUT）・OUTPUT、下に 2 列（左: SC HPF・Knee・Mode、右: SC LPF・Attack・Release）。メーターの行は画面の高さに収まるように縮め、下の操作は縦にスクロールする。
     - 縦向きは組み直す: 1 段目に THRESHOLD・RATIO・カーブ（または波形）と Makeup、2 段目にメーター（IN / GR / OUT と Peak / RMS / Momentary）と OUTPUT、その下に横スライダーをすべて 1 列に積む（サイドチェーン ON なら SC HPF / SC LPF、Knee、Mode、Attack、Release）。下の操作を除いた残りの高さを、上の 2 段が半分ずつ分け合って伸びる。段の最小の高さ（見出しとボタンを含む）は幅で決まり、幅 390px のスマホで 196px と 202px（`portraitRows.ts`）。390×844 ではサイドチェーン ON でも Release まで収まり、それより低い画面（iPhone SE や、ブラウザのアドレスバーが出ているとき）は縦にスクロールする。
     - 上に Side-Chain（Off / On）と Metering / Waveform。カーブはプラグインと同じ静的カーブ（ソフトニー、Auto Makeup のぶん上にシフト）、点は今の入力レベル（メーター表示モードに合わせて Peak / RMS の大きい方、Momentary）。波形は ZeroComp の目盛り（-60..0 dB、-24 dB が中央）。
     - SC HPF / LPF は端で OFF（値の欄も OFF、slope の選択は無効）、互いを越えない（HPF ≤ LPF。片方が OFF なら制約なし）。slope はスマホの標準の選択（`<select>`）で選ぶ。
     - 描画の負荷: THRESHOLD・RATIO・OUTPUT のフェーダーはそれぞれ自分のパラメータだけを購読する（前はどれも 5 つを購読していて、1 本動かすと 3 本とも描き直していた）。カーブ・波形は描く元の 4 つ（THRESHOLD・RATIO・KNEE・AUTO MAKEUP）だけ。カーブ（`CurveGraph`）はキャンバス 2 枚で、グリッド・1:1・曲線・閾値はパラメータか大きさが変わったときだけ、入力の点は自分の層だけを毎フレーム描く。デモで測った 1 回の変化あたりの React の時間（開発ビルド、PC）: THRESHOLD 7.2 → 3.4 ms（波形表示のとき 7.8 → 2.9 ms）、Attack 3.9 → 2.2 ms。
   - **ZeroGate ビュー**: 並びは ZeroComp ビューと同じ（縦向きの組み直しも同じ `portraitRows.ts`）。違うところ:
     - Makeup の代わりに、カーブの下に Gate / Duck と、サイドチェーン ON のときだけ Listen（ON の間はオレンジ）。下の操作は、横向きが左に SC HPF・Range・Hysteresis・Knee、右に SC LPF・Attack・Hold・Release、縦向きがその順の 1 列。390×844 では、サイドチェーン OFF なら Release まで収まり、ON では縦にスクロールする。
     - THRESHOLD・メーター・カーブ・波形はどれも -80..0 dB の直線の目盛り（GR は 0〜80 dB）。THRESHOLD の一番下は OFF（「off」と打っても入る）、RATIO の一番下は ∞。Range は 0 が何もしない値なので、右端からつまみまでを塗る。
     - カーブは静的カーブ（Knee は効く側だけ）と、しきい値の点線、薄い点線の「閉じるレベル」（しきい値 − Hysteresis）。点は検波のレベル（`detectorDb`）と実際の GR なので、閉じている間は曲線の上、開いている間は 1:1 の線の上に来る。
     - 波形は `ZeroWaveformView` の `gate`: 処理後を水色のグラデーション、処理が掛かった所だけ処理前をその背景に灰色、GR をオレンジの線（Threshold の線から下へ、塗らない）で描く。
   - **ZeroStrip ビュー**: 上のカードにスロットのタブ 5 つと、出力のノブ・VU メーター（TinyVU の針を L | R。モノラルは 1 つ）・0 VU の基準値。その下に、開いているスロットのエフェクトを、単体の製品のビューと同じ画面で出す。
     - タブは `[● バイパス][名前][▼ エフェクトの選択]` で、並びも操作も Synth-80 FX と同じ（タップで開く、長押し（マウスは 5px のドラッグ）で並べ替え、▼ で Gate / Comp / EQ / Limit / Empty）。名前が短いので、どの幅でも 1 段に収まる（● と ▼ の幅と文字の大きさを、320px まで名前が欠けないように幅から決める。`tabSizes`）。
     - 縦向きはタブの下に出力の段、横向き（幅 600px 以上）は 1 段に並べる。
     - 開くスロットはスマホごと（プラグイン画面とは別）。落としたタブは、プラグインの返事を待たずにその場所に出す（`useStrip`。1.5 秒たっても返事と合わなければ戻す）。
     - 中の画面は `ZeroGatePanel` / `ZeroCompPanel` / `ZeroEqPanel` / `ZeroLimitPanel`（各製品のビューから `ControlScreen` を除いたもの）をそのまま使う。`InstancePart`（`core/instancePart.ts`）で囲むと、`useParam('THRESHOLD')` は `GATE1_THRESHOLD`、`useLevelFieldIndex().grDb` は `s1.grDb`、`useSpectrumReader()` はその EQ の分のスペクトラムを読む。囲まなければ、これまでどおり製品そのものの値。
     - 横向きは上のカードの分だけ低いので、Gate / Comp はフェーダーを、Limit はメーターを短くし（`extraChrome`）、EQ はグラフとノブの両方が入らないときだけ、∨ / ∧ で交互に出す（`takeTurns`）。
   - **ZeroEQ ビュー**: 横向き（幅 600px 以上）はプラグイン版のウィンドウのまま。上にスペクトラムのグラフとその右に出力メーター、下にバンドの列と OUTPUT。スマホの横向きは低いので、グラフを先に縮めて（最小 90px）バンドの列は削らない。
     - 縦向きは組み直す: 上段はグラフだけ（画面の残りの高さを使う。最小 150px）。下段は左に見出しの列（Gain / Freq / Q）を固定、11 バンドの列は横にスクロール、右に出力メーター（L / R、-30..0 dB）と OUTPUT を固定。
     - バンドの列は空いた幅を均等に分けて伸び、幅が足りないときは最小幅（48px）のまま横にスクロールする（横向きの 844px では 11 列がスクロールなしで並ぶ）。
     - グラフ: Pre / Post スペクトラム（-90..0 dB が全高、プラグインと同じ）、バンドごとの塗り、合成カーブ、バンドのノード。ノードをドラッグで周波数とゲイン（HP / LP は周波数だけ）、ダブルタップで ON / OFF、触ったバンドの列が見える位置までスクロールする。左上に ±3 / 6 / 12 / 24 / 32 dB、右上に Reset All（`zeroeq.resetAll`）と Spectrum（ANALYZER_MODE を Off ⇔ Pre+Post）。
     - バンドの列: 一番上がフィルターの形のアイコンの ON / OFF、その下に Gain・Freq・Q のノブ（HP / LP は Q の代わりにスロープの選択 6p〜48p）。列の幅が 58px 以上あるときだけ、Gain と Freq の値の右に単位（dB / Hz）を薄く出す（プラグインが幅の狭いときに単位を消すのと同じ。列ごとの幅で決めるのでコンテナクエリを使う）。
     - 描画の負荷（グラフ）: キャンバスを 3 枚重ね、それぞれ変わったときだけ描き直す。
       - グリッド（背景・dB と周波数の線・目盛りの文字）: 大きさと ±dB の範囲が変わったときだけ。
       - スペクトラム（Pre / Post）: 新しいスペクトラムが届いたフレームだけ（30 Hz）。線とバンドは描かない。ビンの x 座標とバイト値 → y の表（256 個）、塗りのグラデーションは大きさごとに一度だけ作る。
       - EQ（バンドの塗り・合成カーブ・ノード）: バンドのパラメータ・±dB・選んだバンド・大きさが変わったとき。パラメータは React を通さずに読む（`subscribeParamChanges` で変化を知り、次のアニメーションフレームで `ParamAccess.get` で読んで 1 回だけ描く。ドラッグ中に何度変わっても 1 フレーム 1 回）。応答は変わったバンドだけ計算し直し（バンドごとのキャッシュ）、合成カーブはその和。曲線の点は幅 1px に 1 点（160〜384 点）。
       - キャンバスは CSS ピクセルの最大 2 倍（3 倍の iPhone は描く画素が 56 % 減る）。グラフの箱は `contain: strict` で、毎フレームの描き直しがページの他の部分に及ばない。
     - 描画の負荷（React）: 画面全体はバンドのパラメータを購読しない。バンドの列は ON だけを、各ノブ（Gain・Freq・Q・スロープ）は自分のパラメータだけを購読する（`memo`）ので、ノブを回すとそのノブだけ、ノードを動かすとその Gain と Freq のノブだけが描き直される。OUTPUT のフェーダーも自分のパラメータだけ。デモで測った 1 回の変化あたりの React の時間（開発ビルド、PC）: ノードのドラッグ 19.9 → 2.3 ms、ノブ 23.4 → 1.3 ms。スペクトラム 1 フレームの描画（JS）0.33 → 0.08 ms。
     - ノブの段の開閉: グラフの右下（20k の目盛りの上）の ∨ / ∧ でノブの段を閉じる / 開く。閉じると下の段（縦向きはメーターと OUTPUT も、横向きは OUTPUT も）を隠し、グラフが残りの高さを全部使う。開閉はスマホに覚えておく（localStorage `jmremote.zeroeq.bandsOpen`）。
     - ノブの数値はノブの上に置く。円弧の開いた下側は空いているので、次の段をそこへ 5px 食い込ませて段を低くする（`ZeroKnob` の `bottomTrim`）。それ以上詰めると、数値が上のノブのものに見える。
     - ノードからのピンチで Q: ノードを 1 本の指で押さえたまま 2 本目の指を置くと、ノードの位置（周波数・ゲイン）は止まり、2 本の指の間隔で Q が変わる（`pinch.ts`）。つまむと Q が上がって細く、広げると下がって広く、間隔の比のとおり（間隔が倍で Q が半分）。HP / LP は Q の代わりにスロープを 1 段ずつ（間隔が 1.4 倍変わるごと。つまむと急、広げると緩やか。プラグインのホイールと同じ扱い）。2 本の指が同時に置かれてどちらもノードに乗っていないときは、2 本の中点から 56px 以内のノード。ピンチは begin / set / end のジェスチャー。片方の指を離すと、残った指はその位置からノードを動かす（指の位置へノードが跳ばない）。
   - **TestTone ビュー**: プラグイン版（450×265 のウィンドウ）の並びのまま、指で押しやすい大きさにした。1 行目にソース（Sine / Pink Noise）・チャンネル（L / R。モノラルのバスでは M だけ）・ON / OFF（ON は赤）。幅 560px 未満（縦向き）では ON / OFF を全幅の 2 行目に出す。その下に Frequency と Level：ラベルと値の欄（単位は欄の外）、スライダー（Frequency は 20 Hz〜20 kHz の対数、Level は -90〜0 dB）、プリセットのボタン 10 個（Frequency は 20 / 40 / 50 / 60 / 100 / 440 / 1k / 2k / 10k / 20k、Level は -40〜0）。値の欄は `1.5k` のような入力を受ける。Pink Noise のときは Frequency を無効にする。メーターはない。
   - **Synth-80 FX ビュー**: プラグインの FX ウィンドウの見た目をそのまま使う。ヘアライン加工の黒い金属パネル（`metalFaceplateSx`）に液晶パネル（`lcdPanelSx` のグラデーションと内側の影）をはめ込み、液晶の中に「● EFFECT CHAIN」（チェーン全体のバイパス）、エフェクトチェーン、選んだスロットのノブ、PATCH VOLUME。液晶の外（横向きは右、縦向きは下）に白い VOLUME フェーダーと出力メーター。色と寸法は Synth-80 の `lcd-colors.ts`・`surfaces.ts`・`Knob.tsx`・`EffectKnob.tsx`・`ParamFader.tsx`（白）・`LevelMeter.tsx` に合わせた（`products/synth80fx/lcd.ts` に写してある）。
     - チェーンはプラグインのタブと同じ形：左にバイパスの丸（点灯 = 有効）、エフェクト名、右に ▼（エフェクトの種類のメニュー。地色・文字色もプラグインのメニューと同じ）。選んだスロットは濃紺の塗り、バイパス中は薄く、Off は薄い文字。エフェクトの種類で色分けはしない。タブの間は液晶の文字色の線と → でつなぐ。スマホ（縦・横とも）とタブレットの縦向きでは 3 + 2 の 2 段に折り返す（タブレットの横向きは 1 段に 5 つ）。スマホの縦向きのように 3 つが通常の幅（96px）に入らないときは詰めた形にする：タブの間 10px、左の丸と ▼ を細く（18px・16px）、名前の文字は一番長い単語（Arpeggiator・Compressor）が 1 行に入る大きさ（8.5〜10.5px。390px 幅で約 9.4px）。スマホの横向きはタブを低く（32px）、段の間を狭く（12px）して、EFFECT ページがスクロールせずに収まるようにする（844×390）。それ以外の画面でも 5 つが 1 列に入らない幅なら同じように折り返し、線は右端から行の間を通って次の行の左へ戻る（ギター用マルチエフェクターのつなぎ方）。タップでスロットを選び、左の丸でバイパス（そのスロットも選ぶ。プラグインと同じ）、長押し（マウスは少し動かす）で掴んで並べ替え。
     - ノブはプラグインの Effect ノブと同じ描き方：上に大文字のラベル、240° の円弧（溝は半透明の黒、値は濃紺、太さ 5）、中心のあるノブ（EQ のゲイン、PATCH VOLUME）は真上から円弧を描き、上に ▼ の目印（中心にあるときだけ濃く）。値は Red Hat Mono の太字で、ラベルとノブの間に置く（プラグインはノブの下の切れ目に重ねる）。並びは幅いっぱいのグリッド（列の数は幅で決まり、ノブの大きさもマス目に合わせて 40〜62px）。上下のドラッグ（全範囲 200px、プラグインと同じ）、ダブルタップで既定値、値をタップして入力。選択肢のノブは段ごとに止まり、値の欄に選択肢の名前を打ってもよい。条件付きのノブ（Delay の Sync / Free の Time）は、プラグインと同じく条件が合うものだけを出す。空のスロットはプラグインと同じく「— slot n: Off —」。
     - ノブの欄は、エフェクトの種類によらず常に 8 個分の場所を取る（どのスロットも 8 個のパラメータを持つ）。列の数は幅だけで決め、1 マス 60px 以上取れれば 8 列（横向き。プラグインと同じ 1 行で、ラベルと値はプラグインと同じ 10px）、そうでなければ 4 列 × 2 行（縦向き）。足りない分は見えない空のマスで埋め、Off のスロットも同じ高さのまま中央に「— slot n: Off —」を出すので、エフェクトを切り替えてもレイアウトが動かない。
     - 金属パネルは中身の高さで上に詰め、液晶の上と下の余白を揃える（どちらも 12px）。横向きでは液晶を VOLUME の列と同じ高さに伸ばす（プラグインの画面と同じ）。
     - 縦向き（幅 600px 未満）は、液晶の右下を切り欠き、PATCH VOLUME（液晶の左下に残す）と VOLUME フェーダー・メーター（切り欠きの金属の上）を横に並べる。切り欠きは液晶の箱を `clip-path: path()`（測った大きさで角を丸めた L 字）で切り、切り口の縁は SVG で描く（CSS の枠は四角形にしか付かないため）。
     - 金属パネル: Synth-80 は明るい灰色のノイズを `background-blend-mode: soft-light` で #0b0b0b に重ねているが、iPadOS 18 の WebKit はこの合成を飛ばしてノイズをそのまま出すため白っぽくなった。スマホ版はノイズを最初から合成後の暗さで描く（同じ乱流ノイズを、soft-light(#0b0b0b, 灰色) を sRGB で計算した表で写す）。合成モードを使わず、Chrome で見比べて元と同じ見た目。
     - VOLUME はプラグインの白いフェーダー（灰色のレールに白い塗り、濃い灰色のつまみに白い中心線、レールの両側の目盛りと左の dB 表示。値と単位は、プラグインと違ってラベルとレールの間）。メーターはプラグインの色（底がシアン #4fc3f7、上で黄・赤、地は #161616）で、右に dB 表示。共通部品の `ZeroMeterBar` に色を渡せるようにした（Zero シリーズは今までどおり）。
     - 定義はプラグインから届く（`Synth80FxState.fxMeta`）。Demo Mode は JmRemote 独自の小さな定義（Digital Chorus / Delay / EQ / Reverb）で動く。
   - **Synth-80 ビュー（エディタ）**: 画面は「エディタ」と「プリセットブラウザ」の 2 つ。どのモードでも上にプラグインの PresetBar と同じ水色の PATCH バーがあり、パッチ名をタップするとプリセットブラウザに移る（ブラウザの左上の ‹ で戻る。編集中のトーンはそのまま）。バーの右は UPPER / LOWER TONE のタブで、パネルが編集するトーンを選ぶ（プラグインのタブと同じく、Whole では LOWER に取り消し線と「WHOLE MODE」。幅 600px 未満は「TONE」「MODE」を省く）。
     - **モードの切り替え**: PATCH バーに FULL / MOD / VCO / VCF / VCA / GLOBAL / EFFECT のタブ（幅 800px 以上はバーの右端、それより狭いとバーの 2 段目）。編集中のトーンとページは、ブラウザを開いて戻っても変わらない。
     - **ページ**（`editor/PageLayout.tsx`）: プラグインのセクションをいくつか、画面に合わせて並べ直して大きく描く。ページごとに縦向きと横向きの並び（セクションの行。各セクションの幅の割合と、操作子に要る最小幅をプラグインの px で）を持ち、その並びをプラグインの px の画面に置いてから、画面いっぱいまで拡大する（最大 2 倍。幅と、行の最小の高さ 210px の両方が入る倍率）。拡大したあとの余りは、フェーダーのレールが伸びるか、セクションが横に広がるかで埋まり、スクロールはしない。セクションの部品は Full モードと共有（`editor/sections.tsx`）で、ページでは操作子をセクションの幅に均等に配り、セレクタのボタンは列の高さの 1/5 以上を取る。
       - 行の高さは `grow` の比で分け、grow 1 の行が最小の高さ（ページごと 150〜340px）を下回らない倍率にする。
       - **MOD**（`editor/ModPage.tsx`）: LFO-1・VCO MOD・PWM。縦向きは LFO-1 と VCO MOD を 1 段目に並べ、PWM を 2 段目。横向きはプラグインと同じく 1 段に 3 つ。
       - **VCO**（`editor/pages.tsx`）: KEY FOLLOW・VCO-1・VCO-2・MIXER と SYNC（ページでは SYNC を独立したセクションにする）。縦向きは KEY FOLLOW・SYNC・MIXER、VCO-1、VCO-2 の 3 段。タブレットの横向きは 2 段（上に KEY FOLLOW・SYNC・MIXER、下に VCO-1・VCO-2）。スマホの横向きは 1 段（SYNC は VCO-1 と VCO-2 の間）。
       - **VCF**: HPF と VCF。縦向きは逆 L 字: HPF を左上、VCF の 1 行目（FREQ・RES・ENV SOURCE・ENV POL）をその右に置き、2 行目（ENV・LFO-1・KEY FOLLOW）は HPF の下まで全幅に広げる（`HpfVcfPortrait`）。1 行目はタイトルの帯の分だけ高くしてあり、HPF も含めてページのフェーダーはすべて同じ長さ。横向きは 1 段。VCF の 2 つの切り替えは、下の ENV フェーダー（量）と区別するため `ENV\nSOURCE`・`ENV\nPOL`（プラグインも同じ）。
       - **VCA**: VCA・DYNAMICS・ENV-1・ENV-2。縦向きは VCA と DYNAMICS、ENV-1、ENV-2 の 3 段。タブレットの横向きは 2 段（上に VCA・DYNAMICS、下に ENV-1・ENV-2）。スマホの横向きは 1 段。タブレットかどうかは、横向きのページの高さ（480px 以上。`TABLET_PAGE_MIN_H`）で決める。
       - **EFFECT**: Synth-80 FX ビューの金属パネル（`FxPanel`。液晶のチェーンと選んだスロット、PATCH VOLUME、VOLUME とメーター）をそのまま使い、EFFECT CHAIN の行の右に EFFECT LOCK を足す。
       - **GLOBAL**: MASTER〜MOD & AFTER TOUCH と、液晶の OVERSAMPLING / POLYPHONY。水色の帯で、Lower の暗転はしない（演奏系は編集中のトーン）。縦向きは 4 段（液晶は MOD & AFTER TOUCH の横で 2 つを縦に積む）、横向きはプラグインの演奏系の段を 2 段に。
       - 倍率の目安（ブラウザで確認）: 390×844 は MOD 1.35・VCO 1.18・VCF 1.32・VCA 1.18・GLOBAL 0.97、844×390 は 1.0〜1.13（GLOBAL 0.79）、1180×820 は 1.4〜2、820×1180 は 1.6〜2。
     - **フルモード**: プラグインのパネルをほぼそのまま並べ、指でスクロールしながら操作する（`products/synth80/editor/`）。行と列の比率はプラグインの `ToneEditorRows` と App.tsx の演奏系の段と同じで、上から LFO-1〜MIXER（VCO-1 と VCO-2 の境目に SYNC）、HPF〜ENV-2、MASTER〜MOD & AFTER TOUCH、液晶の段（エフェクトチェーン・選んだスロットのノブ・EFFECT LOCK・PATCH VOLUME・OVERSAMPLING・POLYPHONY）と金属の上の VOLUME とメーター。部品（セクションの帯、目盛り付きのフェーダー、240° のノブ、縦のセレクタ、波形の絵、SYNC / KNOB の切り替え、ADSR のグラフ）はプラグインの全サイズ時の見た目に合わせた。パネルの設計幅はプラグインの全サイズの窓と同じ 1240px（操作子をその大きさで描くため）。プラグインの grid と同じく、どのセクションも中身より狭くならない（1fr = minmax(auto, 1fr)）。それより広い画面（12.9 インチの iPad の横など）は全幅が見える。幅が 992px（設計幅の 8 割）以上 1240px 未満の画面（10 インチ級の iPad の横：10.9 インチで約 93 %、10.2 インチで約 85 %）はパネル全体を CSS の `transform: scale` で幅に合わせて縮め、横にはスクロールしない。それより狭い画面（スマホ、タブレットの縦）は全サイズのまま縦横にスクロールする。縮めたときも指の動きと操作子がずれないよう、フェーダー・ADSR・白い VOLUME フェーダーの計算は画面上の大きさ（`getBoundingClientRect`）で行い、エフェクトチェーンの並べ替え（dnd-kit）は移動量を縮小率で割り戻す。液晶の段は Synth-80 FX ビューの部品（`synth80fx/rack.tsx`）を共有する。
     - 指での操作: フェーダーはつまみ（周りの 40×44px）からだけ動き、レールの他の場所に触れるとパネルがスクロールする（なぞっただけで値が変わらない。マウスはレールをクリックしてそこへ飛べる）。ノブはその上から縦にドラッグ（200px で全範囲）。つまみ・ノブのダブルタップで既定値。ADSR のグラフは点の周り 34px からドラッグ。操作子のつかむところはどれも `touch-action: none` の HTML 要素で、操作中はパネルがスクロールしない（iOS Safari は SVG の図形の `touch-action` を見ないので、ADSR の点も HTML の箱でつかむ）。
     - 数値入力（プラグインの `ValueInputPopper`）: フェーダー・ノブの上の値をタップするか、つまみ・ノブを動かさずに 0.45 秒押し続けると、数値入力ボックスが開く（§3「数値入力ボックス」）。読み値と同じ書き方で打つと、プラグインが読んで（`param.parseText`）、スマホがその値を 1 回の操作として設定する（Whole モードでは上下の音色が一緒に動く。BALANCE のように向きが逆のノブは、表示どおりの値で打てばよい）。Synth-80 は右下の切り替えで MKS-80 のパネルの 0-100（整数。プラグインの既定と同じく最初はこちら。最後に選んだ方を覚える）と読み値の単位を選べる。
     - 読み値はプラグインの `displayText`（画面と同じ書き方。[02](02-protocol.md)）を最後の空白で値と単位に分けて出す。BALANCE は Upper が左（プラグインの既定のタブ順）なので、ノブと読み値を反転して出す。
     - Upper / Lower の同期はプラグインの画面（`toneMirror.ts`）と同じ: KEY MODE Whole のとき、演奏系（OCT SHIFT〜MOD & AFTER TOUCH の 13 個）の操作は両方のトーンに書き、Whole に切り替えると Upper の値を Lower に写す。トーンの LINK（エディタだけが知る状態）はスマホでは扱わない。Whole では Lower のトーンの段を暗くする（演奏系の段は暗くしない）。
     - 効かない設定は薄く出す（SPLIT POINT は Split-1 以外、BALANCE は Whole、UNISON DETUNE は Solo / Poly-1、LFO-2 RATE は SELECT が VCF）。
     - Demo Mode はエディタの全パラメータを持つ（`products/synth80/editorDemo.ts`。曲線は簡略化した近似）。
     - 描画の負荷: 操作子は自分のパラメータだけを購読する（`ParamRef` と `useParamRef`。1 本動かして段全体が描き直されない）。つまみの位置など毎フレーム変わる値は `sx` ではなく `style` に書く（emotion がフレームごとに CSS の規則を足して、ページ全体のスタイル計算をやり直させないため）。目盛りとラベルは memo。金属パネルの乱流ノイズ（SVG のフィルター）は最初に一度だけ画像に描いて CSS 変数 `--s80-brushed-noise` で使い（Synth-80 FX ビューも同じ）、スクロールする中身の側に塗る。手元の Chrome（開発ビルド）でフェーダー 1 回の動きの描き直しは約 100 ms → 約 6 ms。さらに、つまみと塗りは `top` / `height` ではなく `transform` で動かし（レイアウトが要らない）、読み値は大きさの決まった `contain: strict` の箱に入れ（値が変わってもその箱だけ）、目盛りは 1 本のフェーダーにつき 1 つの SVG で描き（ページの要素が約 4 割減）、パネルのボタンのリップルの層を外した。フェーダーとノブの中身は MUI の `sx` ではなく固定の style オブジェクトの素の要素で描き、ドラッグの値は 1 フレームに 1 回だけ反映する（`useFrameSetter`）。本番ビルドでフェーダー 1 回あたり React 約 0.7 ms、スタイル計算とレイアウト約 1 ms（手元の PC）。
   - **Synth-80 ビュー（プリセットブラウザ）**: プラグインのプリセットブラウザ（`components/PresetBrowser.tsx`）の部品と配色をそのまま使う（暗い面、水色の選択、オレンジの ★ とタグ、チップ・ピル・LOAD TO の 3 択・出どころの欄・行）。絞り込みの仕組み（出どころ × タグ × Key Mode × 検索語、チップの件数、同名の区別、出どころのフォルダ）は Synth-80 の `presetBrowserModel.ts` / `presetTags.ts` を移植し（`products/presetBrowser/model.ts`）、製品固有の語彙と規則はプラグインから届く `presetMeta` で決める。ブラウザの画面と部品は Synth81Z と共有する（`products/presetBrowser/`。下の Synth81Z ビュー）。
     - スマホ: 上に今のパッチ、その下に検索欄・絞り込みボタン（選んでいる数のバッジ）・Restore。Restore は縦横とも絞り込みボタンのすぐ右。検索欄は絞り込みボタンと 2 つだけで並べたときの約半分の幅で、プレースホルダーは出さない（虫眼鏡のアイコンだけ）。絞り込み（LOAD TO・TAG・MODE・出どころ）は右から出るドロワーにまとめ、一覧と検索は常に見えるようにする。一覧は 1 列、出どころの見出しは上に貼り付き、行は 44px。横向き（幅 600px 以上）は、今のパッチ・検索・絞り込み・Restore を 1 行に並べて一覧を広く取る（検索欄は 180px まで）。
     - タブレット（幅 700px 以上かつ高さ 560px 以上）: プラグインに近い並び。上の行に今のパッチ・検索（160px まで、プレースホルダーなし）・Restore、その下に TAG / MODE のチップ、MODE の行の右端に LOAD TO（幅 40px のボタンに 8px の小さい文字）、左に出どころの欄、右に段組みの一覧（列は下へ詰めてから右へ増え、横にスクロール）。
     - 行: タップで読み込み（LOAD TO が UPPER / LOWER のときは U / L でそのトーンを読み込む。Whole は L なし）、★ で付け外し、長押し（右クリック）で行のシート（★、タグの付け外し、フォルダ / 名前からの導出に戻す、置き場所と Key Mode / Assign）。読み込んだパッチは一覧で薄く色が付き、開いたときにその行までスクロールする。
     - Restore: ブラウザを開いたときに復帰ポイントを作り（`synth80.captureRestore`）、エディタに戻るか画面を閉じたら捨てる。別の音色を試すと押せる。
     - 絞り込み・LOAD TO・開いたフォルダはインスタンスごとにアプリの中で覚える（★・最近・今のパッチ・復帰ポイントはプラグインが持つ）。
     - Demo Mode は JmRemote 独自の架空のライブラリ（45 件）で動く。
   - **共有のプリセットブラウザ（`products/presetBrowser/`）**: Synth-80 と Synth81Z のプラグインのブラウザは同じ作り（同じ絞り込み・同じ部品）なので、スマホも 1 つの実装を共有する。製品は「一覧の出どころ」（`BrowserSource`：エントリ・★・最近・今の音色・復帰ポイント・コマンドの作り方）を渡して `useBrowserController` で操作をまとめ、`BrowserScreen` に色（`BrowserTheme`）と今の音色の見出しを渡す。色は CSS 変数（`--pb-accent` など）で、画面とドロワーの紙に `browserThemeSx` で入れる。LOAD TO と MODE のチップは Synth-80 だけ（`features`）。絞り込みなどの UI の状態は一覧ごと（`uiKey`）に覚える。
   - **Synth81Z ビュー（プリセットブラウザ）**: エディタの上の VOICE / PERF の名前をタップすると開く画面（‹ でエディタへ戻る）。共有のブラウザに、プラグインと同じ朱赤の選択（線と文字は明るい赤）と琥珀の ★ / タグ。今の音色の見出しは VOICE / PERF。ブラウザにモードの切り替えは置かない（エディタの上のタブで切り替える）。一覧は今のモードのもの（Single = Voice、Performance = Performance）で、絞り込みは Voice と Performance で別々に覚える（プラグインのブラウザと同じ）。復帰ポイントはモードごとで、モードを切り替えたら作り直す（`restoreEpoch`）。LOAD TO と MODE は無い。Demo Mode は架空の Voice 38 件・Performance 9 件。
   - **Synth81Z ビュー（エディタ：FULL モード）**: 上にプラグインの PresetBar と同じ朱赤のバー（SINGLE は VOICE、PERFORMANCE は PERF と今の名前。タップでプリセットブラウザ）と、SINGLE / PERFORMANCE のタブ（`synth81z.selectMode`）。その下にプラグインの画面を全幅 1388px（ウィンドウ 1420px の既定サイズの中身）でほぼそのまま並べる（`products/synth81z/editor/`）。
     - トグル（セレクタ・On/Off・液晶の 8 / 16 / 24 / 32 など）の角丸は、プラグインの MUI ToggleButtonGroup と同じく群の外側の角だけ 8px（`TOGGLE_RADIUS`。Synth-80 / FX と共通）。
     - 左の列（朱赤）: ALGORITHM（アルゴリズム図。各 OP の箱の右に周波数。タップで 8 つの図から選ぶ。選択画面は画面に収まるよう 4×2・8×1・2×4 のうち図がいちばん大きくなる並びを選び、スクロールしない。右に Feedback）、LFO（Wave Form・Sync・6 本のフェーダー・Amp Enable の OP1〜4）、下の段に MOD WHEEL・PORTAMENT（Mono/Poly・Porta Mode・Porta Time）・FUNCTION（Bend Range・Transpose・Hardware Params の OPEN）。OPEN はフット / ブレスの範囲、各 OP の EG Bias Sens、フットスイッチ（Sustain / Porta。`PORTAMENTO_FOOT_SWITCH` を反対に揃える）、Reverb Rate のダイアログ。
     - 右に OP1〜OP4 の行（白の操作子、OP ごとの枠と薄い地の色）と列の見出し。各行は OP 名のバー（On / Off）、波形 W1〜W8、周波数の欄と Ratio / Fixed、Fixed Range（Ratio のときは薄く表示）、Coarse、Fine、Detune、Output、Velocity Sens、EG（グラフの点をドラッグ、下に AR・D1R・D1L・D2R・RR のノブ）、EG Shift（OP1 は実機どおり Off 固定で薄く表示）、Rate / Level Scaling。行の左右にアルゴリズムの信号線（左に変調と OP4 の帰還、右にキャリアの出力）。
     - 周波数の欄（プラグインの FreqReadoutBox）: 上下のドラッグで、プラグインで修飾キー（Ctrl / Cmd / Shift）を押しながらドラッグしたときと同じく、実機が出せる次の値へ 1 つずつ動く（6px ごと）。COARSE と FINE を一緒に書く。整数比ずつ大きく動かすのは Coarse のフェーダー。
     - 下段: Synth-80 と共有の LCD 行（エフェクトチェーン・スロットのノブ・EFFECT LOCK・PATCH VOLUME）の右端に MASTER TUNE（横スライダー、つまみから動く、ダブルタップで 0、値のタップか長押しで数値入力。整数 -64..+63）と POLYPHONY（8 / 16 / 24 / 32）、右に VOLUME（-30〜+12 dB の目盛り）とメーター。
     - 数値入力: Synth-80 と同じ（フェーダー・ノブの値のタップか長押し。読み値の単位だけで、0-100 の切り替えは無い。プラグインと同じ）。周波数の欄（FULL・OP ページ）はタップか長押し、ALG ページはノブの上（横長の箱は横）の値のタップかノブの長押しで、比（Fixed のときは Hz。`1.76k` = 1760）を打つと、実機が出せるいちばん近い値に COARSE と FINE を書く（プラグインの `parseFreqEntry`）。ミキサーの値はプラグインにも数値入力が無いので無い。
     - 操作子・フェーダー・ノブ・セレクタは Synth-80 の部品（`synth80/editor/panel.tsx`）を使い、ラベルは Synth81Z のとおり大文字にしない（`mixedCaseLabels`）。スクロール箱（`ScaledPanel`：スマホは原寸でスクロール、幅 992px 以上の画面は横幅に縮小）と LCD 行（`EffectLcdRow`）は Synth-80 と共有する。12.9 インチ iPad の横（1366px）は約 97% で全体が 1 画面に収まり、10.9 インチの横は約 83%。
     - PERFORMANCE のとき: プラグインは音色エディタの代わりに 8 パートのミキサーを出し、パネルの音色パラメータは SINGLE のものなので、スマホは音色の欄の代わりに「パートはプラグインのミキサーで編集する・音色は SINGLE で」と案内する（エフェクトと VOLUME は両モード共通なので残す）。
     - アルゴリズム・周波数・EG の形・波形の計算はプラグインの `algorithms.ts` / `algorithmLayout.ts` / `flowLanes.ts` / `freqReadout.ts` / `freqEntry.ts` / `egShape.ts` / `opzWaveform.ts` を移した。各パラメータの実機の整数範囲は `params.ts` の `OP_RANGES` / `VOICE_RANGES`。
     - Demo Mode は 161 個のパラメータをプラグインと同じ読み値で持つ（アルゴリズム 5 の FM エレピ）。
   - **Synth81Z ビュー（エディタ：各ページ）**: 朱赤のバーにページのタブ FULL / ALG / LFO / OP1〜OP4 / GLOBAL / EFFECT（幅 800px 以上はバーと同じ行で、そのとき 1100px 未満は PERFORMANCE を PERF と略す。それより狭いと 2 行目に 9 つを等分）。ページは Synth-80 と同じ仕組み（`PageLayout`：プラグインの部品を並べ替え、画面いっぱいに拡大、スクロールしない）。
     - **ALG**（`editor/AlgPage.tsx`）: アルゴリズムを大きく描き、各 OP の箱の中に ON / OFF のスイッチと周波数のノブ（周波数の欄と同じドラッグ：上下で一番細かい刻み）と値。OFF の OP は薄くする。左上（縦向きは上）に ◀ ▶ と小さな図（タップで 8 つから選ぶ）、右に Feedback。ここだけ拡大せず画面の px で並べ、今のアルゴリズムで箱がいちばん大きくなる形を選ぶ（縦長の場所はノブが名前の下、横長は横、とても低い場所は 1 行）。どの画面でもスクロールしない。iPhone SE の横のように低くて 1 行 32px の箱が収まらない画面では、まず行の間と上下の余白を詰め、それでも足りないアルゴリズム 1 だけ箱も低くする（375px の高さで約 27px。`spacingFor`）。箱が横に 3 つ並ぶアルゴリズム 6・7 は 1 行の箱が入らないので、2 段の箱の中身を詰めて高さ 40px まで低くする（いちばん長い値「32.64 kHz」も入る）。低い画面では ◀ ▶ も、縦 1 列ではなく小さな図の下に横に並べる。タブレットでは ◀ ▶ と Feedback を 1.6 倍にする（CSS の zoom）。
     - **LFO**: LFO セクション。縦向きは 2 段（Wave Form・Sync・Speed・Delay・Amp Enable ／ 深さと感度の 4 本）、横向きはプラグインと同じ 1 段。
     - **OP1〜OP4**（`editor/opSections.tsx`）: 1 つの OP を OSCILLATOR（ON / OFF と SOLO、Wave Form、周波数の欄と Ratio / Fixed、Fixed Range、Coarse、Fine、Detune）・LEVEL（Output、Velocity Sens、Level Scaling）・ENVELOPE（EG のグラフと 5 つのノブ、EG Shift、Rate Scaling）の 3 つに分け、帯は OP の色。縦向きは 3 段、スマホの横向きは 1 段、タブレットの横向きは 2 段。
     - **SOLO**（`editor/solo.ts`）: プラグインの op-solo と同じ。状態を持たず ON / OFF だけで表す（その OP だけ ON で他が OFF ＝ソロ中）。ソロ中にもう一度押すと全 OP を ON に戻す（ソロ前の ON / OFF は戻さない）。別の OP を押すとソロが移る。書き込むのは変わる OP だけで、ON にする方を先に送る（全 OP が OFF の瞬間を作らない）。ソロ中は SOLO が OP の色で光る。
     - **GLOBAL**: MOD WHEEL・PORTAMENT・FUNCTION（Hardware Params を含む）と、液晶に MASTER TUNE と POLYPHONY。縦向きは 2 段、横向きは 1 段。
     - **EFFECT**: Synth-80 FX の金属パネル（`FxPanel`）に EFFECT LOCK と Synth81Z の VOLUME の範囲（-30〜+12 dB）。
     - PERFORMANCE のとき: ALG・LFO・OP のページは編集するものが無いので案内だけ（EFFECT ページは両方のモードで使える）。GLOBAL は案内と MASTER TUNE・POLYPHONY だけ。EFFECT はそのまま。
     - 描画の負荷: Algorithm と Feedback は、それを描く部品だけが `useParamSelect` で購読する（FULL は OP の行の左右の信号線 `OperatorLanes`、ALG ページは図 `LiveBoard`。Feedback は「0 より大きいか」だけ）。前は FULL の OP ブロック全体・ALG ページ全体が購読していて、Feedback を動かすたびに OP の 4 行（約 1150 部品）が描き直されていた。デモで測った 1 回動かすあたりの時間（開発ビルド、PC）: FULL 36〜41 → 1.6 ms、ALG 5.7〜6.7 → 1 ms。
   - **Synth81Z ビュー（PERFORMANCE：ミキサー）**（`products/synth81z/mixer/`）: PERFORMANCE のときは、ページのタブが MIXER / OPTION / EFFECT に替わる（SINGLE のページとは別に、開いていたページを覚える）。値はプラグインから届く `mixer`（[02](02-protocol.md)）、編集は `synth81z.editPart` / `editCommon` / `setSolo` / `stepPartVoice`（Performance の generation 付き）。ドラッグ中の送信は 40ms に間引き、送った値はプラグインの状態が追いつくまで（最長 1.5 秒）表示する（プラグインのミキサーと同じ）。
     - **MIXER**: プラグインの 8 パートのミキサー。各行に # ・M / S（Mute は琥珀、Solo は赤）・Voice（◀ 名前 ▶。編集済みは `*`）・Voices（Max Notes。polyphony を超えない、超過中は減らす方向だけ、超過は見出しとともにオレンジ）・Key Lo / Hi・Detune・Shift（上下ドラッグの読み出し箱。ダブルタップで既定値）・Pan / Volume（横フェーダー。ドラッグした分だけ動く）。幅 680px 未満は 1 パートを 2 行にし、列の見出しは出さずに各値の左にラベルを付ける。左端にパート番号と、その下に M / S（2 行ぶん）。1 行目は Voice・Pan・Vol、2 行目は Voices（右に /polyphony。超過中はオレンジ）・Lo・Hi・Det・Sft。実機の列も 1 行目に LFO、2 行目に Ch と µT（ラベル付き）。見出しの行は ＞ だけになる。Max Notes が 0 のパートは薄くする。行は余った高さを分け合う（タブレット）。
     - **パートの音色**: 音色名をタップすると Open Browser / From Single / Edit in Single のメニュー。Open Browser は SINGLE と同じ Voice のブラウザを「PART n」として開き（絞り込み・★・タグは SINGLE のブラウザと共通、Restore は無し、今のパートの音色に印）、タップした音色をパートに読み込んでミキサーへ戻る（`synth81z.loadPartVoice`）。From Single は SINGLE の音色を取り込む（`capturePartVoice`）。Edit in Single は確認してから SINGLE に切り替え、パートの音色を SINGLE の音色にする（`editPartVoiceInSingle`。SINGLE の音色は置き換わる）。◀ ▶ はライブラリ由来の音色だけ（`path` が null なら無効）。
     - 実機の列（LFO・Rcv Ch・µTune）はふだん隠し、見出しの一番上の「LFO · RCV CH · µTUNE ＞」で表示する。表示すると、ミキサーは画面の幅のまま、その右に列が増えて横スクロールで操作する（開いたときは右へスクロールして見せる）。＜ で隠す。LFO は Own / Off / LFO 1 / LFO 2 / Vib（実機の値を選ぶと先に Own を外す。プラグインと同じ）。
     - **OPTION**: プラグインの HARDWARE PARAMETERS。µ TUNE（Table、Key は Table 2〜5 のときだけ）・ASSIGN（Normal / Alternate）・MIDI（All / Multi）・EFFECT（Off / Delay / Pan / Chord と ↻（Retrigger）。Delay は Time・Pitch・Feedback・Level、Pan は Direction・Select・Range）。user 調律表・Chord 表・PC テーブルの編集はプラグインで行う（スマホは案内だけ）。
     - **EFFECT**: SINGLE と同じエフェクトのページ。
   - **Synth-80 / Synth81Z Performance View（Phase 3）**

---

## 3. タッチ操作 UX・WebSocket 同期ルール

- **WS 初期設定**: 生成直後に必ず **`ws.binaryType = "arraybuffer"`** を設定（デフォルト `"blob"` による非同期変換・GC 負荷・順序逆転を回避）。
- **誤ジェスチャー防止**:
  - ドラッグ操作子に `touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;`、ボタンに `touch-action: manipulation;` を適用。
  - Pointer Events（`setPointerCapture`）で統一し、開始時の **`activePointerId` を厳密照合**（マルチタッチ時の別指 `pointerup` 誤終了防止。鍵盤は `Map<pointerId, note>` で管理）。
- **数値入力ボックス**（`core/components/ValueEntryBox.tsx`。Synth-80・Synth-80 FX・Synth81Z）:
  - 画面全体で 1 つ。プラグインの `ValueInputPopper` と同じく、タップした値（長押しなら押さえた操作子）のすぐ下に出し、下に入らなければ上、どちらにも入らなければ入るいちばん下に置く。左右は画面の内側に収める。「画面」は visual viewport（キーボードが出ている間はその上の見えている部分）で、キーボードの出入り・回転のたびに置き直す。外側をタップすると何も変えずに閉じる。SET か Enter で確定し、読めない文字はボックスを閉じずに赤で知らせる。
  - 開き方: 値のタップ（ハンドラの中でボックスを描いて入力欄にフォーカスするので、iOS でもキーボードが出る）か、操作子を動かさずに 0.45 秒押し続ける（`useLongPress`。その時点でドラッグの操作を閉じ、指を離したときに入力欄にフォーカスする：iOS はタッチのイベントの中のフォーカスでないとキーボードを出さない）。押し続けたときはダブルタップに数えない。
  - 文字の読み方: パラメータの読み値はプラグインが読む（`param.parseText`、[02](02-protocol.md)）。スマホが自分で値にするもの（エフェクトのノブは fxMeta、PATCH VOLUME・VOLUME は dB、Synth-80 の 0-100、Synth81Z の周波数）は `parseEntryNumber`（数値、`k` = ×1000、後ろに単位を付けてもよい。プラグイン側の読み方と同じ規則）。Demo Mode は `param.parseText` に、デモの読み値を範囲全体で見て答える（`parseTextByReadout`。打った数値を表示する値の範囲の真ん中）。
  - キーボード: 0-100 は数字だけ、符号やラベルが無い値は数字と小数点、それ以外（負の値、ラベル）は文字も打てるキーボード。入力欄は 16px（iOS は小さい入力欄にフォーカスするとページを拡大する）。
  - コマンドの答えを待つ `requestCommand`（`command.result` を 5 秒まで待つ。切断・時間切れは `ok: false` で返し、例外は投げない）。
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
- **ディレクトリ構成**（2-D で分割済み）:

  ```
  web/src/
    App.tsx, main.tsx   スマホ UI のエントリ。接続フェーズで画面を選び、開いているインスタンスのビューをレジストリから引く
    protocol/           生成型（generated/）・受信ヘルパ・メーターのデコーダ。生成先のパスを固定するため core の外に置くが、core の一部として扱う
    core/               製品非依存。製品からは core/index.ts の公開分だけを使う
      store/            WS クライアント（接続・再接続・購読）、ジェスチャー（begin → rAF 間引きの set → end）、エコー抑制と trailing reconciliation、メーター受信、Demo Mode の駆動
      hooks.ts          useParam（begin / set / end / commit）・useActiveInstance・useInstanceState・useInvokeCommand・useRequestCommand（答えを待つ）・useParamAccess（購読せずに読む・動かす）・useParamSelect（パラメータから求めた値だけを購読し、その値が変わったときだけ再レンダする）・subscribeParamChanges（React の外の描画用）
      components/       TouchFader・ParamFader・LevelMeterCanvas・ControlScreen（共通ヘッダ＋消失バナー）
      zero/             Zero シリーズの操作子（製品ビューで共有）: ZeroVerticalFader・ZeroHorizontalSlider・ZeroMeterBar・ZeroMeterScale・useMeterHold / useMeterHoldText / useMeterValue・meterScale・frameCoalescer
      views/            ペアリング・インスタンス一覧・汎用ビュー
      demo/             Demo Mode の模擬インスタンスの型（`__tests__/` に、テストで使う汎用ビュー用の模擬インスタンス）
    products/
      registry.ts       pluginType → 製品ビュー。未登録の pluginType は汎用ビュー
      mixcompare/       専用ビュー・状態の読み取り・Demo データ
      presetBrowser/    Synth-80 / Synth81Z で共有するプリセットブラウザ（絞り込みの仕組み・UI の状態・画面）
      synth81z/editor/  Synth81Z のエディタ（操作子は synth80/editor の部品、スクロール箱と LCD 行も Synth-80 と共有）
  ```

- **製品の追加**: `src/products/<pluginType>/` にビューと Demo 用の `DemoInstance`（必須。デモの一覧に全製品を出すため）を作り、`registry.ts` の `PRODUCTS` に加える。製品側は WebSocket と store に直接触れない（Biome の `noRestrictedGlobals` / `noRestrictedImports` で禁止）。
- **汎用ビュー**: `instance.snapshot` のパラメータ記述から、宣言順に操作子を並べる。`float` → フェーダー（`displayText` を表示）、`bool` → トグル（0.5 以上で ON）、ラベルが 2 個以上の `enum` → ラベルごとのボタン（正規化値 = index / (個数 − 1)）、ラベルのない `enum` と未知の `kind` → フェーダー。操作は製品ビューと同じ core の begin / set / end を通る。
- **Zero シリーズの操作子（`core/zero/`）**: ZeroLimit で `ZeroGainReductionBar`（上から伸びる GR メーター、0〜30 dB）と `ZeroWaveformView`（波形、slice のリング `waveformRing.ts`。目盛りと範囲は引数）を追加し、ZeroComp で IN / GR / OUT のメーター一式を `ZeroIoMeterBlock` / `ZeroThinGrOut`（`ZeroIoMeters.tsx`）として共通化した（ZeroLimit・ZeroComp・ZeroGate は同じ名前のメーター項目を送る。範囲・目盛り・色の境目は `ZeroMeterRange` で渡す。省略時は -30 dB まで）。ZeroEQ で回転ノブ `ZeroKnob`（プラグインと同じ 240° の円弧）と、スペクトラムを読む `latestSpectrum()`（`meterTicker.ts`。製品のビューからは `useSpectrumReader()`）を足した。波形のように毎フレームのデータを漏らさず使う部品は `subscribeLevelFrames`（届いたフレームごと）で受け、描画は共通の rAF ループ（`subscribeMeterFrames`）で変化があったときだけ行う。 ZeroEQ / ZeroComp / ZeroLimit / ZeroGate / MixCompare の WebUI は同じ部品の系統（縦フェーダーの見た目、横スライダー、キャンバスのメーター）なので、製品ビューはここから組む。範囲・カーブ・目盛りは引数で渡す（MixCompare のメーターは -60..0dB で -24dB を中央、ZeroComp / Limit は -30..0dB で -15dB）。色は `zeroControlColors`（`design/tokens.ts`）。スマホ向けに操作だけ変えている:
  - 縦フェーダーは**相対ドラッグ**（触れただけでは値が飛ばない）、**ダブルタップで既定値**（プラグインの Ctrl+クリックの代わり）、値の欄をタップして入力（Synth-80 系の白いフェーダーと LCD のノブは、値のタップか長押しで数値入力ボックス。§3）。指が動くまで DAW のジェスチャーを始めないので、触れただけで空のオートメーションが残らない。
  - 横スライダーはタップした位置へ移る。つまみは常に表示（スマホにはホバーがない）。
  - ノブは上下のドラッグで回す（触れただけでは値が飛ばない）。`touch-action: pan-x` なので、ノブの上で横に指を動かすと列のスクロールになる。ダブルタップで既定値、値の欄をタップして入力。
  - メーターは 1 本の rAF ループ（`meterTicker`）で全部描き、ページが隠れている間は止める。数値表示は 100ms 以下に間引いて再描画する。
- **Zero シリーズの操作子の描画の負荷**（ZeroComp・ZeroLimit で見直し。ZeroGate も同じ部品。同じ部品を使う製品すべてに効く）:
  - `ZeroVerticalFader` / `ZeroHorizontalSlider`: 動く部分（つまみ・塗り）は位置をインラインの style で指定する（MUI の `sx` に値を入れると、値ごとに新しい CSS のルールが作られ、ドラッグのたびにスタイルの再計算が起きていた）。目盛り・レール・ラベルは `memo` で、値が変わっても描き直さない。ドラッグの値は 1 フレームに 1 回だけ反映する（`useFrameCoalescer`。120 Hz のタッチでも 1 フレームに 1 回の再レンダと送信）。指を離すときは残りを反映してからジェスチャーを終える。
  - `ZeroWaveformView`: キャンバス 3 枚。下は背景とグリッド（大きさが変わったときだけ）、中は波形（新しい slice が来たフレームだけ。グラデーションは大きさごと、赤は閾値ごとに一度だけ作り、包絡線のパスは 1 フレーム 1 回作って青と灰の両方で塗る）、上は dB の文字（ぼかしの影付きで重い）と閾値の点線（大きさと閾値が変わったときだけ）。箱は `contain: strict`。波形 1 フレームの描画（JS、デモ）: 0.17〜0.26 → 0.09〜0.12 ms。
  - `ZeroGainReductionBar`: 目盛りと文字（毎フレーム文字幅を測っていた）は大きさごとに一度だけ画像に描き、毎フレームはバーの上に重ねるだけ。グラデーションも一度だけ。
  - ホールド値（メーターの上の数字）: React の state にせず、`useMeterHoldText`（`HoldText`）が文字の要素に直接書く（表示が変わるときだけ）。メーターの列が値の変化で再レンダしない。
- **デザイン**: スマホ UI も `src/design/`（`zeroTheme`・`zero.css`・`Panel` / `SectionLabel` / `ProductHeader`）を使う。`src/index.css` にはスマホ固有の規則（`100dvh`・`overscroll-behavior`・タップハイライト）だけを置く。
- **型**: プロトコルの型は `protocol/schema/` から生成し、手書きしない（ADR-06）。
- **Lint / Format**: Biome（`bun run lint` = `biome check`、`bun run format` = `biome check --write`）。対象は `src/`（`admin/`・`design/`・生成型を除く）・`scripts/`・設定ファイル。
- **Secure Context ガード（§1）**: GritQL プラグイン `web/lint/no-secure-context-apis.grit` が、`src/` での `randomUUID` / `subtle` / `clipboard` / `wakeLock` / `serviceWorker` へのアクセス（`a.b`・`a['b']`・分割代入）をエラーにする。オブジェクト名を問わないので別名経由も検出する。プラグインが効いていることは Vitest（`src/core/__tests__/secureContextGuard.test.ts`）で確認する。

## 5. PoV マイルストーン（v1.1 時点の計画・参考）

> 本開発のフェーズと順序は [08-roadmap.md](08-roadmap.md) を正とする。下表は PoV 計画時の記録。

| Phase | スコープ | 成功基準 |
| :--- | :--- | :--- |
| **Phase 1（最小 PoV）** | `hub-core` + `hub-cli`（Rust）+ `jmremote-client`（自前 C++ WS + JUCE アダプタ）+ **MixCompare** + `jmremote-web`（接続・一覧・MixCompare UI・Demo Mode） | ・QR 読み取り → ハブ承認 → MixCompare を遅延感なく双方向操作できる<br>・`MeterSnapshot` 共有で Editor と Remote のメーターが競合しない<br>・DAW オートメーション正常記録・オーディオドロップアウトゼロ・iOS スリープ復帰後に自動再接続 |
| **Phase 2** | **ZeroEQ / ZeroComp / ZeroLimit** 統合 + Binary FrameType `2`（スペクトラム）+ 必要に応じ `hub-tauri`（トレイ常駐・ネイティブ承認 UI） | ・複数プラグイン同時起動時に 1 画面から切替・Identify できる<br>・ZeroEQ の 256-bin スペクトラムが 20–30Hz で滑らかに描画される |
| **Phase 3** | `IPlug2Adapter` + **Synth-80 / Synth81Z** 統合（Performance View + 簡易 MIDI） | ・`SPVFD` ミラー同期、`mIdleReady` 遵守、`scan-native-licenses.ts` 通過 |
| **Phase 4（任意）** | **Capacitor ラップ**（mDNS 自動検出、KeepAwake、Haptics、証明書ピニング `wss://`、TestFlight） | ・PoV の手応え次第で判断 |
