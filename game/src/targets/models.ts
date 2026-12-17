// Procedural low-poly models of the targets, built from rounded boxes, cylinders and capsules.
// Local frame of every model: length along X (front is +X), width along Z (+Z is the right side),
// up is Y, ground at y = 0. All vehicles are generic (no brands).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { groundY } from '../world/terrain';
import { roadDistance } from '../world/road';

type V3 = [number, number, number];
const vec = (p: V3) => new THREE.Vector3(p[0], p[1], p[2]);

/** Oriented hit box in the target's local space (metres). */
export interface HitBox { half: THREE.Vector3; centre: THREE.Vector3 }

/** A part of the target that gives the weak-spot score multiplier when struck. */
/** An obstacle on the ground the drone can strike (world space). */
/** y: the ground under the obstacle (0 when left out). */
export interface Obstacle { x: number; y?: number; z: number; r: number; h: number }

export interface WeakSpot { name: string; box: HitBox }

/** What a model may use each physics step. */
export interface UpdateCtx {
  /** Drone position in the target's local space; null while the drone is not flying. */
  drone: THREE.Vector3 | null;
  /** The same position in world space. */
  droneWorld: THREE.Vector3 | null;
  /** The point the target was placed at (world space). */
  home: THREE.Vector3;
  destroyed: boolean;
  /** Behaviour settings from the round data (0 = feature off). */
  cfg: {
    fireRange: number; burstSec: number; smokeEverySec: number; arena: number; cover: number;
    /** Electronic-warfare vehicles round the target: how many, jamming radius, loop radius, speed range. */
    ew?: { count: number; zone: number; loop: number; speed: [number, number] };
  };
  /** The soldier with this muzzle fires a burst at the drone. */
  burst: (muzzle: THREE.Object3D) => void;
  /** Local point -> world point (new vector). */
  toWorld: (local: THREE.Vector3) => THREE.Vector3;
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export interface Model {
  group: THREE.Group;
  /** World-space effects (smoke); the game adds this group to the scene. */
  fx: THREE.Group;
  /** Hit boxes (local space); a strike inside any of them counts. */
  boxes: HitBox[];
  /** Protective cages: a strike here scores no weak-spot multiplier. */
  cages: HitBox[];
  weak: WeakSpot[];
  /** Crew figures: they disappear when the target is destroyed (no bodies). */
  crew: THREE.Object3D[];
  mats: THREE.MeshStandardMaterial[];
  /** Speed factor 0..1 set by the model (stops while soldiers lie down, slows in smoke). */
  motion: { factor: number };
  /** Once after the target has been placed (home is known). */
  init?: (ctx: UpdateCtx) => void;
  /** Per physics step: behaviour, firing, hit boxes that move with the figures. */
  update?: (dt: number, ctx: UpdateCtx) => void;
  /** Per rendered frame: animation of the world-space effects. */
  fxUpdate?: (dt: number, destroyed: boolean) => void;
  /** True while the target is hidden in its smoke. */
  concealed?: () => boolean;
  /** Extra obstacles the model puts into the world (bushes of an ambush), world space; valid after init. */
  obstacles: Obstacle[];
  /** Jamming at a world point: 0 = clean, rising to 1 at the edge of a jamming zone, 1 inside it. */
  jamming?: (world: THREE.Vector3) => number;
}

interface Parts {
  boxes: HitBox[]; cages?: HitBox[]; weak?: WeakSpot[]; motion?: { factor: number };
  init?: Model['init']; update?: Model['update']; fxUpdate?: Model['fxUpdate']; concealed?: Model['concealed']; obstacles?: Obstacle[]; jamming?: Model['jamming'];
}
const hb = (half: V3, centre: V3): HitBox => ({ half: vec(half), centre: vec(centre) });

/** White painted marking (decal) drawn on a canvas; used on roof and sides of every target. */
export function markingTexture(letter: string) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 128, 128);
  g.fillStyle = '#f4f4f0';
  g.font = 'bold 120px Arial, Helvetica, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(letter, 64, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function decal(tex: THREE.Texture, w: number, h: number) {
  return new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
}

/** Disruptive-pattern camouflage for uniforms and helmet covers. */
function camoTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#566038';
  g.fillRect(0, 0, 128, 128);
  const cols = ['#3f4a2b', '#6b6f45', '#2f3a22', '#7a7552'];
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 46; i++) {
    g.fillStyle = cols[i % 4];
    g.beginPath();
    g.ellipse(rnd() * 128, rnd() * 128, 6 + rnd() * 14, 4 + rnd() * 9, rnd() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Elbow / knee position for a two-bone limb from `a` to `b`; the joint bends towards `pole`. */
function twoBone(a: THREE.Vector3, b: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3) {
  const ab = b.clone().sub(a);
  const d = Math.max(0.05, Math.min(ab.length(), l1 + l2 - 1e-3));
  const dir = ab.normalize();
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const perp = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir)));
  if (perp.lengthSq() < 1e-6) perp.set(0, 1, 0);
  return a.clone().addScaledVector(dir, x).addScaledVector(perp.normalize(), h);
}

const PAINT = 0x57613d, PAINT_DARK = 0x424a2f, CANVAS = 0x505c3a, RUBBER = 0x191a18,
  STEEL = 0x2a2c28, GREY = 0x6c6f68, LAMP = 0xd9dccb, SEAT = 0x2a2b25;

class Builder {
  readonly group = new THREE.Group();
  readonly crew: THREE.Object3D[] = [];
  readonly mats: THREE.MeshStandardMaterial[] = [];
  readonly fx = new THREE.Group();
  private crewMode = false;
  private markTex: THREE.Texture;
  private camo?: THREE.Texture;

  constructor(marking: string) { this.markTex = markingTexture(marking); }

  mat(color: number, rough = 0.8, extra: THREE.MeshStandardMaterialParameters = {}) {
    const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, ...extra });
    this.mats.push(m);
    return m;
  }
  camoMat() {
    this.camo ??= camoTexture();
    return this.mat(0xffffff, 0.95, { map: this.camo });
  }
  glass() { return this.mat(0xa7bdc8, 0.1, { transparent: true, opacity: 0.28, depthWrite: false }); }

  private put<T extends THREE.Object3D>(o: T, parent?: THREE.Object3D): T {
    (parent ?? this.group).add(o);
    if (this.crewMode && !parent) this.crew.push(o);
    return o;
  }

  box(size: V3, m: THREE.Material, pos: V3, radius = 0.03, rot: V3 = [0, 0, 0], parent?: THREE.Object3D) {
    const r = Math.max(0.001, Math.min(radius, Math.min(...size) / 2 - 0.002));
    const mesh = new THREE.Mesh(new RoundedBoxGeometry(size[0], size[1], size[2], 2, r), m);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    return this.put(mesh, parent);
  }

  /** Plain (not rounded) box: cheap, for rods and lattices. */
  bar(size: V3, m: THREE.Material, pos: V3) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), m);
    mesh.position.set(pos[0], pos[1], pos[2]);
    return this.put(mesh);
  }

  /** Cylinder with its axis along x, y or z. */
  cyl(r: number, len: number, m: THREE.Material, pos: V3, axis: 'x' | 'y' | 'z' = 'y', segs = 16) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, segs), m);
    if (axis === 'x') mesh.rotation.z = Math.PI / 2;
    else if (axis === 'z') mesh.rotation.x = Math.PI / 2;
    mesh.position.set(pos[0], pos[1], pos[2]);
    return this.put(mesh);
  }

  sphere(r: number, m: THREE.Material, pos: V3, scale: V3 = [1, 1, 1]) {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10), m);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.scale.set(scale[0], scale[1], scale[2]);
    return this.put(mesh);
  }

  torus(R: number, tube: number, m: THREE.Material, pos: V3, rot: V3 = [0, 0, 0]) {
    const mesh = new THREE.Mesh(new THREE.TorusGeometry(R, tube, 8, 24), m);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    return this.put(mesh);
  }

  /** Rounded rod between two points. */
  limb(a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) {
    const d = b.clone().sub(a), len = d.length();
    const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.001, len - 2 * r), 4, 8), m);
    mesh.position.copy(a).addScaledVector(d, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    return this.put(mesh);
  }
  rod(a: V3, b: V3, r: number, m: THREE.Material) { return this.limb(vec(a), vec(b), r, m); }

  /** Tyre with a rim; the axle runs along z (or along x for a spare wheel mounted sideways). */
  wheel(pos: V3, r: number, w: number, tyre: THREE.Material, rim: THREE.Material, axis: 'z' | 'x' = 'z') {
    const g = new THREE.Group();
    g.position.set(pos[0], pos[1], pos[2]);
    if (axis === 'z') g.rotation.x = Math.PI / 2; else g.rotation.z = Math.PI / 2;
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 24), tyre));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(r * 0.58, r * 0.58, w + 0.03, 18), rim));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(r * 0.22, r * 0.22, w + 0.07, 10), tyre));
    return this.put(g);
  }

  /** Motorcycle wheel with a thin tyre and spokes (axle along z). */
  spokeWheel(pos: V3, r: number, tyre: THREE.Material, rim: THREE.Material) {
    const g = new THREE.Group();
    g.position.set(pos[0], pos[1], pos[2]);
    g.add(new THREE.Mesh(new THREE.TorusGeometry(r - 0.055, 0.055, 8, 28), tyre));
    g.add(new THREE.Mesh(new THREE.TorusGeometry(r - 0.11, 0.012, 6, 28), rim));
    for (let i = 0; i < 8; i++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(2 * (r - 0.11), 0.008, 0.008), rim);
      s.rotation.z = (i * Math.PI) / 8;
      g.add(s);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.12, 10), rim);
    hub.rotation.x = Math.PI / 2;
    g.add(hub);
    return this.put(g);
  }

  /** Marking lying flat, readable from above (text up = +X). */
  roofMark(size: number, x: number, y: number, z = 0) {
    const d = decal(this.markTex, size, size);
    d.rotation.x = -Math.PI / 2;
    d.rotation.z = -Math.PI / 2;
    d.position.set(x, y, z);
    this.put(d);
  }

  /** Marking on both sides of the vehicle. */
  sideMarks(size: number, x: number, y: number, z: number) {
    for (const side of [1, -1]) {
      const d = decal(this.markTex, size, size);
      d.position.set(x, y, side * z);
      if (side < 0) d.rotation.y = Math.PI;
      this.put(d);
    }
  }

  /** Extrudes a side-view outline (x, y points) across `width`, centred on z = 0. */
  profile(pts: [number, number][], width: number, m: THREE.Material, pos: V3 = [0, 0, 0], bevel = 0.05) {
    const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    const depth = Math.max(0.01, width - 2 * bevel);
    const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 1 });
    geo.translate(0, 0, -depth / 2);
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(pos[0], pos[1], pos[2]);
    return this.put(mesh);
  }

  /** Anti-drone cage roof: a lattice of thin rods over [x0..x1] x [z0..z1] at height y, on short posts. */
  grate(x0: number, x1: number, z0: number, z1: number, y: number, m: THREE.Material, step = 0.3, post = 0.35) {
    const nx = Math.max(1, Math.round((x1 - x0) / step)), nz = Math.max(1, Math.round((z1 - z0) / step));
    for (let i = 0; i <= nz; i++) this.bar([x1 - x0, 0.03, 0.03], m, [(x0 + x1) / 2, y, z0 + ((z1 - z0) * i) / nz]);
    for (let i = 0; i <= nx; i++) this.bar([0.03, 0.03, z1 - z0], m, [x0 + ((x1 - x0) * i) / nx, y + 0.03, (z0 + z1) / 2]);
    if (post > 0) for (const x of [x0, x1]) for (const z of [z0, z1]) this.bar([0.04, post, 0.04], m, [x, y - post / 2, z]);
  }

  /** Vertical slat screen in a plane x = const (`along: 'z'`) or z = const (`along: 'x'`). */
  screen(along: 'x' | 'z', c: number, a0: number, a1: number, y0: number, y1: number, m: THREE.Material, step = 0.22) {
    const n = Math.max(1, Math.round((a1 - a0) / step)), h = y1 - y0;
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      this.bar([0.03, h, 0.03], m, along === 'z' ? [c, y0 + h / 2, a] : [a, y0 + h / 2, c]);
    }
    for (const y of [y0, y1]) {
      this.bar(along === 'z' ? [0.03, 0.03, a1 - a0] : [a1 - a0, 0.03, 0.03], m, along === 'z' ? [c, y, (a0 + a1) / 2] : [(a0 + a1) / 2, y, c]);
    }
  }

  /** A generic assault rifle (prop) pointing along +X, origin at the receiver; with a muzzle point and a muzzle flash. */
  rifle() {
    const metal = this.mat(0x23262a, 0.5), wood = this.mat(0x5a4029, 0.8), poly = this.mat(0x1c1d1b, 0.7);
    const g = new THREE.Group();
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rz = 0) => {
      const o = new THREE.Mesh(geo, m);
      o.position.set(x, y, z);
      o.rotation.z = rz;
      g.add(o);
      return o;
    };
    add(new RoundedBoxGeometry(0.34, 0.075, 0.05, 2, 0.012), metal, 0, 0, 0);              // receiver
    add(new RoundedBoxGeometry(0.24, 0.06, 0.052, 2, 0.015), wood, 0.27, -0.01, 0);        // handguard
    add(new THREE.CylinderGeometry(0.011, 0.011, 0.5, 8), metal, 0.42, 0.008, 0, Math.PI / 2);   // barrel
    add(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 6), metal, 0.3, 0.045, 0, Math.PI / 2);    // gas tube
    add(new THREE.BoxGeometry(0.012, 0.04, 0.012), metal, 0.6, 0.03, 0);                   // front sight
    add(new THREE.CylinderGeometry(0.017, 0.017, 0.05, 8), metal, 0.68, 0.008, 0, Math.PI / 2);  // muzzle device
    add(new RoundedBoxGeometry(0.05, 0.17, 0.04, 2, 0.01), poly, 0.07, -0.11, 0, 0.28);    // magazine
    add(new RoundedBoxGeometry(0.035, 0.09, 0.04, 2, 0.01), poly, -0.09, -0.07, 0, -0.3);  // pistol grip
    add(new RoundedBoxGeometry(0.28, 0.06, 0.035, 2, 0.01), wood, -0.3, -0.02, 0, -0.1);   // stock
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0.72, 0.008, 0);
    g.add(muzzle);
    const flash = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffc060 }));
    flash.position.set(0.77, 0.008, 0);
    flash.scale.set(1.8, 1, 1);
    flash.visible = false;
    g.add(flash);
    return { group: g, muzzle, flash };
  }

  /**
   * A soldier on foot with a rifle: camouflage uniform, plate carrier with pouches, backpack, helmet with a cover,
   * goggles, knee pads, boots. `pose(phase, lie)`: running (phase) and lying prone behind the rifle (lie 0..1).
   * The group faces +X; rotate it about y to face another way.
   */
  runner(parent: THREE.Object3D = this.group) {
    const uniform = this.camoMat(), helmetM = this.camoMat(), vest = this.mat(0x3b4230, 0.9), dark = this.mat(0x1d1e1b, 0.9),
      face = this.mat(0x3a392f, 0.95), pack = this.mat(0x353b29, 0.95), glasses = this.mat(0x15171a, 0.25), skin = this.mat(0xb48a6a, 0.8);
    const g = new THREE.Group();
    parent.add(g);
    this.crew.push(g);
    const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, at: THREE.Object3D, x: number, y: number, z: number) => {
      const o = new THREE.Mesh(geo, m);
      o.position.set(x, y, z);
      at.add(o);
      return o;
    };
    const pivot = (at: THREE.Object3D, x: number, y: number, z: number) => {
      const o = new THREE.Group();
      o.position.set(x, y, z);
      at.add(o);
      return o;
    };
    const body = pivot(g, 0, 0.95, 0);
    // a man's outline: broad chest and shoulders over a narrower waist, pelvis under the belt
    this.box([0.24, 0.3, 0.44], uniform, [0, 0.37, 0], 0.09, [0, 0, 0], body);                 // chest
    this.box([0.2, 0.2, 0.34], uniform, [0, 0.14, 0], 0.07, [0, 0, 0], body);                  // waist
    this.box([0.21, 0.16, 0.36], uniform, [0, -0.04, 0], 0.07, [0, 0, 0], body);               // pelvis
    this.box([0.23, 0.07, 0.37], dark, [0, 0.05, 0], 0.02, [0, 0, 0], body);                    // belt
    for (const z of [-0.2, 0.2]) mesh(new THREE.SphereGeometry(0.075, 10, 8), uniform, body, 0, 0.47, z);   // deltoids
    this.box([0.06, 0.34, 0.32], vest, [0.14, 0.31, 0], 0.02, [0, 0, 0], body);                 // chest plate
    this.box([0.05, 0.34, 0.32], vest, [-0.135, 0.31, 0], 0.02, [0, 0, 0], body);               // back plate
    for (const z of [-0.11, 0, 0.11]) this.box([0.07, 0.12, 0.08], dark, [0.19, 0.2, z], 0.02, [0, 0, 0], body);   // magazine pouches
    for (const z of [-0.13, 0.13]) this.box([0.04, 0.3, 0.05], vest, [0, 0.43, z], 0.01, [0, 0, 0], body);          // shoulder straps
    this.box([0.2, 0.36, 0.3], pack, [-0.25, 0.34, 0], 0.05, [0, 0, 0], body);                  // backpack
    this.box([0.14, 0.12, 0.26], pack, [-0.28, 0.1, 0], 0.04, [0, 0, 0], body);                 // lower pouch
    mesh(new THREE.CylinderGeometry(0.06, 0.066, 0.08, 10), face, body, 0.02, 0.55, 0);          // neck
    const head = mesh(new THREE.SphereGeometry(0.108, 12, 10), face, body, 0.04, 0.685, 0);
    head.scale.set(1, 1.1, 0.95);
    this.box([0.045, 0.045, 0.17], glasses, [0.125, 0.71, 0], 0.012, [0, 0, 0], body);          // goggles
    this.box([0.03, 0.03, 0.1], skin, [0.13, 0.655, 0], 0.01, [0, 0, 0], body);                 // face below the goggles
    const helmet = mesh(new THREE.SphereGeometry(0.135, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56), helmetM, body, 0.035, 0.705, 0);
    helmet.scale.set(1.12, 1, 1.07);
    for (const z of [-0.14, 0.14]) this.box([0.12, 0.05, 0.02], dark, [0.03, 0.68, z], 0.008, [0, 0, 0], body);    // side rails

    const legs: { hip: THREE.Group; knee: THREE.Group; ankle: THREE.Group }[] = [];
    for (const sz of [-1, 1]) {
      const hip = pivot(g, 0, 0.95, sz * 0.1);
      const thigh = mesh(new THREE.CapsuleGeometry(0.085, 0.27, 4, 10), uniform, hip, 0.01, -0.215, 0);
      thigh.scale.set(1.05, 1, 0.95);                                                           // a thigh, not a tube
      mesh(new THREE.BoxGeometry(0.06, 0.12, 0.1), dark, hip, 0, -0.2, sz * 0.085);             // thigh pouch
      const knee = pivot(hip, 0, -0.43, 0);
      const shin = mesh(new THREE.CapsuleGeometry(0.066, 0.29, 4, 10), uniform, knee, -0.005, -0.2, 0);
      shin.scale.set(1.1, 1, 0.9);                                                              // calf
      mesh(new THREE.SphereGeometry(0.07, 8, 6), dark, knee, 0.05, 0.01, 0);                    // knee pad
      const ankle = pivot(knee, 0, -0.44, 0);
      this.box([0.27, 0.11, 0.11], dark, [0.06, -0.035, 0], 0.035, [0, 0, 0], ankle);           // boot
      this.box([0.29, 0.03, 0.12], pack, [0.06, -0.09, 0], 0.01, [0, 0, 0], ankle);             // sole
      mesh(new THREE.CylinderGeometry(0.068, 0.072, 0.12, 10), dark, ankle, 0, 0.04, 0);        // boot shaft
      legs.push({ hip, knee, ankle });
    }

    // rifle, carried at the chest or aimed along the ground; arms are posed to the rifle every frame
    const rifle = this.rifle();
    g.add(rifle.group);
    const bones = [0, 1].map(() => {
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.2, 4, 8), uniform);
      const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.186, 4, 8), uniform);
      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), uniform);
      const glove = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), dark);
      g.add(upper, fore, shoulder, glove);
      return { upper, fore, shoulder, glove };
    });
    const Y = new THREE.Vector3(0, 1, 0);
    const bone = (m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) => {
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(Y, b.clone().sub(a).normalize());
    };
    const grips: V3[] = [[0.26, -0.05, 0], [-0.09, -0.1, 0]];   // left hand on the handguard, right hand on the grip (rifle space)

    /**
     * Running gait, one cycle per 2 pi of `phase` (the legs half a cycle apart): the thigh swings further forward
     * than back; the knee folds hard while the leg swings through and stays a little bent under the load; the foot
     * pushes off with the toe and lands flat; the body bounces twice a cycle (lowest at mid-stance), twists with
     * the stride and rolls a little over the standing leg.
     */
    const pose = (phase: number, lie: number) => {
      const stand = 1 - lie;
      // leg angles first, so that the body can be set at a height where the standing foot meets the ground
      const ang = [0, 1].map((i) => {
        const p = phase + (i === 0 ? 0 : Math.PI);
        const hip = 0.12 + 0.68 * Math.sin(p);                                     // +: thigh forward
        const swing = Math.max(0, Math.sin(p + 1.4));
        const knee = 0.25 + 1.3 * swing * swing + 0.22 * Math.max(0, -Math.cos(p)); // folding in the swing, give in stance
        const toe = 0.55 * Math.max(0, -Math.sin(p) - 0.3) * (Math.cos(p) > 0 ? 1 : 0); // push-off as the leg leaves the ground
        const a1 = hip * stand - 1.5 * lie, a2 = -knee * stand, a3 = (knee - hip) * stand - toe * stand + 0.15 * lie;
        // lowest point of the sole below the hip (side view: thigh 0.43, shin 0.44, sole 0.105 under the ankle)
        const k = a1 + a2, f = k + a3;
        const ay = -0.43 * Math.cos(a1) - 0.44 * Math.cos(k);
        const sole = Math.min(...[-0.085, 0.205].map((x) => ay + x * Math.sin(f) - 0.105 * Math.cos(f)));
        return { a1, a2, a3, sole };
      });
      const low = 0.95 + Math.min(ang[0].sole, ang[1].sole);                       // lowest sole with the hip at 0.95
      const bounce = -Math.min(0, low) - 0.5 * Math.max(0, low);                   // feet on the ground; half the airborne lift
      body.position.set(-0.55 * lie, 0.95 - 0.78 * lie + bounce * stand, 0);
      body.rotation.set(0.05 * Math.sin(phase) * stand, 0.14 * Math.sin(phase) * stand, -0.25 - 1.2 * lie - 0.03 * Math.cos(2 * phase) * stand);
      body.updateMatrix();
      legs.forEach((l, i) => {
        const a = ang[i], sz = i === 0 ? -1 : 1;
        l.hip.position.set(-0.55 * lie, 0.95 - 0.78 * lie + bounce * stand, sz * 0.1);
        l.hip.rotation.z = a.a1;
        l.knee.rotation.z = a.a2;
        l.ankle.rotation.z = a.a3;                                                  // sole kept near level, toe down at push-off
      });
      const standPos = new THREE.Vector3(0.2, 0.3, 0).applyMatrix4(body.matrix);
      rifle.group.position.set(standPos.x * stand + 0.2 * lie, standPos.y * stand + 0.12 * lie, 0);
      rifle.group.rotation.z = -0.22 * stand + 0.04 * lie;
      rifle.group.updateMatrix();
      [-1, 1].forEach((sz, i) => {
        const sh = new THREE.Vector3(0, 0.5, sz * 0.2).applyMatrix4(body.matrix);
        const hand = vec(grips[i]).applyMatrix4(rifle.group.matrix);
        const elbow = twoBone(sh, hand, 0.3, 0.27, new THREE.Vector3(-0.2, -0.8, sz * 0.8));
        bone(bones[i].upper, sh, elbow);
        bone(bones[i].fore, elbow, hand);
        bones[i].shoulder.position.copy(sh);
        bones[i].glove.position.copy(hand);
      });
    };
    pose(0, 0);
    return { group: g, pose, muzzle: rifle.muzzle, flash: rifle.flash };
  }

  /** A pintle machine gun on a pivot at `pos`, forward = +X; aim it by turning the pivot (order YZX: yaw, then pitch). */
  mg(pos: V3) {
    const metal = this.mat(0x23262a, 0.5), poly = this.mat(0x1c1d1b, 0.7), shield = this.mat(PAINT_DARK, 0.8);
    this.cyl(0.04, 0.3, metal, [pos[0], pos[1] - 0.15, pos[2]]);                      // post
    const pivot = new THREE.Group();
    pivot.position.set(pos[0], pos[1], pos[2]);
    pivot.rotation.order = 'YZX';
    this.group.add(pivot);
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rz = 0) => {
      const o = new THREE.Mesh(geo, m);
      o.position.set(x, y, z);
      o.rotation.z = rz;
      pivot.add(o);
    };
    add(new RoundedBoxGeometry(0.5, 0.1, 0.09, 2, 0.02), metal, 0.1, 0, 0);                      // receiver
    add(new THREE.CylinderGeometry(0.016, 0.016, 0.75, 8), metal, 0.62, 0.005, 0, Math.PI / 2);   // barrel
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 8), metal, 0.45, 0.005, 0, Math.PI / 2);      // barrel jacket
    add(new RoundedBoxGeometry(0.22, 0.16, 0.1, 2, 0.02), poly, 0.08, -0.13, 0.07);              // ammunition box
    add(new RoundedBoxGeometry(0.04, 0.3, 0.42, 2, 0.01), shield, 0.3, 0.02, 0);                 // gun shield
    const muzzle = new THREE.Object3D();
    muzzle.position.set(1.02, 0.005, 0);
    pivot.add(muzzle);
    const flash = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffc060 }));
    flash.position.set(1.08, 0.005, 0);
    flash.scale.set(1.8, 1, 1);
    flash.visible = false;
    pivot.add(flash);
    return { pivot, muzzle, flash };
  }

  finish(p: Parts): Model {
    return {
      group: this.group, fx: this.fx, crew: this.crew, mats: this.mats,
      boxes: p.boxes, cages: p.cages ?? [], weak: p.weak ?? [], motion: p.motion ?? { factor: 1 },
      init: p.init, update: p.update, fxUpdate: p.fxUpdate, concealed: p.concealed, obstacles: p.obstacles ?? [], jamming: p.jamming,
    };
  }

  /**
   * A stylised soldier: helmet, face covering, body armour with pouches, limbs with joints, gloves, boots.
   * Hands and feet are placed on controls; elbows and knees follow. `mark` paints the marking on the back plate.
   */
  soldier(o: { hip: V3; lean: number; hands: [V3, V3]; feet: [V3, V3]; mark?: boolean }) {
    const uniform = this.camoMat(), vest = this.mat(0x3b4230, 0.9), dark = this.mat(0x1d1e1b, 0.9),
      helmetM = this.camoMat(), face = this.mat(0x3a392f, 0.95), skin = this.mat(0xb48a6a, 0.8);
    const was = this.crewMode;
    this.crewMode = true;

    const P = vec(o.hip);
    const s = new THREE.Vector3(Math.sin(o.lean), Math.cos(o.lean), 0);
    const S = P.clone().addScaledVector(s, 0.5);                       // shoulder centre
    const headDir = new THREE.Vector3(Math.sin(o.lean * 0.4), Math.cos(o.lean * 0.4), 0);
    const H = S.clone().addScaledVector(headDir, 0.2);                 // head centre

    this.box([0.22, 0.17, 0.36], uniform, [P.x, P.y, P.z], 0.05);      // pelvis

    const torso = new THREE.Group();
    torso.position.copy(P).addScaledVector(s, 0.27);
    torso.rotation.z = -o.lean;                                        // top of the body leans towards +X
    this.put(torso);
    this.box([0.22, 0.5, 0.4], uniform, [0, 0, 0], 0.07, [0, 0, 0], torso);
    this.box([0.06, 0.32, 0.3], vest, [0.14, 0.03, 0], 0.02, [0, 0, 0], torso);      // chest plate
    this.box([0.05, 0.32, 0.3], vest, [-0.135, 0.03, 0], 0.02, [0, 0, 0], torso);   // back plate
    for (const z of [-0.1, 0, 0.1]) this.box([0.07, 0.11, 0.08], dark, [0.19, -0.07, z], 0.02, [0, 0, 0], torso); // pouches
    if (o.mark) {
      const d = decal(this.markTex, 0.27, 0.27);
      d.rotation.y = -Math.PI / 2;                                     // faces backwards (-X)
      d.position.set(-0.163, 0.03, 0);
      torso.add(d);
    }

    for (const sz of [-1, 1]) {
      const i = sz < 0 ? 0 : 1;
      const sh = S.clone().add(new THREE.Vector3(0, 0, sz * 0.2));
      const hand = vec(o.hands[i]);
      const elbow = twoBone(sh, hand, 0.3, 0.27, new THREE.Vector3(-0.3, -0.6, sz * 0.8));
      this.sphere(0.06, uniform, [sh.x, sh.y, sh.z]);
      this.limb(sh, elbow, 0.05, uniform);
      this.limb(elbow, hand, 0.042, uniform);
      this.sphere(0.05, dark, [hand.x, hand.y, hand.z]);               // glove

      const hip = P.clone().add(new THREE.Vector3(0, 0, sz * 0.1));
      const foot = vec(o.feet[i]);
      const knee = twoBone(hip, foot, 0.43, 0.43, new THREE.Vector3(1, 0.3, 0));
      this.limb(hip, knee, 0.075, uniform);
      this.limb(knee, foot, 0.06, uniform);
      this.box([0.3, 0.11, 0.11], dark, [foot.x + 0.07, foot.y - 0.04, foot.z], 0.04);   // boot
    }

    this.cyl(0.055, 0.12, face, [S.x + headDir.x * 0.08, S.y + headDir.y * 0.08, S.z]);   // neck
    this.sphere(0.108, face, [H.x, H.y, H.z], [1, 1.1, 0.95]);                              // head with face covering
    this.box([0.03, 0.035, 0.11], skin, [H.x + 0.085, H.y + 0.02, H.z], 0.01);            // eye slit
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.52), helmetM);
    helmet.scale.set(1.12, 1, 1.05);
    helmet.position.set(H.x, H.y + 0.015, H.z);
    this.put(helmet);

    this.crewMode = was;
  }
}

// ------------------------------------------------------------------------------------ riflemen and gunners

type RunnerRig = ReturnType<Builder['runner']>;

interface RiflemanEnv {
  drone: THREE.Vector3 | null;          // in the soldier's own frame
  range: number; burstSec: number;
  centre: THREE.Vector3; arena: number; // the area the soldier roams in
  spreadOut: boolean;                   // run straight away from the centre (the first seconds)
  burst: (muzzle: THREE.Object3D) => void;
}

/**
 * One soldier with his own mind: runs about chaotically inside the arena, drops prone when the drone is near,
 * turns to it and fires bursts, then gets up and runs on.
 */
class Rifleman {
  readonly r: RunnerRig;
  readonly pos = new THREE.Vector3();
  state: 'run' | 'down' | 'cover' | 'up' = 'run';
  lie = 0;
  private heading = Math.random() * Math.PI * 2;
  private want = this.heading;
  private turnT = Math.random() * 2;
  private stateT = 0;
  private runMin = 3 + Math.random() * 4;
  private coverT = 0;
  private fireT = 0.6 + Math.random() * 1.4;
  private flashT = 0;
  private phase = Math.random() * 6;
  private yaw = this.heading;
  private speed = 4 + Math.random() * 1.8;
  private v = 0;

  constructor(b: Builder, parent: THREE.Object3D, pos: THREE.Vector3) {
    this.r = b.runner(parent);
    this.place(pos);
  }

  place(pos: THREE.Vector3) {
    this.pos.copy(pos);
    this.r.group.position.set(pos.x, 0, pos.z);
  }

  update(dt: number, e: RiflemanEnv) {
    const d = e.drone;
    const threatened = !!d && e.range > 0 && Math.hypot(d.x - this.pos.x, d.z - this.pos.z) < e.range;
    switch (this.state) {
      case 'run':
        this.stateT += dt;
        if (threatened && this.stateT > this.runMin) this.state = 'down';
        break;
      case 'down':
        this.lie = Math.min(1, this.lie + dt / 0.5);
        if (this.lie >= 1) { this.state = 'cover'; this.coverT = 3 + Math.random() * 3; }
        break;
      case 'cover':
        this.coverT -= dt;
        if (this.coverT <= 0 || !threatened) this.state = 'up';
        break;
      case 'up':
        this.lie = Math.max(0, this.lie - dt / 0.5);
        if (this.lie <= 0) { this.state = 'run'; this.stateT = 0; this.runMin = 2.5 + Math.random() * 3.5; }
        break;
    }
    if (this.state === 'run') {
      this.turnT -= dt;
      const ox = this.pos.x - e.centre.x, oz = this.pos.z - e.centre.z, dist = Math.hypot(ox, oz);
      if (e.spreadOut && dist > 0.01) this.want = Math.atan2(-oz, ox);                 // straight away from the centre
      else if (dist > e.arena) this.want = Math.atan2(oz, -ox);                          // too far: back towards it
      else if (this.turnT <= 0) { this.want = this.heading + (Math.random() - 0.5) * 3.6; this.turnT = 1 + Math.random() * 1.8; }
      const maxTurn = 3 * dt;
      this.heading = wrap(this.heading + Math.max(-maxTurn, Math.min(maxTurn, wrap(this.want - this.heading))));
      const v = this.speed * (0.85 + 0.15 * Math.sin(this.phase * 0.21));
      this.v = v;
      this.pos.x += Math.cos(this.heading) * v * dt;
      this.pos.z -= Math.sin(this.heading) * v * dt;
    }
    const wantYaw = d && this.lie > 0.2 ? Math.atan2(-(d.z - this.pos.z), d.x - this.pos.x) : this.heading;
    this.yaw += wrap(wantYaw - this.yaw) * Math.min(1, dt * 8);
    // stride of about 1.85 m per cycle (two steps): about 2.5 strides a second at 4.5 m/s
    if (this.state !== 'run') this.v = 0;
    this.phase += dt * 2 * Math.PI * Math.max(1.6, this.v / 1.85) * (1 - this.lie);
    this.r.group.position.set(this.pos.x, 0, this.pos.z);
    this.r.group.rotation.y = this.yaw;
    this.r.pose(this.phase, this.lie);
    if (this.state === 'cover' && this.lie >= 1 && d) {
      this.fireT -= dt;
      if (this.fireT <= 0) {
        e.burst(this.r.muzzle);
        this.flashT = 0.26;
        this.fireT = e.burstSec * (0.7 + 0.6 * Math.random());
      }
    }
    this.flashT = Math.max(0, this.flashT - dt);
    this.r.flash.visible = this.flashT > 0 && Math.floor(this.flashT * 14) % 2 === 0;
  }
}

/** A machine gun on a vehicle: turns to the drone and fires bursts while the drone is in range. */
function makeGunner(b: Builder, pos: V3) {
  const gun = b.mg(pos);
  let yaw = 0, pitch = 0, fireT = 1 + Math.random(), flashT = 0;
  return (dt: number, ctx: UpdateCtx) => {
    const d = ctx.destroyed ? null : ctx.drone;
    const inRange = !!d && ctx.cfg.fireRange > 0 && Math.hypot(d.x - pos[0], d.z - pos[2]) < ctx.cfg.fireRange;
    let wantYaw = 0, wantPitch = 0.1;
    if (d && inRange) {
      wantYaw = Math.atan2(-(d.z - pos[2]), d.x - pos[0]);
      wantPitch = Math.min(1.2, Math.atan2(d.y - pos[1], Math.hypot(d.x - pos[0], d.z - pos[2])));
    }
    const k = Math.min(1, dt * 5);
    yaw += wrap(wantYaw - yaw) * k;
    pitch += (wantPitch - pitch) * k;
    gun.pivot.rotation.set(0, yaw, pitch);
    if (inRange) {
      fireT -= dt;
      if (fireT <= 0) {
        ctx.burst(gun.muzzle);
        flashT = 0.22;
        fireT = ctx.cfg.burstSec * (0.55 + 0.5 * Math.random());
      }
    }
    flashT = Math.max(0, flashT - dt);
    gun.flash.visible = flashT > 0 && Math.floor(flashT * 16) % 2 === 0;
  };
}

/** Covering riflemen of a vehicle: they roam the area around the place where the target started (world space). */
function makeCover(b: Builder, count: number) {
  const men = Array.from({ length: count }, () => new Rifleman(b, b.fx, new THREE.Vector3()));
  let t = 0;
  return {
    init: (ctx: UpdateCtx) => {
      men.forEach((m) => m.place(ctx.home.clone().add(new THREE.Vector3((Math.random() - 0.5) * 16, 0, (Math.random() - 0.5) * 16))));
    },
    update: (dt: number, ctx: UpdateCtx) => {
      t += dt;
      const drone = ctx.destroyed ? null : ctx.droneWorld;
      men.forEach((m) => m.update(dt, {
        drone, range: ctx.cfg.fireRange, burstSec: ctx.cfg.burstSec, centre: ctx.home,
        arena: Math.min(ctx.cfg.arena || 40, 45), spreadOut: t < 3, burst: ctx.burst,
      }));
    },
  };
}

/**
 * An ambush: riflemen lying in bushes away from the target. They do not move; while the drone is in range each
 * turns to it and fires bursts from the bush. The bushes are obstacles like any other.
 */
function makeAmbush(b: Builder, count: number, spots?: THREE.Vector3[]) {
  const bushMat = new THREE.MeshLambertMaterial({ color: 0x3a5f30, flatShading: true });
  const bushGeo = new THREE.IcosahedronGeometry(1, 1);
  const obstacles: Obstacle[] = [];
  const men = Array.from({ length: count }, () => {
    const r = b.runner(b.fx);
    const bush = new THREE.Group();
    b.fx.add(bush);
    return { r, bush, pos: new THREE.Vector3(), yaw: 0, fireT: 1 + Math.random() * 2, flashT: 0 };
  });
  return {
    obstacles,
    init: (ctx: UpdateCtx) => {
      obstacles.length = 0;
      const ring = (ctx.cfg.arena || 45) + 6;
      men.forEach((m, i) => {
        // given spots (an ambush on the approach), or spread round the target away from the road and the start
        if (spots) m.pos.copy(spots[i]);
        else for (let tries = 0; tries < 400; tries++) {
          const a = (i / count) * Math.PI * 2 + Math.random() * 1.2, d = ring + Math.random() * 12;
          m.pos.set(ctx.home.x + Math.cos(a) * d, 0, ctx.home.z + Math.sin(a) * d);
          if (roadDistance(m.pos.x, m.pos.z) > 8 && Math.hypot(m.pos.x, m.pos.z) > 35) break;
        }
        m.pos.y = groundY(m.pos.x, m.pos.z);
        m.r.group.position.copy(m.pos);
        m.r.pose(0, 1);
        // a clump of three or four bushes round the soldier, his head and rifle just showing
        m.bush.clear();
        const n = 3 + (i % 2);
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2 + Math.random() * 0.4, d = 1.6 + Math.random() * 0.4;
          const bx = m.pos.x + Math.cos(a) * d, bz = m.pos.z + Math.sin(a) * d;
          const r = 0.75 + Math.random() * 0.3, h = 1.1 + Math.random() * 0.4;
          const o = new THREE.Mesh(bushGeo, bushMat);
          const gy = groundY(bx, bz);
          o.position.set(bx, gy + h * 0.45, bz);
          o.scale.set(r, h * 0.6, r);
          o.rotation.y = Math.random() * 6;
          m.bush.add(o);
          obstacles.push({ x: bx, y: gy, z: bz, r: r * 0.85, h });
        }
      });
    },
    update: (dt: number, ctx: UpdateCtx) => {
      const d = ctx.destroyed ? null : ctx.droneWorld;
      for (const m of men) {
        const inRange = !!d && ctx.cfg.fireRange > 0 && Math.hypot(d.x - m.pos.x, d.z - m.pos.z) < ctx.cfg.fireRange;
        if (d && inRange) m.yaw += wrap(Math.atan2(-(d.z - m.pos.z), d.x - m.pos.x) - m.yaw) * Math.min(1, dt * 6);
        m.r.group.rotation.y = m.yaw;
        if (inRange) {
          m.fireT -= dt;
          if (m.fireT <= 0) { ctx.burst(m.r.muzzle); m.flashT = 0.26; m.fireT = ctx.cfg.burstSec * (0.7 + 0.6 * Math.random()); }
        }
        m.flashT = Math.max(0, m.flashT - dt);
        m.r.flash.visible = m.flashT > 0 && Math.floor(m.flashT * 14) % 2 === 0;
      }
    },
  };
}

/** Riflemen lying in bushes at given world spots, independent of the target (an ambush on the approach). */
export function buildAmbushLine(spots: THREE.Vector3[], marking: string) {
  const b = new Builder(marking);
  const ambush = makeAmbush(b, spots.length, spots);
  const ctx: UpdateCtx = {
    drone: null, droneWorld: null, home: new THREE.Vector3(), destroyed: false,
    cfg: { fireRange: 0, burstSec: 1.6, smokeEverySec: 0, arena: 0, cover: 0 },
    burst: () => {}, toWorld: (v) => v.clone(),
  };
  ambush.init(ctx);
  return {
    group: b.fx,
    obstacles: ambush.obstacles,
    /** Per physics step; `drone` is the drone's world position while it flies. */
    update(dt: number, drone: THREE.Vector3 | null, fire: { range: number; burstSec: number }, burst: (from: THREE.Vector3) => void) {
      ctx.droneWorld = drone;
      ctx.cfg.fireRange = fire.range; ctx.cfg.burstSec = fire.burstSec;
      ctx.burst = (muzzle) => { muzzle.updateWorldMatrix(true, false); burst(muzzle.getWorldPosition(new THREE.Vector3())); };
      ambush.update(dt, ctx);
    },
  };
}

// ------------------------------------------------------------------------------------ jeep (round 1)

function buildJeep(b: Builder): HitBox {
  const paint = b.mat(PAINT), dark = b.mat(STEEL, 0.6), rubber = b.mat(RUBBER, 0.95), rim = b.mat(GREY, 0.5),
    canvas = b.mat(CANVAS, 0.95), glass = b.glass(), seat = b.mat(SEAT, 0.9),
    lamp = b.mat(LAMP, 0.3, { emissive: 0x2a2a20 }), paint2 = b.mat(PAINT_DARK);

  b.box([4.0, 0.5, 1.76], paint, [0, 0.74, 0], 0.07);                 // lower tub
  b.box([1.45, 0.34, 1.74], paint, [1.3, 1.1, 0], 0.07);              // bonnet
  b.box([0.45, 0.4, 1.74], paint, [0.42, 1.13, 0], 0.06);             // cowl under the windscreen
  for (const z of [-0.85, 0.85]) b.box([1.6, 0.5, 0.08], paint, [-1.2, 1.2, z], 0.03);   // rear tub walls
  b.box([0.08, 0.5, 1.7], paint, [-1.98, 1.2, 0], 0.03);              // tailgate
  for (const z of [-0.88, 0.88]) b.box([0.95, 0.4, 0.05], paint, [-0.05, 1.1, z], 0.03); // low doors

  b.box([0.06, 0.4, 1.3], dark, [2.03, 1.1, 0], 0.02);                // grille
  for (let i = -2; i <= 2; i++) b.box([0.03, 0.32, 0.05], rim, [2.06, 1.1, i * 0.25], 0.01);
  for (const z of [-0.62, 0.62]) b.sphere(0.11, lamp, [1.99, 1.12, z], [0.55, 1, 1]); // headlights
  b.box([0.16, 0.2, 1.9], dark, [2.12, 0.55, 0], 0.04);               // front bumper
  b.box([0.14, 0.18, 1.9], dark, [-2.1, 0.55, 0], 0.04);              // rear bumper

  for (const x of [1.35, -1.35]) for (const z of [-0.98, 0.98]) {
    b.wheel([x, 0.42, z], 0.42, 0.3, rubber, rim);
    b.box([1.0, 0.07, 0.34], paint, [x, 0.97, z * 1.01], 0.03);       // wheel arch flare
  }
  b.wheel([-2.2, 0.95, 0.3], 0.42, 0.3, rubber, rim, 'x');            // spare wheel on the tailgate

  // windscreen, tilted back
  b.box([0.025, 0.56, 1.62], glass, [0.52, 1.55, 0], 0.005, [0, 0, 0.42]);
  for (const z of [-0.82, 0.82]) b.box([0.04, 0.6, 0.04], dark, [0.52, 1.55, z], 0.01, [0, 0, 0.42]);
  b.box([0.05, 0.05, 1.7], dark, [0.406, 1.81, 0], 0.01);
  // canvas top on posts
  b.box([1.6, 0.06, 1.8], canvas, [-0.3, 1.88, 0], 0.03);
  for (const z of [-0.82, 0.82]) b.box([0.05, 0.45, 0.05], dark, [-0.95, 1.67, z], 0.01);
  for (const z of [-0.95, 0.95]) b.box([0.04, 0.16, 0.1], dark, [0.56, 1.5, z], 0.01);   // mirrors
  b.rod([-1.95, 1.2, 0.8], [-1.95, 3.3, 0.7], 0.008, dark);           // antenna
  b.box([0.35, 0.5, 0.14], paint2, [-1.5, 1.0, -0.98], 0.03);         // jerrycan on the side

  // seats and steering wheel
  for (const z of [-0.45, 0.45]) {
    b.box([0.5, 0.12, 0.5], seat, [-0.15, 0.72, z], 0.04);
    b.box([0.1, 0.55, 0.5], seat, [-0.45, 1.0, z], 0.04, [0, 0, 0.12]);
  }
  b.torus(0.16, 0.018, dark, [0.26, 1.22, -0.45], [0, Math.PI / 2, 0.55]);
  b.rod([0.3, 1.13, -0.45], [0.42, 1.0, -0.45], 0.02, dark);

  b.soldier({ hip: [-0.15, 0.88, -0.45], lean: 0.12, hands: [[0.27, 1.2, -0.62], [0.27, 1.2, -0.28]], feet: [[0.5, 0.58, -0.55], [0.5, 0.58, -0.35]] });
  b.soldier({ hip: [-0.15, 0.88, 0.45], lean: 0.1, hands: [[0.38, 1.28, 0.3], [0.38, 1.28, 0.6]], feet: [[0.5, 0.58, 0.35], [0.5, 0.58, 0.55]] });

  b.roofMark(1.3, -0.3, 1.915);
  b.roofMark(0.95, 1.3, 1.275);
  b.sideMarks(0.75, -1.2, 1.2, 0.895);
  return { half: new THREE.Vector3(2.3, 1.1, 1.1), centre: new THREE.Vector3(0, 1.05, 0) };
}

// ------------------------------------------------------------------------------------ truck (round 2)

function buildTruck(b: Builder): HitBox {
  const paint = b.mat(PAINT), paint2 = b.mat(PAINT_DARK), dark = b.mat(STEEL, 0.6), rubber = b.mat(RUBBER, 0.95),
    rim = b.mat(GREY, 0.5), tarp = b.mat(CANVAS, 0.95), glass = b.glass(), seat = b.mat(SEAT, 0.9),
    lamp = b.mat(LAMP, 0.3, { emissive: 0x2a2a20 });

  // chassis, axles, wheels
  for (const z of [-0.55, 0.55]) b.box([7.8, 0.2, 0.16], dark, [0.2, 1.0, z], 0.02);
  for (const x of [-3.2, -1.9, -0.5, 1.2, 3.3]) b.box([0.14, 0.16, 1.3], dark, [x, 1.0, 0], 0.02);
  for (const x of [3.0, -1.0, -2.45]) {
    b.cyl(0.08, 2.2, dark, [x, 0.62, 0], 'z');
    for (const z of [-1.08, 1.08]) b.wheel([x, 0.62, z], 0.62, 0.42, rubber, rim);
  }
  b.cyl(0.26, 1.1, paint2, [0.9, 0.98, -0.95], 'x');                   // fuel tank
  for (const z of [-1.08, 1.08]) b.box([1.4, 0.1, 0.55], paint, [3.0, 1.3, z], 0.04);   // front fenders

  // bonnet, grille, lamps, bumper
  b.box([1.15, 0.8, 1.8], paint, [3.5, 1.55, 0], 0.08);
  b.box([0.05, 0.55, 1.3], dark, [4.09, 1.5, 0], 0.02);
  for (let i = 0; i < 5; i++) b.box([0.03, 0.03, 1.2], rim, [4.115, 1.3 + i * 0.1, 0], 0.01);
  for (const z of [-0.78, 0.78]) b.sphere(0.13, lamp, [4.07, 1.7, z], [0.5, 1, 1]);
  b.box([0.3, 0.24, 2.3], dark, [4.2, 1.05, 0], 0.04);
  b.box([0.2, 0.2, 2.3], dark, [-3.65, 0.95, 0], 0.04);                // rear bumper

  // cab: lower body, roof on pillars, glass all round so the crew is visible
  b.box([1.6, 0.75, 2.1], paint, [2.1, 1.475, 0], 0.06);
  b.box([1.75, 0.1, 2.2], paint, [2.05, 2.68, 0], 0.05);
  for (const z of [-1.0, 1.0]) for (const x of [2.88, 1.95]) b.box([0.08, 0.8, 0.08], paint, [x, 2.25, z], 0.02);
  b.box([0.08, 0.8, 2.1], paint, [1.33, 2.25, 0], 0.03);               // rear wall of the cab
  b.box([0.04, 0.75, 1.9], glass, [2.88, 2.25, 0], 0.005);             // windscreen
  for (const z of [-1.04, 1.04]) {
    b.box([1.5, 0.72, 0.03], glass, [2.1, 2.25, z], 0.005);            // side windows
    b.box([0.14, 0.03, 0.03], dark, [1.7, 1.65, z * 1.03], 0.01);      // door handle
    b.box([0.6, 0.05, 0.25], dark, [2.0, 0.85, z * 1.15], 0.01);       // step
    b.box([0.05, 0.05, 0.35], dark, [2.85, 2.1, z * 1.15], 0.01);      // mirror arm
    b.box([0.03, 0.35, 0.2], dark, [2.85, 2.15, z * 1.36], 0.01);      // mirror
  }
  b.cyl(0.06, 1.9, dark, [1.2, 2.05, 1.12], 'y');                      // exhaust stack behind the cab

  // seats, dashboard, steering wheel
  for (const z of [-0.5, 0.5]) {
    b.box([0.55, 0.14, 0.5], seat, [2.05, 1.5, z], 0.04);
    b.box([0.1, 0.6, 0.5], seat, [1.72, 1.85, z], 0.04, [0, 0, 0.12]);
  }
  b.box([0.4, 0.35, 2.0], dark, [2.75, 1.72, 0], 0.05);
  b.torus(0.19, 0.022, dark, [2.5, 1.98, -0.5], [0, Math.PI / 2, 0.6]);
  b.soldier({ hip: [2.05, 1.62, -0.5], lean: 0.1, hands: [[2.5, 1.95, -0.7], [2.5, 1.95, -0.3]], feet: [[2.6, 1.22, -0.6], [2.6, 1.22, -0.4]] });
  b.soldier({ hip: [2.05, 1.62, 0.5], lean: 0.08, hands: [[2.55, 1.9, 0.35], [2.55, 1.9, 0.65]], feet: [[2.6, 1.22, 0.4], [2.6, 1.22, 0.6]] });

  // cargo bed under a canvas tent
  b.box([4.4, 0.14, 2.4], paint2, [-1.3, 1.17, 0], 0.02);
  for (const z of [-1.17, 1.17]) b.box([4.4, 0.45, 0.07], paint, [-1.3, 1.5, z], 0.02);
  b.box([0.07, 0.45, 2.4], paint, [-3.5, 1.5, 0], 0.02);               // tailgate
  b.box([0.08, 1.4, 2.3], paint, [0.9, 1.95, 0], 0.03);                // headboard
  b.box([4.2, 1.4, 2.3], tarp, [-1.3, 2.3, 0], 0.3);                   // tent

  b.roofMark(2.2, -1.3, 3.005);
  b.sideMarks(1.5, -1.3, 2.3, 1.155);
  b.sideMarks(0.8, 2.1, 1.55, 1.056);
  return { half: new THREE.Vector3(4.0, 1.35, 1.25), centre: new THREE.Vector3(0.35, 1.65, 0) };
}

// ------------------------------------------------------------------------------------ motorbike (round 4)

function buildMotorbike(b: Builder): Parts {
  const paint = b.mat(PAINT), dark = b.mat(STEEL, 0.5), rubber = b.mat(RUBBER, 0.95), rim = b.mat(GREY, 0.4),
    seat = b.mat(SEAT, 0.9), lamp = b.mat(LAMP, 0.3, { emissive: 0x2a2a20 });

  b.spokeWheel([0.78, 0.34, 0], 0.34, rubber, rim);
  b.spokeWheel([-0.78, 0.34, 0], 0.34, rubber, rim);
  b.box([0.5, 0.04, 0.13], paint, [0.84, 0.72, 0], 0.02, [0, 0, -0.2]);          // front mudguard
  for (const z of [-0.09, 0.09]) b.rod([0.66, 1.0, z], [0.78, 0.34, z], 0.022, dark); // fork tubes
  b.cyl(0.012, 0.76, dark, [0.6, 1.03, 0], 'z');                                   // handlebars
  for (const z of [-0.36, 0.36]) {
    b.cyl(0.017, 0.12, rubber, [0.6, 1.03, z], 'z');                               // grips
    b.rod([0.6, 1.06, z * 0.9], [0.52, 1.26, z * 1.05], 0.008, dark);              // mirror stem
    b.box([0.02, 0.08, 0.12], dark, [0.52, 1.28, z * 1.05], 0.01);                 // mirror
  }
  b.cyl(0.09, 0.1, dark, [0.82, 0.95, 0], 'x');                                    // headlight housing
  b.sphere(0.075, lamp, [0.87, 0.95, 0], [0.5, 1, 1]);

  b.box([1.1, 0.08, 0.1], dark, [0.1, 0.72, 0], 0.02, [0, 0, -0.1]);               // frame spine
  b.box([0.5, 0.4, 0.34], dark, [0.05, 0.5, 0], 0.05);                             // engine
  b.cyl(0.11, 0.28, dark, [0.14, 0.78, 0], 'y', 12);                               // cylinder
  b.box([0.58, 0.26, 0.34], paint, [0.32, 0.96, 0], 0.1);                          // fuel tank
  b.box([0.78, 0.1, 0.3], seat, [-0.36, 0.9, 0], 0.04);                            // seat
  b.box([0.55, 0.05, 0.24], paint, [-0.82, 0.72, 0], 0.02, [0, 0, 0.15]);          // rear mudguard
  for (const z of [-0.12, 0.12]) b.rod([-0.05, 0.4, z], [-0.78, 0.34, z], 0.025, dark);   // swingarm
  b.rod([-0.55, 0.62, 0.1], [-0.2, 0.42, 0.1], 0.02, rim);                         // rear shock
  b.rod([0.18, 0.4, 0.26], [-0.75, 0.46, 0.26], 0.04, rim);                        // exhaust pipe
  b.cyl(0.06, 0.4, dark, [-0.72, 0.48, 0.26], 'x');                                // silencer
  for (const z of [-0.2, 0.2]) b.cyl(0.012, 0.14, dark, [-0.02, 0.28, z], 'z');    // footpegs

  b.soldier({
    hip: [-0.2, 0.98, 0], lean: 0.75, mark: true,
    hands: [[0.58, 1.03, -0.34], [0.58, 1.03, 0.34]],
    feet: [[-0.02, 0.3, -0.2], [-0.02, 0.3, 0.2]],
  });

  b.roofMark(0.34, 0.32, 1.093);
  b.sideMarks(0.3, 0.32, 0.96, 0.175);
  b.roofMark(0.4, -0.82, 0.75);
  const ambush = makeAmbush(b, 4);                                       // riflemen firing from bushes round the field
  return {
    boxes: [{ half: new THREE.Vector3(1.15, 0.85, 0.4), centre: new THREE.Vector3(0, 0.85, 0) }],
    init: ambush.init, update: ambush.update, obstacles: ambush.obstacles,
  };
}

// ------------------------------------------------------------------------------------ assault group (round 3)

/**
 * Four riflemen. Each runs on his own, chaotically, over a wide field; when the drone comes within range each
 * drops prone on his own (a small target), turns to the drone and fires bursts, then gets up and runs on.
 */
function buildInfantry(b: Builder): Parts {
  const base: [number, number][] = [[0, 0], [-1.3, -1.5], [-1.3, 1.5], [-2.6, 0.2]];
  const men = base.map((o) => new Rifleman(b, b.group, new THREE.Vector3(o[0], 0, o[1])));
  const boxes = base.map((o) => hb([0.55, 1.0, 0.55], [o[0], 1.0, o[1]]));
  const centre = new THREE.Vector3();
  let t = 0;
  const update = (dt: number, ctx: UpdateCtx) => {
    t += dt;
    const drone = ctx.destroyed ? null : ctx.drone;
    men.forEach((m, i) => {
      m.update(dt, { drone, range: ctx.cfg.fireRange, burstSec: ctx.cfg.burstSec, centre, arena: ctx.cfg.arena || 45, spreadOut: t < 4, burst: ctx.burst });
      boxes[i].half.set(0.55 + 0.3 * m.lie, 1.0 - 0.7 * m.lie, 0.55 + 0.3 * m.lie);
      boxes[i].centre.set(m.pos.x, 1.0 - 0.7 * m.lie, m.pos.z);
    });
  };
  return { boxes, update };
}

// ------------------------------------------------------------------------------------ IFV (round 5)

function buildIfv(b: Builder): Parts {
  const paint = b.mat(PAINT), paint2 = b.mat(PAINT_DARK), dark = b.mat(STEEL, 0.6), rubber = b.mat(RUBBER, 0.95),
    rim = b.mat(GREY, 0.5), lamp = b.mat(LAMP, 0.3, { emissive: 0x2a2a20 });

  for (const z of [-1.25, 1.25]) {
    b.box([6.4, 0.75, 0.6], rubber, [0, 0.45, z], 0.18);                        // track
    for (const x of [-2.45, -1.5, -0.55, 0.4, 1.35]) b.cyl(0.27, 0.05, rim, [x, 0.4, z * 1.26], 'z');   // road wheels
    b.cyl(0.3, 0.05, rim, [-2.95, 0.5, z * 1.26], 'z');                         // drive sprocket
    b.cyl(0.3, 0.05, rim, [2.75, 0.5, z * 1.26], 'z');                          // idler
    b.box([5.6, 0.5, 0.06], paint, [-0.1, 1.05, z * 1.264], 0.02);              // side skirt
  }
  b.profile([[-3.2, 0.65], [3.0, 0.65], [3.3, 1.15], [2.4, 1.9], [-3.0, 2.0], [-3.25, 1.7]], 2.5, paint);   // hull
  b.box([0.06, 1.0, 1.1], dark, [-3.3, 1.25, 0], 0.02);                         // rear door
  for (const z of [-0.5, 0.5]) b.cyl(0.22, 0.55, paint2, [-3.45, 1.05, z], 'z', 12);  // fuel drums
  for (const z of [-0.9, 0.9]) b.sphere(0.1, lamp, [3.27, 1.4, z], [0.5, 1, 1]);

  // turret with a 30 mm class cannon, hatches and sights
  b.profile([[-0.9, 0], [-1.0, 0.45], [-0.5, 0.62], [0.7, 0.6], [1.0, 0.35], [1.0, 0]], 1.8, paint, [0.5, 1.97, 0]);
  b.cyl(0.06, 2.1, dark, [2.5, 2.3, 0], 'x');                                    // cannon
  b.cyl(0.025, 1.4, dark, [2.2, 2.17, 0.14], 'x');                               // coaxial machine gun
  b.box([0.3, 0.2, 0.3], dark, [0.6, 2.72, 0.45], 0.04);                          // sight
  for (const z of [-0.95, 0.95]) b.cyl(0.04, 0.22, dark, [1.0, 2.3, z], 'y', 8);  // smoke dischargers
  b.cyl(0.3, 0.06, dark, [0.0, 2.58, -0.4], 'y');                                 // commander hatch
  for (const z of [-0.5, 0.5]) b.cyl(0.3, 0.06, dark, [-1.7, 2.03, z], 'y');     // troop hatches
  b.rod([-2.6, 2.0, 0.85], [-2.75, 3.7, 0.85], 0.008, dark);                      // antenna
  b.box([0.2, 0.12, 0.2], dark, [-2.6, 2.05, 0.85], 0.02);

  b.soldier({ hip: [0.0, 2.3, -0.4], lean: 0.05, hands: [[0.2, 2.62, -0.7], [0.2, 2.62, -0.1]], feet: [[0.1, 1.5, -0.5], [0.1, 1.5, -0.3]] });
  b.soldier({ hip: [-1.7, 1.75, -0.5], lean: 0.05, hands: [[-1.5, 2.08, -0.78], [-1.5, 2.08, -0.22]], feet: [[-1.6, 1.0, -0.6], [-1.6, 1.0, -0.4]] });
  b.soldier({ hip: [-1.7, 1.75, 0.5], lean: 0.05, hands: [[-1.5, 2.08, 0.22], [-1.5, 2.08, 0.78]], feet: [[-1.6, 1.0, 0.4], [-1.6, 1.0, 0.6]] });

  b.roofMark(1.2, -1.2, 2.06);
  b.sideMarks(0.5, -0.6, 1.05, 1.625);
  b.sideMarks(0.5, 0.5, 2.27, 0.955);

  const gunner = makeGunner(b, [-0.45, 2.1, 0.85]);                      // pintle machine gun on the roof
  const cover = makeCover(b, 5);                                          // dismounted riflemen around
  return {
    init: cover.init,
    update: (dt: number, ctx: UpdateCtx) => { gunner(dt, ctx); cover.update(dt, ctx); },
    boxes: [
      hb([3.3, 0.7, 1.3], [0, 1.35, 0]),                              // hull
      hb([3.2, 0.55, 0.25], [0, 0.62, 1.4]), hb([3.2, 0.55, 0.25], [0, 0.62, -1.4]),   // tracks and skirts
      hb([1.0, 0.33, 0.95], [0.55, 2.29, 0]),                         // turret
    ],
    weak: [
      { name: 'дах', box: hb([2.9, 0.2, 1.25], [-0.3, 2.05, 0]) },
      { name: 'корма', box: hb([0.5, 0.7, 1.3], [-3.35, 1.35, 0]) },
    ],
  };
}

// ------------------------------------------------------------------------------------ tank (round 6)

function buildTank(b: Builder): Parts {
  const paint = b.mat(PAINT), paint2 = b.mat(PAINT_DARK), dark = b.mat(STEEL, 0.6), rubber = b.mat(RUBBER, 0.95),
    rim = b.mat(GREY, 0.5), lamp = b.mat(LAMP, 0.3, { emissive: 0x2a2a20 }), cage = b.mat(0x2f332b, 0.7);

  for (const z of [-1.55, 1.55]) {
    b.box([6.9, 0.85, 0.7], rubber, [-0.1, 0.5, z], 0.2);                       // track
    for (const x of [-2.5, -1.6, -0.7, 0.2, 1.1, 2.0]) b.cyl(0.33, 0.06, rim, [x, 0.45, z * 1.24], 'z');
    b.cyl(0.38, 0.06, rim, [-3.25, 0.6, z * 1.24], 'z');                        // drive sprocket
    b.cyl(0.34, 0.06, rim, [3.2, 0.55, z * 1.24], 'z');                         // idler
    b.box([6.8, 0.08, 0.95], paint, [-0.1, 1.0, z], 0.03);                      // fender
    b.box([5.8, 0.55, 0.08], paint2, [-0.2, 1.25, z * 1.25], 0.02);             // side skirt
  }
  b.profile([[-3.3, 0.75], [3.1, 0.75], [3.45, 1.2], [2.6, 1.75], [-2.7, 1.75], [-3.35, 1.5]], 2.9, paint);   // hull
  b.box([1.6, 0.04, 1.8], dark, [-1.9, 1.82, 0], 0.01);                         // engine deck grille
  for (let i = 0; i < 5; i++) b.box([1.4, 0.03, 0.06], rim, [-1.9, 1.85, -0.7 + i * 0.35], 0.01);
  for (const z of [-1.1, 1.1]) b.sphere(0.09, lamp, [3.45, 1.35, z], [0.5, 1, 1]);

  // cast turret, gun with bore evacuator, hatches
  b.profile([[-1.4, 0], [-1.5, 0.45], [-1.0, 0.62], [0.9, 0.6], [1.6, 0.38], [1.55, 0]], 2.5, paint, [-0.2, 1.78, 0]);
  b.box([0.5, 0.5, 0.8], paint2, [1.55, 2.15, 0], 0.08);                         // mantlet
  b.cyl(0.085, 4.3, dark, [3.7, 2.15, 0], 'x');                                  // barrel
  b.cyl(0.13, 0.7, dark, [3.0, 2.15, 0], 'x');                                   // bore evacuator
  b.cyl(0.32, 0.18, paint, [-0.7, 2.5, 0.6], 'y');                               // commander cupola
  b.cyl(0.3, 0.06, dark, [-0.7, 2.44, -0.6], 'y');                               // loader hatch
  const dischargers: V3[] = [[0.8, 2.25, -1.12], [0.8, 2.25, 1.12]];
  for (const d of dischargers) b.cyl(0.05, 0.25, dark, d, 'y', 8);               // smoke dischargers
  b.rod([-1.5, 2.4, -0.95], [-1.62, 4.2, -0.95], 0.008, dark);                   // antenna

  // anti-drone protection: roof cage over the gunner's side of the turret, side slat screens, a basket behind
  // the turret, a cage over the front deck; the engine deck and the rear stay open
  b.grate(-0.2, 1.2, -1.0, 1.0, 2.78, cage, 0.28, 0.4);                           // turret roof, front part
  for (const z of [-1.45, 1.45]) b.screen('x', z, -1.35, 1.05, 1.95, 2.5, cage);    // turret side screens
  b.grate(-2.35, -1.65, -1.0, 1.0, 2.75, cage, 0.25, 0);                          // basket roof
  b.screen('z', -2.35, -1.0, 1.0, 1.95, 2.75, cage, 0.22);                        // basket rear
  for (const z of [-1.0, 1.0]) b.screen('x', z, -2.35, -1.65, 1.95, 2.75, cage, 0.22);   // basket sides
  b.grate(1.05, 2.45, -1.2, 1.2, 2.05, cage, 0.3, 0.3);                           // front deck cage
  for (const z of [-1.97, 1.97]) b.screen('x', z, -2.4, 2.3, 1.02, 1.5, cage, 0.25);     // slat fences along the hull sides

  b.soldier({ hip: [-0.7, 2.25, 0.6], lean: 0.05, hands: [[-0.5, 2.62, 0.3], [-0.5, 2.62, 0.9]], feet: [[-0.6, 1.5, 0.5], [-0.6, 1.5, 0.7]] });
  b.soldier({ hip: [-0.7, 2.15, -0.6], lean: 0.05, hands: [[-0.5, 2.5, -0.9], [-0.5, 2.5, -0.3]], feet: [[-0.6, 1.5, -0.7], [-0.6, 1.5, -0.5]] });

  b.roofMark(1.1, -0.95, 2.44);
  b.sideMarks(0.9, -0.2, 2.0, 1.305);
  b.sideMarks(0.5, -0.4, 1.25, 1.99);

  const gunner = makeGunner(b, [-0.95, 2.5, 0]);                          // commander's machine gun
  const cover = makeCover(b, 3);                                          // covering riflemen around

  // smoke screen: now and then the tank fires its dischargers and sits in a thick cloud for a few seconds
  const motion = { factor: 1 };
  const puffs: { mesh: THREE.Sprite; vel: THREE.Vector3; age: number; life: number }[] = [];
  const pending: { delay: number; pos: THREE.Vector3; vel: THREE.Vector3 }[] = [];
  const puffTex = (() => {                       // soft round puff: radial gradient, no hard edges
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.45)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  let timer = 6, slowT = 0;
  const launch = (ctx: UpdateCtx) => {
    slowT = 6;
    const origin = ctx.toWorld(new THREE.Vector3(0, 0, 0));
    for (let i = 0; i < 150; i++) {
      const spread = i % 5 < 2 ? 0.3 : 1;              // two in five stay close and wrap the tank itself
      const local = new THREE.Vector3(dischargers[i % 2][0] + (Math.random() - 0.5) * 30 * spread, 1.0 + Math.random() * 8, (Math.random() - 0.5) * 36 * spread);
      const pos = ctx.toWorld(local);
      const vel = pos.clone().sub(origin).setY(0);
      if (vel.lengthSq() < 1e-4) vel.set(1, 0, 0);
      vel.normalize().multiplyScalar((3 + Math.random() * 9) * (i % 5 < 2 ? 0.25 : 1)).setY(0.6);
      pending.push({ delay: i * 0.018, pos, vel });
    }
  };
  const update = (dt: number, ctx: UpdateCtx) => {
    gunner(dt, ctx);
    cover.update(dt, ctx);
    if (ctx.destroyed) { motion.factor = 1; return; }
    if (ctx.drone && ctx.cfg.smokeEverySec > 0 && Math.hypot(ctx.drone.x, ctx.drone.z) < 170) {
      timer -= dt;
      if (timer <= 0) { launch(ctx); timer = ctx.cfg.smokeEverySec * (0.8 + 0.4 * Math.random()); }
    }
    slowT = Math.max(0, slowT - dt);
    motion.factor = slowT > 0 ? 0.3 : 1;
    for (let i = pending.length - 1; i >= 0; i--) {
      const q = pending[i];
      q.delay -= dt;
      if (q.delay > 0) continue;
      pending.splice(i, 1);
      const mat = new THREE.SpriteMaterial({ map: puffTex, color: 0xd6d6cf, transparent: true, opacity: 0, depthWrite: false });
      const mesh = new THREE.Sprite(mat);
      mesh.position.copy(q.pos);
      mesh.scale.setScalar(2.5);
      b.fx.add(mesh);
      puffs.push({ mesh, vel: q.vel, age: 0, life: 20 + Math.random() * 6 });
    }
  };
  const fxUpdate = (dt: number) => {
    for (let i = puffs.length - 1; i >= 0; i--) {
      const p = puffs[i];
      p.age += dt;
      if (p.age >= p.life) {
        b.fx.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        puffs.splice(i, 1);
        continue;
      }
      p.vel.multiplyScalar(Math.exp(-1.3 * dt));
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.position.y += 0.25 * dt;
      p.mesh.scale.setScalar(3 + 17 * (1 - Math.exp(-p.age * 0.35)));
      (p.mesh.material as THREE.SpriteMaterial).opacity = 0.95 * Math.min(1, p.age / 0.5) * (1 - (p.age / p.life) ** 2);
    }
  };

  return {
    boxes: [
      hb([3.4, 0.5, 1.45], [0.05, 1.25, 0]),                                          // hull
      hb([3.45, 0.7, 0.4], [-0.1, 0.8, 1.55]), hb([3.45, 0.7, 0.4], [-0.1, 0.8, -1.55]),   // tracks and skirts
      hb([1.9, 0.38, 1.28], [-0.1, 2.1, 0]),                                          // turret with the mantlet
    ],
    cages: [
      hb([0.75, 0.25, 1.05], [0.5, 2.6, 0]),                                          // turret roof cage
      hb([1.2, 0.3, 0.1], [-0.15, 2.22, 1.45]), hb([1.2, 0.3, 0.1], [-0.15, 2.22, -1.45]),   // turret side screens
      hb([0.4, 0.45, 1.05], [-2.0, 2.35, 0]),                                         // basket behind the turret
      hb([0.7, 0.3, 1.2], [1.75, 2.0, 0]),                                            // front deck cage
    ],
    weak: [
      { name: 'моторний відсік', box: hb([1.5, 0.35, 1.5], [-2.0, 1.8, 0]) },
      { name: 'моторний відсік', box: hb([0.5, 0.6, 1.4], [-3.45, 1.4, 0]) },
      { name: 'стик башти', box: hb([1.9, 0.2, 1.65], [-0.2, 1.92, 0]) },
    ],
    motion, init: cover.init, update, fxUpdate,
    concealed: () => puffs.filter((p) => p.age > 1 && p.age < p.life * 0.75).length > 40,
  };
}

// ------------------------------------------------------------------------------------ missile launcher (round 7)

/** Texture for the camouflage net: patches of greens and browns. */
function camoNetTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const colours = ['#4b5a33', '#5f6b3c', '#3a4529', '#6b5f3d'];
  g.fillStyle = '#4f5c36';
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 70; i++) {
    g.fillStyle = colours[i % colours.length];
    g.beginPath();
    g.ellipse(Math.random() * 128, Math.random() * 128, 6 + Math.random() * 12, 4 + Math.random() * 9, Math.random() * 3, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/**
 * Electronic-warfare vehicles: jeeps with antenna masts that drive round loops passing close to the target, so
 * that the target sits inside a jamming zone part of the time.
 */
function makeEwConvoy(b: Builder) {
  const cars: { g: THREE.Group; dome: THREE.Group; centre: THREE.Vector3; r: number; w: number; a: number; dir: number }[] = [];
  let zone = 35, time = 0;
  // the jamming zone shown as a translucent dome over each vehicle, with a brighter rim on the ground
  const domeMat = new THREE.MeshBasicMaterial({ color: 0xff6a2a, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide });
  const rimMat = new THREE.MeshBasicMaterial({ color: 0xff6a2a, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });
  const gridMat = new THREE.MeshBasicMaterial({ color: 0xffa060, transparent: true, opacity: 0.1, depthWrite: false, wireframe: true });
  const domeGeo = new THREE.SphereGeometry(1, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2);
  const gridGeo = new THREE.SphereGeometry(1.002, 20, 7, 0, Math.PI * 2, 0, Math.PI / 2);
  const rimGeo = new THREE.RingGeometry(0.985, 1, 64);
  const makeDome = () => {
    const d = new THREE.Group();
    d.add(new THREE.Mesh(domeGeo, domeMat), new THREE.Mesh(gridGeo, gridMat));
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.rotation.x = -Math.PI / 2;
    rim.position.y = 0.05;
    d.add(rim);
    d.renderOrder = 2;
    return d;
  };
  const antenna = (vb: Builder) => {
    const dark = vb.mat(STEEL, 0.5), box = vb.mat(PAINT_DARK, 0.7), white = vb.mat(0xc9ccc4, 0.6);
    vb.box([1.1, 0.55, 1.4], box, [-1.2, 1.75, 0], 0.05);                         // equipment box in the back
    vb.cyl(0.06, 5.2, dark, [-1.5, 4.1, 0]);                                          // telescopic mast
    for (const y of [5.2, 6.1]) vb.cyl(0.025, 1.6, dark, [-1.5, y, 0], 'z');        // cross arms
    for (const z of [-0.8, 0.8]) for (const y of [5.2, 6.1]) vb.cyl(0.02, 0.9, white, [-1.5, y + 0.45, z]);   // whip antennas
    vb.box([0.12, 0.5, 0.5], white, [-1.4, 6.7, 0], 0.03);                          // panel antenna on top
    for (const z of [-0.6, 0.6]) vb.cyl(0.015, 1.6, dark, [0.4, 2.3, z]);           // whips on the bonnet
    vb.cyl(0.32, 0.08, white, [-0.7, 2.1, 0.5], 'x', 14);                            // small dish
  };
  const convoy = {
    init(ctx: UpdateCtx) {
      const ew = ctx.cfg.ew;
      if (!ew) return;
      zone = ew.zone;
      for (let i = 0; i < ew.count; i++) {
        if (!cars[i]) {
          const vb = new Builder('Z');
          buildJeep(vb);
          antenna(vb);
          b.fx.add(vb.group);
          const dome = makeDome();
          b.fx.add(dome);
          cars.push({ g: vb.group, dome, centre: new THREE.Vector3(), r: 0, w: 0, a: 0, dir: 1 });
        }
        cars[i].dome.scale.setScalar(ew.zone);
        // each loop's centre sits one loop radius away from the target, so the loop passes the target itself
        const c = cars[i], ang = (i / ew.count) * Math.PI * 2 + Math.random() * 0.6;
        c.r = ew.loop * (0.85 + Math.random() * 0.3);
        c.centre.set(ctx.home.x + Math.cos(ang) * c.r, 0, ctx.home.z + Math.sin(ang) * c.r);
        c.dir = i % 2 ? -1 : 1;
        c.w = (ew.speed[0] + Math.random() * (ew.speed[1] - ew.speed[0])) / c.r;
        c.a = Math.random() * Math.PI * 2;
      }
      convoy.update(0);
    },
    update(dt: number) {
      time += dt;
      domeMat.opacity = 0.065 + 0.03 * Math.sin(time * 2.5);                   // a slow pulse
      for (const c of cars) {
        c.a += c.dir * c.w * dt;
        c.g.position.set(c.centre.x + Math.cos(c.a) * c.r, 0, c.centre.z + Math.sin(c.a) * c.r);
        c.dome.position.copy(c.g.position);
        // direction of travel is the loop tangent; local front is +X, heading h points along (cos h, -sin h)
        const tx = -Math.sin(c.a) * c.dir, tz = Math.cos(c.a) * c.dir;
        c.g.rotation.y = Math.atan2(-tz, tx);
      }
    },
    jamming(p: THREE.Vector3) {
      let j = 0;
      for (const c of cars) {
        // a dome: the same distance in every direction from the vehicle, as drawn
        const d = Math.hypot(p.x - c.g.position.x, p.y, p.z - c.g.position.z);
        j = Math.max(j, d <= zone ? 1 : Math.max(0, 1 - (d - zone) / 25) * 0.9);
      }
      return j;
    },
    /** Positions of the vehicles (world), for tests and the OSD. */
    get positions() { return cars.map((c) => c.g.position); },
  };
  return convoy;
}

function buildLauncher(b: Builder): Parts {
  const paint = b.mat(PAINT), dark = b.mat(STEEL, 0.6), rubber = b.mat(RUBBER, 0.95), rim = b.mat(GREY, 0.5),
    glass = b.glass(), cont = b.mat(PAINT_DARK, 0.7);
  // eight-wheel chassis
  b.box([9.4, 0.5, 2.3], dark, [0, 1.15, 0], 0.05);
  for (const x of [3.2, 1.7, -1.6, -3.1]) for (const z of [-1.2, 1.2]) b.wheel([x, 0.62, z], 0.62, 0.45, rubber, rim);
  // cab
  b.box([2.0, 1.5, 2.5], paint, [3.7, 2.15, 0], 0.15);
  b.box([0.08, 0.55, 2.1], glass, [4.72, 2.45, 0], 0.02, [0, 0, -0.2]);
  for (const z of [-1.26, 1.26]) b.box([0.9, 0.5, 0.04], glass, [3.8, 2.45, z], 0.02);
  // equipment and the launch frame with two containers, raised a little
  b.box([1.4, 1.2, 2.4], paint, [1.9, 2.0, 0], 0.08);
  b.box([6.0, 0.25, 2.2], dark, [-1.4, 1.55, 0], 0.03);
  const frame = new THREE.Group();
  frame.position.set(-4.2, 1.8, 0);
  frame.rotation.z = 0.12;
  b.group.add(frame);
  for (const z of [-0.55, 0.55]) {
    b.box([6.6, 0.95, 0.95], cont, [3.2, 0.55, z], 0.08, [0, 0, 0], frame);
    for (const x of [0.8, 3.2, 5.6]) b.box([0.12, 1.05, 1.05], dark, [x, 0.55, z], 0.02, [0, 0, 0], frame);   // bands
  }
  b.rod([1.0, 1.6, 0], [-1.6, 2.9, 0], 0.09, dark);                               // lifting ram
  // camouflage net draped over the launcher: a sagging sheet on poles
  const net = new THREE.PlaneGeometry(10, 5.4, 16, 8);
  const pos = net.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    pos.setZ(i, 0.5 * Math.cos((x / 10) * Math.PI) * Math.cos((y / 5.4) * Math.PI) + (Math.random() - 0.5) * 0.25 - 0.3);
  }
  net.computeVertexNormals();
  const tex = camoNetTexture();
  tex.repeat.set(3, 2);
  const netMesh = new THREE.Mesh(net, new THREE.MeshLambertMaterial({ map: tex, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
  netMesh.rotation.x = -Math.PI / 2;
  netMesh.position.set(-0.6, 3.9, 0);
  b.group.add(netMesh);
  for (const x of [-5, 3.5]) for (const z of [-2.3, 2.3]) b.cyl(0.05, 3.6, dark, [x, 1.8, z]);   // net poles
  b.sideMarks(0.7, 3.4, 1.7, 1.26);
  b.sideMarks(0.7, 1.9, 2.0, 1.21);

  const ew = makeEwConvoy(b);
  return {
    boxes: [
      hb([4.7, 0.45, 1.25], [0, 1.15, 0]),                // chassis
      hb([1.0, 0.78, 1.27], [3.7, 2.15, 0]),              // cab
      hb([0.7, 0.6, 1.2], [1.9, 2.0, 0]),                 // equipment
      hb([3.3, 0.7, 1.1], [-1.2, 2.6, 0]),                // containers (a box round the slightly raised pair)
      hb([5.0, 0.3, 2.7], [-0.6, 3.8, 0]),                // the net over them
    ],
    weak: [{ name: 'пускові контейнери', box: hb([3.3, 0.75, 1.15], [-1.2, 2.6, 0]) }],
    init: (ctx) => ew.init(ctx),
    update: (dt) => ew.update(dt),
    jamming: (p) => ew.jamming(p),
  };
}

// ------------------------------------------------------------------------------------ helicopter (round 8)

function buildHelicopter(b: Builder): Parts {
  const paint = b.camoMat(), dark = b.mat(STEEL, 0.5), glass = b.glass(), grey = b.mat(GREY, 0.5), blade = b.mat(0x1d1f1c, 0.7);
  // fuselage: cabin, nose, engine housing on top, tail boom, fins
  b.box([4.6, 1.9, 1.9], paint, [0.4, 1.6, 0], 0.4);
  b.sphere(1.0, paint, [2.6, 1.45, 0], [1.2, 0.85, 0.92]);
  b.sphere(0.95, glass, [2.75, 1.75, 0], [1.0, 0.75, 0.85]);                      // cockpit glazing
  b.box([2.4, 0.7, 1.2], paint, [0.2, 2.85, 0], 0.25);                             // engines
  for (const z of [-0.62, 0.62]) b.cyl(0.25, 0.3, dark, [-0.95, 2.85, z], 'x');   // exhausts
  b.box([5.2, 0.5, 0.5], paint, [-4.4, 1.95, 0], 0.2, [0, 0, 0.05]);               // tail boom
  b.box([1.1, 1.6, 0.12], paint, [-7.0, 2.7, 0], 0.05, [0, 0, -0.35]);             // tail fin
  b.box([0.7, 0.08, 2.2], paint, [-6.3, 2.05, 0], 0.03);                           // stabiliser
  for (const z of [-1.15, 1.15]) {                                                   // stub wings with rocket pods
    b.box([1.0, 0.1, 0.9], paint, [0.4, 1.55, z * 1.3], 0.03);
    b.cyl(0.22, 1.3, dark, [0.5, 1.3, z * 1.75], 'x');
  }
  for (const z of [-0.9, 0.9]) {                                                     // skids
    b.cyl(0.05, 3.6, grey, [0.4, 0.1, z], 'x');
    b.rod([1.4, 0.1, z], [1.3, 0.75, z * 0.8], 0.04, grey);
    b.rod([-0.6, 0.1, z], [-0.5, 0.75, z * 0.8], 0.04, grey);
  }
  b.box([1.2, 1.0, 0.04], dark, [0.6, 1.55, 0.96], 0.02);                          // open side door (dark opening)
  // main rotor on a mast, four blades and a faint blur disc; tail rotor
  b.cyl(0.12, 0.5, dark, [0.3, 3.35, 0]);
  const rotor = new THREE.Group();
  rotor.position.set(0.3, 3.6, 0);
  b.group.add(rotor);
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    b.box([6.6, 0.05, 0.32], blade, [Math.cos(a) * 3.3, 0, -Math.sin(a) * 3.3], 0.02, [0, a, 0], rotor);
  }
  const disc = new THREE.Mesh(new THREE.CircleGeometry(6.6, 40), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }));
  disc.rotation.x = -Math.PI / 2;
  rotor.add(disc);
  const tail = new THREE.Group();
  tail.position.set(-7.1, 2.8, 0.25);
  b.group.add(tail);
  for (let i = 0; i < 2; i++) b.box([0.08, 1.5, 0.05], blade, [0, 0, 0], 0.01, [0, 0, i * Math.PI / 2], tail);

  // door gunner
  b.soldier({ hip: [0.6, 1.2, 0.5], lean: 0.1, hands: [[1.05, 1.6, 0.75], [1.0, 1.55, 0.95]], feet: [[0.75, 0.7, 0.4], [0.4, 0.7, 0.5]] });
  const gunner = makeGunner(b, [1.15, 1.65, 1.0]);

  b.sideMarks(0.9, -1.15, 1.75, 0.96);
  b.sideMarks(0.8, -6.6, 2.2, 0.07);
  b.roofMark(0.9, 0.2, 3.21);

  let spin = 1;
  return {
    boxes: [
      hb([2.75, 0.95, 0.95], [0.6, 1.6, 0]),            // cabin with the nose
      hb([1.2, 0.4, 0.6], [0.2, 2.85, 0]),              // engines
      hb([2.7, 0.3, 0.3], [-4.5, 1.95, 0]),             // tail boom
      hb([0.6, 0.85, 0.15], [-7.0, 2.7, 0]),            // tail fin
      hb([4.7, 0.2, 4.7], [0.3, 3.6, 0]),               // main rotor disc
    ],
    weak: [
      { name: 'несучий гвинт', box: hb([4.7, 0.3, 4.7], [0.3, 3.6, 0]) },
      { name: 'двигун', box: hb([1.3, 0.5, 0.7], [0.2, 2.9, 0]) },
    ],
    update: (dt, ctx) => gunner(dt, ctx),
    fxUpdate: (dt, destroyed) => {
      if (destroyed) spin = Math.max(0.15, spin - dt * 0.3);   // the rotor runs down after the hit
      rotor.rotation.y -= dt * 28 * spin;
      tail.rotation.z -= dt * 60 * spin;
    },
  };
}

/** Build the model for a target id (unknown ids get the jeep as a placeholder). */
export function buildModel(id: string, marking: string): Model {
  const b = new Builder(marking);
  switch (id) {
    case 'truck': return b.finish({ boxes: [buildTruck(b)] });
    case 'motorbike': return b.finish(buildMotorbike(b));
    case 'infantry': return b.finish(buildInfantry(b));
    case 'ifv': return b.finish(buildIfv(b));
    case 'tank': return b.finish(buildTank(b));
    case 'launcher': return b.finish(buildLauncher(b));
    case 'helicopter': return b.finish(buildHelicopter(b));
    default: return b.finish({ boxes: [buildJeep(b)] });
  }
}
