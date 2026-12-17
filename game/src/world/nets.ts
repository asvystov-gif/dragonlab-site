import * as THREE from 'three';
import { meshY } from './terrain';
import { ROAD_HALF, ROAD_WIDTH, roadDistance, roadSlope, roadX } from './road';

/** Anti-drone net corridors over parts of the road: poles on both verges, net over the top and down the sides. */
export const NET_HEIGHT = 5;                       // m, the canopy (a truck is about 3.2 m high)
export const NET_HALF = ROAD_WIDTH / 2 + 1;        // m from the road centre line to the side nets

export interface NetSection { z0: number; z1: number }

/** Mesh grid texture: dark cord on transparent. */
function netTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(46,50,40,0.28)';             // the mesh reads as a grey veil from afar
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(40,44,36,0.95)';
  g.lineWidth = 3;
  for (let i = 0; i <= 64; i += 16) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 64); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(64, i); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export class RoadNets {
  sections: NetSection[] = [];
  private group = new THREE.Group();

  constructor(scene: THREE.Scene) { scene.add(this.group); }

  /**
   * Put `count` corridors 40-70 m long on the road, not over the stretch where the truck starts (so that the
   * pilot sees it first) and with gaps between them.
   */
  build(count: number, keepFree: { z0: number; z1: number }[] = []) {
    this.group.clear();
    this.sections = [];
    for (let tries = 0; this.sections.length < count && tries < 500; tries++) {
      const len = 40 + Math.random() * 30;
      const z0 = -ROAD_HALF + 60 + Math.random() * (ROAD_HALF * 2 - 120 - len), z1 = z0 + len;
      const clash = [...this.sections, ...keepFree].some((s) => z0 < s.z1 + 40 && z1 > s.z0 - 40);
      if (!clash) this.sections.push({ z0, z1 });
    }
    if (!count) return;
    const tex = netTexture();
    const mat = new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -12 });
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x5a4a36 });
    const poleGeo = new THREE.CylinderGeometry(0.08, 0.1, NET_HEIGHT + 0.3, 6);
    for (const s of this.sections) {
      this.group.add(new THREE.Mesh(this.ribbon(s, 'top'), mat), new THREE.Mesh(this.ribbon(s, 'left'), mat), new THREE.Mesh(this.ribbon(s, 'right'), mat));
      for (let z = s.z0; z <= s.z1 + 0.01; z += 6) {
        const { x, nx, nz, y } = this.frame(z);
        for (const side of [-1, 1]) {
          const p = new THREE.Mesh(poleGeo, poleMat);
          p.position.set(x + nx * NET_HALF * side, y + (NET_HEIGHT + 0.3) / 2 - 0.3, z + nz * NET_HALF * side);
          this.group.add(p);
        }
      }
    }
  }

  private frame(z: number) {
    const x = roadX(z), sl = roadSlope(z), n = Math.sqrt(1 + sl * sl);
    return { x, nx: 1 / n, nz: -sl / n, y: meshY(x, z) + 0.12 };   // y: the road surface at the centre line
  }

  /** The canopy or one side wall of a corridor as a strip along the road, 2 m steps. */
  private ribbon(s: NetSection, part: 'top' | 'left' | 'right') {
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    const steps = Math.max(1, Math.round((s.z1 - s.z0) / 2));
    for (let i = 0; i <= steps; i++) {
      const z = s.z0 + (s.z1 - s.z0) * (i / steps);
      const { x, nx, nz, y } = this.frame(z);
      const v = z / 1.2;
      if (part === 'top') {
        pos.push(x - nx * NET_HALF, y + NET_HEIGHT, z - nz * NET_HALF, x + nx * NET_HALF, y + NET_HEIGHT, z + nz * NET_HALF);
        uv.push(0, v, (NET_HALF * 2) / 1.2, v);
      } else {
        const k = part === 'left' ? -1 : 1, px = x + nx * NET_HALF * k, pz = z + nz * NET_HALF * k;
        pos.push(px, y - 0.4, pz, px, y + NET_HEIGHT, pz);
        uv.push(0, v, NET_HEIGHT / 1.2, v);
      }
      if (i < steps) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  /** Does a sphere of radius r at p touch a net (canopy or side wall)? The open ends of a corridor let a drone in. */
  hit(p: THREE.Vector3, r: number) {
    if (!this.sections.some((s) => p.z >= s.z0 && p.z <= s.z1)) return false;
    const d = roadDistance(p.x, p.z), h = p.y - this.frame(p.z).y;                  // height over the road
    if (d <= NET_HALF + r && Math.abs(h - NET_HEIGHT) < r) return true;              // canopy
    return h < NET_HEIGHT + r && Math.abs(d - NET_HALF) < r;                        // side wall
  }
}
