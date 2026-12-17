import * as THREE from 'three';
import { ROAD_HALF, ROAD_WIDTH, roadDistance, roadSlope, roadX } from './road';
import { TERRAIN_HALF, TERRAIN_SEGMENTS, craterAt, groundY, meshY } from './terrain';

/**
 * An obstacle the drone can strike: a tree or a bush (y = ground under it, r = collision radius of a bush or a trunk,
 * h = height). Trees come in kinds; `cr` is the crown radius of the round-crowned ones.
 */
export interface Tree { x: number; y?: number; z: number; r: number; h: number; kind?: TreeKind; cr?: number }

/** spruce: a cone of needles from a fifth of the height; leaf: an oak or a lime with a big round crown on a
 * bare trunk; birch: a white trunk and a narrow crown; pine: a tall bare trunk with a small flat crown on top. */
export type TreeKind = 'spruce' | 'leaf' | 'birch' | 'pine';

/** The crown of a round-crowned tree: centre and vertical half-size as shares of the height, trunk radius. */
const CROWN: Record<Exclude<TreeKind, 'spruce'>, { c: number; v: number; trunk: number }> = {
  leaf: { c: 0.66, v: 0.34, trunk: 0.3 },
  birch: { c: 0.66, v: 0.34, trunk: 0.17 },
  pine: { c: 0.85, v: 0.15, trunk: 0.24 },
};

/**
 * Radius of an obstacle at height y over its foot, matching what is drawn (0 above it). Bushes are round clumps;
 * a spruce has a thin trunk up to a fifth of its height and then a cone 2 m across the base; the others a trunk
 * under an ellipsoid crown.
 */
export function treeRadius(t: Tree, y: number) {
  if (y > t.h) return 0;
  if (t.h < 2.5) return t.r;                                   // a bush
  const kind = t.kind ?? 'spruce';
  if (kind === 'spruce') {
    const base = t.h * 0.2;
    return y < base ? 0.35 : Math.max(0.35, 2 * (t.h - y) / (t.h - base));
  }
  const k = CROWN[kind], c = k.c * t.h, v = k.v * t.h, q = (y - c) / v;
  const crown = Math.abs(q) < 1 ? (t.cr ?? 2) * Math.sqrt(1 - q * q) : 0;
  return Math.max(k.trunk + 0.05, crown);
}

/** Pick a kind of tree and its size: open country is mixed; the thicket mostly spruce with some birch and oak. */
function makeTree(x: number, z: number, thicket: boolean): Tree {
  const y = groundY(x, z), r = Math.random();
  if (thicket) {
    const h = 14 + Math.random() * 10;
    if (r < 0.7) return { x, y, z, r: 0.9, h, kind: 'spruce' };
    if (r < 0.85) return { x, y, z, r: 0.9, h, kind: 'birch', cr: 1.2 + Math.random() * 0.4 };
    return { x, y, z, r: 0.9, h, kind: 'leaf', cr: 1.8 + Math.random() * 0.4 };
  }
  if (r < 0.42) return { x, y, z, r: 0.9, h: 6 + Math.random() * 6, kind: 'spruce' };
  if (r < 0.72) return { x, y, z, r: 0.9, h: 7 + Math.random() * 6, kind: 'leaf', cr: 2.2 + Math.random() * 1.2 };
  if (r < 0.88) return { x, y, z, r: 0.9, h: 8 + Math.random() * 6, kind: 'birch', cr: 1.3 + Math.random() * 0.5 };
  return { x, y, z, r: 0.9, h: 12 + Math.random() * 6, kind: 'pine', cr: 1.6 + Math.random() * 0.8 };
}

function noiseTexture(base: [number, number, number], spread: number, size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const n = (Math.random() - 0.5) * spread;
    img.data[i * 4] = base[0] + n;
    img.data[i * 4 + 1] = base[1] + n * 1.2;
    img.data[i * 4 + 2] = base[2] + n * 0.6;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class World {
  trees: Tree[] = [];
  private treeMesh?: THREE.InstancedMesh;
  private crownMesh?: THREE.InstancedMesh;
  private blobMesh?: THREE.InstancedMesh;
  private bushMesh?: THREE.InstancedMesh;

  constructor(private scene: THREE.Scene) {
    scene.background = new THREE.Color(0x9db9d0);
    scene.fog = new THREE.Fog(0x9db9d0, 150, 700);
    scene.add(new THREE.HemisphereLight(0xdfeaff, 0x55603f, 1.5));
    const sun = new THREE.DirectionalLight(0xfff2d6, 2.2);
    sun.position.set(120, 200, 80);
    scene.add(sun);

    // flat ground far out, and the relief (hills, hollows, craters) over the playing area on top of it
    const tex = noiseTexture([92, 118, 62], 46);
    tex.repeat.set(1, 1);
    // a frame round the relief, not under it: a full plane would show through the hollows lower than itself
    const outer = new THREE.Shape([[-1000, -1000], [1000, -1000], [1000, 1000], [-1000, 1000]].map(([x, y]) => new THREE.Vector2(x, y)));
    const e = TERRAIN_HALF - 1;
    outer.holes.push(new THREE.Path([[-e, -e], [-e, e], [e, e], [e, -e]].map(([x, y]) => new THREE.Vector2(x, y))));
    const frameGeo = new THREE.ShapeGeometry(outer);
    const uvs = frameGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uvs.count; i++) uvs.setXY(i, uvs.getX(i) / 5, uvs.getY(i) / 5);   // same grain as the relief
    const ground = new THREE.Mesh(frameGeo, new THREE.MeshLambertMaterial({ map: tex }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.05;
    scene.add(ground);
    const reliefTex = noiseTexture([92, 118, 62], 46);
    reliefTex.repeat.set(200, 200);
    const reliefGeo = new THREE.PlaneGeometry(TERRAIN_HALF * 2, TERRAIN_HALF * 2, TERRAIN_SEGMENTS, TERRAIN_SEGMENTS);
    reliefGeo.rotateX(-Math.PI / 2);
    this.relief = new THREE.Mesh(reliefGeo, new THREE.MeshLambertMaterial({ map: reliefTex, vertexColors: true }));
    scene.add(this.relief);

    // A winding dirt road (serpentine) gives a strong motion cue and a sensible place for a vehicle.
    const roadTex = noiseTexture([120, 104, 80], 30);
    roadTex.wrapS = roadTex.wrapT = THREE.RepeatWrapping;
    const road = new THREE.Mesh(roadGeometry(), new THREE.MeshLambertMaterial({ map: roadTex, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -24 }));
    scene.add(road);
    this.road = road;
  }
  road: THREE.Mesh;
  private relief: THREE.Mesh;

  /** Shape the ground and the road to the current relief (call after setupTerrain). */
  applyRelief() {
    const pos = this.relief.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setY(i, groundY(pos.getX(i), pos.getZ(i)));
    pos.needsUpdate = true;
    this.relief.geometry.computeVertexNormals();
    // shade the relief so that it reads from the air: slopes facing away from the sun darker, hollows a little
    // darker, crests lighter, crater pits brown churned earth
    const nor = this.relief.geometry.attributes.normal as THREE.BufferAttribute;
    const sun = new THREE.Vector3(120, 200, 80).normalize(), n = new THREE.Vector3();
    const col = new Float32Array(pos.count * 3), c = new THREE.Color(), earth = new THREE.Color(0.62, 0.48, 0.34);
    for (let i = 0; i < pos.count; i++) {
      n.fromBufferAttribute(nor, i);
      const light = 0.72 + 0.5 * (n.dot(sun) - 0.84) / 0.16;            // flat ground ~ the old colour
      const h = Math.max(-1, Math.min(1, pos.getY(i) / 12));
      c.setScalar(Math.max(0.45, Math.min(1.15, light + 0.12 * h + 0.2)));
      const pit = Math.min(1, -craterAt(pos.getX(i), pos.getZ(i)) / 0.8);
      if (pit > 0) c.lerp(earth.clone().multiplyScalar(c.r), pit * 0.8);
      col.set([c.r, c.g, c.b], i * 3);
    }
    this.relief.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.road.geometry.dispose();
    this.road.geometry = roadGeometry();
  }

  /** Scatter trees and bushes, keeping clear zones around given points (start, target). */
  scatterTrees(count: number, clear: { x: number; z: number; r: number }[], bushes = 0,
    near?: { x: number; z: number; count: number }, thicket?: { z0: number; z1: number; halfWidth: number }) {
    if (this.treeMesh) { this.scene.remove(this.treeMesh, this.crownMesh!, this.blobMesh!); }
    if (this.bushMesh) { this.scene.remove(this.bushMesh); this.bushMesh = undefined; }
    this.trees = [];
    while (this.trees.length < count) {
      const x = (Math.random() - 0.5) * 900;
      const z = (Math.random() - 0.5) * 900;
      if (roadDistance(x, z) < ROAD_WIDTH / 2 + 3) continue; // keep the road and its verges free
      if (clear.some((c) => Math.hypot(x - c.x, z - c.z) < c.r)) continue;
      this.trees.push(makeTree(x, z, false));
    }
    if (thicket) {
      // a dense belt of tall trees on a jittered 4.2 m grid: gaps of about 2 m between trunks; the road stays open
      for (let z = thicket.z0; z <= thicket.z1; z += 4.2) {
        for (let x = -thicket.halfWidth; x <= thicket.halfWidth; x += 4.2) {
          const tx = x + (Math.random() - 0.5) * 2.4, tz = z + (Math.random() - 0.5) * 2.4;
          if (roadDistance(tx, tz) < ROAD_WIDTH / 2 + 1) continue;
          if (clear.some((c) => Math.hypot(tx - c.x, tz - c.z) < c.r)) continue;
          this.trees.push(makeTree(tx, tz, true));
        }
      }
    }
    count = this.trees.length;
    const spruces = this.trees.filter((t) => (t.kind ?? 'spruce') === 'spruce'), blobs = this.trees.filter((t) => t.kind && t.kind !== 'spruce');
    const white = () => new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.treeMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.7, 1, 1, 6), white(), count);
    this.crownMesh = new THREE.InstancedMesh(new THREE.ConeGeometry(2, 1, 7), new THREE.MeshLambertMaterial({ color: 0x2f5a30 }), Math.max(1, spruces.length));
    this.crownMesh.count = spruces.length;
    this.blobMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), Math.max(1, blobs.length));
    this.blobMesh.count = blobs.length;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
    const bark = { spruce: 0x4b3a2a, leaf: 0x4a3b2c, birch: 0xe6e2d6, pine: 0x7a4a30 };
    let si = 0, bi = 0;
    this.trees.forEach((t, i) => {
      const ty = t.y ?? 0, kind = t.kind ?? 'spruce';
      // trunk: from just under the ground (it may stand on a slope) up into the crown
      const top = kind === 'spruce' ? t.h * 0.4 : CROWN[kind].c * t.h;
      const tr = kind === 'spruce' ? 0.35 : CROWN[kind].trunk;
      m.compose(new THREE.Vector3(t.x, ty + (top - 0.3) / 2, t.z), q.identity(), new THREE.Vector3(tr, top + 0.3, tr));
      this.treeMesh!.setMatrixAt(i, m);
      this.treeMesh!.setColorAt(i, col.setHex(bark[kind]));
      if (kind === 'spruce') {
        m.compose(new THREE.Vector3(t.x, ty + t.h * 0.6, t.z), q.identity(), new THREE.Vector3(1, t.h * 0.8, 1));
        this.crownMesh!.setMatrixAt(si++, m);
      } else {
        const k = CROWN[kind], cr = t.cr ?? 2;
        q.setFromEuler(new THREE.Euler(0, Math.random() * 6.3, 0));
        m.compose(new THREE.Vector3(t.x, ty + k.c * t.h, t.z), q, new THREE.Vector3(cr, k.v * t.h, cr * (0.85 + Math.random() * 0.15)));
        this.blobMesh!.setMatrixAt(bi, m);
        const hue = kind === 'pine' ? 0.33 : kind === 'birch' ? 0.25 : 0.27 + Math.random() * 0.05;
        const light = kind === 'pine' ? 0.12 : kind === 'birch' ? 0.2 : 0.14 + Math.random() * 0.04;
        this.blobMesh!.setColorAt(bi++, col.setHSL(hue + (Math.random() - 0.5) * 0.02, 0.5, light));
      }
    });
    this.scene.add(this.treeMesh, this.crownMesh, this.blobMesh);
    if (bushes > 0 || near) this.scatterBushes(bushes, clear, near);
  }

  /** Low round bushes: also obstacles (they bring down a drone flying low). */
  private scatterBushes(spread: number, clear: { x: number; z: number; r: number }[], near?: { x: number; z: number; count: number }) {
    const nearCount = near?.count ?? 0, count = spread + nearCount;
    const geo = new THREE.IcosahedronGeometry(1, 1);
    this.bushMesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0x3d6332, flatShading: true }), count);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    let n = 0;
    while (n < count) {
      let x: number, z: number;
      if (n < nearCount && near) {
        // a thicket round the target: 5-20 m away, never on top of it, not on the drone's start
        const a = Math.random() * Math.PI * 2, d = 5 + Math.random() * 15;
        x = near.x + Math.cos(a) * d; z = near.z + Math.sin(a) * d;
        if (Math.hypot(x, z) < 20) continue;
      } else {
        x = (Math.random() - 0.5) * 900; z = (Math.random() - 0.5) * 900;
        if (clear.some((c) => Math.hypot(x - c.x, z - c.z) < c.r * 0.8)) continue;
      }
      if (roadDistance(x, z) < ROAD_WIDTH / 2 + 1.5) continue;
      const r = 0.7 + Math.random() * 0.6, h = 1.0 + Math.random() * 0.9;
      q.setFromEuler(new THREE.Euler(0, Math.random() * 6.3, 0));
      const y = groundY(x, z);
      m.compose(new THREE.Vector3(x, y + h * 0.45, z), q, new THREE.Vector3(r, h * 0.6, r * (0.8 + Math.random() * 0.4)));
      this.bushMesh.setMatrixAt(n, m);
      this.bushMesh.setColorAt(n, new THREE.Color().setHSL(0.27 + Math.random() * 0.06, 0.35, 0.22 + Math.random() * 0.08));
      this.trees.push({ x, y, z, r: r * 0.85, h });
      n++;
    }
    this.scene.add(this.bushMesh);
  }
}

/**
 * Height for a road vertex: just over the drawn ground here and half a step either way along the road (the ribbon is
 * straight between its vertices while the ground mesh bends), so that the road never dips under the grass.
 */
function roadY(x: number, z: number) {
  let y = meshY(x, z);
  for (const [dx, dz] of [[1.25, 0], [-1.25, 0], [0, 1.25], [0, -1.25]]) y = Math.max(y, meshY(x + dx, z + dz));
  return y + 0.15;
}

/** A ribbon along the road centre line, 2 m steps. */
function roadGeometry() {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const steps = Math.round(ROAD_HALF * 2 / 1.25);
  for (let i = 0; i <= steps; i++) {
    const z = -ROAD_HALF + i * 1.25;
    const x = roadX(z), s = roadSlope(z), n = Math.sqrt(1 + s * s);
    const nx = 1 / n, nz = -s / n;              // unit normal to the tangent (s, 1)
    const h = ROAD_WIDTH / 2;
    const ax = x - nx * h, az = z - nz * h, bx = x + nx * h, bz = z + nz * h;
    pos.push(ax, roadY(ax, az), az, bx, roadY(bx, bz), bz);
    uv.push(0, z / 6, 1, z / 6);
    if (i < steps) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
