// Keyboard + mouse input. Mouse drives a virtual stick that springs back to centre.
export class Input {
  roll = 0;      // -1..1, right positive
  pitch = 0;     // -1..1, forward (nose down) positive
  yaw = 0;       // -1..1, right positive
  climb = 0;     // -1..1, from W/S
  throttleDelta = 0; // accumulated mouse-wheel throttle change
  locked = false;
  sensitivity = 0.0035;
  invertY = false;
  /** Stabilised mode: the mouse stick keeps its position instead of springing back to centre. */
  holdTilt = false;

  private keys = new Set<string>();
  private onEdge: ((code: string) => void)[] = [];

  constructor(private el: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (['Space', 'KeyM', 'KeyR', 'KeyP', 'KeyQ'].includes(e.code)) e.preventDefault();
      this.onEdge.forEach((f) => f(e.code));
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.el;
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.roll += e.movementX * this.sensitivity;
      this.pitch += (this.invertY ? -1 : 1) * -e.movementY * this.sensitivity;
    });
    window.addEventListener('wheel', (e) => {
      if (this.locked) this.throttleDelta += -Math.sign(e.deltaY) * 0.03;
    }, { passive: true });
    el.addEventListener('click', () => { if (!this.locked) el.requestPointerLock(); });
  }

  onKeyPress(f: (code: string) => void) { this.onEdge.push(f); }
  held(code: string) { return this.keys.has(code); }

  update(dt: number) {
    const clamp = (v: number) => Math.max(-1, Math.min(1, v));
    const decay = Math.exp(-dt * 2.6);
    this.roll = clamp(this.roll) * (this.holdTilt ? 1 : decay);
    this.pitch = clamp(this.pitch) * (this.holdTilt ? 1 : decay);
    const target = (this.held('KeyD') ? 1 : 0) - (this.held('KeyA') ? 1 : 0);
    this.yaw += (target - this.yaw) * Math.min(1, dt * 8);
    this.climb = (this.held('KeyW') ? 1 : 0) - (this.held('KeyS') ? 1 : 0);
  }
}
