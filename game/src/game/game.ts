import * as THREE from 'three';
import { Drone, CAMERA_TILT, DRONE_RADIUS, DRONE_REST_Y } from '../flight/drone';
import { VideoLink } from '../osd/video';
import { RoadNets } from '../world/nets';
import { TouchControls, isTouchDevice } from '../flight/touch';
import { Sound } from '../audio/sound';
import { PILOT_MAX, addGameRecord, addLevelRecord, bookHtml, esc, getPilot, setPilot } from './records';
import { roadDistance } from '../world/road';
import { groundY, setupTerrain } from '../world/terrain';
import { Input } from '../flight/input';
import { World, treeRadius } from '../world/world';
import { Target, MODELLED, type TargetDef } from '../targets/target';
import { buildAmbushLine } from '../targets/models';
import { Osd } from '../osd/osd';
import targetsData from '../data/targets.json';

type State = 'ready' | 'flying' | 'falling' | 'hit' | 'crashed';

const STEP = 1 / 240;
const MIN_HIT_SPEED = 5;        // m/s: slower contact does not count as a strike
// v2: records from the placeholder-model builds are ignored.
const BEST_KEY = 'dragonlab-fpv-best-v2';

const ROUNDS = targetsData.rounds as TargetDef[];
/** A passed round moves on to the next this long after its result is shown. */
const ADVANCE_MS = 6000;

/** Best score is kept per round. */
/** Rounds were renumbered (infantry and motorbike swapped): records are kept per target, read from the old key once. */
const LEGACY_ROUND: Record<string, number> = { jeep: 1, truck: 2, motorbike: 3, infantry: 4, ifv: 5, tank: 6, launcher: 7, helicopter: 8 };
const bestKey = (def: TargetDef) => `${BEST_KEY}-${def.id}`;
const bestFor = (def: TargetDef) =>
  Number(localStorage.getItem(bestKey(def)) ?? localStorage.getItem(`${BEST_KEY}-r${LEGACY_ROUND[def.id]}`) ?? 0);

/** Round from the page address (?round=N), clamped to the existing rounds. */
function roundFromUrl() {
  const n = Number(new URLSearchParams(location.search).get('round'));
  return Number.isInteger(n) && n >= 1 && n <= ROUNDS.length ? n : 1;
}

export class Game {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(100, 1, 0.25, 1500);
  private world: World;
  private drone = new Drone();
  private input: Input;
  private osd = new Osd();
  private target!: Target;
  private def: TargetDef = ROUNDS[roundFromUrl() - 1];

  private state: State = 'ready';
  private flightTime = 0;
  private targetTime = 0;       // starts when the drone leaves the ground
  private airborne = false;
  private video!: VideoLink;
  private nets!: RoadNets;
  /** Phone or tablet: touch sticks instead of keyboard and mouse. */
  private touch: TouchControls | null = null;
  private sound = new Sound();
  /** Ambushes on the approach to the target (round 5). */
  private ambushes: ReturnType<typeof buildAmbushLine>[] = [];
  /** Why the drone was lost, shown once it has fallen to the ground. */
  private fallReason = '';
  /** Electronic-warfare jamming at the drone (0..1) and how long it has been inside a zone. */
  private jam = 0;
  private jamT = 0;
  /** Tumble rate while falling after a tree strike. */
  private spin = new THREE.Vector3();
  private fallT = 0;
  private score = 0;
  private best = bestFor(ROUNDS[roundFromUrl() - 1]);
  private message = '';
  /** Style of the result window ('cert' for the certificate). */
  private resultCls = '';
  /** The pilot's name (asked before the first flight) and what the menu shows: the mission, the name form or the record book. */
  private pilot = getPilot();
  private view: 'menu' | 'name' | 'book' = 'menu';
  /** Record book page: 0 overall, 1..8 a level. */
  private bookLevel = 0;
  /** The controls window is open on level 1; from level 2 on it is folded to its title and opens on a click. */
  private ctrlOpen: boolean | null = null;
  private nameError = '';
  /** A run through the whole game: valid only when it started at level 1 and went on level by level. */
  private campaign = { valid: roundFromUrl() === 1, scores: [] as number[] };
  /** A short notice (sound on/off) shown for messageT seconds. */
  private note = '';
  private messageT = 0;
  private resultHtml = '';
  private resultAt = 0;
  private tracers: { mesh: THREE.Mesh; from: THREE.Vector3; dir: THREE.Vector3; dist: number; s: number; wait: number; hit: boolean }[] = [];
  private tracerGeo = new THREE.BoxGeometry(0.1, 0.1, 7);
  private tracerMat = new THREE.MeshBasicMaterial({ color: 0xffe27a, fog: false });
  private hits = 0;             // hits taken from enemy fire in this attempt
  private underFire = 0;        // seconds left of the "under fire" warning
  private hitMsg = 0;           // seconds left of the "damaged" message
  private explosion?: THREE.Mesh;
  private explosionAge = 0;
  private flash?: THREE.PointLight;
  private startPos = new THREE.Vector3(0, DRONE_REST_Y, 0);
  private acc = 0;
  private last = performance.now();
  private tiltQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(CAMERA_TILT, 0, 0));

  constructor(host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    host.appendChild(this.renderer.domElement);
    this.video = new VideoLink(host);
    this.world = new World(this.scene);
    this.nets = new RoadNets(this.scene);
    this.input = new Input(this.renderer.domElement);
    // browsers start sound only after a click, a tap or a key
    for (const ev of ['pointerdown', 'keydown', 'touchend'] as const) document.addEventListener(ev, () => this.sound.unlock(), { capture: true });
    this.input.onKeyPress((c) => this.onKey(c));
    if (isTouchDevice()) {
      this.touch = new TouchControls((code) => this.onTouchButton(code));
      this.touch.setMuted(this.sound.muted);
      document.body.classList.add('touch-on');
    }
    this.osd.panel.addEventListener('click', (e) => {
      const el = e.target as HTMLElement;
      const act = el.closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act) { this.panelAction(act); return; }
      if (el.closest('a, input, .bookcard')) return;
      if (this.view !== 'menu' || !this.pilot) return;               // the name form or the book: no take-off from here
      if (this.state === 'hit' && performance.now() >= this.resultAt) { this.advance(); return; }   // on to the next round
      if (this.touch) { this.startTouchGame(); return; }
      if (this.state === 'crashed' && performance.now() >= this.resultAt) { this.reset(); this.renderer.domElement.requestPointerLock(); return; }
      if (!this.input.locked && this.state !== 'hit' && this.state !== 'crashed') this.renderer.domElement.requestPointerLock();
    });
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.reset();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  /** Tap on the menu or the result: full screen, landscape if the phone allows it, and fly with the sticks. */
  private startTouchGame() {
    if (!this.touch) return;
    if (this.state === 'hit' || this.state === 'crashed') this.reset();
    const root = document.documentElement;
    if (!document.fullscreenElement && root.requestFullscreen) {
      root.requestFullscreen({ navigationUI: 'hide' }).then(() => {
        const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
        o.lock?.('landscape').catch(() => {});
      }).catch(() => {});
    }
    this.input.startTouch(() => this.touch!.sticks);
    this.touch.show(true);
  }

  /** Buttons in the menu windows: the pilot's name, the record book. */
  private panelAction(act: string) {
    if (act === 'name') { this.view = 'name'; this.nameError = ''; }
    else if (act === 'book') { this.view = 'book'; this.bookLevel = 0; }
    else if (act === 'book-all') this.bookLevel = 0;
    else if (act === 'book-lvl') this.bookLevel = this.bookLevel || this.def.round;
    else if (act.startsWith('book-lvl:')) this.bookLevel = Number(act.slice(9)) || 1;
    else if (act === 'back') this.view = 'menu';
    else if (act === 'ctrl') this.ctrlOpen = !this.isCtrlOpen();
    else if (act === 'name-ok') {
      const input = this.osd.panel.querySelector<HTMLInputElement>('#pilot');
      const name = setPilot(input?.value ?? '');
      if (!name) { this.nameError = 'Введіть ім\'я пілота'; return; }
      this.pilot = name; this.view = 'menu'; this.nameError = '';
    }
  }

  /** After a successful round: on to the next one (its mission briefing is shown); after the last, the certificate stays. */
  private advance() {
    if (this.def.round >= ROUNDS.length) this.setRound(1);           // the game again from the start: a new run
    else this.setRound(this.def.round + 1, true);
    if (this.touch) { this.input.stopTouch(); this.touch.show(false); }
  }

  private onTouchButton(code: string) {
    if (code === 'Pause') { this.input.stopTouch(); this.touch?.show(false); return; }
    this.onKey(code);
    if (code === 'KeyR') this.startTouchGame();
  }

  private resize() {
    this.renderer.setSize(innerWidth, innerHeight);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  private reset() {
    this.state = 'ready'; this.flightTime = 0; this.targetTime = 0; this.airborne = false;
    this.message = ''; this.resultHtml = ''; this.resultCls = '';
    if (this.target) this.scene.remove(this.target.group, this.target.fx);
    this.tracers.forEach((t) => this.scene.remove(t.mesh));
    this.tracers = [];
    this.hits = 0; this.underFire = 0; this.hitMsg = 0; this.jam = 0; this.jamT = 0;
    if (this.explosion) { this.scene.remove(this.explosion); this.explosion = undefined; }
    if (this.flash) { this.scene.remove(this.flash); this.flash = undefined; }

    this.ambushes.forEach((a) => this.scene.remove(a.group));
    this.ambushes = [];
    this.target = new Target(this.def);
    const [dMin, dMax] = this.def.startDist ?? [120, 170];
    const dist = dMin + Math.random() * (dMax - dMin);
    const side = this.def.behaviour === 'road' ? 0 : (Math.random() - 0.5) * 70;   // a road target snaps to the road
    this.target.place(side, -dist);
    this.target.onBurst = (from) => this.fireBurst(from);
    this.scene.add(this.target.group, this.target.fx);

    // the relief: the same hills and craters every time in a round; level pads at the start and where the target
    // moves (a road vehicle drives over the hills instead)
    const pads = [{ x: 0, z: 0, r: 22 }];
    if (this.def.behaviour !== 'road') pads.push({ x: this.target.position.x, z: this.target.position.z, r: this.target.clearRadius });
    setupTerrain(this.def.round * 7919 + 13, pads);
    this.world.applyRelief();
    if (this.def.behaviour === 'road') this.target.followGround();

    // ambushes across the approach: riflemen in bushes spread over 90 m, open ground round them
    const clear = [
      { x: 0, z: 0, r: 20 },
      { x: this.target.position.x, z: this.target.position.z, r: this.target.clearRadius },
    ];
    for (const a of this.def.ambushes ?? []) {
      const spots: THREE.Vector3[] = [];
      while (spots.length < a.count) {
        const p = new THREE.Vector3((Math.random() - 0.5) * 90, 0, -a.dist + (Math.random() - 0.5) * 16);
        if (roadDistance(p.x, p.z) > 8 && spots.every((q) => q.distanceTo(p) > 12)) spots.push(p);
      }
      const line = buildAmbushLine(spots, this.def.marking);
      this.ambushes.push(line);
      this.scene.add(line.group);
      clear.push({ x: 0, z: -a.dist, r: 30 });
    }
    const th = this.def.thicket;
    this.world.scatterTrees(this.def.trees ?? 350, clear, this.def.bushes ?? 120,
      this.def.bushesNear ? { x: this.target.position.x, z: this.target.position.z, count: this.def.bushesNear } : undefined,
      th ? { z0: -th.to, z1: -th.from, halfWidth: th.halfWidth } : undefined);
    this.ambushes.forEach((a) => this.world.trees.push(...a.obstacles));
    this.world.trees.push(...this.target.obstacles);   // ambush bushes are obstacles too
    // anti-drone net corridors over the road; the stretch where the truck starts stays open
    const tz = this.target.position.z;
    this.nets.build(this.def.roadNets ?? 0, [{ z0: tz - 30, z1: tz + 30 }, { z0: -40, z1: 40 }]);
    this.video?.reset();
    this.drone.reset(this.startPos, 0);
    this.input.roll = this.input.pitch = 0;
  }

  /** Switch to another round (works from the menu and in flight); progress of the current attempt is dropped. */
  /** `next`: moving on after a passed level (the run through the game goes on); otherwise a jump starts a new run. */
  private setRound(n: number, next = false) {
    n = Math.max(1, Math.min(ROUNDS.length, n));
    if (!next) this.campaign = { valid: n === 1, scores: [] };
    if (n === this.def.round) return;
    this.def = ROUNDS[n - 1];
    this.best = bestFor(this.def);
    this.score = 0;
    const url = new URL(location.href);
    url.searchParams.set('round', String(n));
    history.replaceState(null, '', url);
    this.reset();
  }

  private onKey(code: string) {
    if (code === 'KeyN') { this.touch?.setMuted(this.sound.toggleMute()); this.note = this.sound.muted ? 'ЗВУК ВИМКНЕНО' : 'ЗВУК УВІМКНЕНО'; this.messageT = 1.5; return; }
    const digit = /^Digit([1-8])$/.exec(code);
    if (digit) { this.setRound(Number(digit[1])); return; }
    if (code === 'BracketLeft') { this.setRound(this.def.round - 1); return; }
    if (code === 'BracketRight') { this.setRound(this.def.round + 1); return; }
    if (code === 'KeyR' && !this.pilot) return;
    if (code === 'KeyR') { this.reset(); if (!this.input.locked && !this.touch) this.renderer.domElement.requestPointerLock(); return; }
    if (!this.input.locked) return;
    if (code === 'KeyM') { this.drone.toggleMode(); this.input.roll = this.input.pitch = 0; }
    if (code === 'KeyQ') this.input.roll = this.input.pitch = 0;   // level out (stabilised mode)
    if (code === 'Space') {
      if (this.state === 'ready') { this.drone.armed = true; this.state = 'flying'; }
      else if (this.state === 'flying') this.finishCrash('ДИЗАРМ В ПОВІТРІ');
    }
  }

  private frame() {
    const now = performance.now();
    let dt = (now - this.last) / 1000;
    this.last = now;
    dt = Math.min(dt, 0.1);

    this.input.holdTilt = this.drone.mode === 'angle';
    const active = this.input.locked && this.state === 'flying';
    if (active) {
      this.acc += dt;
      while (this.acc >= STEP) {
        this.input.update(STEP);
        this.drone.step(STEP, this.input);
        this.flightTime += STEP;
        if (this.airborne) this.targetTime += STEP;
        this.target.update(STEP, this.airborne ? this.drone.pos : null);
        // inside an EW zone the control link fails after a moment: the flight controller's failsafe cuts the motors
        if (this.airborne && this.target.jamming(this.drone.pos) >= 1) this.jamT += STEP;
        else this.jamT = Math.max(0, this.jamT - STEP);
        if (this.jamT > 0.8 && this.state === 'flying') {
          this.startFall('РЕБ – ВТРАТА СИГНАЛУ', 'РЕБ: ВТРАТА КЕРУВАННЯ – ДРОН УПАВ', 0.4);
          break;
        }
        if (this.def.fire) for (const a of this.ambushes) a.update(STEP, this.airborne ? this.drone.pos : null, this.def.fire, (from) => this.fireBurst(from));
        this.collide();
        this.acc -= STEP;
        if (this.state !== 'flying') break;
      }
    } else if (this.state === 'falling') {
      this.acc += dt;
      while (this.acc >= STEP && this.state === 'falling') {
        this.drone.tumble(STEP, this.spin);
        this.target.update(STEP, null);
        this.fallT += STEP;
        const floor = groundY(this.drone.pos.x, this.drone.pos.z) + DRONE_REST_Y;
        if (this.drone.pos.y <= floor || this.fallT > 8) {
          this.drone.pos.y = Math.max(this.drone.pos.y, floor);
          this.drone.vel.set(0, 0, 0);
          this.finishCrash(this.fallReason);
        }
        this.acc -= STEP;
      }
    } else this.acc = 0;

    this.underFire = Math.max(0, this.underFire - dt);
    this.hitMsg = Math.max(0, this.hitMsg - dt);
    this.updateExplosion(dt);
    this.target.updateFx(dt);
    this.updateTracers(dt);
    this.updateCamera();
    const flying = (this.state === 'flying' && this.airborne) || this.state === 'falling';
    this.jam = flying ? this.target.jamming(this.drone.pos) : 0;
    this.video.update(dt, flying ? this.def.videoNoise ?? 0 : 0, this.drone.pos.distanceTo(this.startPos), this.drone.pos.y - groundY(this.drone.pos.x, this.drone.pos.z), this.jam);
    if (!this.video.frozen) this.renderer.render(this.scene, this.camera);
    const live = this.input.locked;   // silent in the menu and on pause
    this.sound.update(live && this.drone.armed && this.state === 'flying', this.drone.throttle, !live ? 0 : this.state === 'flying' || this.state === 'falling' ? this.drone.speed : 0);
    this.messageT = Math.max(0, this.messageT - dt);
    this.updateOsd();
    this.updatePanel();
  }

  /** A soldier fires a burst at the drone: three tracers; the burst hits with a chance that falls with distance and drone speed. */
  private fireBurst(from: THREE.Vector3) {
    const f = this.def.fire;
    if (!f || this.state !== 'flying') return;
    const dist = from.distanceTo(this.drone.pos);
    let chance = Math.max(0.03, f.baseHit - dist / 500 - this.drone.speed / 80);
    if (f.altScale) chance *= Math.exp(-Math.max(0, this.drone.pos.y - from.y) / f.altScale);   // higher = harder to hit
    const hit = Math.random() < chance;
    this.underFire = 1.5;
    if (dist < 120) this.sound.shots();
    for (let i = 0; i < 3; i++) {
      const end = this.drone.pos.clone();
      const lastAndHit = hit && i === 2;
      if (!lastAndHit) end.add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(1.5 + Math.random() * 3));
      const dir = end.clone().sub(from).normalize();
      const mesh = new THREE.Mesh(this.tracerGeo, this.tracerMat);
      mesh.visible = false;
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
      this.scene.add(mesh);
      this.tracers.push({ mesh, from: from.clone(), dir, dist: from.distanceTo(end) * (lastAndHit ? 1 : 1.4), s: 0, wait: i * 0.09, hit: lastAndHit });
    }
  }

  private updateTracers(dt: number) {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.wait -= dt;
      if (t.wait > 0) continue;
      t.mesh.visible = true;
      t.s += 450 * dt;
      t.mesh.position.copy(t.from).addScaledVector(t.dir, Math.max(0, t.s - 3.5));
      if (t.s >= t.dist) {
        this.scene.remove(t.mesh);
        this.tracers.splice(i, 1);
        if (t.hit) this.takeHit();
      }
    }
  }

  private takeHit() {
    const f = this.def.fire;
    if (!f || this.state !== 'flying') return;
    this.hits++;
    this.drone.damage = this.hits;
    this.hitMsg = 1.2;
    if (this.hits >= f.hitsToLose) this.finishCrash('ДРОН ЗБИТО ВОГНЕМ');
  }

  private collide() {
    const d = this.drone;
    if (!this.airborne && d.pos.y > 1.5) this.airborne = true;

    if (this.target.contains(d.pos, DRONE_RADIUS)) {
      if (d.speed >= MIN_HIT_SPEED) this.finishHit();
      else this.finishCrash('ПОВІЛЬНИЙ КОНТАКТ – ІНІЦІАЦІЯ НЕ СПРАЦЮВАЛА');
      return;
    }
    if (this.nets.hit(d.pos, DRONE_RADIUS)) {
      d.vel.set(0, 0, 0);
      this.finishCrash('ДРОН ЗАПЛУТАВСЯ В АНТИДРОНОВІЙ СІТЦІ'); return;
    }
    for (const t of this.world.trees) {
      if (Math.abs(t.x - d.pos.x) > 4 || Math.abs(t.z - d.pos.z) > 4) continue;
      const y = d.pos.y - (t.y ?? 0);
      if (y < t.h && Math.hypot(t.x - d.pos.x, t.z - d.pos.z) < treeRadius(t, y) + DRONE_RADIUS * 0.5) {
        this.hitTree(t); return;
      }
    }
    const floor = groundY(d.pos.x, d.pos.z) + DRONE_REST_Y;
    if (d.pos.y < floor) {
      // the speed into the slope counts, not just the fall: flying into a hillside is a crash
      const e = 0.5, gx = (groundY(d.pos.x + e, d.pos.z) - groundY(d.pos.x - e, d.pos.z)) / (2 * e);
      const gz = (groundY(d.pos.x, d.pos.z + e) - groundY(d.pos.x, d.pos.z - e)) / (2 * e);
      const n = new THREE.Vector3(-gx, 1, -gz).normalize();
      const impact = -d.vel.dot(n), along = d.vel.clone().addScaledVector(n, impact).length();
      if (this.airborne && (impact > 6 || along > 14)) { this.finishCrash('ДРОН РОЗБИТО ПРИ ЗІТКНЕННІ З ЗЕМЛЕЮ'); return; }
      d.pos.y = floor;
      if (impact > 0) d.vel.addScaledVector(n, impact);   // no speed into the ground
      d.vel.x *= 0.98; d.vel.z *= 0.98;
      d.onGround = true;
    } else d.onGround = d.pos.y < floor + 0.05;
    if (this.airborne && d.battery.empty && d.onGround) this.finishCrash('БАТАРЕЯ РОЗРЯДЖЕНА');
  }

  /** The drone clips a tree: motors stop, it bounces off the tree and falls tumbling to the ground. */
  /** Motors stop and the drone falls, tumbling; the round is lost once it is on the ground. */
  private startFall(message: string, reason: string, spin: number) {
    this.state = 'falling'; this.drone.armed = false; this.fallT = 0; this.acc = 0;
    this.message = message;
    this.fallReason = reason;
    const r = () => (Math.random() - 0.5) * 2;
    this.spin.set(r() * 9 * spin, r() * 5 * spin, r() * 9 * spin);
  }

  private hitTree(t: { x: number; z: number; r: number; h: number }) {
    const d = this.drone;
    const bush = t.h < 2.5;
    this.startFall(bush ? 'ЗАЧЕПИВ КУЩ' : 'ЗІТКНЕННЯ З ДЕРЕВОМ', bush ? 'ЗАЧЕПИВ КУЩ – ДРОН УПАВ' : 'ЗІТКНЕННЯ З ДЕРЕВОМ – ДРОН УПАВ', 1);
    const n = new THREE.Vector3(d.pos.x - t.x, 0, d.pos.z - t.z);
    if (n.lengthSq() < 1e-6) n.set(1, 0, 0);
    n.normalize();
    const vn = d.vel.dot(n);
    if (vn < 0) d.vel.addScaledVector(n, -1.4 * vn);                 // bounce off the trunk
    d.vel.multiplyScalar(0.3);
    d.pos.x = t.x + n.x * (t.r + DRONE_RADIUS * 0.6);                // out of the trunk
    d.pos.z = t.z + n.z * (t.r + DRONE_RADIUS * 0.6);
  }

  /** What to do after a round: keys on a computer, a tap on a phone. */
  private againHint() {
    return this.touch
      ? '<p class="go">Торкніться – спробувати ще раз</p>'
      : '<p class="go">Клацніть або <kbd>R</kbd> – спробувати ще раз</p>';
  }

  private finishCrash(reason: string) {
    this.state = 'crashed'; this.drone.armed = false;
    this.sound.crash();
    this.message = reason; this.resultAt = performance.now() + 900;
    this.resultHtml = `<h1>ДРОН ВТРАЧЕНО</h1><p>${reason}</p>
      ${this.againHint()}`;
  }

  private finishHit() {
    const d = this.drone, def = this.def;
    this.state = 'hit'; d.armed = false;
    this.sound.explosion();
    const timeBonus = Math.round(Math.max(0, (def.normTimeSec - this.targetTime) * 10));
    const batBonus = Math.round(d.battery.fraction * 100 * 2);
    const strike = this.target.strike(d.pos);
    this.score = Math.round(def.base * strike.mult) + timeBonus + batBonus;
    const weakRow = strike.mult > 1
      ? `<tr><td>Слабке місце: ${strike.name}</td><td>×${strike.mult}</td></tr>`
      : strike.cage ? '<tr><td>Влучання в захисну решітку</td><td>×1</td></tr>'
      : def.weakMult ? '<tr><td>Слабке місце</td><td>не влучили (×1)</td></tr>' : '';
    const isBest = this.score > this.best;
    if (isBest) { this.best = this.score; localStorage.setItem(bestKey(def), String(this.best)); }
    const place = addLevelRecord(def.id, this.pilot || 'ПІЛОТ', this.score);
    if (this.campaign.valid) this.campaign.scores[def.round - 1] = Math.max(this.campaign.scores[def.round - 1] ?? 0, this.score);
    this.target.destroy();
    this.spawnExplosion(d.pos);
    this.message = 'ЦІЛЬ УРАЖЕНО';
    this.resultAt = performance.now() + 1100;
    const t = this.targetTime;
    this.resultHtml = `<h1>ЦІЛЬ УРАЖЕНО</h1>
      <p>Рівень ${def.round}: ${def.name}</p>
      <table>
        <tr><td>Час ураження</td><td><b>${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}</b></td></tr>
        <tr><td>Базові очки</td><td>${def.base}</td></tr>
        ${weakRow}
        <tr><td>Бонус за час</td><td>+${timeBonus}</td></tr>
        <tr><td>Бонус за батарею</td><td>+${batBonus}</td></tr>
        <tr><td><b>Разом</b></td><td><b>${this.score}</b>${isBest ? ' – новий рекорд!' : ''}</td></tr>
      </table>
      ${place ? `<p>Книга рекордів рівня: <b>${place}-е місце</b></p>` : ''}`;
    if (def.round >= ROUNDS.length) {
      // the last test passed: the certificate
      const run = this.campaign, done = run.valid && ROUNDS.every((_, i) => (run.scores[i] ?? 0) > 0);
      const total = done ? run.scores.reduce((a, b) => a + b, 0) : 0;
      const gamePlace = done ? addGameRecord(this.pilot || 'ПІЛОТ', total) : 0;
      this.campaign = { valid: false, scores: [] };                     // this run is written down once
      this.resultCls = 'cert';
      this.resultHtml = `<h1>ВІТАЄМО${this.pilot ? ', ' + esc(this.pilot.toUpperCase()) : ''}!</h1>
        <p>Ви успішно склали всі ${ROUNDS.length} випробувань і отримуєте<br><b>сертифікацію віртуального пілота DragonLab</b>.</p>
        ${done
          ? `<p>Результат за всю гру: <b>${total}</b>${gamePlace ? ` – <b>${gamePlace}-е місце</b> у книзі рекордів` : ''}</p>`
          : '<p>Щоб потрапити в книгу рекордів за всю гру, пройдіть усі 8 рівнів поспіль, починаючи з першого.</p>'}
        <p><button data-act="book">Книга рекордів</button></p>
        ${this.resultHtml.replace('<h1>ЦІЛЬ УРАЖЕНО</h1>', '<h2>ОСТАННЄ ВИПРОБУВАННЯ</h2>')}
        <p>Подобається? <a href="../#support">Підтримайте справжні дрони DragonLab</a></p>
        <p class="go">${this.touch ? 'Торкніться' : 'Клацніть'} – пройти випробування знову</p>`;
    } else {
      this.resultHtml += `<p class="go">Наступний рівень через {{N}} с · ${this.touch ? 'торкніться' : 'клацніть'}, щоб перейти зараз</p>
        <p>Подобається? <a href="../#support">Підтримайте справжні дрони DragonLab</a></p>`;
    }
  }

  private spawnExplosion(at: THREE.Vector3) {
    this.explosion = new THREE.Mesh(
      new THREE.SphereGeometry(1, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffa030, transparent: true, opacity: 0.95, depthWrite: false }));
    this.explosion.position.copy(at);
    this.explosionAge = 0;
    this.scene.add(this.explosion);
    this.flash = new THREE.PointLight(0xffb060, 400, 80);
    this.flash.position.copy(at);
    this.scene.add(this.flash);
  }

  private updateExplosion(dt: number) {
    if (!this.explosion) return;
    this.explosionAge += dt;
    const k = Math.min(1, this.explosionAge / 0.8);
    this.explosion.scale.setScalar(0.5 + k * 9);
    (this.explosion.material as THREE.MeshBasicMaterial).opacity = 0.95 * (1 - k * k);
    if (this.flash) this.flash.intensity = 400 * (1 - k);
  }

  private updateCamera() {
    this.camera.position.copy(this.drone.pos);
    this.camera.quaternion.copy(this.drone.quat).multiply(this.tiltQ);
    // Near the ground the grass under the lens is closer than the usual near plane and got cut away (a strip of sky
    // at the bottom of the screen before take-off): pull the near plane in when low, keep 0.25 m (depth precision) above.
    const h = this.drone.pos.y - groundY(this.drone.pos.x, this.drone.pos.z);
    const near = Math.min(0.25, Math.max(0.03, h * 0.3));
    if (Math.abs(near - this.camera.near) > 0.005) { this.camera.near = near; this.camera.updateProjectionMatrix(); }
  }

  private updateOsd() {
    const d = this.drone, att = d.attitude();
    const dist = d.pos.distanceTo(this.target.position);
    const fromStart = d.pos.distanceTo(this.startPos);
    const warnings: string[] = [];
    if (d.armed && d.battery.low) warnings.push('НИЗЬКА НАПРУГА');
    if (d.armed && d.battery.fraction < 0.1) warnings.push('БАТАРЕЯ');
    if (this.state === 'flying' && this.underFire > 0) warnings.push('ПІД ВОГНЕМ');
    if (this.state === 'flying' && this.target.concealed) warnings.push('ЦІЛЬ У ДИМУ');
    if (this.jam > 0.15) warnings.push(this.jam >= 1 ? 'РЕБ!' : 'РЕБ');
    if (this.state === 'flying' && this.hits > 0) warnings.push(`ПОШКОДЖЕНО ${this.hits}/${this.def.fire?.hitsToLose ?? 3}`);
    let message = this.message || (this.hitMsg > 0 ? 'ВЛУЧАННЯ В ДРОН' : '') || (this.messageT > 0 ? this.note : '');

    const v = this.target.position.clone().setY(this.target.position.y + 1).project(this.camera);
    let nx = v.x, ny = v.y;
    if (v.z > 1) { nx = -nx; ny = -ny; }
    const onScreen = v.z <= 1 && Math.abs(v.x) < 0.88 && Math.abs(v.y) < 0.88;
    const cl = (n: number) => Math.max(-0.9, Math.min(0.9, n));
    const m = Math.max(1, Math.abs(nx), Math.abs(ny));
    const bx = ((cl(nx / m) * 0.5 + 0.5) * innerWidth), by = ((-cl(ny / m) * 0.5 + 0.5) * innerHeight);

    this.osd.update({
      mode: d.mode === 'angle' ? 'СТАБ' : 'АКРО', armed: d.armed, flightTime: this.flightTime, targetTime: this.targetTime,
      voltage: d.battery.voltage, mah: d.battery.usedMah, throttle: d.throttle, speedKmh: d.speed * 3.6,
      alt: Math.max(0, d.pos.y - groundY(d.pos.x, d.pos.z) - DRONE_REST_Y), lq: this.def.videoNoise ? this.video.lq : Math.max(25, 100 - fromStart / 12),
      pilot: this.pilot, roll: att.roll, pitch: att.pitch, score: this.score, round: this.def.round, roundName: this.def.name.toUpperCase() + (MODELLED.has(this.def.id) ? '' : ' [МАКЕТ]'), best: this.best,
      targetDist: this.target.concealed ? NaN : dist,
      targetBearing: this.target.concealed ? null : { x: bx, y: by, onScreen }, warnings, message,
      armTip: this.state === 'ready' && this.input.locked ? (this.touch ? 'touch' : 'desk') : '',
    });
  }

  private updatePanel() {
    if (this.touch) {
      this.touch.setArmed(this.drone.armed);
      this.touch.setArmHint(this.state === 'ready' && this.input.locked);
      this.touch.show(this.input.locked && this.state !== 'hit' && this.state !== 'crashed');
    }
    if (this.view === 'book' && (!this.input.locked || this.resultCls === 'cert')) {
      if (document.pointerLockElement) document.exitPointerLock();
      this.osd.showPanel(`${bookHtml(ROUNDS, this.bookLevel)}<p><button data-act="back">Назад</button></p>`, 'bookcard');
      return;
    }
    if (!this.input.locked && (!this.pilot || this.view === 'name') && this.state !== 'hit' && this.state !== 'crashed') {
      this.osd.showPanel(this.nameCard(), 'mission');
      const input = this.osd.panel.querySelector<HTMLInputElement>('#pilot');
      if (input && !input.dataset.ready) {
        input.dataset.ready = '1';
        input.focus();
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.panelAction('name-ok'); });
      }
      return;
    }
    if ((this.state === 'hit' || this.state === 'crashed')) {
      const now = performance.now();
      if (now >= this.resultAt) {
        if (document.pointerLockElement) document.exitPointerLock();
        if (this.touch) { this.input.stopTouch(); this.touch.show(false); }
        // a passed round moves on by itself after a few seconds (not after the last one: the certificate stays)
        const left = Math.ceil((this.resultAt + ADVANCE_MS - now) / 1000);
        if (this.state === 'hit' && this.def.round < ROUNDS.length && left <= 0) { this.advance(); return; }
        this.osd.showPanel(this.resultHtml.replace('{{N}}', String(left)), this.resultCls);
      } else this.osd.showPanel(null);
    } else if (!this.input.locked) {
      this.osd.showPanel([[this.missionCard(), 'mission'], [this.controlsCard(), 'ctrl']]);
    } else this.osd.showPanel(null);
  }

  /** Asks for the pilot's name (before the first flight, or to change it). */
  private nameCard() {
    return `<h1>DragonLab FPV simulator</h1>
      <h2>ПІЛОТ</h2>
      <p>Введіть ім'я пілота (до ${PILOT_MAX} символів) – воно буде на OSD і в книзі рекордів.</p>
      <p><input id="pilot" maxlength="${PILOT_MAX}" autocomplete="off" spellcheck="false" value="${esc(this.pilot)}"></p>
      <p class="err">${this.nameError}</p>
      <p><button data-act="name-ok">Далі</button>${this.pilot ? ' <button class="ghost" data-act="back">Скасувати</button>' : ''}</p>`;
  }

  /** The mission briefing for the current round. */
  private missionCard() {
    // levels 1..8: passed ones (a record exists) green, the current one highlighted
    const levels = ROUNDS.map((r) => `<span class="${r.round === this.def.round ? 'cur' : bestFor(r) > 0 ? 'done' : ''}">${r.round}</span>`).join('');
    return `<h1>DragonLab FPV simulator</h1>
      <div class="levels">${levels}</div>
      <h2>ЗАВДАННЯ МІСІЇ · РІВЕНЬ ${this.def.round}/${ROUNDS.length}</h2>
      <p class="target">Ціль: <b>${this.def.name}</b></p>
      ${this.def.hint ? `<p>${this.def.hint[0].toUpperCase() + this.def.hint.slice(1)}.</p>` : ''}
      <p>Чим швидше й точніше – тим більше очок. Рекорд рівня: <b>${this.best}</b></p>
      <p>Пілот: <b>${esc(this.pilot)}</b> <button class="ghost" data-act="name">змінити</button> <button class="ghost" data-act="book">Книга рекордів</button></p>
      <p>Щоб злетіти, <b>заармте дрон</b> (увімкніть мотори): ${this.touch ? 'кнопка <kbd>ARM</kbd> угорі' : '<kbd>Пробіл</kbd>'}</p>
      <p class="go">${this.touch ? 'Торкніться, щоб почати' : 'Клацніть, щоб почати'}</p>`;
  }

  private isCtrlOpen() { return this.ctrlOpen ?? this.def.round === 1; }

  /** A reminder of the controls (touch or keyboard and mouse). */
  private controlsCard() {
    const rows = this.touch ? [
      ['Лівий палець', 'вгору / вниз – висота, вліво / вправо – поворот'],
      ['Правий палець', 'нахил дрона (крен і тангаж); відпустіть – дрон вирівняється'],
      ['ARM', 'старт; повторно – дизарм'],
      ['РЕЖИМ', 'стабілізація / акро'],
      ['⟲', 'почати рівень заново'],
      ['🔊', 'звук увімкнути / вимкнути'],
      ['❚❚', 'пауза'],
    ] : [
      ['Миша', 'нахил дрона (крен і тангаж); у стабілізації нахил тримається'],
      ['<kbd>Q</kbd>', 'вирівняти дрон (стабілізація)'],
      ['<kbd>W</kbd> / <kbd>S</kbd>', 'вгору / вниз (газ в акро)'],
      ['<kbd>A</kbd> / <kbd>D</kbd>', 'поворот вліво / вправо'],
      ['<kbd>Пробіл</kbd>', 'арм (старт); повторно – дизарм'],
      ['<kbd>M</kbd>', 'режим: стабілізація / акро'],
      ['<kbd>R</kbd>', 'почати рівень заново'],
      ['<kbd>N</kbd>', 'звук увімкнути / вимкнути'],
      ['<kbd>Esc</kbd>', 'пауза'],
    ];
    if (!this.isCtrlOpen()) return '<h2 class="fold" data-act="ctrl">КЕРУВАННЯ ▸ <small>натисніть, щоб показати клавіші</small></h2>';
    return `<h2 class="fold" data-act="ctrl">КЕРУВАННЯ ${this.def.round > 1 ? '▾' : ''}</h2>
      <table>${rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</table>
      ${this.touch ? '<p>Тримайте телефон горизонтально.</p>' : ''}`;
  }
}
