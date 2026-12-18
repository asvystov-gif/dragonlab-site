// Touch controls for phones and tablets: two floating sticks and a row of buttons.
// Left half of the screen: climb (up/down) and yaw (left/right). Right half: roll and pitch; let go to level out.

export interface Sticks { roll: number; pitch: number; yaw: number; climb: number }

const css = `
#touch{position:fixed;inset:0;z-index:6;touch-action:none;user-select:none;-webkit-user-select:none;display:none}
#touch .zone{position:absolute;top:0;bottom:0;width:50%}
#touch .zl{left:0}#touch .zr{right:0}
#touch .base{position:absolute;width:120px;height:120px;margin:-60px 0 0 -60px;border-radius:50%;
  border:2px solid #ffffff55;background:#ffffff12;pointer-events:none}
#touch .knob{position:absolute;width:54px;height:54px;margin:-27px 0 0 -27px;border-radius:50%;
  background:#ffffff44;border:2px solid #ffffffaa;pointer-events:none}
#touch .lbl{position:absolute;width:120px;margin-left:-60px;text-align:center;font:600 11px system-ui,sans-serif;color:#ffffffaa;pointer-events:none;
  text-shadow:0 0 3px #000}
#touch .btns{position:absolute;left:50%;top:max(6px,env(safe-area-inset-top));transform:translateX(-50%);display:flex;gap:8px}
#touch button{font:700 13px system-ui,sans-serif;color:#fff;background:#00000066;border:1px solid #ffffff66;border-radius:8px;
  padding:9px 12px;min-width:44px;touch-action:none}
#touch button.arm{background:#b0201c99;border-color:#ff8080}
#touch button.arm.on{background:#2a7a2a99;border-color:#80ff80}
#touch button.arm.hint{border:2px solid #ffd400;box-shadow:0 0 0 0 #ffd400aa;animation:armhint 1s ease-out infinite}
@keyframes armhint{0%{box-shadow:0 0 0 0 #ffd400cc}100%{box-shadow:0 0 0 14px #ffd40000}}
#rotate{position:fixed;inset:0;z-index:20;display:none;align-items:center;justify-content:center;background:#000;color:#fff;
  font:600 18px system-ui,sans-serif;text-align:center;padding:20px}
@media (orientation:portrait){body.touch-on #rotate{display:flex}}
body.touch-on #osd .tc{top:calc(5% + 46px)}
`;

const STICK_R = 60;   // px of travel for a full deflection

class Stick {
  base: HTMLDivElement; knob: HTMLDivElement; label: HTMLDivElement;
  id: number | null = null;
  ox = 0; oy = 0; x = 0; y = 0;   // -1..1, y up positive

  constructor(parent: HTMLElement, private home: () => [number, number], text: string) {
    this.base = document.createElement('div'); this.base.className = 'base';
    this.knob = document.createElement('div'); this.knob.className = 'knob';
    this.label = document.createElement('div'); this.label.className = 'lbl'; this.label.textContent = text;
    parent.append(this.base, this.knob, this.label);
    this.place();
  }

  /** Draw the stick at rest (no finger) or under the finger. */
  place() {
    const [hx, hy] = this.id === null ? this.home() : [this.ox, this.oy];
    for (const el of [this.base, this.label]) { el.style.left = `${hx}px`; }
    this.base.style.top = `${hy}px`;
    this.label.style.top = `${hy + 66}px`;
    this.knob.style.left = `${hx + this.x * STICK_R}px`;
    this.knob.style.top = `${hy - this.y * STICK_R}px`;
    this.base.style.opacity = this.knob.style.opacity = this.id === null ? '0.55' : '1';
  }

  down(e: PointerEvent) { this.id = e.pointerId; this.ox = e.clientX; this.oy = e.clientY; this.x = this.y = 0; this.place(); }

  move(e: PointerEvent) {
    if (e.pointerId !== this.id) return;
    let dx = (e.clientX - this.ox) / STICK_R, dy = -(e.clientY - this.oy) / STICK_R;
    const m = Math.hypot(dx, dy);
    if (m > 1) { dx /= m; dy /= m; }
    this.x = dx; this.y = dy;
    this.place();
  }

  up(e: PointerEvent) {
    if (e.pointerId !== this.id) return;
    this.id = null; this.x = this.y = 0;
    this.place();
  }
}

export class TouchControls {
  readonly root = document.createElement('div');
  private left: Stick;
  private right: Stick;
  private armBtn: HTMLButtonElement;
  private muteBtn: HTMLButtonElement;

  /** `onButton` gets the same codes as the keyboard: Space, KeyM, KeyR, KeyN, Pause. */
  constructor(onButton: (code: string) => void) {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    this.root.id = 'touch';
    const zl = document.createElement('div'); zl.className = 'zone zl';
    const zr = document.createElement('div'); zr.className = 'zone zr';
    this.root.append(zl, zr);
    this.left = new Stick(this.root, () => [innerWidth * 0.15, innerHeight * 0.68], 'ВИСОТА · ПОВОРОТ');
    this.right = new Stick(this.root, () => [innerWidth * 0.85, innerHeight * 0.68], 'НАХИЛ');
    for (const [zone, stick] of [[zl, this.left], [zr, this.right]] as const) {
      zone.addEventListener('pointerdown', (e) => { e.preventDefault(); if (stick.id === null) { try { zone.setPointerCapture(e.pointerId); } catch { /* the finger keeps working without capture */ } stick.down(e); } });
      zone.addEventListener('pointermove', (e) => { e.preventDefault(); stick.move(e); });
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) zone.addEventListener(ev, (e) => stick.up(e as PointerEvent));
    }

    const btns = document.createElement('div'); btns.className = 'btns';
    const add = (text: string, code: string, cls = '') => {
      const b = document.createElement('button');
      b.textContent = text; b.className = cls;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); onButton(code); });
      btns.appendChild(b);
      return b;
    };
    this.armBtn = add('ARM', 'Space', 'arm');
    add('РЕЖИМ', 'KeyM');
    add('⟲', 'KeyR');
    this.muteBtn = add('🔊', 'KeyN');
    add('❚❚', 'Pause');
    this.root.appendChild(btns);

    const rotate = document.createElement('div');
    rotate.id = 'rotate';
    rotate.textContent = 'Поверніть телефон горизонтально';
    document.body.append(this.root, rotate);
    window.addEventListener('resize', () => { this.left.place(); this.right.place(); });
  }

  show(on: boolean) {
    this.root.style.display = on ? 'block' : 'none';
    if (!on) for (const s of [this.left, this.right]) { s.id = null; s.x = s.y = 0; s.place(); }
  }

  setMuted(muted: boolean) { this.muteBtn.textContent = muted ? '🔇' : '🔊'; }

  /** Pulse the ARM button before take-off and tell the OSD tip where it is (for its arrow). */
  setArmHint(on: boolean) {
    this.armBtn.classList.toggle('hint', on);
    if (on) {
      const r = this.armBtn.getBoundingClientRect(), tip = document.querySelector<HTMLElement>('#osd .armtip');
      if (tip) { const t = tip.getBoundingClientRect(); if (t.width) tip.style.setProperty('--arm-x', `${r.left + r.width / 2 - t.left}px`); }
    }
  }

  setArmed(armed: boolean) {
    const text = armed ? 'DISARM' : 'ARM';
    if (this.armBtn.textContent !== text) this.armBtn.textContent = text;
    this.armBtn.classList.toggle('on', armed);
  }

  get sticks(): Sticks {
    // a small dead zone round the centre, then a gentle expo for fine control
    const f = (v: number) => (Math.abs(v) < 0.06 ? 0 : Math.sign(v) * (0.4 * Math.abs(v) + 0.6 * v * v));
    return { yaw: f(this.left.x), climb: f(this.left.y), roll: f(this.right.x), pitch: f(this.right.y) };
  }
}

/** Is this a phone or tablet (coarse pointer, touch screen)? `?touch=1` / `?touch=0` in the address forces it. */
export const isTouchDevice = () => {
  const force = new URLSearchParams(location.search).get('touch');
  if (force !== null) return force === '1';
  return matchMedia('(pointer: coarse)').matches || ('ontouchstart' in window && navigator.maxTouchPoints > 0);
};
