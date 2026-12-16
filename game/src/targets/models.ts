// Procedural low-poly models of the targets, built from rounded boxes, cylinders and capsules.
// Local frame of every model: length along X (front is +X), width along Z (+Z is the right side),
// up is Y, ground at y = 0. All vehicles are generic (no brands).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

type V3 = [number, number, number];
const vec = (p: V3) => new THREE.Vector3(p[0], p[1], p[2]);

/** Oriented hit box in the target's local space (metres). */
export interface HitBox { half: THREE.Vector3; centre: THREE.Vector3 }

export interface Model {
  group: THREE.Group;
  hitbox: HitBox;
  /** Crew figures: they disappear when the target is destroyed (no bodies). */
  crew: THREE.Object3D[];
  mats: THREE.MeshStandardMaterial[];
}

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
  private crewMode = false;
  private markTex: THREE.Texture;

  constructor(marking: string) { this.markTex = markingTexture(marking); }

  mat(color: number, rough = 0.8, extra: THREE.MeshStandardMaterialParameters = {}) {
    const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, ...extra });
    this.mats.push(m);
    return m;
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

  /**
   * A stylised soldier: helmet, face covering, body armour with pouches, limbs with joints, gloves, boots.
   * Hands and feet are placed on controls; elbows and knees follow. `mark` paints the marking on the back plate.
   */
  soldier(o: { hip: V3; lean: number; hands: [V3, V3]; feet: [V3, V3]; mark?: boolean }) {
    const uniform = this.mat(0x4f5738, 0.95), vest = this.mat(0x3b4230, 0.9), dark = this.mat(0x1d1e1b, 0.9),
      helmetM = this.mat(0x434b30, 0.75), face = this.mat(0x3a392f, 0.95), skin = this.mat(0xb48a6a, 0.8);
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

// ------------------------------------------------------------------------------------ motorbike (round 3)

function buildMotorbike(b: Builder): HitBox {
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
  return { half: new THREE.Vector3(1.15, 0.85, 0.4), centre: new THREE.Vector3(0, 0.85, 0) };
}

/** Build the model for a target id (unknown ids get the jeep as a placeholder). */
export function buildModel(id: string, marking: string): Model {
  const b = new Builder(marking);
  const hitbox = id === 'truck' ? buildTruck(b) : id === 'motorbike' ? buildMotorbike(b) : buildJeep(b);
  return { group: b.group, hitbox, crew: b.crew, mats: b.mats };
}
