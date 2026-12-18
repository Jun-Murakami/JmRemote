// Compiles protocol/schema/messages.schema.json (the protocol's single source of truth, ADR-06)
// into TypeScript declarations. Shared by the CLI (scripts/gen-protocol-types.ts) and by the
// "generated types are up to date" test, so both always produce byte-identical output.
//
// Node-only (fs + prettier via json-schema-to-typescript). Never import this from app code.

import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile, type JSONSchema, type Options } from 'json-schema-to-typescript';

const scriptsDir = dirname(fileURLToPath(import.meta.url));

/** web/ */
export const WEB_ROOT = resolve(scriptsDir, '..');
/** protocol/ */
export const PROTOCOL_ROOT = resolve(WEB_ROOT, '..', 'protocol');
/** protocol/schema/messages.schema.json */
export const SCHEMA_PATH = resolve(PROTOCOL_ROOT, 'schema', 'messages.schema.json');
/** web/src/protocol/generated/messages.ts */
export const GENERATED_PATH = resolve(WEB_ROOT, 'src', 'protocol', 'generated', 'messages.ts');

/**
 * Channel (= fixture directory name, see protocol/README.md) → the schema union that describes
 * every message sent on it. The tests check that these four are exactly the root `anyOf`.
 */
export const CHANNEL_UNIONS = {
  'plugin-to-hub': 'PluginToHubMessage',
  'hub-to-plugin': 'HubToPluginMessage',
  'client-to-hub': 'ClientToHubMessage',
  'hub-to-client': 'HubToClientMessage',
} as const;

export type ProtocolChannel = keyof typeof CHANNEL_UNIONS;

const ROOT_NAME = 'ProtocolChannels';

const BANNER = `/* eslint-disable */
/**
 * GENERATED FILE — DO NOT EDIT.
 *
 * Source:     protocol/schema/messages.schema.json (JmRemote protocol v1, single source of truth)
 * Regenerate: cd web && bun run gen:protocol
 *
 * A Vitest test fails when this file is out of date with the schema.
 */`;

const OPTIONS: Partial<Options> = {
  bannerComment: BANNER,
  // Emit every definition, including ones no message references directly (MixCompareState is
  // carried as an opaque JsonObject). The library only honours this for an object root; see
  // buildGeneratorRoot().
  unreachableDefinitions: true,
  // Objects that do not say otherwise stay open ({ [k: string]: unknown }). Every closed object
  // in the schema sets additionalProperties: false explicitly, so this only affects JsonObject.
  additionalProperties: true,
  // `minItems: 1, maxItems: 512` would otherwise become a non-empty tuple
  // ([ParamValue, ...ParamValue[]]) that app code cannot build from Array#map. The bounds stay in
  // the JSDoc (@minItems / @maxItems) and are enforced by the schema tests and by the hub.
  ignoreMinAndMaxItems: true,
  // Never emit `any`.
  unknownAny: true,
  // String enums (ErrorCode, ParamDescriptor.kind) stay string-literal unions, not TS enums.
  enableConstEnums: false,
  inferStringEnumKeysFromValues: false,
  // Pinned here (rather than read from a prettier config on disk) so the output is
  // deterministic. Matches the web/ code style.
  format: true,
  style: {
    printWidth: 100,
    singleQuote: true,
    semi: true,
    trailingComma: 'all',
    bracketSpacing: true,
    tabWidth: 2,
    useTabs: false,
    endOfLine: 'lf',
  },
};

interface ProtocolSchema {
  $schema?: string;
  title: string;
  description?: string;
  anyOf: JSONSchema[];
  definitions: Record<string, JSONSchema>;
}

/**
 * json-schema-to-typescript only emits unreachable definitions when the root is an object
 * schema, but the protocol schema's root is an `anyOf`. So the generator compiles a synthetic
 * object root instead:
 *
 * - `ProtocolChannels`: channel name → message union (type-level twin of CHANNEL_UNIONS).
 * - The schema's own root `anyOf` is kept, as the extra definition `JmRemoteProtocolV1`.
 *
 * The schema file itself is not modified.
 */
function buildGeneratorRoot(schema: ProtocolSchema): JSONSchema {
  if (schema.title in schema.definitions) {
    throw new Error(`definitions already contain "${schema.title}"`);
  }
  const channels = Object.keys(CHANNEL_UNIONS) as ProtocolChannel[];
  return {
    $schema: schema.$schema,
    title: ROOT_NAME,
    description:
      'Generator-only index (not a wire message): the message union sent on each channel. ' +
      'Keys match the protocol/fixtures/{valid,invalid}/<channel>/ directories.',
    type: 'object',
    additionalProperties: false,
    required: channels,
    properties: Object.fromEntries(
      channels.map((ch) => [ch, { $ref: `#/definitions/${CHANNEL_UNIONS[ch]}` }]),
    ),
    definitions: {
      ...schema.definitions,
      [schema.title]: {
        title: schema.title,
        description: schema.description,
        anyOf: schema.anyOf,
      },
    },
  };
}

// With unreachableDefinitions, the library appends this note to the JSDoc of *every* definition
// (not only the unreachable ones). It carries no information here, so drop it.
const REFERENCED_NOTE =
  String.raw`This interface was referenced by \`${ROOT_NAME}\`'s JSON-Schema` +
  String.raw`\n \* via the \`definition\` "[^"\n]+"\.`;
const NOTE_ONLY_COMMENT = new RegExp(String.raw`/\*\*\n \* ${REFERENCED_NOTE}\n \*/\n`, 'g');
const NOTE_PARAGRAPH = new RegExp(String.raw`\n \*\n \* ${REFERENCED_NOTE}`, 'g');

function stripReferencedNotes(source: string): string {
  const stripped = source.replace(NOTE_ONLY_COMMENT, '').replace(NOTE_PARAGRAPH, '');
  if (stripped.includes('This interface was referenced by')) {
    throw new Error(
      'json-schema-to-typescript changed its "referenced by" note; update stripReferencedNotes()',
    );
  }
  return stripped;
}

/** Returns the generated TypeScript source (LF line endings) for the current schema. */
export async function generateProtocolTypes(): Promise<string> {
  const schema = JSON.parse(await readFile(SCHEMA_PATH, 'utf8')) as ProtocolSchema;
  const source = await compile(buildGeneratorRoot(schema), ROOT_NAME, {
    ...OPTIONS,
    cwd: dirname(SCHEMA_PATH),
  });
  return stripReferencedNotes(source.replace(/\r\n/g, '\n'));
}
