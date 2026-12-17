/**
 * Analogue video link breaking up: snow, torn lines, rolling bars and short freezes. The longer the distance
 * from the pilot and the lower the drone, the more often the picture breaks up.
 */
export class VideoLink {
  private canvas = document.createElement('canvas');
  private g: CanvasRenderingContext2D;
  private img: ImageData;
  private event = 0;          // seconds left of the current dropout
  private eventPower = 0;     // 0..1
  private roll = 0;
  /** Current signal quality 0..100 (for the OSD LQ readout). */
  lq = 100;
  /** True while the picture is frozen: the game then skips rendering and the last frame stays on screen. */
  frozen = false;

  constructor(host: HTMLElement) {
    this.canvas.width = 192; this.canvas.height = 108;
    Object.assign(this.canvas.style, {
      position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none',
      imageRendering: 'pixelated', zIndex: '1', opacity: '0',
    });
    host.appendChild(this.canvas);
    this.g = this.canvas.getContext('2d')!;
    this.img = this.g.createImageData(this.canvas.width, this.canvas.height);
  }

  reset() { this.event = 0; this.eventPower = 0; this.lq = 100; this.frozen = false; this.canvas.style.opacity = '0'; }

  /**
   * @param strength round setting (0 = clean link)
   * @param dist distance from the pilot, m
   * @param alt height above the ground, m
   */
  update(dt: number, strength: number, dist: number, alt: number, jam = 0) {
    if (strength <= 0 && jam <= 0) { if (this.lq !== 100) this.reset(); return; }
    // steady weakening with distance, worse close to the ground (obstacles, ground reflections)
    const weak = Math.min(1, Math.max(0, (dist - 90) / 350) + (alt < 4 ? (4 - alt) * 0.06 : 0)) * strength;
    if (this.event > 0) this.event -= dt;
    else if (Math.random() < dt * (0.1 + 0.7 * weak)) {
      this.event = 0.15 + Math.random() * (0.4 + 1.2 * weak);
      this.eventPower = Math.min(1, 0.45 + Math.random() * 0.4 + 0.3 * weak);
    }
    // electronic warfare: the closer to a jammer, the heavier the snow; inside its zone the picture is all but gone
    const level = Math.max(0.12 * weak, this.event > 0 ? this.eventPower : 0, jam >= 1 ? 0.97 : jam * 0.8);
    this.lq = Math.round(Math.max(0, 100 - 70 * weak - 60 * (this.event > 0 ? this.eventPower : 0) - 100 * jam));
    this.frozen = (this.event > 0 && this.eventPower > 0.85 && Math.random() < 0.7) || (jam >= 1 && Math.random() < 0.5);
    if (level < 0.02) { this.canvas.style.opacity = '0'; return; }
    this.draw(level, dt);
  }

  private draw(level: number, dt: number) {
    const { width: w, height: h } = this.canvas, d = this.img.data;
    this.roll = (this.roll + dt * 60) % h;
    const barY = Math.floor(this.roll);
    for (let y = 0; y < h; y++) {
      // whole torn lines: a line goes white or dark, the rest is snow
      const torn = Math.random() < level * 0.18;
      const tornV = Math.random() < 0.5 ? 235 : 20;
      const inBar = Math.abs(y - barY) < 6 * level;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const v = torn ? tornV + (Math.random() - 0.5) * 40 : Math.random() * 255;
        d[i] = d[i + 1] = d[i + 2] = v;
        d[i + 3] = torn ? 200 : inBar ? 230 : 255 * level * (0.55 + 0.45 * Math.random());
      }
    }
    this.g.putImageData(this.img, 0, 0);
    this.canvas.style.opacity = String(Math.min(1, 0.35 + level));
  }
}
