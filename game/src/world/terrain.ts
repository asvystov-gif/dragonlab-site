/**
 * Relief of the battlefield: rolling hills and hollows, plus shell craters (a pit with a raised rim).
 * Everything that stands on the ground asks groundY(x, z). Flat pads round the drone's start and round the area a
 * target moves in keep vehicles and soldiers on level ground there.
 */

export const TERRAIN_HALF = 500;          // m: relief inside this square, flat ground beyond
const EDGE_FADE = 80;                     // m over which the relief fades out towards the edge
const PAD_BLEND = 45;                     // m over which a flat pad blends into the hills

interface Crater { x: number; z: number; r: number; d: number }
interface Pad { x: number; z: number; r: number }

let phase = [0, 0, 0, 0, 0, 0];
let craters: Crater[] = [];
let pads: Pad[] = [];
let amp = 1;

/** A small seeded random generator, so that a round always gets the same hills and craters. */
function rng(seed: number) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * Lay out the relief for a round. `seed` picks the hills and craters (the same every time for a round),
 * `flat` are the pads that must stay level, `scale` the height of the hills (1 = up to about 8 m, default about 12 m).
 */
export function setupTerrain(seed: number, flat: Pad[], scale = 1.5, craterCount = 55) {
  const r = rng(seed);
  phase = phase.map(() => r() * Math.PI * 2);
  amp = scale;
  pads = flat;
  craters = [];
  for (let i = 0; craters.length < craterCount && i < craterCount * 20; i++) {
    const c = { x: (r() - 0.5) * 2 * (TERRAIN_HALF - EDGE_FADE), z: (r() - 0.5) * 2 * (TERRAIN_HALF - EDGE_FADE), r: 5 + r() * 8, d: 1 + r() * 2 };
    craters.push(c);
  }
}

/** Hills before the pads and the edge are applied. */
function hills(x: number, z: number) {
  const [a, b, c, d, e, f] = phase;
  return amp * (
    4.0 * Math.sin(x / 61 + a) * Math.sin(z / 67 + b) +
    2.2 * Math.sin((x + z) / 37 + c) +
    1.4 * Math.sin((x - 0.6 * z) / 23 + d) * Math.cos(z / 29 + e) +
    0.5 * Math.sin(x / 11 + f) * Math.sin(z / 13 + a)
  );
}

function crater(x: number, z: number) {
  let h = 0;
  for (const c of craters) {
    const dx = x - c.x, dz = z - c.z;
    if (Math.abs(dx) > c.r * 1.6 || Math.abs(dz) > c.r * 1.6) continue;
    const q = Math.hypot(dx, dz) / c.r;
    if (q < 1) h += -c.d * (1 - q * q) * (1 - q * q) + 0.25 * c.d * q * q * q * q;   // bowl rising to the rim
    else if (q < 1.6) h += 0.25 * c.d * (1 - smooth((q - 1) / 0.6));                    // rim falling away outside
  }
  return h;
}

/** How much relief is allowed at (x, z): 0 on a pad and beyond the edge, 1 in open country. */
function mask(x: number, z: number) {
  let m = 1;
  const edge = Math.max(Math.abs(x), Math.abs(z));
  if (edge > TERRAIN_HALF - EDGE_FADE) m = 1 - smooth((edge - (TERRAIN_HALF - EDGE_FADE)) / EDGE_FADE);
  for (const p of pads) m = Math.min(m, smooth((Math.hypot(x - p.x, z - p.z) - p.r) / PAD_BLEND));
  return m;
}

/** Height of the ground at (x, z), m. */
export function groundY(x: number, z: number) {
  const m = mask(x, z);
  return m <= 0 ? 0 : m * (hills(x, z) + crater(x, z));
}

/** Slope along a direction: rise over `span` m centred on (x, z) heading (dx, dz) (unit vector). */
export function slope(x: number, z: number, dx: number, dz: number, span = 2) {
  return (groundY(x + dx * span, z + dz * span) - groundY(x - dx * span, z - dz * span)) / (2 * span);
}

/** Depth of a crater at (x, z) (negative inside the pit, 0 elsewhere): used to colour churned earth. */
export function craterAt(x: number, z: number) {
  return mask(x, z) * Math.min(0, crater(x, z));
}
