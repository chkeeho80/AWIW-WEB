// While a new AWIW version waits, the settings gear turns slowly (faster when pointed at). It is a signal, not decoration:
// it turns also when the person asked for less motion (decided with the update mark). Speed changes run through the
// playback rate, so the gear never jumps.
export class Gear {
  private turning?: Animation;
  private frame = 0;
  private last = 0;
  private rate = 0;
  private wanted = 0;

  turn(gear: Element, waiting: boolean, pointed: boolean) {
    this.wanted = waiting ? pointed ? 1.8 : 1 : 0;
    if (!this.turning) {
      if (!waiting) return;
      this.turning = gear.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 10000, iterations: Infinity });
      this.turning.updatePlaybackRate(0);
    }
    if (!this.frame && this.rate !== this.wanted) { this.last = 0; this.frame = requestAnimationFrame(this.ramp); }
  }
  stop() { cancelAnimationFrame(this.frame); this.frame = 0; this.turning?.cancel(); this.turning = undefined; this.rate = 0; }

  private ramp = (time: number) => {
    const elapsed = this.last ? Math.min(80, time - this.last) : 16;
    this.last = time;
    this.rate += (this.wanted - this.rate) * Math.min(1, elapsed / 110);
    if (Math.abs(this.wanted - this.rate) < .01) this.rate = this.wanted;
    this.turning?.updatePlaybackRate(this.rate);
    this.frame = this.rate === this.wanted ? 0 : requestAnimationFrame(this.ramp);
  };
}
