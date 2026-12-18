// src/protocol/generated/messages.ts must be exactly what the generator produces from the schema.

import { readFileSync } from 'node:fs';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { GENERATED_PATH, generateProtocolTypes } from '../../../scripts/protocolTypegen';
import type {
  AuthHelloMessage,
  ClientParamSetMessage,
  ClientToHubMessage,
  CommandInvokeMessage,
  CommandInvokePayload,
  HubParamSetMessage,
  HubToClientMessage,
  HubToPluginMessage,
  MixCompareSelectTrackArgs,
  ProtocolChannels,
} from '../generated/messages';

describe('generated protocol types', () => {
  it('are up to date with protocol/schema/messages.schema.json (run `bun run gen:protocol`)', async () => {
    const expected = await generateProtocolTypes();
    const committed = readFileSync(GENERATED_PATH, 'utf8').replace(/\r\n/g, '\n');
    const stale = 'generated/messages.ts is stale: run `bun run gen:protocol`';
    expect(committed === expected, stale).toBe(true);
  }, 60_000);

  it('are discriminated unions on `type` / `command` (checked by tsc)', () => {
    expectTypeOf<ClientToHubMessage['type']>().toEqualTypeOf<
      | 'auth.hello'
      | 'sys.ping'
      | 'instance.subscribe'
      | 'instance.unsubscribe'
      | 'instances.reorder'
      | 'param.begin'
      | 'param.set'
      | 'param.end'
      | 'command.invoke'
    >();
    type ClientMsg<T extends ClientToHubMessage['type']> = Extract<ClientToHubMessage, { type: T }>;
    type PluginMsg<T extends HubToPluginMessage['type']> = Extract<HubToPluginMessage, { type: T }>;
    expectTypeOf<ClientMsg<'auth.hello'>>().toEqualTypeOf<AuthHelloMessage>();
    // Same wire `type`, different payload per direction.
    expectTypeOf<ClientMsg<'param.set'>>().toEqualTypeOf<ClientParamSetMessage>();
    expectTypeOf<PluginMsg<'param.set'>>().toEqualTypeOf<HubParamSetMessage>();
    expectTypeOf<CommandInvokeMessage['id']>().toEqualTypeOf<string>();
    expectTypeOf<
      Extract<CommandInvokePayload, { command: 'mixcompare.selectTrack' }>['args']
    >().toEqualTypeOf<MixCompareSelectTrackArgs>();
    expectTypeOf<ProtocolChannels['hub-to-client']>().toEqualTypeOf<HubToClientMessage>();
  });
});
