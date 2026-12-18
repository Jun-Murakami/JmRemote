// CLI: bun run gen:protocol
// Writes src/protocol/generated/messages.ts from protocol/schema/messages.schema.json.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, relative } from 'node:path';
import { GENERATED_PATH, generateProtocolTypes, WEB_ROOT } from './protocolTypegen';

const source = await generateProtocolTypes();
const previous = await readFile(GENERATED_PATH, 'utf8').catch(() => null);
const target = relative(WEB_ROOT, GENERATED_PATH);

if (previous !== null && previous.replace(/\r\n/g, '\n') === source) {
  console.log(`${target} is up to date.`);
} else {
  await mkdir(dirname(GENERATED_PATH), { recursive: true });
  await writeFile(GENERATED_PATH, source, 'utf8');
  console.log(`Wrote ${target}.`);
}
