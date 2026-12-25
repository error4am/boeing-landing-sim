/**
 * Layered procedural Web Audio engine for Boeing 737-800:
 * - CFM56-7B fan whine + low-end jet roar
 * - Aerodynamic airframe wind rush
 * - Reverse thrust swoosh & deep rumble
 * - Independent main & nose touchdown tire chirps + oleo thuds
 * - Runway expansion-joint rhythmic clacks on rollout
 * - Flap / gear actuator servo hum
 * - Clean synthesized GPWS radio altimeter alert chimes at 50 / 30 / 20 / 10 FT
 */
export class LandingAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.started = false;
    this.master = null;
    this.fanOsc = null;
    this.fanGain = null;
    this.engineOsc = null;
    this.engineGain = null;
    this.noiseGain = null;
    this.noiseFilter = null;
    this.rollGain = null;
    this.noiseBuffer = null;

    this.stallTimer = 0;
    this.clackTimer = 0;
    this.lastAltFt = 400;
    this.gpwsFired = new Set();
    this.lastFlaps = 30;
    this.lastGear = true;
  }

  unlock() {
    if (this.started) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.34;
    this.master.connect(this.ctx.destination);

    // Low-end turbine core rumble
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 96;
    const engFilter = this.ctx.createBiquadFilter();
    engFilter.type = 'lowpass';
    engFilter.frequency.value = 280;
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.08;
    this.engineOsc.connect(engFilter);
    engFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.engineOsc.start();

    // Signature CFM56-7B high-bypass fan whine
    this.fanOsc = this.ctx.createOscillator();
    this.fanOsc.type = 'sine';
    this.fanOsc.frequency.value = 780;
    this.fanGain = this.ctx.createGain();
    this.fanGain.gain.value = 0.014;
    this.fanOsc.connect(this.fanGain);
    this.fanGain.connect(this.master);
    this.fanOsc.start();

    // Broadband jet / airframe / reverse noise
    const bufSize = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;

    const jetSrc = this.ctx.createBufferSource();
    jetSrc.buffer = buffer;
    jetSrc.loop = true;
    this.noiseFilter = this.ctx.createBiquadFilter();
    this.noiseFilter.type = 'bandpass';
    this.noiseFilter.frequency.value = 420;
    this.noiseFilter.Q.value = 0.65;
    this.noiseGain = this.ctx.createGain();
    this.noiseGain.gain.value = 0.06;
    jetSrc.connect(this.noiseFilter);
    this.noiseFilter.connect(this.noiseGain);
    this.noiseGain.connect(this.master);
    jetSrc.start();

    // Rollout rumble
    const rollSrc = this.ctx.createBufferSource();
    rollSrc.buffer = buffer;
    rollSrc.loop = true;
    const rollFilter = this.ctx.createBiquadFilter();
    rollFilter.type = 'lowpass';
    rollFilter.frequency.value = 115;
    this.rollGain = this.ctx.createGain();
    this.rollGain.gain.value = 0;
    rollSrc.connect(rollFilter);
    rollFilter.connect(this.rollGain);
    this.rollGain.connect(this.master);
    rollSrc.start();

    // Soft filtered rain patter ambient loop
    const rainSrc = this.ctx.createBufferSource();
    rainSrc.buffer = buffer;
    rainSrc.loop = true;
    const rainFilter = this.ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.value = 1850;
    rainFilter.Q.value = 0.55;
    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0;
    rainSrc.connect(rainFilter);
    rainFilter.connect(this.rainGain);
    this.rainGain.connect(this.master);
    rainSrc.start();
    this.rainActive = false;

    this.started = true;
  }

  setRainActive(active) {
    this.rainActive = Boolean(active);
    if (this.rainGain && this.ctx) {
      this.rainGain.gain.setTargetAtTime(this.rainActive ? 0.14 : 0, this.ctx.currentTime, 0.25);
    }
  }

  resetCallouts() {
    this.gpwsFired.clear();
    this.lastAltFt = 400;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.34, this.ctx.currentTime, 0.04);
    }
    return this.muted;
  }

  playTouchdownChirp(sinkFpm, isNose = false, distanceM = 0) {
    if (!this.started || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const atten = distanceM > 0 ? 1 / (1 + distanceM / 135) : 1;
    const intensity = Math.min(1, Math.max(0.22, sinkFpm / (isNose ? 320 : 450))) * atten;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(isNose ? 1480 : 1850, now);
    filter.frequency.exponentialRampToValueAtTime(isNose ? 980 : 1120, now + 0.22);
    filter.Q.value = 6.2;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime((isNose ? 0.14 : 0.28) * intensity, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isNose ? 0.18 : 0.3));
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(now);
    src.stop(now + 0.34);

    // Hydraulic oleo compression thud
    const thud = this.ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(isNose ? 108 : 88, now);
    thud.frequency.exponentialRampToValueAtTime(32, now + 0.2);
    const tGain = this.ctx.createGain();
    tGain.gain.setValueAtTime((isNose ? 0.2 : 0.36) * intensity, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    thud.connect(tGain);
    tGain.connect(this.master);
    thud.start(now);
    thud.stop(now + 0.25);
  }

  _playRunwayClack(speedKts) {
    if (!this.started || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(72, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.04);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.min(0.11, (speedKts / 140) * 0.1), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  _playServoHum(duration = 0.75) {
    if (!this.started || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(195, now);
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 380;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.045, now + 0.08);
    g.gain.setValueAtTime(0.045, now + duration - 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(f);
    f.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + duration + 0.04);
  }

  _playGpwsPip(altFt) {
    if (!this.started || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const freqMap = { 50: 780, 30: 880, 20: 980, 10: 1120 };
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freqMap[altFt] || 840;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.065, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  _playStallBeep() {
    if (!this.started || !this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.value = 540;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.055, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  update(hud, dt, distanceM = 0) {
    if (!this.started || !this.ctx) return;
    const t = this.ctx.currentTime;
    // Realistic inverse-distance rolloff so Ground Spotter hears the Boeing roar overhead!
    const atten = distanceM > 0 ? 1 / (1 + distanceM / 135) : 1;

    const n1Norm = (hud.engineN1 - 20) / 80;
    this.engineOsc.frequency.setTargetAtTime(82 + n1Norm * 165, t, 0.08);
    this.engineGain.gain.setTargetAtTime((0.05 + n1Norm * 0.14) * atten, t, 0.08);

    this.fanOsc.frequency.setTargetAtTime(520 + n1Norm * 980, t, 0.08);
    this.fanGain.gain.setTargetAtTime((0.006 + n1Norm * 0.022) * atten, t, 0.08);

    const airRatio = Math.min(1, hud.iasKts / 180);
    const revBoost = hud.reverseActive ? 0.3 : 0;
    this.noiseFilter.frequency.setTargetAtTime(280 + n1Norm * 460 + airRatio * 260, t, 0.1);
    this.noiseGain.gain.setTargetAtTime((0.038 + n1Norm * 0.12 + airRatio * 0.085 + revBoost) * atten, t, 0.08);

    if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(this.rainActive ? 0.14 : 0, t, 0.2);
    }

    const rollVol = hud.onGround ? Math.min(0.34, (hud.gsKts / 140) * 0.3) * atten : 0;
    this.rollGain.gain.setTargetAtTime(rollVol, t, 0.06);

    // Subtle actuator servo only when close (Pilot view)
    if (distanceM < 30) {
      if (hud.flapsDeg !== this.lastFlaps) {
        this.lastFlaps = hud.flapsDeg;
        this._playServoHum(0.65);
      }
      if (hud.gearDown !== this.lastGear) {
        this.lastGear = hud.gearDown;
        this._playServoHum(1.1);
      }
    } else {
      this.lastFlaps = hud.flapsDeg;
      this.lastGear = hud.gearDown;
    }

    // Rhythmic runway joint clacks scaled by groundspeed
    if (hud.onGround && hud.onRunway && hud.gsKts > 12 && distanceM < 180) {
      const interval = Math.max(0.11, 14 / Math.max(8, hud.gsKts));
      this.clackTimer += dt;
      if (this.clackTimer >= interval) {
        this.clackTimer = 0;
        this._playRunwayClack(hud.gsKts);
      }
    } else {
      this.clackTimer = 0;
    }

    // GPWS radio altimeter chimes only for Pilot
    if (distanceM < 25 && !hud.onGround && hud.vsFpm < -50) {
      for (const mark of [50, 30, 20, 10]) {
        if (this.lastAltFt > mark && hud.altAglFt <= mark && !this.gpwsFired.has(mark)) {
          this.gpwsFired.add(mark);
          this._playGpwsPip(mark);
        }
      }
    }
    this.lastAltFt = hud.altAglFt;

    if (distanceM < 25 && hud.stallWarning) {
      this.stallTimer += dt;
      if (this.stallTimer >= 0.36) {
        this.stallTimer = 0;
        this._playStallBeep();
      }
    } else {
      this.stallTimer = 0.28;
    }
  }
}
