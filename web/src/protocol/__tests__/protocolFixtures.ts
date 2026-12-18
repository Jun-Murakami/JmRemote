// Test helpers: locate protocol/ on disk, load fixtures, and validate with Ajv against the schema.
// Node-only (fs). Not a test file itself (no .test. in the name).

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, parse as parsePath, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv, { type ErrorObject, type ValidateFunction } from 'ajv';

export {
  CHANNEL_UNIONS,
  type ProtocolChannel,
} from '../../../scripts/protocolTypegen';

const SCHEMA_RELATIVE = join('protocol', 'schema', 'messages.schema.json');

/** Walks up from this file until it finds the repository's protocol/ directory. */
function findProtocolRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    if (existsSync(join(dir, SCHEMA_RELATIVE))) return join(dir, 'protocol');
    const parent = dirname(dir);
    if (parent === dir || dir === parsePath(dir).root) {
      throw new Error(`${SCHEMA_RELATIVE} not found above ${fileURLToPath(import.meta.url)}`);
    }
    dir = parent;
  }
}

export const PROTOCOL_ROOT = findProtocolRoot();
export const FIXTURES_ROOT = join(PROTOCOL_ROOT, 'fixtures');

export interface ProtocolSchemaDocument {
  $id: string;
  anyOf: { $ref: string }[];
  definitions: Record<string, { oneOf?: { $ref: string }[] } & Record<string, unknown>>;
}

export const schema = JSON.parse(
  readFileSync(join(PROTOCOL_ROOT, 'schema', 'messages.schema.json'), 'utf8'),
) as ProtocolSchemaDocument;

export interface FixtureFile {
  /** e.g. "valid/client-to-hub/param.set.json" */
  name: string;
  path: string;
  text: string;
}

/** Lists the *.json files of fixtures/<subdir>, sorted. Missing directory → []. */
export function listFixtures(subdir: string): FixtureFile[] {
  const dir = resolve(FIXTURES_ROOT, subdir);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      const path = join(dir, f);
      return { name: `${subdir}/${f}`, path, text: readFileSync(path, 'utf8') };
    });
}

/** JSON.parse, mapping a syntax error to { ok: false } (a parse failure counts as "rejected"). */
export function tryParseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

export function refName(ref: string): string {
  const prefix = '#/definitions/';
  if (!ref.startsWith(prefix)) throw new Error(`unexpected $ref ${ref}`);
  return ref.slice(prefix.length);
}

/** Definition names listed in definitions[name].oneOf (e.g. the members of a channel union). */
export function unionMembers(name: string): string[] {
  const oneOf = schema.definitions[name]?.oneOf;
  if (!oneOf) throw new Error(`definitions.${name} has no oneOf`);
  return oneOf.map((m) => refName(m.$ref));
}

export function createAjv(): Ajv {
  // draft-07 is Ajv's default dialect. strict: true turns every strict-mode check into an error
  // (strictSchema, strictNumbers, strictTypes, strictTuples, strictRequired).
  return new Ajv({ strict: true, allErrors: true });
}

const ajv = createAjv();
ajv.addSchema(schema);
const validators = new Map<string, ValidateFunction>();

/** Validator for definitions[name], compiled once against the registered schema. */
export function validatorFor(name: string): ValidateFunction {
  let v = validators.get(name);
  if (!v) {
    if (!(name in schema.definitions)) throw new Error(`no definition ${name}`);
    v = ajv.compile({ $ref: `${schema.$id}#/definitions/${name}` });
    validators.set(name, v);
  }
  return v;
}

export function formatErrors(errors: ErrorObject[] | null | undefined): string {
  return (errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message ?? ''}`).join('; ');
}

/** Validates and returns a readable error summary ('' when valid). */
export function validate(name: string, value: unknown): { valid: boolean; errors: string } {
  const v = validatorFor(name);
  const valid = v(value) === true;
  return { valid, errors: valid ? '' : formatErrors(v.errors) };
}

export function hexToArrayBuffer(hex: string): ArrayBuffer {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) {
    throw new Error('fixture hex must be an even-length hex string');
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes.buffer;
}
