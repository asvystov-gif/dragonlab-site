import * as THREE from 'three';

export interface TargetDef {
  round: number; id: string; name: string; base: number; normTimeSec: number;
  marking: string; moving: boolean;
  /** static: stands still; road: drives along the road; wander: changes heading inside an arena. */
  behaviour?: 'static' | 'road' | 'wander';
  speed?: number;         // m/s
  turnEverySec?: number;  // wander: average time between heading changes
  arena?: number;         // wander: radius of the area around the spawn point, m
}

/** Targets that already have their own model; the others fall back to a placeholder jeep. */
export const MODELLED = new Set(['jeep', 'truck', 'motorbike']);

const ROAD_HALF_LENGTH = 520;   // the truck turns round before the end of the 1200 m road
const TURN_RATE = 1.6;          // rad/s, how fast a wandering target can change heading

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

const wrapPi = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Oriented hit box in the target's local space (metres). */
export interface HitBox { half: THREE.Vector3; centre: THREE.Vector3 }

/**
 * A target. Local frame: length along X (front is +X), width along Z, up is Y.
 * `heading` is the direction of travel: it equals group.rotation.y, and the
 * world direction is (cos h, -sin h) in (x, z).
 */
export class Target {
  group = new THREE.Group();
  hitbox: HitBox = { half: new THREE.Vector3(2.3, 1.1, 1.1), centre: new THREE.Vector3(0, 1.05, 0) };
  destroyed = false;
  /** Radius of the tree-free zone around the spawn point. */
  clearRadius = 22;
  private mats: THREE.MeshLambertMaterial[] = [];
  /** Stylised crew figures: they disappear when the target is destroyed. */
  private crew: THREE.Object3D[] = [];
  private home = new THREE.Vector3();
  private heading = 0;
  private wantHeading = 0;
  private turnTimer = 1;

  constructor(public def: TargetDef) {
    if (def.id === 'truck') this.buildTruck();
    else if (def.id === 'motorbike') this.buildMotorbike();
    else this.buildJeep();
    if (def.behaviour === 'wander') this.clearRadius = (def.arena ?? 45) + 12;
  }

  get position() { return this.group.position; }

  // ---------------------------------------------------------------- building

  private mat(color: number) {
    const m = new THREE.MeshLambertMaterial({ color });
    this.mats.push(m);
    return m;
  }

  private box(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    this.group.add(mesh);
    return mesh;
  }

  private wheel(r: number, width: number, m: THREE.Material, x: number, y: number, z: number) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(r, r, width, 12), m);
    w.rotation.x = Math.PI / 2;
    w.position.set(x, y, z);
    this.group.add(w);
  }

  /** Marking lying flat, readable from above. */
  private roofMark(tex: THREE.Texture, size: number, x: number, y: number) {
    const d = decal(tex, size, size);
    d.rotation.x = -Math.PI / 2;
    d.rotation.z = -Math.PI / 2;
    d.position.set(x, y, 0);
    this.group.add(d);
  }

  /** Marking on both sides, readable from the sides. */
  private sideMarks(tex: THREE.Texture, size: number, x: number, y: number, z: number) {
    for (const side of [1, -1]) {
      const d = decal(tex, size, size);
      d.position.set(x, y, side * z);
      if (side < 0) d.rotation.y = Math.PI;
      this.group.add(d);
    }
  }

  /** Low-poly limb between two points in the XY plane of the target, `z` is the lateral offset. */
  private limb(from: [number, number], to: [number, number], t: number, z: number, m: THREE.Material) {
    const dx = to[0] - from[0], dy = to[1] - from[1];
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(dx, dy), t, t), m);
    mesh.position.set((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, z);
    mesh.rotation.z = Math.atan2(dy, dx);
    this.group.add(mesh);
    this.crew.push(mesh);
  }

  /** Helmeted head of a stylised figure, centred at (x, y, z). */
  private head(x: number, y: number, z: number, helmet: THREE.Material, face: THREE.Material) {
    const h = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), face);
    h.position.set(x, y, z);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.145, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), helmet);
    cap.position.set(x, y + 0.02, z);
    this.group.add(h, cap);
    this.crew.push(h, cap);
  }

  /** Round 1: a generic light utility vehicle (jeep), built from primitives. */
  private buildJeep() {
    const body = this.mat(0x5b6b3c), dark = this.mat(0x20231c);
    this.box(4.2, 0.9, 1.8, body, 0, 0.85, 0);          // hull
    this.box(1.9, 0.75, 1.7, body, -0.3, 1.65, 0);      // cabin
    this.box(0.15, 0.55, 1.5, dark, 0.66, 1.65, 0);     // windscreen
    for (const [x, z] of [[1.4, 0.95], [1.4, -0.95], [-1.4, 0.95], [-1.4, -0.95]]) this.wheel(0.42, 0.35, dark, x, 0.42, z);

    const tex = markingTexture(this.def.marking);
    this.roofMark(tex, 1.5, -0.3, 2.04);
    this.sideMarks(tex, 0.95, -0.2, 0.95, 0.92);
    this.roofMark(tex, 1.0, 1.45, 1.31);                // bonnet
  }

  /** Round 2: a generic military cargo truck with a canvas-covered bed. */
  private buildTruck() {
    const body = this.mat(0x55603b), tarp = this.mat(0x4a5636), dark = this.mat(0x1d201a);
    this.box(7.4, 0.5, 2.2, dark, 0.3, 0.85, 0);          // chassis
    // open cab: lower body, roof on pillars, see-through windscreen, so the crew is visible
    const glass = new THREE.MeshLambertMaterial({ color: 0xa9bcc6, transparent: true, opacity: 0.3, depthWrite: false });
    this.box(1.9, 0.65, 2.3, body, 2.35, 1.425, 0);       // cab lower body
    this.box(2.0, 0.12, 2.4, body, 2.35, 2.76, 0);        // roof
    this.box(0.1, 1.0, 2.2, dark, 1.45, 2.25, 0);         // rear wall
    for (const x of [1.45, 3.25]) for (const z of [1.1, -1.1]) this.box(0.1, 1.0, 0.1, body, x, 2.25, z);
    this.box(0.05, 0.9, 2.0, glass, 3.3, 2.3, 0);         // windscreen glass
    const uniform = this.mat(0x4d5535), helmet = this.mat(0x3c4429), face = this.mat(0x2b2a27);
    for (const z of [-0.5, 0.5]) {                         // driver (left) and passenger
      this.box(0.12, 0.6, 0.5, dark, 1.95, 2.1, z);        // seat back
      this.crew.push(this.box(0.28, 0.55, 0.46, uniform, 2.35, 2.0, z));
      this.head(2.37, 2.4, z, helmet, face);
    }
    this.box(0.9, 0.95, 2.2, body, 3.75, 1.55, 0);        // bonnet
    this.box(4.4, 0.2, 2.4, body, -1.3, 1.2, 0);          // bed floor
    this.box(4.2, 1.7, 2.3, tarp, -1.3, 2.15, 0);         // covered bed
    for (const x of [3.0, -1.2, -2.6]) for (const z of [1.2, -1.2]) this.wheel(0.55, 0.4, dark, x, 0.55, z);

    const tex = markingTexture(this.def.marking);
    this.roofMark(tex, 2.2, -1.3, 3.01);
    this.sideMarks(tex, 1.5, -1.3, 2.1, 1.16);
    this.hitbox = { half: new THREE.Vector3(3.8, 1.35, 1.2), centre: new THREE.Vector3(0.4, 1.65, 0) };
  }

  /** Round 3: a light motorbike (no rider), small and quick. */
  private buildMotorbike() {
    const body = this.mat(0x59633f), dark = this.mat(0x1b1d18);
    this.wheel(0.34, 0.14, dark, 0.78, 0.34, 0);
    this.wheel(0.34, 0.14, dark, -0.78, 0.34, 0);
    this.box(1.3, 0.15, 0.2, body, 0, 0.55, 0);           // frame
    this.box(0.5, 0.35, 0.34, dark, 0.05, 0.5, 0);        // engine
    this.box(0.55, 0.28, 0.32, body, 0.25, 0.88, 0);      // fuel tank
    this.box(0.75, 0.12, 0.3, dark, -0.35, 0.85, 0);      // seat
    this.box(0.5, 0.06, 0.25, body, -0.85, 0.7, 0);       // rear mudguard
    const fork = this.box(0.08, 0.7, 0.08, dark, 0.75, 0.65, 0);
    fork.rotation.z = -0.3;
    this.box(0.08, 0.08, 0.7, dark, 0.68, 1.0, 0);        // handlebars

    const tex = markingTexture(this.def.marking);

    // rider: seated, leaning forward, with the marking painted on the back
    const uniform = this.mat(0x4d5535), helmet = this.mat(0x3c4429), face = this.mat(0x2b2a27);
    const lean = 0.35, torsoLen = 0.55, hip: [number, number] = [-0.35, 0.95];
    const torso = new THREE.Group();
    torso.position.set(hip[0] + Math.sin(lean) * torsoLen / 2, hip[1] + Math.cos(lean) * torsoLen / 2, 0);
    torso.rotation.z = -lean;                              // top of the body leans towards +X (forward)
    torso.add(new THREE.Mesh(new THREE.BoxGeometry(0.25, torsoLen, 0.42), uniform));
    const back = decal(tex, 0.34, 0.34);
    back.rotation.y = -Math.PI / 2;                        // faces backwards (-X)
    back.position.set(-0.13, 0.02, 0);
    torso.add(back);
    this.group.add(torso);
    this.crew.push(torso);
    const shoulder: [number, number] = [hip[0] + Math.sin(lean) * torsoLen, hip[1] + Math.cos(lean) * torsoLen];
    this.head(shoulder[0] + Math.sin(lean) * 0.12, shoulder[1] + Math.cos(lean) * 0.12, 0, helmet, face);
    for (const z of [-0.2, 0.2]) {
      this.limb(shoulder, [0.68, 1.0], 0.1, z * 1.25, uniform);       // arm to the handlebars
      this.limb(hip, [0.1, 0.78], 0.15, z * 0.75, uniform);           // thigh
      this.limb([0.1, 0.78], [0.05, 0.3], 0.13, z * 0.75, uniform);   // shin
    }
    this.roofMark(tex, 0.4, 0.25, 1.025);                 // on the tank, readable from above
    this.roofMark(tex, 0.45, -0.85, 0.735);               // on the mudguard
    this.sideMarks(tex, 0.34, 0.25, 0.88, 0.17);
    this.hitbox = { half: new THREE.Vector3(1.15, 0.85, 0.4), centre: new THREE.Vector3(0, 0.85, 0) };
  }

  // ---------------------------------------------------------------- behaviour

  /** Put the target at (x, z) and pick a starting direction for its behaviour. */
  place(x: number, z: number) {
    this.position.set(x, 0, z);
    this.home.set(x, 0, z);
    switch (this.def.behaviour) {
      case 'road': this.heading = Math.random() < 0.5 ? Math.PI / 2 : -Math.PI / 2; break;   // along -Z or +Z
      case 'wander': this.heading = Math.random() * Math.PI * 2; break;
      default: this.heading = Math.random() * Math.PI * 2;
    }
    this.wantHeading = this.heading;
    this.turnTimer = 1;
    this.group.rotation.y = this.heading;
    this.group.updateMatrixWorld();
  }

  /** Advance the movement by dt seconds (no-op for static or destroyed targets). */
  update(dt: number) {
    const behaviour = this.def.behaviour ?? 'static';
    if (this.destroyed || behaviour === 'static') return;

    if (behaviour === 'road') {
      if (this.position.z < -ROAD_HALF_LENGTH) this.heading = -Math.PI / 2;      // turn round, drive towards +Z
      else if (this.position.z > ROAD_HALF_LENGTH) this.heading = Math.PI / 2;  // drive towards -Z
    } else {
      const dx = this.position.x - this.home.x, dz = this.position.z - this.home.z;
      this.turnTimer -= dt;
      if (Math.hypot(dx, dz) > (this.def.arena ?? 45)) {
        this.wantHeading = Math.atan2(dz, -dx);                                 // too far: head back to the start point
      } else if (this.turnTimer <= 0) {
        this.wantHeading = this.heading + (Math.random() - 0.5) * 2.4;
        this.turnTimer = (this.def.turnEverySec ?? 4) * (0.6 + 0.8 * Math.random());
      }
      const diff = wrapPi(this.wantHeading - this.heading);
      const maxTurn = TURN_RATE * dt;
      this.heading = wrapPi(this.heading + Math.max(-maxTurn, Math.min(maxTurn, diff)));
    }

    const v = this.def.speed ?? 0;
    this.position.x += Math.cos(this.heading) * v * dt;
    this.position.z -= Math.sin(this.heading) * v * dt;
    this.group.rotation.y = this.heading;
    this.group.updateMatrixWorld();   // keep the hit test in step with the physics
  }

  /** Is the point (world space) inside the hit box grown by `radius`? */
  contains(p: THREE.Vector3, radius: number) {
    const local = this.group.worldToLocal(p.clone()).sub(this.hitbox.centre);
    return Math.abs(local.x) < this.hitbox.half.x + radius &&
           Math.abs(local.y) < this.hitbox.half.y + radius &&
           Math.abs(local.z) < this.hitbox.half.z + radius;
  }

  destroy() {
    this.destroyed = true;
    this.mats.forEach((m) => m.color.setHex(0x1a1a1a));
    this.crew.forEach((c) => { c.visible = false; });
  }
}
