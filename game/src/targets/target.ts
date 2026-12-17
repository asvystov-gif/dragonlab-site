import * as THREE from 'three';
import { roadSlope, roadX } from '../world/road';
import { groundY, slope } from '../world/terrain';
import { buildModel, type HitBox, type WeakSpot, type UpdateCtx, type Model, type Obstacle } from './models';

export type { HitBox };

export interface TargetDef {
  round: number; id: string; name: string; base: number; normTimeSec: number;
  marking: string; moving: boolean;
  /**
   * static: stands still; road: drives along the road; wander: changes heading inside an arena;
   * fly: flies a figure of eight round the spawn point (radius m, altitude m), banking in the turns.
   */
  behaviour?: 'static' | 'road' | 'wander' | 'fly';
  radius?: number; altitude?: number;
  /** Electronic-warfare vehicles round the target: count, jamming radius m, loop radius m, speed range m/s. */
  ew?: { count: number; zone: number; loop: number; speed: [number, number] };
  speed?: number;         // m/s
  /** Obstacles: number of trees (default 350) and bushes (default 120). */
  trees?: number; bushes?: number;
  /** Extra bushes in a ring 5-20 m round the target's start point. */
  bushesNear?: number;
  /** Analogue video breaking up with distance, 0 = clean link (default), 1 = normal. */
  videoNoise?: number;
  /** Number of anti-drone net corridors over the road. */
  roadNets?: number;
  /** Distance range of the target from the start, m (default 120-170). */
  startDist?: [number, number];
  /** Ambushes on the approach: riflemen in bushes across the way at distance z from the start. */
  ambushes?: { dist: number; count: number }[];
  /** A dense belt of tall trees across the way between `from` and `to` m from the start, `halfWidth` to each side. */
  thicket?: { from: number; to: number; halfWidth: number };
  turnEverySec?: number;  // wander: average time between heading changes
  turnRate?: number;      // wander: how fast the heading can change, rad/s (default 1.6)
  arena?: number;         // wander: radius of the area around the spawn point, m
  weakMult?: number;      // score multiplier for a strike in a weak spot of the model
  hint?: string;          // shown in the menu
  /** The target shoots back at the drone (infantry). */
  /** altScale (m): above the shooter the hit chance falls as exp(-height / altScale), so flying high is safer. */
  fire?: { range: number; burstSec: number; baseHit: number; hitsToLose: number; altScale?: number };
  smokeEverySec?: number; // the target lays a smoke screen now and then (tank)
}

/** Targets that already have their own model; the others fall back to a placeholder jeep. */
export const MODELLED = new Set(['jeep', 'truck', 'motorbike', 'infantry', 'ifv', 'tank', 'launcher', 'helicopter']);

const ROAD_HALF_LENGTH = 540;   // the truck turns round before the end of the road
const TURN_RATE = 1.6;          // rad/s, default turn rate of a wandering target

const wrapPi = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

const inside = (local: THREE.Vector3, b: HitBox, radius: number) =>
  Math.abs(local.x - b.centre.x) < b.half.x + radius &&
  Math.abs(local.y - b.centre.y) < b.half.y + radius &&
  Math.abs(local.z - b.centre.z) < b.half.z + radius;

/**
 * A target. Local frame: length along X (front is +X), width along Z, up is Y.
 * `heading` is the direction of travel: it equals group.rotation.y, and the
 * world direction is (cos h, -sin h) in (x, z).
 */
export class Target {
  group = new THREE.Group();
  /** World-space effects of the target (smoke); add it to the scene next to `group`. */
  fx: THREE.Group;
  /** Hit boxes (local space) including cages; a strike inside any of them counts. */
  boxes: HitBox[];
  /** Called with the world position of a muzzle when a soldier fires a burst. */
  onBurst?: (from: THREE.Vector3) => void;
  destroyed = false;
  /** Radius of the tree-free zone around the spawn point. */
  clearRadius = 22;
  private cages: HitBox[];
  private weak: WeakSpot[];
  private motion: Model['motion'];
  private modelInit?: Model['init'];
  private modelUpdate?: Model['update'];
  private modelFxUpdate?: Model['fxUpdate'];
  private modelConcealed?: Model['concealed'];
  private modelJamming?: Model['jamming'];
  /** fly: position on the figure of eight (parameter) and the fall after a hit. */
  private flyT = 0;
  private fallV = 0;
  /** Obstacles the target brings into the world (ambush bushes), world space; set by place(). */
  readonly obstacles: Obstacle[];
  private mats: THREE.MeshStandardMaterial[];
  /** Crew figures: they disappear when the target is destroyed (no bodies). */
  private crew: THREE.Object3D[];
  private ctx: UpdateCtx;
  private home = new THREE.Vector3();
  private heading = 0;
  private wantHeading = 0;
  private turnTimer = 1;
  /** Along the road: +1 drives towards +Z, -1 towards -Z. */
  private roadDir = 1;

  constructor(public def: TargetDef) {
    const model = buildModel(def.id, def.marking);
    this.group.add(model.group);
    this.fx = model.fx;
    this.cages = model.cages;
    this.boxes = [...model.boxes, ...model.cages];
    this.weak = model.weak;
    this.motion = model.motion;
    this.modelInit = model.init;
    this.modelUpdate = model.update;
    this.modelFxUpdate = model.fxUpdate;
    this.modelConcealed = model.concealed;
    this.modelJamming = model.jamming;
    this.obstacles = model.obstacles;
    this.crew = model.crew;
    this.mats = model.mats;
    this.ctx = {
      drone: null, droneWorld: null, home: this.home, destroyed: false,
      cfg: { fireRange: def.fire?.range ?? 0, burstSec: def.fire?.burstSec ?? 1.6, smokeEverySec: def.smokeEverySec ?? 0, arena: def.arena ?? 45, cover: 0, ew: def.ew },
      burst: (muzzle) => {
        muzzle.updateWorldMatrix(true, false);
        this.onBurst?.(muzzle.getWorldPosition(new THREE.Vector3()));
      },
      toWorld: (local) => this.group.localToWorld(local.clone()),
    };
    if (def.ew) {
      this.clearRadius = def.ew.loop * 2.3 + 12;                              // the EW vehicles' loops stay free of trees
    } else if (def.id === 'infantry') {
      this.clearRadius = (def.arena ?? 45) + 8;                                // the riflemen roam the whole arena
    } else if (def.behaviour === 'wander') {
      // keep the arena free of trees, including the room needed to turn round at its edge
      const turnRadius = (def.speed ?? 0) / (def.turnRate ?? TURN_RATE);
      this.clearRadius = (def.arena ?? 45) + 1.3 * turnRadius + 8;
    }
  }

  get position() { return this.group.position; }

  /** Hidden in its own smoke: the OSD then cannot point at it. */
  get concealed() { return !this.destroyed && !!this.modelConcealed?.(); }

  /** Electronic-warfare jamming at a world point (0 clean .. 1 inside a zone); it stays on after the hit. */
  jamming(p: THREE.Vector3) { return this.modelJamming?.(p) ?? 0; }

  /** Put the target at (x, z) and pick a starting direction for its behaviour. */
  place(x: number, z: number) {
    // the pilot starts at the origin: the truck drives away from him, so the drone has to catch it up
    if (this.def.behaviour === 'road') { x = roadX(z); this.roadDir = z < 0 ? -1 : 1; }
    this.position.set(x, 0, z);
    this.home.set(x, 0, z);
    this.heading = this.def.behaviour === 'road'
      ? Math.atan2(-this.roadDir, roadSlope(z) * this.roadDir)   // along the road
      : Math.random() * Math.PI * 2;
    this.wantHeading = this.heading;
    this.turnTimer = 1;
    this.group.rotation.y = this.heading;
    if (this.def.behaviour === 'fly') {
      this.group.rotation.order = 'YXZ';                          // heading, then bank about the nose, then pitch
      this.flyT = Math.random() * Math.PI * 2;
      this.fallV = 0;
      this.flyStep(0);
    }
    this.group.updateMatrixWorld();
    this.modelInit?.(this.ctx);
  }

  /**
   * Advance the target by dt seconds. `dronePos` (world) is given while the drone is flying, so that the
   * target can react to it (lie down and fire, lay smoke).
   */
  update(dt: number, dronePos: THREE.Vector3 | null = null) {
    this.ctx.destroyed = this.destroyed;
    this.ctx.droneWorld = dronePos && !this.destroyed ? dronePos : null;
    this.ctx.drone = dronePos && !this.destroyed ? this.group.worldToLocal(dronePos.clone()) : null;
    this.modelUpdate?.(dt, this.ctx);
    const behaviour = this.def.behaviour ?? 'static';
    if (this.destroyed || behaviour === 'static') return;

    if (behaviour === 'fly') { this.flyStep(dt); return; }
    if (behaviour === 'road') {
      // follow the winding centre line; turn round near the ends
      if (this.position.z < -ROAD_HALF_LENGTH) this.roadDir = 1;
      else if (this.position.z > ROAD_HALF_LENGTH) this.roadDir = -1;
      const v = (this.def.speed ?? 0) * this.motion.factor;
      const slope = roadSlope(this.position.z);
      const z = this.position.z + this.roadDir * v * dt / Math.sqrt(1 + slope * slope);
      const x = roadX(z);
      this.heading = Math.atan2(-(z - this.position.z), x - this.position.x);
      this.position.set(x, 0, z);
      this.followGround();
      return;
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
      const maxTurn = (this.def.turnRate ?? TURN_RATE) * dt;
      this.heading = wrapPi(this.heading + Math.max(-maxTurn, Math.min(maxTurn, diff)));
    }

    const v = (this.def.speed ?? 0) * this.motion.factor;
    this.position.x += Math.cos(this.heading) * v * dt;
    this.position.z -= Math.sin(this.heading) * v * dt;
    this.group.rotation.y = this.heading;
    this.group.updateMatrixWorld();   // keep the hit test in step with the physics
  }

  /** A road vehicle sits on the relief: up and down the hills, nose pitched along the slope. */
  followGround() {
    const p = this.position, fx = Math.cos(this.heading), fz = -Math.sin(this.heading);
    p.y = groundY(p.x, p.z);
    this.group.rotation.set(0, this.heading, Math.atan(slope(p.x, p.z, fx, fz, 2.5)));
    this.group.updateMatrixWorld();
  }

  /** The figure of eight (lemniscate of Gerono) round the spawn point, at a constant speed along the path. */
  private flyPoint(t: number) {
    const A = this.def.radius ?? 140, h = this.def.altitude ?? 45;
    return new THREE.Vector3(this.home.x + A * Math.sin(t), h + 6 * Math.sin(t * 1.5), this.home.z + A * Math.sin(t) * Math.cos(t));
  }

  private flyStep(dt: number) {
    const A = this.def.radius ?? 140, v = this.def.speed ?? 24;
    const dp = Math.hypot(Math.cos(this.flyT), Math.cos(2 * this.flyT)) * A;     // |dP/dt| of the path
    this.flyT += (v * dt) / Math.max(dp, 1);
    const p = this.flyPoint(this.flyT), ahead = this.flyPoint(this.flyT + 0.02);
    const heading = Math.atan2(-(ahead.z - p.z), ahead.x - p.x);
    const turn = dt > 0 ? wrapPi(heading - this.heading) / dt : 0;              // rad/s
    this.heading = heading;
    // bank into the turn (coordinated turn: tan bank = v * turn rate / g), nose a little down in forward flight
    const bank = Math.max(-0.6, Math.min(0.6, Math.atan((v * turn) / 9.81)));
    this.position.copy(p);
    this.group.rotation.set(-bank, heading, -0.08);
    this.group.updateMatrixWorld();
  }

  /** Per rendered frame: animate the effects (smoke, rotors) and a shot-down aircraft falling, even after the round. */
  updateFx(dt: number) {
    this.modelFxUpdate?.(dt, this.destroyed);
    const floor = groundY(this.position.x, this.position.z);
    if (this.destroyed && this.def.behaviour === 'fly' && this.position.y > floor) {
      this.fallV += 9.81 * dt;
      this.position.y = Math.max(floor, this.position.y - this.fallV * dt);
      this.group.rotation.y += dt * 2.2;                                          // spins as it goes down
      this.group.rotation.x *= 1 - dt;
      this.group.updateMatrixWorld();
    }
  }

  /** Is the point (world space) inside a hit box grown by `radius`? */
  contains(p: THREE.Vector3, radius: number) {
    const local = this.group.worldToLocal(p.clone());
    return this.boxes.some((b) => inside(local, b, radius));
  }

  /**
   * Score multiplier and name of what was struck at `p` (the drone centre at first contact, about one drone radius
   * outside the surface): x1 for a cage or ordinary armour, the round's multiplier for a weak spot.
   */
  strike(p: THREE.Vector3) {
    const local = this.group.worldToLocal(p.clone());
    if (this.cages.some((c) => inside(local, c, 0.3))) return { mult: 1, name: 'решітка', cage: true };
    const spot = this.weak.find((w) => inside(local, w.box, 0.1));
    return spot ? { mult: this.def.weakMult ?? 1, name: spot.name, cage: false } : { mult: 1, name: '', cage: false };
  }

  /** Burnt-out vehicle; the crew is gone. */
  destroy() {
    this.destroyed = true;
    this.mats.forEach((m) => { m.color.setHex(0x1a1a1a); m.emissive.setHex(0x000000); });
    this.crew.forEach((c) => { c.visible = false; });
  }
}
