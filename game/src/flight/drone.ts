import * as THREE from 'three';
import { Battery } from './battery';
import type { Input } from './input';

export type FlightMode = 'angle' | 'acro';

const G = 9.81;
const TWR = 4;                       // thrust-to-weight at full throttle, loaded 7" quad
const LIN_DRAG = 0.15;               // 1/s
const QUAD_DRAG = 0.012;             // 1/m, a = k*v^2
const MAX_ANGLE = THREE.MathUtils.degToRad(55);
const ACRO_RATE = THREE.MathUtils.degToRad(600);   // roll/pitch deg/s at full stick
const YAW_RATE = THREE.MathUtils.degToRad(160);
export const CAMERA_TILT = THREE.MathUtils.degToRad(25);
export const DRONE_RADIUS = 0.25;    // m, collision sphere
export const DRONE_REST_Y = 0.12;

const rateCurve = (s: number) => 0.35 * s + 0.65 * s * s * s; // expo

export class Drone {
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  quat = new THREE.Quaternion();
  battery = new Battery();
  mode: FlightMode = 'angle';
  armed = false;
  throttle = 0;            // 0..1 actually applied
  manualThrottle = 0;      // acro stick position
  onGround = true;
  /** Hits taken from enemy fire; each costs some thrust. */
  damage = 0;
  private yaw = 0;

  reset(pos: THREE.Vector3, yaw: number) {
    this.pos.copy(pos); this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.quat.setFromEuler(new THREE.Euler(0, yaw, 0, 'YXZ'));
    this.battery.reset();
    this.armed = false; this.throttle = 0; this.manualThrottle = 0; this.onGround = true; this.damage = 0;
  }

  toggleMode() {
    this.mode = this.mode === 'angle' ? 'acro' : 'angle';
    if (this.mode === 'angle') this.yaw = new THREE.Euler().setFromQuaternion(this.quat, 'YXZ').y;
    else this.manualThrottle = this.throttle;
  }

  up() { return new THREE.Vector3(0, 1, 0).applyQuaternion(this.quat); }
  forward() { return new THREE.Vector3(0, 0, -1).applyQuaternion(this.quat); }
  get speed() { return this.vel.length(); }
  /** Share of full thrust available (battery state and damage). */
  get thrustScale() { return this.battery.thrustFactor * (1 - 0.12 * this.damage); }

  /** Roll/pitch as shown on the artificial horizon (radians, right/nose-up positive). */
  attitude() {
    const e = new THREE.Euler().setFromQuaternion(this.quat, 'YXZ');
    return { roll: -e.z, pitch: e.x, heading: -e.y };
  }

  /** Unpowered fall after a crash: gravity, drag and a tumble at `spin` rad/s (body axes). */
  tumble(dt: number, spin: THREE.Vector3) {
    this.throttle = 0;
    const sp = this.vel.length();
    this.vel.addScaledVector(this.vel, -(LIN_DRAG + QUAD_DRAG * sp) * dt);
    this.vel.y -= G * dt;
    this.pos.addScaledVector(this.vel, dt);
    this.quat.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(spin.x * dt, spin.y * dt, spin.z * dt))).normalize();
  }

  step(dt: number, input: Input) {
    if (!this.armed) { this.throttle = 0; return; }

    // --- attitude ---
    if (this.mode === 'angle') {
      this.yaw -= rateCurve(input.yaw) * YAW_RATE * dt;
      const want = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(-input.pitch * MAX_ANGLE, this.yaw, -input.roll * MAX_ANGLE, 'YXZ'));
      this.quat.slerp(want, 1 - Math.exp(-14 * dt));
    } else {
      const dq = new THREE.Quaternion().setFromEuler(new THREE.Euler(
        -rateCurve(input.pitch) * ACRO_RATE * dt,
        -rateCurve(input.yaw) * YAW_RATE * 1.4 * dt,
        -rateCurve(input.roll) * ACRO_RATE * dt, 'YXZ'));
      this.quat.multiply(dq);
    }
    this.quat.normalize();

    // --- throttle ---
    const up = this.up();
    if (this.mode === 'angle') {
      // Climb-rate assist: W/S set the target vertical speed, the controller holds altitude otherwise.
      const wantVy = input.climb * 7;
      if (this.onGround && wantVy <= 0) {
        this.throttle = 0;
      } else {
        const accelY = G + 3.5 * (wantVy - this.vel.y);
        const t = accelY / Math.max(0.5, up.y) / (TWR * G * Math.max(0.3, this.thrustScale));
        this.throttle = THREE.MathUtils.clamp(t, 0.02, 1);
      }
    } else {
      this.manualThrottle = THREE.MathUtils.clamp(
        this.manualThrottle + input.climb * 0.6 * dt + input.throttleDelta, 0, 1);
      input.throttleDelta = 0;
      this.throttle = this.manualThrottle;
    }

    // --- forces ---
    const thrust = this.throttle * TWR * G * this.thrustScale;
    const acc = up.multiplyScalar(thrust);
    acc.y -= G;
    const sp = this.vel.length();
    acc.addScaledVector(this.vel, -(LIN_DRAG + QUAD_DRAG * sp));
    this.vel.addScaledVector(acc, dt);
    this.pos.addScaledVector(this.vel, dt);

    this.battery.step(this.throttle, dt);
  }
}
