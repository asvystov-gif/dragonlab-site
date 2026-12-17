import * as THREE from 'three';
import { ROAD_HALF, ROAD_WIDTH, roadDistance, roadSlope, roadX } from './road';

export interface Tree { x: number; z: number; r: number; h: number }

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

  constructor(private scene: THREE.Scene) {
    scene.background = new THREE.Color(0x9db9d0);
    scene.fog = new THREE.Fog(0x9db9d0, 150, 700);
    scene.add(new THREE.HemisphereLight(0xdfeaff, 0x55603f, 1.5));
    const sun = new THREE.DirectionalLight(0xfff2d6, 2.2);
    sun.position.set(120, 200, 80);
    scene.add(sun);

    const tex = noiseTexture([92, 118, 62], 46);
    tex.repeat.set(400, 400);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(2000, 2000),
      new THREE.MeshLambertMaterial({ map: tex }));
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);

    // A winding dirt road (serpentine) gives a strong motion cue and a sensible place for a vehicle.
    const roadTex = noiseTexture([120, 104, 80], 30);
    roadTex.wrapS = roadTex.wrapT = THREE.RepeatWrapping;
    const road = new THREE.Mesh(roadGeometry(), new THREE.MeshLambertMaterial({ map: roadTex }));
    road.position.y = 0.02;
    scene.add(road);
    this.road = road;
  }
  road: THREE.Mesh;

  /** Scatter trees, keeping clear zones around given points (start, target). */
  scatterTrees(count: number, clear: { x: number; z: number; r: number }[]) {
    if (this.treeMesh) { this.scene.remove(this.treeMesh, this.crownMesh!); }
    this.trees = [];
    while (this.trees.length < count) {
      const x = (Math.random() - 0.5) * 900;
      const z = (Math.random() - 0.5) * 900;
      if (roadDistance(x, z) < ROAD_WIDTH / 2 + 3) continue; // keep the road and its verges free
      if (clear.some((c) => Math.hypot(x - c.x, z - c.z) < c.r)) continue;
      this.trees.push({ x, z, r: 0.9, h: 6 + Math.random() * 6 });
    }
    const trunkGeo = new THREE.CylinderGeometry(0.25, 0.35, 1, 6);
    const crownGeo = new THREE.ConeGeometry(2, 1, 7);
    this.treeMesh = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x4b3a2a }), count);
    this.crownMesh = new THREE.InstancedMesh(crownGeo, new THREE.MeshLambertMaterial({ color: 0x2f5a30 }), count);
    const m = new THREE.Matrix4();
    this.trees.forEach((t, i) => {
      m.compose(new THREE.Vector3(t.x, t.h * 0.2, t.z), new THREE.Quaternion(), new THREE.Vector3(1, t.h * 0.4, 1));
      this.treeMesh!.setMatrixAt(i, m);
      m.compose(new THREE.Vector3(t.x, t.h * 0.6, t.z), new THREE.Quaternion(), new THREE.Vector3(1, t.h * 0.8, 1));
      this.crownMesh!.setMatrixAt(i, m);
    });
    this.scene.add(this.treeMesh, this.crownMesh);
  }
}

/** A ribbon along the road centre line, 2 m steps. */
function roadGeometry() {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const steps = Math.round(ROAD_HALF * 2 / 2);
  for (let i = 0; i <= steps; i++) {
    const z = -ROAD_HALF + i * 2;
    const x = roadX(z), s = roadSlope(z), n = Math.sqrt(1 + s * s);
    const nx = 1 / n, nz = -s / n;              // unit normal to the tangent (s, 1)
    const h = ROAD_WIDTH / 2;
    pos.push(x - nx * h, 0, z - nz * h, x + nx * h, 0, z + nz * h);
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
