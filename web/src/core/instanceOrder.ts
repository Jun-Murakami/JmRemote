import type { PublicInstanceInfo } from '../protocol/generated/messages';

/**
 * The instances in the order of `instanceIds` (a drag result). Ids that are not listed are
 * skipped; listed instances missing from `instanceIds` (one that connected during the drag) keep
 * their relative order after the others. Returns the same objects, never copies.
 */
export function orderInstances(
  instances: readonly PublicInstanceInfo[],
  instanceIds: readonly string[],
): PublicInstanceInfo[] {
  const byId = new Map(instances.map((inst) => [inst.instanceId, inst]));
  const ordered: PublicInstanceInfo[] = [];
  const seen = new Set<string>();
  for (const id of instanceIds) {
    const inst = byId.get(id);
    if (inst && !seen.has(id)) {
      ordered.push(inst);
      seen.add(id);
    }
  }
  for (const inst of instances) {
    if (!seen.has(inst.instanceId)) ordered.push(inst);
  }
  return ordered;
}

/** `ids` with the item at `from` moved to `to` (both indices into `ids`). */
export function moveId(ids: readonly string[], from: number, to: number): string[] {
  const next = [...ids];
  if (from < 0 || from >= next.length || to < 0 || to >= next.length) return next;
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}
