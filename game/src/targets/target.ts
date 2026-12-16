import * as THREE from 'three';

export interface TargetDef {
  round: number; id: string; name: string; base: number; normTimeSec: number;
  marking: string; moving: boolean;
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

/** Oriented hit box in the target's local space (metres). */
export interface HitBox { half: THREE.Vector3; centre: THREE.Vector3 }

export class Target {
  group = new THREE.Group();
  hitbox: HitBox = { half: new THREE.Vector3(2.3, 1.1, 1.1), centre: new THREE.Vector3(0, 1.05, 0) };
  destroyed = false;
  private mats: THREE.MeshLambertMaterial[] = [];

  constructor(public def: TargetDef) {
    this.build();
  }

  /** Round 1: a generic light utility vehicle (jeep), built from primitives. */
  private build() {
    const body = new THREE.MeshLambertMaterial({ color: 0x5b6b3c });
    const dark = new THREE.MeshLambertMaterial({ color: 0x20231c });
    this.mats.push(body, dark);
    const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      mesh.position.set(x, y, z);
      this.group.add(mesh);
      return mesh;
    };
    // length along X, width along Z
    box(4.2, 0.9, 1.8, body, 0, 0.85, 0);          // hull
    box(1.9, 0.75, 1.7, body, -0.3, 1.65, 0);      // cabin
    box(0.15, 0.55, 1.5, dark, 0.66, 1.65, 0);     // windscreen
    for (const [x, z] of [[1.4, 0.95], [1.4, -0.95], [-1.4, 0.95], [-1.4, -0.95]]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.35, 12), dark);
      w.rotation.x = Math.PI / 2;
      w.position.set(x, 0.42, z);
      this.group.add(w);
    }

    const tex = markingTexture(this.def.marking);
    const roof = decal(tex, 1.5, 1.5);          // visible from above
    roof.rotation.x = -Math.PI / 2;
    roof.rotation.z = -Math.PI / 2;
    roof.position.set(-0.3, 2.04, 0);
    this.group.add(roof);
    for (const side of [1, -1]) {               // both doors
      const d = decal(tex, 0.95, 0.95);
      d.position.set(-0.2, 0.95, side * 0.92);
      if (side < 0) d.rotation.y = Math.PI;
      this.group.add(d);
    }
    const hood = decal(tex, 1.0, 1.0);          // bonnet
    hood.rotation.x = -Math.PI / 2;
    hood.rotation.z = -Math.PI / 2;
    hood.position.set(1.45, 1.31, 0);
    this.group.add(hood);
  }

  get position() { return this.group.position; }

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
  }
}
