// Schema conformance of protocol/fixtures (see protocol/README.md, "各実装のテストが保証すること").

import { describe, expect, it } from 'vitest';
import {
  CHANNEL_UNIONS,
  createAjv,
  listFixtures,
  type ProtocolChannel,
  refName,
  schema,
  tryParseJson,
  unionMembers,
  validate,
} from './protocolFixtures';

const CHANNELS = Object.keys(CHANNEL_UNIONS) as ProtocolChannel[];

describe('messages.schema.json', () => {
  it('is draft-07 and compiles with Ajv in strict mode', () => {
    expect((schema as unknown as { $schema: string }).$schema).toBe(
      'http://json-schema.org/draft-07/schema#',
    );
    const ajv = createAjv();
    expect(() => ajv.compile(schema)).not.toThrow();
  });

  it('has exactly the four channel unions in its root anyOf', () => {
    const rootRefs = schema.anyOf.map((s) => refName(s.$ref)).sort();
    expect(rootRefs).toEqual(Object.values(CHANNEL_UNIONS).sort());
  });

  it('declares every definition referenced by a channel union', () => {
    for (const union of Object.values(CHANNEL_UNIONS)) {
      for (const member of unionMembers(union)) {
        expect(schema.definitions, `${union} → ${member}`).toHaveProperty(member);
      }
    }
  });
});

describe.each(CHANNELS)('fixtures: %s', (channel) => {
  const union = CHANNEL_UNIONS[channel];
  const valid = listFixtures(`valid/${channel}`);
  const invalid = listFixtures(`invalid/${channel}`);

  it('has valid fixtures', () => {
    expect(valid.length).toBeGreaterThan(0);
  });

  it.each(valid)(`$name is a valid ${union}`, ({ text }) => {
    const parsed = tryParseJson(text);
    expect(parsed.ok, 'valid fixture must be JSON').toBe(true);
    if (!parsed.ok) return;
    const result = validate(union, parsed.value);
    expect(result.errors).toBe('');
    expect(result.valid).toBe(true);
  });

  if (invalid.length > 0) {
    it.each(invalid)(`$name is rejected as ${union}`, ({ text }) => {
      const parsed = tryParseJson(text);
      // Not even JSON (truncated, NaN literal, decimal comma) counts as rejected.
      if (!parsed.ok) return;
      expect(validate(union, parsed.value).valid).toBe(false);
    });
  }

  it(`covers every member of ${union} with at least one valid fixture`, () => {
    const parsed = valid.map((f) => tryParseJson(f.text)).flatMap((p) => (p.ok ? [p.value] : []));
    const uncovered = unionMembers(union).filter(
      (member) => !parsed.some((value) => validate(member, value).valid),
    );
    expect(uncovered, `add a fixture under protocol/fixtures/valid/${channel}/`).toEqual([]);
  });

  if (unionMembers(union).includes('CommandInvokeMessage')) {
    it('covers every command in CommandInvokePayload with at least one valid fixture', () => {
      const payloads = valid
        .map((f) => tryParseJson(f.text))
        .flatMap((p) => (p.ok ? [p.value] : []))
        .filter((value) => validate('CommandInvokeMessage', value).valid)
        .map((value) => (value as { payload: unknown }).payload);
      const uncovered = unionMembers('CommandInvokePayload').filter(
        (command) => !payloads.some((payload) => validate(command, payload).valid),
      );
      expect(uncovered, `add a command.invoke fixture under valid/${channel}/`).toEqual([]);
    });
  }
});

/** Product state carried inside messages; the schema types it as an opaque JsonObject. */
function productStates(): { name: string; field: string; state: unknown; definition: string }[] {
  const out: { name: string; field: string; state: unknown; definition: string }[] = [];
  for (const channel of CHANNELS) {
    for (const file of listFixtures(`valid/${channel}`)) {
      const parsed = tryParseJson(file.text);
      if (!parsed.ok) continue;
      const msg = parsed.value as { type?: string; payload?: Record<string, unknown> };
      const field =
        msg.type === 'plugin.register'
          ? 'initialState'
          : msg.type === 'instance.snapshot'
            ? 'state'
            : msg.type === 'state.update'
              ? 'patch'
              : null;
      // Fixtures of another product say so in their file name (state.update carries no pluginType).
      const definition = file.name.includes('tinyvu')
        ? 'TinyVuState'
        : file.name.includes('testtone')
          ? 'TestToneState'
          : file.name.includes('synth80fx')
            ? 'Synth80FxState'
            : file.name.includes('synth80')
              ? 'Synth80State'
              : file.name.includes('synth81z')
                ? 'Synth81zState'
                : 'MixCompareState';
      if (field && msg.payload)
        out.push({ name: file.name, field, state: msg.payload[field], definition });
    }
  }
  return out;
}

describe('product state carried by fixtures', () => {
  const states = productStates();

  it('finds product state in plugin.register, instance.snapshot and state.update fixtures', () => {
    expect(new Set(states.map((s) => s.field))).toEqual(
      new Set(['initialState', 'state', 'patch']),
    );
  });

  it('covers every product state definition', () => {
    expect(new Set(states.map((s) => s.definition))).toEqual(
      new Set([
        'MixCompareState',
        'TinyVuState',
        'TestToneState',
        'Synth80FxState',
        'Synth80State',
        'Synth81zState',
      ]),
    );
  });

  it.each(states)('$name payload.$field is a valid $definition', ({ state, definition }) => {
    const result = validate(definition, state);
    expect(result.errors).toBe('');
    expect(result.valid).toBe(true);
  });
});
