/**
 * The winding dirt road (serpentine): its centre line is x = roadX(z) for z in [-ROAD_HALF, ROAD_HALF].
 * Shared by the world (mesh, tree placement) and the truck that drives along it.
 */
export const ROAD_HALF = 600;
export const ROAD_WIDTH = 6;

export function roadX(z: number) {
  return 70 * Math.sin(z / 90) + 22 * Math.sin(z / 37 + 1);
}

/** dx/dz of the centre line. */
export function roadSlope(z: number) {
  return (70 / 90) * Math.cos(z / 90) + (22 / 37) * Math.cos(z / 37 + 1);
}

/** Horizontal distance from (x, z) to the road centre line (good enough near the road). */
export function roadDistance(x: number, z: number) {
  const s = roadSlope(z);
  return Math.abs(x - roadX(z)) / Math.sqrt(1 + s * s);
}
