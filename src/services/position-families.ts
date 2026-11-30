import type { Position } from "@/types";
import type { ApiPosition } from "@/upstream/frankencoin";

/** Lifecycle, not immediate mintability: temporary cooldowns/challenges do not archive a facility. */
function lifecycle(p: ApiPosition, now: number): Position["status"] {
  if (p.denied) return "denied";
  if (p.closed) return "closed";
  if (p.archived) return "archived";
  if (p.expiration <= now) return "expired";
  if (p.start > now) return "proposed";
  return "active";
}

/** Resolve the immutable original, not the clone's immediate parent. Missing/cyclic roots fail closed. */
export function positionFamilies(positions: ApiPosition[], now: number) {
  const byAddress = new Map(positions.map((p) => [p.position.toLowerCase(), p]));
  const rootOf = (position: ApiPosition): ApiPosition | null => {
    let p = position;
    const seen = new Set<string>();
    while (!seen.has(p.position.toLowerCase())) {
      seen.add(p.position.toLowerCase());
      if (p.isOriginal && p.original.toLowerCase() === p.position.toLowerCase()) return p;
      const parent = byAddress.get(p.original.toLowerCase());
      if (!parent || parent.collateral.toLowerCase() !== position.collateral.toLowerCase()) return null;
      p = parent;
    }
    return null;
  };
  const roots = new Map<string, ApiPosition>();
  const states = new Map<string, { original: string | null; status: Position["status"] }>();
  for (const p of positions) {
    const root = rootOf(p);
    const own = lifecycle(p, now);
    const rootStatus = root ? lifecycle(root, now) : "archived";
    const status = own !== "active" ? own : rootStatus;
    if (root && rootStatus === "active") roots.set(root.position.toLowerCase(), root);
    states.set(p.position.toLowerCase(), { original: root?.position.toLowerCase() ?? null, status });
  }
  return { roots: [...roots.values()], states };
}
