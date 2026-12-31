/* eslint-disable */
/**
 * GENERATED FILE — DO NOT EDIT.
 *
 * Source:     protocol/schema/messages.schema.json (JmRemote protocol v1, single source of truth)
 * Regenerate: cd web && bun run gen:protocol
 *
 * A Vitest test fails when this file is out of date with the schema.
 */

/**
 * /plugin 上でプラグインが送るメッセージ。
 */
export type PluginToHubMessage =
  | PluginRegisterMessage
  | ParamUpdateMessage
  | StateUpdateMessage
  | TrackUpdateMessage
  | CommandResultMessage
  | SysPingMessage;
/**
 * プロトコルのメジャーバージョン。互換性ルールは docs/02-protocol.md §7。
 */
export type ProtocolVersion = 1;
/**
 * 送信側が付ける要求 ID。command.invoke / command.result の対応付けと sys.ping の応答照合に使う。
 */
export type MessageId = string;
/**
 * 送信時刻（Unix epoch ミリ秒）。参考情報で、受信側は順序判定に使わない。
 */
export type Timestamp = number;
/**
 * 256-bit CSPRNG トークンの 16 進表記（64 文字）。
 */
export type Token256 = string;
/**
 * プラグインインスタンスの UUID（プラグインが生成）。
 */
export type InstanceId = string;
/**
 * DAW のトラック色。小文字 16 進の #rrggbb（アルファは持たない）。DAW が色を伝えないときはフィールドごと省く。
 */
export type TrackColor = string;
/**
 * パラメータ ID（JUCE の paramID / iPlug2 の固定 ID 文字列）。
 */
export type ParamId = string;
/**
 * 正規化値 [0.0, 1.0]。NaN / Infinity は JSON で表現できず、受信側は範囲外も破棄する。
 */
export type NormalizedValue = number;
/**
 * ハブが認証済みスマホ接続に割り当てる ID。
 */
export type ClientId = string;
export type ErrorCode =
  | 'AUTH_REQUIRED'
  | 'AUTH_INVALID'
  | 'AUTH_REJECTED'
  | 'SESSION_CONFLICT'
  | 'INSTANCE_NOT_FOUND'
  | 'COMMAND_FORBIDDEN'
  | 'RATE_LIMITED'
  | 'INVALID_PAYLOAD';
/**
 * /plugin 上でハブが送るメッセージ。
 */
export type HubToPluginMessage =
  | PluginRegisterAckMessage
  | ParamBeginMessage
  | HubParamSetMessage
  | ParamEndMessage
  | MeterControlMessage
  | CommandInvokeMessage
  | SysPongMessage
  | SysErrorMessage;
/**
 * ハブが 1 から単調増加で採番する uint32（再利用しない）。バイナリフレームのヘッダに入る。
 */
export type InstanceShortId = number;
/**
 * ハブの永続 ID。
 */
export type HubId = string;
export type CommandInvokePayload =
  | IdentifyCommand
  | ParamParseTextCommand
  | MixCompareSelectTrackCommand
  | MixCompareMeteringResetCommand
  | MixCompareSeekCommand
  | ZeroEqResetAllCommand
  | Synth80LoadPatchCommand
  | Synth80LoadToneCommand
  | Synth80SetFavoriteCommand
  | Synth80AddRecentCommand
  | Synth80CaptureRestoreCommand
  | Synth80RestoreCommand
  | Synth80DiscardRestoreCommand
  | Synth80SetNavScopeCommand
  | Synth80SetTagsCommand
  | Synth81ZSelectModeCommand
  | Synth81ZLoadPresetCommand
  | Synth81ZSetFavoriteCommand
  | Synth81ZAddRecentCommand
  | Synth81ZCaptureRestoreCommand
  | Synth81ZRestoreCommand
  | Synth81ZDiscardRestoreCommand
  | Synth81ZSetNavScopeCommand
  | Synth81ZSetTagsCommand
  | Synth81ZEditPartCommand
  | Synth81ZEditCommonCommand
  | Synth81ZSetSoloCommand
  | Synth81ZStepPartVoiceCommand
  | Synth81ZLoadPartVoiceCommand
  | Synth81ZCapturePartVoiceCommand
  | Synth81ZEditPartVoiceInSingleCommand
  | ZeroStripInsertEffectCommand
  | ZeroStripMoveSlotCommand
  | ZeroStripResetEqCommand;
/**
 * Synth-80 のプリセットのライブラリ相対パス（例 "- valsound/Bass/BS_Big01.80p"）。組み込み Init は "builtin:init"。プラグインがライブラリの外を指すパスを拒む。
 */
export type Synth80PatchPath = string;
/**
 * Synth81Z のプリセットの種類。voice = .81v（SINGLE の音色）、performance = .81p。
 */
export type Synth81ZPresetKind = 'voice' | 'performance';
/**
 * Synth81Z のプリセットのライブラリ相対パス（Voices / Performances の下。例 "- Saif Sameer/Bass/Grudger.81v"）。組み込みは Voice の Init が "builtin:init"、Performance の Init が "- Initialize/Init SINGLE.81p"。プラグインがライブラリの外を指すパスを拒む。
 */
export type Synth81ZPresetPath = string;
/**
 * /client 上でスマホが送るメッセージ。
 */
export type ClientToHubMessage =
  | AuthHelloMessage
  | SysPingMessage
  | InstanceSubscribeMessage
  | InstanceUnsubscribeMessage
  | InstancesReorderMessage
  | ParamBeginMessage
  | ClientParamSetMessage
  | ParamEndMessage
  | CommandInvokeMessage;
/**
 * pairToken と一緒に送る端末の公開鍵。照合コードはこの鍵とハブの乱数から計算する。
 */
export type Ed25519PublicKey = string;
/**
 * 覚えた端末の ID（deviceSignature と一緒に送る）。
 */
export type DeviceId = string;
/**
 * "jmremote-auth-v1" ‖ 0 ‖ hubId ‖ 0 ‖ deviceId ‖ 0 ‖ challenge への Ed25519 署名。
 */
export type Ed25519Signature = string;
/**
 * /client 上でハブが送るメッセージ。
 */
export type HubToClientMessage =
  | AuthChallengeMessage
  | AuthPendingMessage
  | AuthOkMessage
  | SysErrorMessage
  | SysPongMessage
  | InstancesListMessage
  | InstanceSnapshotMessage
  | ParamUpdateMessage
  | StateUpdateMessage
  | CommandResultMessage;
/**
 * 256-bit CSPRNG トークンの 16 進表記（64 文字）。
 */
export type Token2561 = string;
/**
 * 256-bit CSPRNG トークンの 16 進表記（64 文字）。
 */
export type Token2562 = string;
/**
 * 256-bit CSPRNG トークンの 16 進表記（64 文字）。
 */
export type Token2563 = string;
/**
 * PC 側で「この端末を覚える」を選んで承認したときだけ付く。以後この ID と署名で再接続する。
 */
export type DeviceId1 = string;
/**
 * 覚えた端末の ID（ハブが発行）。"dev-" + 16 バイトの乱数の 16 進表記。
 */
export type DeviceId2 = string;
/**
 * 端末の Ed25519 公開鍵（32 バイト）の 16 進表記。秘密鍵はスマホから出ない。
 */
export type Ed25519PublicKey1 = string;
/**
 * Ed25519 署名（64 バイト）の 16 進表記。
 */
export type Ed25519Signature1 = string;
/**
 * JmRemote プロトコル v1 の唯一の正（ADR-06）。チャネルと方向ごとの共用体は definitions の *ToHubMessage / Hub*Message を参照する。
 */
export type JmRemoteProtocolV1 =
  PluginToHubMessage | HubToPluginMessage | ClientToHubMessage | HubToClientMessage;

/**
 * Generator-only index (not a wire message): the message union sent on each channel. Keys match the protocol/fixtures/{valid,invalid}/<channel>/ directories.
 */
export interface ProtocolChannels {
  'plugin-to-hub': PluginToHubMessage;
  'hub-to-plugin': HubToPluginMessage;
  'client-to-hub': ClientToHubMessage;
  'hub-to-client': HubToClientMessage;
}
/**
 * Plugin → Hub。接続後 5 秒以内に送る。
 */
export interface PluginRegisterMessage {
  v: ProtocolVersion;
  type: 'plugin.register';
  id?: MessageId;
  ts?: Timestamp;
  payload: PluginRegisterPayload;
}
export interface PluginRegisterPayload {
  minV: number;
  maxV: number;
  localSecret: Token256;
  instanceId: InstanceId;
  pluginType: string;
  pluginName: string;
  pluginVersion: string;
  schemaHash: string;
  format: string;
  /**
   * DAW のトラック名。不明なら空文字列。登録後の変化は track.update で伝える。
   */
  trackName: string;
  trackColor?: TrackColor;
  nickname: string;
  /**
   * @maxItems 32
   */
  capabilities: string[];
  meterLayout: MeterLayout;
  /**
   * @maxItems 1024
   */
  params: ParamDescriptor[];
  initialState: JsonObject;
}
export interface MeterLayout {
  /**
   * FrameType 1 の float32 配列の各要素の意味（順序どおり）。
   *
   * @maxItems 256
   */
  levelFields: string[];
  spectrumBins: number;
}
/**
 * パラメータの静的定義と現在値。数値は正規化値（value / defaultNorm）と実値（minReal / maxReal）をフィールド名で分ける。
 */
export interface ParamDescriptor {
  id: ParamId;
  name: string;
  kind: 'float' | 'bool' | 'enum';
  /**
   * 実値の最小（kind=float のとき）。
   */
  minReal?: number;
  /**
   * 実値の最大（kind=float のとき）。
   */
  maxReal?: number;
  defaultNorm: NormalizedValue;
  value: NormalizedValue;
  unit?: string;
  /**
   * @maxItems 128
   */
  labels?: string[];
  displayText: string;
}
/**
 * 任意の JSON オブジェクト。
 */
export interface JsonObject {
  [k: string]: unknown;
}
/**
 * Plugin → Hub → Client。
 */
export interface ParamUpdateMessage {
  v: ProtocolVersion;
  type: 'param.update';
  id?: MessageId;
  ts?: Timestamp;
  payload: ParamUpdatePayload;
}
export interface ParamUpdatePayload {
  instanceId: InstanceId;
  /**
   * 変更がスマホ操作に由来するとき、その clientId（エコーバック抑制用）。DAW / PC 由来なら省略。
   */
  originClientId?: ClientId;
  /**
   * @minItems 1
   * @maxItems 512
   */
  changes: ParamValue[];
}
/**
 * パラメータの現在値（更新通知・コンパクトなスナップショット用）。
 */
export interface ParamValue {
  id: ParamId;
  value: NormalizedValue;
  displayText?: string;
}
/**
 * Plugin → Hub → Client。
 */
export interface StateUpdateMessage {
  v: ProtocolVersion;
  type: 'state.update';
  id?: MessageId;
  ts?: Timestamp;
  payload: StateUpdatePayload;
}
/**
 * 製品固有の構造化状態の差分。ハブは現在の状態へトップレベルのキー単位で上書きマージする。中身の形は製品ごとの State 定義（MixCompare は MixCompareState、常に全フィールドを送る）。
 */
export interface StateUpdatePayload {
  instanceId: InstanceId;
  patch: JsonObject;
}
/**
 * Plugin → Hub。トラック名・色が変わったとき（DAW での名前変更など）に送る。ハブは instances.list を配り直す。知らないハブは無視する（docs/02 §7）。
 */
export interface TrackUpdateMessage {
  v: ProtocolVersion;
  type: 'track.update';
  id?: MessageId;
  ts?: Timestamp;
  payload: TrackUpdatePayload;
}
/**
 * DAW から届いたトラック情報（名前・色）の全置き換え。省いた trackColor は「色なし」を意味する。
 */
export interface TrackUpdatePayload {
  instanceId: InstanceId;
  trackName: string;
  trackColor?: TrackColor;
}
/**
 * Plugin → Hub → Client。id は command.invoke と同じ。
 */
export interface CommandResultMessage {
  v: ProtocolVersion;
  type: 'command.result';
  id: MessageId;
  ts?: Timestamp;
  payload: CommandResultPayload;
}
export interface CommandResultPayload {
  ok: boolean;
  data?: JsonObject;
  error?: ErrorCode;
}
/**
 * アプリ層ハートビート（5 秒間隔）。
 */
export interface SysPingMessage {
  v: ProtocolVersion;
  type: 'sys.ping';
  id?: MessageId;
  ts?: Timestamp;
  payload: EmptyObject;
}
export interface EmptyObject {}
/**
 * Hub → Plugin。
 */
export interface PluginRegisterAckMessage {
  v: ProtocolVersion;
  type: 'plugin.register.ack';
  id?: MessageId;
  ts?: Timestamp;
  payload: PluginRegisterAckPayload;
}
export interface PluginRegisterAckPayload {
  instanceId: InstanceId;
  instanceShortId: InstanceShortId;
  hubId: HubId;
}
/**
 * Client → Hub、および Hub → Plugin（参照カウント 0→1 のときだけ）。
 */
export interface ParamBeginMessage {
  v: ProtocolVersion;
  type: 'param.begin';
  id?: MessageId;
  ts?: Timestamp;
  payload: ParamGesturePayload;
}
/**
 * param.begin / param.end の共通形。
 */
export interface ParamGesturePayload {
  instanceId: InstanceId;
  paramId: ParamId;
}
/**
 * Hub → Plugin。
 */
export interface HubParamSetMessage {
  v: ProtocolVersion;
  type: 'param.set';
  id?: MessageId;
  ts?: Timestamp;
  payload: HubParamSetPayload;
}
/**
 * ハブがスマホの param.set をプラグインへ転送するときの形。
 */
export interface HubParamSetPayload {
  instanceId: InstanceId;
  paramId: ParamId;
  value: NormalizedValue;
  originClientId: ClientId;
}
/**
 * Client → Hub、および Hub → Plugin（参照カウント 1→0 のときだけ）。
 */
export interface ParamEndMessage {
  v: ProtocolVersion;
  type: 'param.end';
  id?: MessageId;
  ts?: Timestamp;
  payload: ParamGesturePayload;
}
/**
 * Hub → Plugin。購読数 0→1 で enabled=true、1→0 で false。
 */
export interface MeterControlMessage {
  v: ProtocolVersion;
  type: 'meter.control';
  id?: MessageId;
  ts?: Timestamp;
  payload: MeterControlPayload;
}
export interface MeterControlPayload {
  instanceId: InstanceId;
  enabled: boolean;
  hz: number;
}
/**
 * Client → Hub → Plugin。id 必須（結果の対応付け）。
 */
export interface CommandInvokeMessage {
  v: ProtocolVersion;
  type: 'command.invoke';
  id: MessageId;
  ts?: Timestamp;
  payload: CommandInvokePayload;
}
/**
 * 共通: PC 側プラグイン UI の枠を点滅させてインスタンスを見分ける。
 */
export interface IdentifyCommand {
  instanceId: InstanceId;
  command: 'ui.identify';
  args: EmptyObject;
}
/**
 * 共通: 数値入力ボックスに打ち込んだ文字を、プラグインが自分の読み値の書き方で normalized（0..1）に直して返す。値は変えない（スマホが param.begin / set / end で設定する。Whole モードの連動などはスマホ側の操作子のまま）。text は読み値と同じ書き方（単位は省略可、4k = 4000、ラベルのパラメータはラベル）。結果の data は {value}。読めなければ ok: false。
 */
export interface ParamParseTextCommand {
  instanceId: InstanceId;
  command: 'param.parseText';
  args: ParamParseTextArgs;
}
export interface ParamParseTextArgs {
  paramId: ParamId;
  text: string;
}
/**
 * MixCompare: プレイリストのトラックを選択する。
 */
export interface MixCompareSelectTrackCommand {
  instanceId: InstanceId;
  command: 'mixcompare.selectTrack';
  args: MixCompareSelectTrackArgs;
}
export interface MixCompareSelectTrackArgs {
  trackId: string;
}
/**
 * MixCompare: メーターのホールド値をリセットする。
 */
export interface MixCompareMeteringResetCommand {
  instanceId: InstanceId;
  command: 'mixcompare.meteringReset';
  args: MixCompareMeteringResetArgs;
}
export interface MixCompareMeteringResetArgs {
  /**
   * 省略時は両方をリセット。
   */
  type?: 'momentary' | 'peak';
}
/**
 * MixCompare: 再生位置を秒で指定してシークする。同じ位置でも毎回シークする（シーク用パラメータは値が変わったときしか動かないため、ボタン操作はこちらを使う）。Sync to Host 中はプラグインが無視する。
 */
export interface MixCompareSeekCommand {
  instanceId: InstanceId;
  command: 'mixcompare.seek';
  args: MixCompareSeekArgs;
}
export interface MixCompareSeekArgs {
  /**
   * 秒。曲の長さを超える値はプラグインが曲の長さに丸める。
   */
  positionSec: number;
}
/**
 * ZeroEQ: 全 11 バンドを既定値に戻す（ON/OFF・周波数・ゲイン・Q・スロープ。プラグイン画面の Reset All と同じ）。
 */
export interface ZeroEqResetAllCommand {
  instanceId: InstanceId;
  command: 'zeroeq.resetAll';
  args: EmptyObject;
}
/**
 * Synth-80: パッチを読み込む（エディタのブラウザでの読み込みと同じ）。
 */
export interface Synth80LoadPatchCommand {
  instanceId: InstanceId;
  command: 'synth80.loadPatch';
  args: Synth80LoadPatchArgs;
}
export interface Synth80LoadPatchArgs {
  path: Synth80PatchPath;
}
/**
 * Synth-80: パッチの Upper / Lower のトーン（source）を、今の音色の slot に読み込む（ブラウザの LOAD TO: UPPER / LOWER）。
 */
export interface Synth80LoadToneCommand {
  instanceId: InstanceId;
  command: 'synth80.loadTone';
  args: Synth80LoadToneArgs;
}
export interface Synth80LoadToneArgs {
  path: Synth80PatchPath;
  source: 'upper' | 'lower';
  slot: 'upper' | 'lower';
}
/**
 * Synth-80: ★ を付ける / 外す（全インスタンス共通の設定に保存）。
 */
export interface Synth80SetFavoriteCommand {
  instanceId: InstanceId;
  command: 'synth80.setFavorite';
  args: Synth80SetFavoriteArgs;
}
export interface Synth80SetFavoriteArgs {
  path: Synth80PatchPath;
  favorite: boolean;
}
/**
 * Synth-80: 「最近」の先頭に入れる（スマホで読み込んだパッチが 15 秒そのままだったとき。エディタの recentTracker と同じ）。
 */
export interface Synth80AddRecentCommand {
  instanceId: InstanceId;
  command: 'synth80.addRecent';
  args: Synth80AddRecentArgs;
}
export interface Synth80AddRecentArgs {
  path: Synth80PatchPath;
}
/**
 * Synth-80: 今の音色（未保存の編集を含む）をスマホの復帰ポイントにする。
 */
export interface Synth80CaptureRestoreCommand {
  instanceId: InstanceId;
  command: 'synth80.captureRestore';
  args: EmptyObject;
}
/**
 * Synth-80: スマホの復帰ポイントの音色に戻す（復帰ポイントは残る）。
 */
export interface Synth80RestoreCommand {
  instanceId: InstanceId;
  command: 'synth80.restore';
  args: EmptyObject;
}
/**
 * Synth-80: スマホの復帰ポイントを捨てる。
 */
export interface Synth80DiscardRestoreCommand {
  instanceId: InstanceId;
  command: 'synth80.discardRestore';
  args: EmptyObject;
}
/**
 * Synth-80: ◀▶ と MIDI CC でパッチを巡回する範囲（絞り込み結果の並び）。null で解除。
 */
export interface Synth80SetNavScopeCommand {
  instanceId: InstanceId;
  command: 'synth80.setNavScope';
  args: Synth80SetNavScopeArgs;
}
export interface Synth80SetNavScopeArgs {
  paths: Synth80PatchPath[] | null;
}
/**
 * Synth-80: プリセットのタグ（ファイルの meta.tags）を書き換える。null はキーを外してフォルダ名 / 接頭辞からの導出に戻す。組み込みと読み取り専用は拒む。
 */
export interface Synth80SetTagsCommand {
  instanceId: InstanceId;
  command: 'synth80.setTags';
  args: Synth80SetTagsArgs;
}
export interface Synth80SetTagsArgs {
  path: Synth80PatchPath;
  tags: string[] | null;
}
/**
 * Synth81Z: PresetBar の SINGLE / PERFORMANCE タブ（エディタのタブと同じ。保持中の Performance を戻す / Single に戻す）。
 */
export interface Synth81ZSelectModeCommand {
  instanceId: InstanceId;
  command: 'synth81z.selectMode';
  args: Synth81ZSelectModeArgs;
}
export interface Synth81ZSelectModeArgs {
  mode: 'single' | 'performance';
}
/**
 * Synth81Z: プリセットを読み込む（エディタのブラウザでの読み込みと同じ。performance を読むと PERFORMANCE になる）。
 */
export interface Synth81ZLoadPresetCommand {
  instanceId: InstanceId;
  command: 'synth81z.loadPreset';
  args: Synth81ZLoadPresetArgs;
}
export interface Synth81ZLoadPresetArgs {
  kind: Synth81ZPresetKind;
  path: Synth81ZPresetPath;
}
/**
 * Synth81Z: ★ を付ける / 外す（全インスタンス共通の設定に保存）。
 */
export interface Synth81ZSetFavoriteCommand {
  instanceId: InstanceId;
  command: 'synth81z.setFavorite';
  args: Synth81ZSetFavoriteArgs;
}
export interface Synth81ZSetFavoriteArgs {
  kind: Synth81ZPresetKind;
  path: Synth81ZPresetPath;
  favorite: boolean;
}
/**
 * Synth81Z: 「最近」の先頭に入れる（スマホで読み込んだプリセットが 15 秒そのままだったとき。エディタの recentTracker と同じ）。
 */
export interface Synth81ZAddRecentCommand {
  instanceId: InstanceId;
  command: 'synth81z.addRecent';
  args: Synth81ZAddRecentArgs;
}
export interface Synth81ZAddRecentArgs {
  kind: Synth81ZPresetKind;
  path: Synth81ZPresetPath;
}
/**
 * Synth81Z: 今の音色（今のモードの Voice または Performance 全体、未保存の編集を含む）をスマホの復帰ポイントにする。
 */
export interface Synth81ZCaptureRestoreCommand {
  instanceId: InstanceId;
  command: 'synth81z.captureRestore';
  args: EmptyObject;
}
/**
 * Synth81Z: スマホの復帰ポイントに戻す（作ったときとモードが違えば拒む）。
 */
export interface Synth81ZRestoreCommand {
  instanceId: InstanceId;
  command: 'synth81z.restore';
  args: EmptyObject;
}
/**
 * Synth81Z: スマホの復帰ポイントを捨てる。
 */
export interface Synth81ZDiscardRestoreCommand {
  instanceId: InstanceId;
  command: 'synth81z.discardRestore';
  args: EmptyObject;
}
/**
 * Synth81Z: ◀▶ と MIDI CC でプリセットを巡回する範囲（種類ごと、絞り込み結果の並び）。null で解除。
 */
export interface Synth81ZSetNavScopeCommand {
  instanceId: InstanceId;
  command: 'synth81z.setNavScope';
  args: Synth81ZSetNavScopeArgs;
}
export interface Synth81ZSetNavScopeArgs {
  kind: Synth81ZPresetKind;
  paths: Synth81ZPresetPath[] | null;
}
/**
 * Synth81Z: プリセットのタグ（ファイルの meta.tags）を書き換える。null はキーを外してフォルダ名 / 接頭辞からの導出に戻す。組み込みと読み取り専用は拒む。
 */
export interface Synth81ZSetTagsCommand {
  instanceId: InstanceId;
  command: 'synth81z.setTags';
  args: Synth81ZSetTagsArgs;
}
export interface Synth81ZSetTagsArgs {
  kind: Synth81ZPresetKind;
  path: Synth81ZPresetPath;
  tags: string[] | null;
}
/**
 * Synth81Z: one value of one mixer part (the plugin's editPerformancePart).
 */
export interface Synth81ZEditPartCommand {
  instanceId: InstanceId;
  command: 'synth81z.editPart';
  args: Synth81ZEditPartArgs;
}
export interface Synth81ZEditPartArgs {
  /**
   * The Performance's edit generation as last received in mixer.generation (an edit for another one is refused).
   */
  generation: string;
  part: number;
  field:
    | 'maxNotes'
    | 'receiveChannel'
    | 'lowNote'
    | 'highNote'
    | 'detune'
    | 'noteShift'
    | 'volume'
    | 'pan'
    | 'mute'
    | 'lfoSelect'
    | 'lfoOwn'
    | 'microTune';
  /**
   * The raw value; pan is 0..200 (= pan + 100), mute / lfoOwn / microTune 0 or 1.
   */
  value: number;
}
/**
 * Synth81Z: one of the Performance's hardware settings or one byte of its effect data (the plugin's editPerformanceCommon).
 */
export interface Synth81ZEditCommonCommand {
  instanceId: InstanceId;
  command: 'synth81z.editCommon';
  args: Synth81ZEditCommonArgs;
}
export interface Synth81ZEditCommonArgs {
  /**
   * The Performance's edit generation as last received in mixer.generation (an edit for another one is refused).
   */
  generation: string;
  field:
    | 'microTuneTable'
    | 'microTuneKey'
    | 'assignMode'
    | 'effectSelect'
    | 'multiTimbral'
    | 'effectData';
  /**
   * The effect data byte (effectData only).
   */
  index?: number;
  value: number;
}
/**
 * Synth81Z: solos one mixer part (runtime only), -1 = none.
 */
export interface Synth81ZSetSoloCommand {
  instanceId: InstanceId;
  command: 'synth81z.setSolo';
  args: Synth81ZSetSoloArgs;
}
export interface Synth81ZSetSoloArgs {
  part: number;
}
/**
 * Synth81Z: loads the next / previous voice of the part's voice folder into the part (the mixer's ◀ ▶).
 */
export interface Synth81ZStepPartVoiceCommand {
  instanceId: InstanceId;
  command: 'synth81z.stepPartVoice';
  args: Synth81ZStepPartVoiceArgs;
}
export interface Synth81ZStepPartVoiceArgs {
  /**
   * The Performance's edit generation as last received in mixer.generation (an edit for another one is refused).
   */
  generation: string;
  part: number;
  direction: -1 | 1;
}
/**
 * Synth81Z: loads a voice of the Voice library into a mixer part (the plugin's loadPartVoice: the voice is embedded in the Performance).
 */
export interface Synth81ZLoadPartVoiceCommand {
  instanceId: InstanceId;
  command: 'synth81z.loadPartVoice';
  args: Synth81ZLoadPartVoiceArgs;
}
export interface Synth81ZLoadPartVoiceArgs {
  /**
   * The Performance's edit generation as last received in mixer.generation (an edit for another one is refused).
   */
  generation: string;
  part: number;
  path: Synth81ZPresetPath;
}
/**
 * Synth81Z: takes the SINGLE voice being edited into a mixer part (the plugin's capturePartVoice).
 */
export interface Synth81ZCapturePartVoiceCommand {
  instanceId: InstanceId;
  command: 'synth81z.capturePartVoice';
  args: Synth81ZCapturePartVoiceArgs;
}
export interface Synth81ZCapturePartVoiceArgs {
  /**
   * The Performance's edit generation as last received in mixer.generation (an edit for another one is refused).
   */
  generation: string;
  part: number;
}
/**
 * Synth81Z: switches to SINGLE with a mixer part's voice in the editor (replaces the SINGLE voice; the Performance is kept).
 */
export interface Synth81ZEditPartVoiceInSingleCommand {
  instanceId: InstanceId;
  command: 'synth81z.editPartVoiceInSingle';
  args: Synth81ZEditPartVoiceInSingleArgs;
}
export interface Synth81ZEditPartVoiceInSingleArgs {
  part: number;
}
/**
 * ZeroStrip: puts an effect with its default settings into a slot, or empties the slot.
 */
export interface ZeroStripInsertEffectCommand {
  instanceId: InstanceId;
  command: 'zerostrip.insertEffect';
  args: ZeroStripInsertEffectArgs;
}
export interface ZeroStripInsertEffectArgs {
  slot: number;
  effect: 'empty' | 'gate' | 'comp' | 'eq' | 'limit';
}
/**
 * ZeroStrip: moves the effect of one slot to another place in the chain; the slots between shift by one.
 */
export interface ZeroStripMoveSlotCommand {
  instanceId: InstanceId;
  command: 'zerostrip.moveSlot';
  args: ZeroStripMoveSlotArgs;
}
export interface ZeroStripMoveSlotArgs {
  from: number;
  to: number;
}
/**
 * ZeroStrip: sets every band of the EQ in this slot back to its default.
 */
export interface ZeroStripResetEqCommand {
  instanceId: InstanceId;
  command: 'zerostrip.resetEq';
  args: ZeroStripResetEqArgs;
}
export interface ZeroStripResetEqArgs {
  slot: number;
}
/**
 * sys.ping への応答。id は ping と同じ。
 */
export interface SysPongMessage {
  v: ProtocolVersion;
  type: 'sys.pong';
  id?: MessageId;
  ts?: Timestamp;
  payload: EmptyObject;
}
/**
 * Hub → Client / Plugin。id は原因になった要求の id（あれば）。
 */
export interface SysErrorMessage {
  v: ProtocolVersion;
  type: 'sys.error';
  id?: MessageId;
  ts?: Timestamp;
  payload: SysErrorPayload;
}
export interface SysErrorPayload {
  code: ErrorCode;
  message: string;
}
/**
 * Client → Hub。接続後 5 秒以内に送る。
 */
export interface AuthHelloMessage {
  v: ProtocolVersion;
  type: 'auth.hello';
  id?: MessageId;
  ts?: Timestamp;
  payload: AuthHelloPayload;
}
/**
 * 次のどれか 1 つで認証する: pairToken（QR から）か pairCode（QR の下に出るコードを手で入力。ホーム画面の Web アプリなど QR を読めない場合）。どちらも devicePublicKey を付けると端末を覚えられる。deviceId + deviceSignature（覚えた端末の再接続）。sessionToken（覚えていない端末の短時間の再接続）。
 */
export interface AuthHelloPayload {
  minV: number;
  maxV: number;
  pairToken?: Token256;
  sessionToken?: Token256;
  /**
   * QR の下に出るペアリングコード（大文字の Crockford base32 8 文字。I・L・O・U は使わない）。QR と同じく 1 回限り・5 分で失効。
   */
  pairCode?: string;
  deviceName: string;
  devicePublicKey?: Ed25519PublicKey;
  deviceId?: DeviceId;
  deviceSignature?: Ed25519Signature;
}
/**
 * Client → Hub。
 */
export interface InstanceSubscribeMessage {
  v: ProtocolVersion;
  type: 'instance.subscribe';
  id?: MessageId;
  ts?: Timestamp;
  payload: InstanceSubscribePayload;
}
export interface InstanceSubscribePayload {
  instanceId: InstanceId;
  meters?: boolean;
  meterHz?: number;
  knownSchemaHash?: string;
}
/**
 * Client → Hub。
 */
export interface InstanceUnsubscribeMessage {
  v: ProtocolVersion;
  type: 'instance.unsubscribe';
  id?: MessageId;
  ts?: Timestamp;
  payload: InstanceUnsubscribePayload;
}
export interface InstanceUnsubscribePayload {
  instanceId: InstanceId;
}
/**
 * Client → Hub。プラグイン一覧の並び順の変更（スマホでドラッグした結果）。ハブは順番を保存し、全スマホに instances.list を送り直す。ハブの画面の一覧も同じ順になる。
 */
export interface InstancesReorderMessage {
  v: ProtocolVersion;
  type: 'instances.reorder';
  id?: MessageId;
  ts?: Timestamp;
  payload: InstancesReorderPayload;
}
export interface InstancesReorderPayload {
  /**
   * スマホに見えている一覧の新しい順番。今つながっていない ID は無視され、ここにない接続中のインスタンスは後ろに付く。
   *
   * @minItems 1
   * @maxItems 1024
   */
  instanceIds: InstanceId[];
}
/**
 * Client → Hub。
 */
export interface ClientParamSetMessage {
  v: ProtocolVersion;
  type: 'param.set';
  id?: MessageId;
  ts?: Timestamp;
  payload: ClientParamSetPayload;
}
export interface ClientParamSetPayload {
  instanceId: InstanceId;
  paramId: ParamId;
  value: NormalizedValue;
}
/**
 * Hub → Client。/client に接続した直後にハブが最初に送る。スマホは受け取ってから auth.hello を送る。
 */
export interface AuthChallengeMessage {
  v: ProtocolVersion;
  type: 'auth.challenge';
  id?: MessageId;
  ts?: Timestamp;
  payload: AuthChallengePayload;
}
export interface AuthChallengePayload {
  challenge: Token2561;
  pairCommitment: Token2562;
}
/**
 * Hub → Client。PC 側の承認待ち。
 */
export interface AuthPendingMessage {
  v: ProtocolVersion;
  type: 'auth.pending';
  id?: MessageId;
  ts?: Timestamp;
  payload: AuthPendingPayload;
}
export interface AuthPendingPayload {
  approvalCode: string;
  hubNonce?: Token2563;
}
/**
 * Hub → Client。sessionToken は再接続ごとに新しくなる。
 */
export interface AuthOkMessage {
  v: ProtocolVersion;
  type: 'auth.ok';
  id?: MessageId;
  ts?: Timestamp;
  payload: AuthOkPayload;
}
export interface AuthOkPayload {
  hubId: HubId;
  hubVersion: string;
  clientId: ClientId;
  sessionToken: Token256;
  /**
   * @maxItems 32
   */
  capabilities: string[];
  deviceId?: DeviceId1;
}
/**
 * Hub → Client。認証直後とインスタンスの増減時。
 */
export interface InstancesListMessage {
  v: ProtocolVersion;
  type: 'instances.list';
  id?: MessageId;
  ts?: Timestamp;
  payload: InstancesListPayload;
}
export interface InstancesListPayload {
  /**
   * @maxItems 64
   */
  instances: PublicInstanceInfo[];
}
/**
 * スマホに見せるインスタンス情報（localSecret 等は含めない）。
 */
export interface PublicInstanceInfo {
  instanceId: InstanceId;
  instanceShortId: InstanceShortId;
  pluginType: string;
  pluginName: string;
  /**
   * DAW のトラック名。不明なら空文字列。
   */
  trackName: string;
  trackColor?: TrackColor;
  /**
   * シンセが今読み込んでいるプリセットの名前（ハブが状態の current から取る）。プリセットのない製品と、名前がないときは付かない。
   */
  presetName?: string;
  /**
   * バイパス中か（ハブがプラグインのパラメータ BYPASS から取る）。BYPASS を公開していないプラグインには付かない。
   */
  bypassed?: boolean;
  nickname: string;
  format: string;
  schemaHash: string;
}
/**
 * Hub → Client。購読応答。
 */
export interface InstanceSnapshotMessage {
  v: ProtocolVersion;
  type: 'instance.snapshot';
  id?: MessageId;
  ts?: Timestamp;
  payload: InstanceSnapshotPayload;
}
export interface InstanceSnapshotPayload {
  instanceId: InstanceId;
  instanceShortId: InstanceShortId;
  schemaHash: string;
  /**
   * true のとき params は ParamValue（スマホがキャッシュ済みの定義と schemaHash が一致）。
   */
  compact: boolean;
  meterLayout: MeterLayout;
  /**
   * @maxItems 1024
   */
  params: (ParamDescriptor | ParamValue)[];
  state: JsonObject;
}
export interface MixCompareTrack {
  /**
   * 不透明なトラック ID（ファイルパスは含めない）。
   */
  id: string;
  /**
   * 表示名（ファイルのベース名）。
   */
  title: string;
  durationSec: number;
}
/**
 * MixCompare の構造化状態（instance.snapshot の state / state.update の patch）。activeTrackId・durationSec・playlist は常に 3 つ一緒に送る。positionSec は再生中に 10Hz 以下で単独の patch として送る（止まっているときは変化したときだけ）。hostSyncCapable は変化したときに送る。フルパスは絶対に含めない。
 */
export interface MixCompareState {
  /**
   * 選択中のトラック ID。未選択なら空文字。
   */
  activeTrackId: string;
  /**
   * 選択中のトラックの長さ。
   */
  durationSec: number;
  /**
   * @maxItems 1000
   */
  playlist: MixCompareTrack[];
  /**
   * 再生位置（秒）。古いプラグインは送らない。
   */
  positionSec?: number;
  /**
   * Sync to Host が使えるか（ホストが再生位置を伝えているか）。古いプラグインは送らない。
   */
  hostSyncCapable?: boolean;
}
/**
 * TinyVU の構造化状態（instance.snapshot の state / state.update の patch）。numChannels はメインバスのチャンネル数（1 = モノラルで L のメーターだけ、2 = ステレオ）で、変化したときに送る。メーターは meterLayout.levelFields の rmsDbL / rmsDbR（短い窓の RMS、dBFS、無音は -120）。VU の弾道はスマホ側で計算する。
 */
export interface TinyVuState {
  numChannels: number;
}
/**
 * TestTone の構造化状態（instance.snapshot の state / state.update の patch）。numChannels はメインバスのチャンネル数（1 = モノラルで R の切り替えは意味を持たない、2 = ステレオ）で、変化したときに送る。メーターは送らない（meterLayout は空）。
 */
export interface TestToneState {
  numChannels: number;
}
/**
 * Synth-80 のエフェクトの種類ごとのノブ定義。Synth-80 の webui/src/synth80-effects.ts（EFFECT_TYPE_DEFS、並び = 種類の選択肢の並び）からビルド時に生成してプラグインに埋め込んだもの。実行中は変わらない。Synth-80 FX とシンセ本体（エフェクトラック）で同じもの。
 */
export interface Synth80FxMeta {
  /**
   * @maxItems 32
   */
  types: Synth80FxEffectType[];
}
/**
 * エフェクト 1 種類。id は SLOTn_TYPE の enum の位置（0 = Off）。knobs の並び = 表示順。
 */
export interface Synth80FxEffectType {
  id: number;
  name: string;
  /**
   * @maxItems 8
   */
  knobs: Synth80FxKnob[];
}
/**
 * 1 ノブ。paramOffset はスロットの汎用パラメータ SLOTn_P{paramOffset}。値の変換: enumOptions があれば round(v × (n−1)) 番目の選択肢、bipolarCenter があれば v=0..0.5..1 を min..center..max に折れ線で、それ以外は curve（linear: min+(max−min)v、log: min(max/min)^v、cube: v³、square: v²）。表示は toFixed(precision ?? 2) と unit。defaultValue は種類を切り替えたときに書き込む 0..1 の値。visibleWhen があれば、同じスロットの paramOffset の選択肢が enumIdx のときだけ表示する。label の
 *  は改行。
 */
export interface Synth80FxKnob {
  paramOffset: number;
  label: string;
  unit?: string;
  min?: number;
  max?: number;
  curve?: 'linear' | 'log' | 'cube' | 'square';
  /**
   * @maxItems 64
   */
  enumOptions?: string[];
  precision?: number;
  defaultValue?: number;
  visibleWhen?: {
    paramOffset: number;
    enumIdx: number;
  };
  bipolarCenter?: number;
}
/**
 * Synth-80 FX の構造化状態（plugin.register の initialState / instance.snapshot の state）。fxMeta はエフェクトの種類ごとのノブ定義で、Synth-80 の webui/src/synth80-effects.ts（EFFECT_TYPE_DEFS、並び = 種類の選択肢の並び）からビルド時に生成してプラグインに埋め込んだもの。実行中は変わらない。スマホは各スロットの SLOTn_TYPE（enum）で種類を、SLOTn_P0..P7（0..1）をこの定義で実値に直して表示する。
 */
export interface Synth80FxState {
  fxMeta: Synth80FxMeta;
}
export interface Synth80PresetMeta {
  /**
   * タグの語彙（この順でチップを並べる）。
   *
   * @maxItems 64
   */
  tags: string[];
  /**
   * フォルダ名（小文字）→ タグ。meta.tags の無いプリセットはパスの深い方のフォルダから引く。
   */
  folderAliases: {
    [k: string]: string;
  };
  /**
   * 名前の接頭辞（大文字）→ タグ。フォルダからも決まらないときに使う。
   */
  prefixAliases: {
    [k: string]: string;
  };
  /**
   * 接頭辞を切り出す正規表現（グループ 1 = 接頭辞、グループ 2 = 区切り）。
   */
  prefixPattern: string;
  /**
   * ファクトリーのルート直下でこの文字列から始まるフォルダはアーティスト（出どころ）。
   */
  artistFolderPrefix: string;
  /**
   * @maxItems 16
   */
  keyModeLabels: string[];
  /**
   * @maxItems 16
   */
  assignModeLabels: string[];
  recentLimit: number;
}
export interface Synth80PresetEntry {
  name: string;
  path: Synth80PatchPath;
  /**
   * 0 Whole / 1 Split-2 / 2 Split-1 / 3 Dual
   */
  keyMode?: number;
  /**
   * 0 Solo / 1 Unison-1 / 2 Unison-2 / 3 Poly-1 / 4 Poly-2
   */
  assignMode?: number;
  /**
   * ファイルの meta.tags（キーがあるときだけ。空配列 = 明示的にタグ無し）。
   *
   * @maxItems 16
   */
  tags?: string[];
  isFactory?: boolean;
  isBuiltin?: boolean;
  isReadOnly?: boolean;
}
/**
 * Synth-80（シンセ本体）の構造化状態。presetMeta はタグの語彙と導出規則（Synth-80 の webui/src/preset-browser から生成。実行中は変わらない）、library はプリセットの一覧（エディタのブラウザと同じ走査結果）、current は今読み込んでいるパッチ、favorites / recent は全インスタンス共通の ★ と最近（preferences.json）、restore はスマホ用の復帰ポイント、fxMeta はエフェクトラックのノブ定義（Synth80FxMeta。古いプラグインには無い）。接続後はトップレベルのキー単位で部分更新が届く。
 */
export interface Synth80State {
  presetMeta: Synth80PresetMeta;
  library: Synth80Library;
  current: Synth80CurrentPatch;
  /**
   * @maxItems 4096
   */
  favorites: Synth80PatchPath[];
  /**
   * 新しい順。
   *
   * @maxItems 500
   */
  recent: Synth80PatchPath[];
  /**
   * スマホの復帰ポイント（synth80.captureRestore で作る）。null = 無し。
   */
  restore: Synth80RestorePoint | null;
  fxMeta?: Synth80FxMeta;
}
export interface Synth80Library {
  /**
   * @maxItems 8192
   */
  patches: Synth80PresetEntry[];
  /**
   * プリセットのフォルダが読めなかった（macOS のアクセス許可など）。
   */
  accessError?: boolean;
}
export interface Synth80CurrentPatch {
  /**
   * null = 未保存の音色。
   */
  path: Synth80PatchPath | null;
  name: string;
}
export interface Synth80RestorePoint {
  name: string;
}
export interface Synth81ZPresetMeta {
  /**
   * タグの語彙（この順でチップを並べる）。Voice と Performance で共通。
   *
   * @maxItems 64
   */
  tags: string[];
  /**
   * フォルダ名（小文字）→ タグ。meta.tags の無いプリセットはパスの深い方のフォルダから引く。
   */
  folderAliases: {
    [k: string]: string;
  };
  /**
   * 名前の接頭辞（大文字）→ タグ。フォルダからも決まらないときに使う。
   */
  prefixAliases: {
    [k: string]: string;
  };
  /**
   * 接頭辞を切り出す正規表現（グループ 1 = 接頭辞、グループ 2 = 区切り）。
   */
  prefixPattern: string;
  /**
   * ライブラリのルート直下でこの文字列から始まるフォルダはアーティスト（出どころ）。
   */
  artistFolderPrefix: string;
  recentLimit: number;
}
export interface Synth81ZPresetEntry {
  name: string;
  path: Synth81ZPresetPath;
  /**
   * ファイルの meta.tags（キーがあるときだけ。空配列 = 明示的にタグ無し）。
   *
   * @maxItems 16
   */
  tags?: string[];
  isFactory?: boolean;
  isBuiltin?: boolean;
  isReadOnly?: boolean;
}
export interface Synth81ZLibrary {
  /**
   * @maxItems 8192
   */
  presets: Synth81ZPresetEntry[];
  /**
   * プリセットのフォルダが読めなかった（macOS のアクセス許可など）。
   */
  accessError?: boolean;
}
export interface Synth81ZCurrentPreset {
  /**
   * null = 未保存の音色。
   */
  path: Synth81ZPresetPath | null;
  name: string;
}
export interface Synth81ZPathsByKind {
  /**
   * @maxItems 4096
   */
  voice: Synth81ZPresetPath[];
  /**
   * @maxItems 4096
   */
  performance: Synth81ZPresetPath[];
}
/**
 * Synth81Z の構造化状態。presetMeta はタグの語彙と導出規則（Synth81Z の webui/src/preset-browser から生成。実行中は変わらない）、mode は PresetBar の SINGLE / PERFORMANCE、voices / performances はプリセットの一覧（エディタのブラウザと同じ走査結果）、current は Voice と Performance それぞれの今の音色（Single 中の performance は保持中 = dormant のもの）、favorites / recent は全インスタンス共通の ★ と最近（種類ごと、recent は新しい順）、restore はスマホ用の復帰ポイント（作ったときのモードの種類）、fxMeta はエフェクトラックのノブ定義（Synth-80 と同じ形）。接続後はトップレベルのキー単位で部分更新が届く。mixer は PERFORMANCE の 8 パートのミキサーと実機用の共通設定（Performance が無いときは null）。
 */
export interface Synth81ZState {
  presetMeta: Synth81ZPresetMeta;
  mode: 'single' | 'performance';
  voices: Synth81ZLibrary;
  performances: Synth81ZLibrary;
  current: Synth81ZCurrent;
  favorites: Synth81ZPathsByKind;
  recent: Synth81ZPathsByKind;
  /**
   * スマホの復帰ポイント（synth81z.captureRestore で作る）。null = 無し。kind は作ったときのモード（モードが変わると戻せない）。
   */
  restore: Synth81ZRestorePoint | null;
  fxMeta?: Synth80FxMeta;
  /**
   * The live Performance's mixer; null while no Performance is active (SINGLE).
   */
  mixer?: Synth81ZMixer | null;
}
export interface Synth81ZCurrent {
  voice: Synth81ZCurrentPreset;
  performance: Synth81ZCurrentPreset;
}
export interface Synth81ZRestorePoint {
  kind: Synth81ZPresetKind;
  name: string;
}
/**
 * The live Performance's 8-part mixer and its hardware settings (PERFORMANCE mode). Values are the plugin's PCED raw values (the same as its own mixer).
 */
export interface Synth81ZMixer {
  generation: string;
  polyphony: number;
  /**
   * The parts' Max Notes add up to more than polyphony: plays nothing and cannot be saved until they fit.
   */
  overCapacity: boolean;
  /**
   * MIDI routing: true = Multi (each part its own channel), false = All.
   */
  multiTimbral: boolean;
  /**
   * The soloed part (runtime only), -1 = none.
   */
  solo: number;
  /**
   * @minItems 8
   * @maxItems 8
   */
  parts: Synth81ZMixerPart[];
  common: Synth81ZMixerCommon;
}
export interface Synth81ZMixerPart {
  /**
   * Where the part's embedded voice came from (the .81v file stem, "Init", or the hardware voice name).
   */
  name: string;
  /**
   * The embedded voice was edited after it was loaded (shown as *).
   */
  edited: boolean;
  /**
   * The part's voice in the Voice library (the browser's path, builtin:init for Init); null when it did not come from the library (the hardware, a bank). Absent from older plugins.
   */
  path?: Synth81ZPresetPath | null;
  maxNotes: number;
  /**
   * 0..15 = channel 1..16, 16 = omni.
   */
  receiveChannel: number;
  lowNote: number;
  highNote: number;
  /**
   * 7 = 0.
   */
  detune: number;
  /**
   * 24 = 0.
   */
  noteShift: number;
  /**
   * -100 = I (L), 0 = I+II, +100 = II (R).
   */
  pan: number;
  volume: number;
  mute: boolean;
  /**
   * Off / LFO 1 / LFO 2 / Vib (applies when lfoOwn is false).
   */
  lfoSelect: number;
  /**
   * The part plays its own voice's LFO (the plugin's layer extension).
   */
  lfoOwn: boolean;
  microTune: boolean;
}
export interface Synth81ZMixerCommon {
  /**
   * Oct (user), Full (user), then the hardware's presets 1..11.
   */
  microTuneTable: number;
  /**
   * C .. B (used by tables 3..6).
   */
  microTuneKey: number;
  /**
   * Normal / Alternate.
   */
  assignMode: number;
  /**
   * Off / Delay / Pan / Chord.
   */
  effectSelect: number;
  /**
   * The 55-byte effect dump: Delay 0-3 (time, pitch, feedback, level), Pan 4-6 (select, direction, range), then the chord table.
   *
   * @minItems 55
   * @maxItems 55
   */
  effectData: number[];
}
