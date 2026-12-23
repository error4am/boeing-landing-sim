/**
 * Procedural Web Audio flight sound synthesizer for Tempass.
 * Generates layered turbine N2 whine, jet exhaust & afterburner roar,
 * aerodynamic wind/drag rush, runway roll rumble, AoA/stall warning horn,
 * switch clicks, hydraulic gear/airbrake actuators, and touchdown tire chirp.
 */
export class FlightAudio {
  constructor() {
    this.ctx = null;
    this._muted = false;
    this._initialized = false;
    this._cautionSilencedUntil = 0;
    this._hornPulseTimer = 0;

    this._masterGain = null;
    this._turbineOsc1 = null;
    this._turbineOsc2 = null;
    this._turbineGain = null;
    this._turbineFilter = null;

    this._exhaustGain = null;
    this._exhaustFilter = null;
    this._abGain = null;
    this._abFilter = null;

    this._windGain = null;
    this._windFilter = null;

    this._rollGain = null;
    this._rollFilter = null;

    this._hornOsc = null;
    this._hornGain = null;
    this._noiseBuffer = null;
  }

  unlock() {
    if (this._initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this._initialized = true;
      this._buildGraph();
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    } catch {
      this.ctx = null;
    }
  }

  _createNoiseBuffer(seconds = 2) {
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * seconds);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);

    // Warm pink/brown filtered noise
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.04 * white) / 1.04;
      data[i] = Math.max(-1, Math.min(1, last * 3.2));
    }
    return buffer;
  }

  _buildGraph() {
    const ctx = this.ctx;
    this._noiseBuffer = this._createNoiseBuffer(2);

    this._masterGain = ctx.createGain();
    this._masterGain.gain.value = this._muted ? 0 : 0.36;
    this._masterGain.connect(ctx.destination);

    // 1. Turbine N2 whine (dual detuned oscillators)
    this._turbineFilter = ctx.createBiquadFilter();
    this._turbineFilter.type = 'bandpass';
    this._turbineFilter.frequency.value = 340;
    this._turbineFilter.Q.value = 2.2;

    this._turbineGain = ctx.createGain();
    this._turbineGain.gain.value = 0;

    this._turbineOsc1 = ctx.createOscillator();
    this._turbineOsc1.type = 'sine';
    this._turbineOsc1.frequency.value = 260;

    this._turbineOsc2 = ctx.createOscillator();
    this._turbineOsc2.type = 'triangle';
    this._turbineOsc2.frequency.value = 524;

    this._turbineOsc1.connect(this._turbineFilter);
    this._turbineOsc2.connect(this._turbineFilter);
    this._turbineFilter.connect(this._turbineGain);
    this._turbineGain.connect(this._masterGain);
    this._turbineOsc1.start();
    this._turbineOsc2.start();

    const makeNoiseLoop = (filterType, freq, q = 0.8) => {
      const src = ctx.createBufferSource();
      src.buffer = this._noiseBuffer;
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.value = freq;
      filter.Q.value = q;

      const gain = ctx.createGain();
      gain.gain.value = 0;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this._masterGain);
      src.start();
      return { filter, gain };
    };

    // 2. Jet exhaust & sub-bass afterburner rumble
    const ex = makeNoiseLoop('lowpass', 320, 0.7);
    this._exhaustFilter = ex.filter;
    this._exhaustGain = ex.gain;

    const ab = makeNoiseLoop('lowpass', 140, 1.1);
    this._abFilter = ab.filter;
    this._abGain = ab.gain;

    // 3. Aerodynamic wind & speedbrake/gear drag rush
    const wind = makeNoiseLoop('bandpass', 540, 0.65);
    this._windFilter = wind.filter;
    this._windGain = wind.gain;

    // 4. Runway roll rumble
    const roll = makeNoiseLoop('lowpass', 110, 0.9);
    this._rollFilter = roll.filter;
    this._rollGain = roll.gain;

    // 5. Cockpit AoA / Stall warning tone
    this._hornOsc = ctx.createOscillator();
    this._hornOsc.type = 'sawtooth';
    this._hornOsc.frequency.value = 880;
    const hornFilter = ctx.createBiquadFilter();
    hornFilter.type = 'bandpass';
    hornFilter.frequency.value = 1000;
    hornFilter.Q.value = 3.0;
    this._hornGain = ctx.createGain();
    this._hornGain.gain.value = 0;
    this._hornOsc.connect(hornFilter);
    hornFilter.connect(this._hornGain);
    this._hornGain.connect(this._masterGain);
    this._hornOsc.start();
  }

  isMuted() {
    return this._muted;
  }

  toggleMute() {
    this._muted = !this._muted;
    if (this._masterGain && this.ctx) {
      this._masterGain.gain.setTargetAtTime(
        this._muted ? 0 : 0.36,
        this.ctx.currentTime,
        0.04
      );
    }
    return this._muted;
  }

  silenceCaution(seconds = 6) {
    this._cautionSilencedUntil = performance.now() + seconds * 1000;
  }

  isCautionSilenced() {
    return performance.now() < this._cautionSilencedUntil;
  }

  playSwitchClick() {
    if (!this.ctx || this._muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1450, now);
    osc.frequency.exponentialRampToValueAtTime(380, now + 0.032);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.036);

    osc.connect(g);
    g.connect(this._masterGain);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  playHydraulic(kind = 'gear') {
    if (!this.ctx || this._muted) return;
    const now = this.ctx.currentTime;
    const dur = kind === 'gear' ? 0.85 : 0.42;

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(kind === 'gear' ? 145 : 195, now);
    osc.frequency.linearRampToValueAtTime(kind === 'gear' ? 115 : 165, now + dur);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 380;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.14, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(filter);
    filter.connect(g);
    g.connect(this._masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  playTouchdown() {
    if (!this.ctx || this._muted || !this._noiseBuffer) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1150, now);
    filter.frequency.exponentialRampToValueAtTime(340, now + 0.22);
    filter.Q.value = 2.0;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.35, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    src.connect(filter);
    filter.connect(g);
    g.connect(this._masterGain);
    src.start(now);
    src.stop(now + 0.26);
  }

  playRadioBeep() {
    if (!this.ctx || this._muted) return;
    const now = this.ctx.currentTime;

    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.07;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(i === 0 ? 1280 : 1560, t);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.08, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);

      osc.connect(g);
      g.connect(this._masterGain);
      osc.start(t);
      osc.stop(t + 0.05);
    }
  }

  playCalloutBeep(urgent = false) {
    if (!this.ctx || this._muted) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = urgent ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(urgent ? 980 : 720, now);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(urgent ? 0.14 : 0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (urgent ? 0.16 : 0.08));

    osc.connect(g);
    g.connect(this._masterGain);
    osc.start(now);
    osc.stop(now + (urgent ? 0.18 : 0.09));
  }

  update(telemetry, isCockpit, dt) {
    if (!this.ctx || !this._initialized) return;

    const now = this.ctx.currentTime;
    const rpmFrac = Math.max(0, Math.min(1.05, (telemetry.engineRpmPercent ?? 0) / 100));
    const thrFrac = Math.max(0, Math.min(1, (telemetry.thrustKn ?? 0) / 129));
    const ab = Math.max(0, Math.min(1, telemetry.afterburnerRatio ?? 0));
    const spdFrac = Math.max(0, Math.min(1, (telemetry.airspeedKnots ?? 0) / 650));

    // Inside cockpit canopy dampens exterior roar & emphasizes subtle turbine/wind cues
    const canopyDamp = isCockpit ? 0.52 : 1.0;

    // 1. Turbine N2 whine
    const baseFreq = 90 + rpmFrac * 320;
    this._turbineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.08);
    this._turbineOsc2.frequency.setTargetAtTime(baseFreq * 2.01, now, 0.08);
    this._turbineFilter.frequency.setTargetAtTime(baseFreq * 1.4, now, 0.08);
    const turbineLevel = rpmFrac > 0.02 ? (0.04 + rpmFrac * 0.14) * (isCockpit ? 0.78 : 1.0) : 0;
    this._turbineGain.gain.setTargetAtTime(turbineLevel, now, 0.08);

    // 2. Jet exhaust & afterburner rumble
    this._exhaustFilter.frequency.setTargetAtTime(
      (220 + thrFrac * 780) * (isCockpit ? 0.65 : 1.0),
      now,
      0.08
    );
    const exhaustLevel = rpmFrac > 0.05 ? (0.04 + thrFrac * 0.34) * canopyDamp : 0;
    this._exhaustGain.gain.setTargetAtTime(exhaustLevel, now, 0.08);

    this._abFilter.frequency.setTargetAtTime(110 + ab * 160, now, 0.06);
    this._abGain.gain.setTargetAtTime(ab * 0.48 * (isCockpit ? 0.72 : 1.0), now, 0.06);

    // 3. Wind & drag rush (airbrake + gear drag)
    const dragBoost =
      (telemetry.airbrakeDeploy ?? 0) * 0.28 +
      (!telemetry.onGround ? (telemetry.gearDeploy ?? 0) * 0.12 : 0);
    this._windFilter.frequency.setTargetAtTime(340 + spdFrac * 920, now, 0.08);
    const windLevel = (spdFrac * 0.22 + spdFrac * dragBoost) * (isCockpit ? 0.7 : 0.9);
    this._windGain.gain.setTargetAtTime(windLevel, now, 0.08);

    // 4. Runway roll rumble (driven by ground speed so parked crosswind stays silent)
    const groundKts = telemetry.groundSpeedKnots ?? 0;
    const rollLevel =
      telemetry.onGround && groundKts > 4
        ? Math.min(0.28, (groundKts / 180) * 0.26)
        : 0;
    this._rollGain.gain.setTargetAtTime(rollLevel, now, 0.06);

    // 5. AoA / Stall warning horn (pulsed 880 Hz)
    this._hornPulseTimer += dt;
    const warnActive =
      !this.isCautionSilenced() && (telemetry.isStalling || telemetry.stallWarning);
    let hornLevel = 0;
    if (warnActive) {
      const period = telemetry.isStalling ? 0.24 : 0.55;
      const phase = (this._hornPulseTimer % period) / period;
      hornLevel = phase < 0.5 ? (telemetry.isStalling ? 0.11 : 0.07) : 0;
    }
    this._hornGain.gain.setTargetAtTime(hornLevel, now, 0.015);
  }

  dispose() {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this._initialized = false;
  }
}
