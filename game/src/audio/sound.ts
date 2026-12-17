// Sound, made in Web Audio (no sound files): the motors' buzz follows the throttle, wind rises with speed,
// a boom on a strike and a crunch when the drone is lost. Browsers only allow sound after a click or a tap,
// so unlock() is called from the click that starts the game.

const MUTE_KEY = 'dragonlab-fpv-mute';

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private motorGain!: GainNode;
  private motors: OscillatorNode[] = [];
  private motorFilter!: BiquadFilterNode;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private noise!: AudioBuffer;
  muted = localStorage.getItem(MUTE_KEY) === '1';

  /** Create the audio graph on the first user gesture (or resume it). */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(ctx.destination);

    // white noise, reused by the wind, the motors' hiss, the boom and the crunch
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    // four motors: sawtooth buzz, slightly detuned so that they beat like a real quad, through a low-pass filter
    this.motorFilter = ctx.createBiquadFilter();
    this.motorFilter.type = 'lowpass';
    this.motorFilter.frequency.value = 900;
    this.motorFilter.Q.value = 2;
    this.motorGain = ctx.createGain();
    this.motorGain.gain.value = 0;
    this.motorFilter.connect(this.motorGain).connect(this.master);
    for (let i = 0; i < 4; i++) {
      const o = ctx.createOscillator();
      o.type = i % 2 ? 'sawtooth' : 'square';
      o.frequency.value = 120;
      o.detune.value = (i - 1.5) * 9;
      const g = ctx.createGain();
      g.gain.value = i % 2 ? 0.25 : 0.1;
      o.connect(g).connect(this.motorFilter);
      o.start();
      this.motors.push(o);
    }
    // the props' hiss, part of the motor sound
    const hiss = this.loopNoise();
    const hf = ctx.createBiquadFilter();
    hf.type = 'bandpass'; hf.frequency.value = 2500; hf.Q.value = 0.7;
    const hg = ctx.createGain(); hg.gain.value = 0.12;
    hiss.connect(hf).connect(hg).connect(this.motorGain);

    // wind: low-passed noise, louder and brighter with speed
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windFilter.frequency.value = 300;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    this.loopNoise().connect(this.windFilter).connect(this.windGain).connect(this.master);
  }

  private loopNoise() {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.start();
    return src;
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.5, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  /** Per frame: `throttle` 0..1 (0 and armed false = motors stopped), `speed` m/s. */
  update(armed: boolean, throttle: number, speed: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const spin = armed ? 0.25 + 0.75 * Math.sqrt(Math.max(0, throttle)) : 0;   // motors idle when armed
    const f = 70 + 330 * spin;
    for (const o of this.motors) o.frequency.setTargetAtTime(f, t, 0.06);
    this.motorFilter.frequency.setTargetAtTime(500 + 2600 * spin, t, 0.06);
    this.motorGain.gain.setTargetAtTime(armed ? 0.1 + 0.22 * spin : 0, t, armed ? 0.05 : 0.25);
    const w = Math.min(1, speed / 35);
    this.windGain.gain.setTargetAtTime(0.35 * w * w, t, 0.2);
    this.windFilter.frequency.setTargetAtTime(250 + 1500 * w, t, 0.2);
  }

  /** A burst of filtered noise with a falling envelope. */
  private burst(dur: number, freq: number, freqEnd: number, level: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + dur);
  }

  /** The strike: a deep boom with a rumble. */
  explosion() {
    this.burst(2.2, 1800, 60, 1.6);
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(30, t + 0.8);
    g.gain.setValueAtTime(1.2, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + 0.9);
  }

  /** The drone is lost: a short crunch. */
  crash() { this.burst(0.35, 3500, 200, 0.8); }

  /** A burst of fire passes near: short cracks. */
  shots() {
    for (let i = 0; i < 3; i++) setTimeout(() => this.burst(0.07, 5000, 800, 0.35), i * 90);
  }
}
