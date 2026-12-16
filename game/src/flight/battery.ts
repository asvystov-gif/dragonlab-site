// 6S LiPo model: voltage sags under load, mAh drawn from current.
export class Battery {
  readonly capacityMah = 2500;
  readonly cells = 6;
  usedMah = 0;
  voltage = 25.2;
  private readonly resistance = 0.03; // ohm, whole pack

  reset() { this.usedMah = 0; this.voltage = 25.2; }
  get fraction() { return Math.max(0, 1 - this.usedMah / this.capacityMah); }
  get empty() { return this.fraction <= 0; }
  get low() { return this.voltage / this.cells < 3.5; }

  /** Current in amps for a throttle 0..1 (idle ≈ 8 A, full ≈ 158 A). */
  static current(throttle: number) { return 8 + 150 * throttle * throttle; }

  step(throttle: number, dt: number) {
    const amps = Battery.current(throttle);
    this.usedMah += (amps * dt * 1000) / 3600;
    const cell = 3.3 + 0.9 * Math.pow(this.fraction, 0.6); // 4.2 V full, 3.3 V empty (open circuit)
    this.voltage = Math.max(0, cell * this.cells - amps * this.resistance);
  }

  /** Thrust factor: power fades when the pack is nearly empty. */
  get thrustFactor() {
    if (this.empty) return 0;
    return Math.min(1, 0.55 + 0.45 * Math.min(1, this.fraction / 0.15));
  }
}
