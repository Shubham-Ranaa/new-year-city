export function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, Number.isFinite(value) ? value : minimum));
}

export function distance2D(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

export function pointInCollider(x, z, collider, padding = 0) {
  if (collider.type === 'circle') {
    return Math.hypot(x - collider.x, z - collider.z) < collider.radius + padding;
  }
  return x > collider.x - collider.width / 2 - padding && x < collider.x + collider.width / 2 + padding
    && z > collider.z - collider.depth / 2 - padding && z < collider.z + collider.depth / 2 + padding;
}

export function isWalkable(x, z, { colliders = [], islandRadius = 91, dock = { x: 0.5, width: 5, zMin: 82, zMax: 110 } } = {}) {
  const onDock = Math.abs(x - dock.x) <= dock.width / 2 && z >= dock.zMin && z <= dock.zMax;
  if (!onDock && Math.hypot(x, z) > islandRadius) return false;
  return !colliders.some((collider) => pointInCollider(x, z, collider));
}

export function moveCircle(current, desired, radius = 0.45, world = {}) {
  const islandRadius = world.islandRadius ?? 91;
  const distance = Math.hypot(desired.x - current.x, desired.z - current.z);
  const steps = Math.max(1, Math.ceil(distance / 0.35));
  const position = { x: current.x, z: current.z };
  for (let step = 0; step < steps; step += 1) {
    const candidate = {
      x: position.x + (desired.x - current.x) / steps,
      z: position.z + (desired.z - current.z) / steps,
    };
    if (isWalkable(candidate.x, candidate.z, { ...world, islandRadius })) {
      position.x = candidate.x;
      position.z = candidate.z;
      continue;
    }
    if (isWalkable(candidate.x, position.z, { ...world, islandRadius })) position.x = candidate.x;
    if (isWalkable(position.x, candidate.z, { ...world, islandRadius })) position.z = candidate.z;
  }
  return position;
}

export function nearestSpot(x, z, spots, extraRadius = 0) {
  let nearest = null;
  let nearestDistance = Infinity;
  for (const [id, spot] of Object.entries(spots)) {
    const distance = Math.hypot(x - spot.x, z - spot.z);
    const radius = (spot.radius ?? (id === 'boat' ? 5 : id === 'tower' ? 6 : 4)) + extraRadius;
    if (distance <= radius && distance < nearestDistance) {
      nearest = { id, ...spot, distance };
      nearestDistance = distance;
    }
  }
  return nearest;
}

export function clampBoat(position, center = { x: 5, z: 100 }, radius = 42) {
  const dx = position.x - center.x;
  const dz = position.z - center.z;
  const distance = Math.hypot(dx, dz);
  if (distance <= radius) return { ...position };
  return { x: center.x + dx / distance * radius, z: center.z + dz / distance * radius };
}
