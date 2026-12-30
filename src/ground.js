/**
 * Analytic walkable-surface height of the island (metres, world space).
 *
 * Mirrors the static discs and planes built in src/island.js so gameplay code
 * (foot IK, diagnostics) can query the ground under a point without raycasting
 * the whole instanced scene every frame. Heights are the top faces of:
 *   dock planks        0.24   (x -2.1..3.1, z 81.6..107.7)
 *   plaza drum         0.105  (radius 23 around z = 2)
 *   town road          0.083  (|z + 7| <= 1.85)
 *   approach road      0.08   (|x| <= 2.35, z -3..87)
 *   ring road          0.073  (radius 36.5..44)
 *   inner lawn         0.035  (radius 101.5)
 *   beach shelf       -0.11   (radius 106.5)
 *   wading shallows   -0.34   (holder y while wading, beyond the beach)
 */
export const GROUND_HEIGHTS = Object.freeze({
  dock: 0.24,
  plaza: 0.105,
  townRoad: 0.083,
  road: 0.08,
  ringRoad: 0.073,
  lawn: 0.035,
  beach: -0.11,
  shallows: -0.34,
});

export function groundHeightAt(x, z) {
  // Timber dock deck sits on top of everything else near the harbour.
  if (x > -2.1 && x < 3.1 && z > 81.6 && z < 107.7) return GROUND_HEIGHTS.dock;
  // Central plaza drum (centred at z = 2).
  if (Math.hypot(x, z - 2) <= 23) return GROUND_HEIGHTS.plaza;
  // Town road crossing in front of the tower.
  if (Math.abs(z + 7) <= 1.85 && Math.abs(x) <= 45) return GROUND_HEIGHTS.townRoad;
  // Inner approach road from the plaza down to the harbour.
  if (Math.abs(x) <= 2.35 && z >= -3 && z <= 87) return GROUND_HEIGHTS.road;
  const r = Math.hypot(x, z);
  if (r >= 36.5 && r <= 44) return GROUND_HEIGHTS.ringRoad;
  if (r <= 101.5) return GROUND_HEIGHTS.lawn;
  if (r <= 106.5) return GROUND_HEIGHTS.beach;
  return GROUND_HEIGHTS.shallows;
}
