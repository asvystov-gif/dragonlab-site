import * as THREE from 'three';
import { buildModel, type HitBox } from './models';

export type { HitBox };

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

const wrapPi = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * A target. Local frame: length along X (front is +X), width along Z, up is Y.
 * `heading` is the direction of travel: it equals group.rotation.y, and the
 * world direction is (cos h, -sin h) in (x, z).
 */
export class Target {
  group = new THREE.Group();
  hitbox: HitBox;
  destroyed = false;
  /** Radius of the tree-free zone around the spawn point. */
  clearRadius = 22;
  private mats: THREE.MeshStandardMaterial[];
  /** Crew figures: they disappear when the target is destroyed (no bodies). */
  private crew: THREE.Object3D[];
  private home = new THREE.Vector3();
  private heading = 0;
  private wantHeading = 0;
  private turnTimer = 1;

  constructor(public def: TargetDef) {
    const model = buildModel(def.id, def.marking);
    this.group.add(model.group);
    this.hitbox = model.hitbox;
    this.crew = model.crew;
    this.mats = model.mats;
    if (def.behaviour === 'wander') this.clearRadius = (def.arena ?? 45) + 12;
  }

  get position() { return this.group.position; }

  /** Put the target at (x, z) and pick a starting direction for its behaviour. */
  place(x: number, z: number) {
    this.position.set(x, 0, z);
    this.home.set(x, 0, z);
    this.heading = this.def.behaviour === 'road'
      ? (Math.random() < 0.5 ? Math.PI / 2 : -Math.PI / 2)   // along -Z or +Z
      : Math.random() * Math.PI * 2;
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

  /** Burnt-out vehicle; the crew is gone. */
  destroy() {
    this.destroyed = true;
    this.mats.forEach((m) => { m.color.setHex(0x1a1a1a); m.emissive.setHex(0x000000); });
    this.crew.forEach((c) => { c.visible = false; });
  }
}
