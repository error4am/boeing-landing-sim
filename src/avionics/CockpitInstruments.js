import * as THREE from 'three';

const TAU = Math.PI * 2;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function degToRad(deg) {
  return (deg * Math.PI) / 180;
}

/**
 * Interactive F-16C Block 50 avionics panel rendered onto a 1024x512 CanvasTexture.
 * Supports clickable display modes (Left MFD FLT/SYS, ADI digital, HSI HDG/TRK,
 * ALT AGL/MSL, G-Meter peak reset, VSI digital, and RPM/AB gate).
 */
export class CockpitInstruments {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 1024;
    this.canvas.height = 512;
    this.ctx = this.canvas.getContext('2d');

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;

    this.leftMfdMode = 'FLT'; // 'FLT' | 'SYS'
    this.altMode = 'AGL'; // 'AGL' | 'MSL'
    this.hsiMode = 'HDG'; // 'HDG' | 'TRK'
    this.adiDigital = true;
    this.vsiDigital = true;

    this._accumTime = 1;
    this._redrawInterval = 1 / 30;
    this._dirty = true;
  }

  markDirty() {
    this._dirty = true;
  }

  toggleLeftMfdMode() {
    this.leftMfdMode = this.leftMfdMode === 'FLT' ? 'SYS' : 'FLT';
    this._dirty = true;
    return this.leftMfdMode;
  }

  toggleAltMode() {
    this.altMode = this.altMode === 'AGL' ? 'MSL' : 'AGL';
    this._dirty = true;
    return this.altMode;
  }

  toggleHsiMode() {
    this.hsiMode = this.hsiMode === 'HDG' ? 'TRK' : 'HDG';
    this._dirty = true;
    return this.hsiMode;
  }

  toggleAdiDigital() {
    this.adiDigital = !this.adiDigital;
    this._dirty = true;
    return this.adiDigital;
  }

  toggleVsiDigital() {
    this.vsiDigital = !this.vsiDigital;
    this._dirty = true;
    return this.vsiDigital;
  }

  /**
   * Maps pixel coordinates (0..1024, 0..512) to interactive instrument zones.
   */
  hitTest(px, py) {
    if (px >= 16 && px <= 278 && py >= 20 && py <= 492) {
      if (this.leftMfdMode === 'FLT' && Math.hypot(px - 204, py - 384) <= 68) {
        return { id: 'g-meter', label: 'G-METER', hint: 'Click to reset peak G' };
      }
      return {
        id: 'left-mfd',
        label: `LEFT MFD (${this.leftMfdMode})`,
        hint: 'Click to switch FLT / SYS page'
      };
    }

    if (px >= 294 && px <= 730 && py >= 16 && py <= 74) {
      return {
        id: 'ded-strip',
        label: 'DED / SYSTEM STRIP',
        hint: 'Click to toggle AGL/MSL & HDG/TRK'
      };
    }

    if (Math.hypot(px - 512, py - 198) <= 112) {
      return {
        id: 'adi',
        label: 'ADI ATTITUDE',
        hint: 'Click to toggle digital pitch/roll'
      };
    }

    if (Math.hypot(px - 512, py - 400) <= 96) {
      return {
        id: 'hsi',
        label: `HSI (${this.hsiMode})`,
        hint: 'Click to toggle HDG / TRK mode'
      };
    }

    if (Math.hypot(px - 822, py - 148) <= 74) {
      return {
        id: 'altimeter',
        label: `ALTIMETER (${this.altMode})`,
        hint: 'Click to toggle AGL / MSL'
      };
    }

    if (Math.hypot(px - 944, py - 148) <= 60) {
      return {
        id: 'rpm-gauge',
        label: 'ENGINE RPM / AB GATE',
        hint: 'Click to toggle AB Gate lock'
      };
    }

    if (Math.hypot(px - 848, py - 368) <= 82) {
      return {
        id: 'vsi',
        label: 'VSI VERTICAL SPEED',
        hint: 'Click to toggle digital FPM'
      };
    }

    return null;
  }

  update(telemetry, dt = 0.033, navData = null) {
    this._accumTime += dt;
    if (!this._dirty && this._accumTime < this._redrawInterval) return;
    this._accumTime = 0;
    this._dirty = false;

    this._render(telemetry, navData);
    this.texture.needsUpdate = true;
  }

  _drawBezel(cx, cy, r, title) {
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r + 5, 0, TAU);
    ctx.fillStyle = '#1b222b';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#5a6b7d';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.fillStyle = '#090e13';
    ctx.fill();

    // Subtle top-left glass reflection arc
    ctx.beginPath();
    ctx.arc(cx, cy, r - 4, degToRad(200), degToRad(265));
    ctx.strokeStyle = 'rgba(200, 230, 255, 0.08)';
    ctx.lineWidth = 4;
    ctx.stroke();

    if (title) {
      ctx.fillStyle = '#8fb2c9';
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(title, cx, cy - r * 0.45);
    }
    ctx.restore();
  }

  _drawNeedle(cx, cy, angleRad, length, tail = 12, color = '#f4f7fa', width = 2.8) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angleRad);
    ctx.beginPath();
    ctx.moveTo(-tail, 0);
    ctx.lineTo(length, 0);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, 4.5, 0, TAU);
    ctx.fillStyle = '#d3dce6';
    ctx.fill();
    ctx.restore();
  }

  _drawMfdFrame(x, y, w, h, title) {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = '#19212a';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#4e5f70';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(x, y, w, h);

    ctx.fillStyle = '#070b10';
    ctx.fillRect(x + 12, y + 14, w - 24, h - 28);
    ctx.strokeStyle = '#2d3b48';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 12, y + 14, w - 24, h - 28);

    // OSB bezel button ticks
    ctx.fillStyle = '#3b4856';
    for (let i = 0; i < 4; i++) {
      const bx = x + 36 + i * ((w - 72) / 3);
      ctx.fillRect(bx - 7, y + 2, 14, 7);
      ctx.fillRect(bx - 7, y + h - 9, 14, 7);
    }
    for (let i = 0; i < 4; i++) {
      const by = y + 54 + i * ((h - 108) / 3);
      ctx.fillRect(x + 2, by - 7, 7, 14);
      ctx.fillRect(x + w - 9, by - 7, 7, 14);
    }

    if (title) {
      ctx.fillStyle = '#6aff9e';
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(title, x + w / 2, y + 29);
    }
    ctx.restore();
  }

  _renderLeftMfd(telemetry, navData) {
    const x = 16;
    const y = 20;
    const w = 262;
    const h = 472;
    this._drawMfdFrame(x, y, w, h, `MFD-L · ${this.leftMfdMode}`);

    if (this.leftMfdMode === 'FLT') {
      this._renderAirspeed(147, 152, 82, telemetry.airspeedKnots, telemetry.mach);
      this._renderAoA(38, 286, 78, 174, telemetry.aoaDeg);
      this._renderGMeter(204, 384, 62, telemetry.gForce, telemetry.maxG);
    } else {
      const ctx = this.ctx;
      ctx.save();
      const rows = [
        ['FUEL', `${Math.round(telemetry.fuelLbs)} LB (${Math.round(telemetry.fuelPercent)}%)`, telemetry.fuelPercent < 15 ? '#ff5c5c' : '#6aff9e'],
        ['ENG N2', `${telemetry.engineRpmPercent.toFixed(1)}% · ${Math.round(telemetry.thrustKn)}kN`, telemetry.engineRunning ? '#d8f3ff' : '#ff5c5c'],
        ['AB GATE', telemetry.abAllowed ? 'UNLOCKED' : 'MIL LOCK', telemetry.abAllowed ? '#ffb84d' : '#9dc8d8'],
        ['IAS / TAS', `${Math.round(telemetry.iasKnots)}/${Math.round(telemetry.tasKnots)} KT`, '#d8f3ff'],
        ['LEF FLAP', `${telemetry.lefDeg.toFixed(1)} DEG`, '#6aff9e'],
        ['PITCH TRM', `${telemetry.pitchTrim >= 0 ? '+' : ''}${(telemetry.pitchTrim * 100).toFixed(0)} %`, '#9dc8d8'],
        ['WIND', `${String(telemetry.windFromDeg).padStart(3, '0')}/${telemetry.windSpeedKts}KT`, '#ffb84d'],
        ['NAV', navData?.station ? `${navData.station.id} ${navData.dmeNm.toFixed(1)}NM` : 'NONE', '#6aff9e'],
        ['POS', navData?.geo ? `${navData.geo.lat.toFixed(2)} ${navData.geo.lon.toFixed(2)}` : '---', '#7ef9c0'],
        ['ILS', navData?.ilsLocked ? 'LOCKED' : 'NO LOCK', navData?.ilsLocked ? '#ffb84d' : '#7fa4b8'],
        ['QNH', `${telemetry.qnhInHg.toFixed(2)} IN`, '#d8f3ff'],
        ['PEAK G', `${telemetry.maxG.toFixed(1)} / ${telemetry.minG.toFixed(1)}`, '#ffb84d'],
        ['GEAR', telemetry.gearDeploy > 0.95 ? 'DOWN' : telemetry.gearDeploy < 0.05 ? 'UP' : 'TRANSIT', '#6aff9e'],
        ['BRK/PBK', `${Math.round(telemetry.airbrakeDeploy * 100)}% / ${telemetry.parkingBrake ? 'SET' : 'OFF'}`, telemetry.parkingBrake ? '#ffb84d' : '#9dc8d8']
      ];

      let ry = 72;
      for (const [k, v, col] of rows) {
        ctx.fillStyle = '#7fa4b8';
        ctx.font = 'bold 11px monospace';
        ctx.textAlign = 'left';
        ctx.fillText(k, 38, ry);
        ctx.fillStyle = col;
        ctx.textAlign = 'right';
        ctx.fillText(v, 256, ry);
        ry += 28;
      }
      ctx.restore();
    }
  }

  _renderAirspeed(cx, cy, r, kts, mach) {
    const ctx = this.ctx;
    this._drawBezel(cx, cy, r, 'ASI KTS');

    const startDeg = 135;
    const sweepDeg = 270;
    const maxKts = 800;

    for (let v = 0; v <= maxKts; v += 50) {
      const a = degToRad(startDeg + (v / maxKts) * sweepDeg);
      const major = v % 100 === 0;
      const inner = r - (major ? 14 : 8);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
      ctx.lineTo(cx + Math.cos(a) * (r - 3), cy + Math.sin(a) * (r - 3));
      ctx.strokeStyle = major ? '#d8e9f5' : '#6f8799';
      ctx.lineWidth = major ? 2 : 1.1;
      ctx.stroke();

      if (major && v > 0 && v < maxKts) {
        const tx = cx + Math.cos(a) * (r - 24);
        const ty = cy + Math.sin(a) * (r - 24);
        ctx.fillStyle = '#c2d8e8';
        ctx.font = 'bold 11px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(v / 100), tx, ty);
      }
    }

    ctx.fillStyle = '#06090d';
    ctx.fillRect(cx - 26, cy + 16, 52, 20);
    ctx.strokeStyle = '#3c4c5c';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - 26, cy + 16, 52, 20);

    ctx.fillStyle = '#7ef9c0';
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.round(kts)), cx, cy + 26);

    ctx.fillStyle = '#9dc8d8';
    ctx.font = 'bold 11px monospace';
    ctx.fillText(`M ${mach.toFixed(2)}`, cx, cy + 48);

    const clamped = clamp(kts, 0, maxKts);
    const needleAngle = degToRad(startDeg + (clamped / maxKts) * sweepDeg);
    this._drawNeedle(cx, cy, needleAngle, r - 11);
  }

  _renderAoA(x, y, w, h, aoaDeg) {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = '#0c1116';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#4a5a6a';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, w, h);

    ctx.fillStyle = '#8faec0';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('AOA', x + w / 2, y + 15);

    const barX = x + 16;
    const barY = y + 26;
    const barW = 14;
    const barH = h - 58;

    const degToY = (deg) => {
      const t = clamp((deg + 5) / 35, 0, 1);
      return barY + barH * (1 - t);
    };

    ctx.fillStyle = 'rgba(255, 92, 92, 0.34)';
    ctx.fillRect(barX, degToY(30), barW, degToY(19) - degToY(30));
    ctx.fillStyle = 'rgba(255, 184, 77, 0.34)';
    ctx.fillRect(barX, degToY(19), barW, degToY(14) - degToY(19));
    ctx.fillStyle = 'rgba(126, 249, 192, 0.28)';
    ctx.fillRect(barX, degToY(14), barW, degToY(0) - degToY(14));

    ctx.strokeStyle = '#4e6272';
    ctx.lineWidth = 1;
    ctx.strokeRect(barX, barY, barW, barH);

    for (const deg of [0, 10, 15, 20, 25]) {
      const ty = degToY(deg);
      ctx.beginPath();
      ctx.moveTo(barX + barW, ty);
      ctx.lineTo(barX + barW + 5, ty);
      ctx.strokeStyle = '#b4cad8';
      ctx.stroke();
      ctx.fillStyle = '#b4cad8';
      ctx.font = '10px monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(deg), barX + barW + 7, ty);
    }

    const py = degToY(aoaDeg);
    ctx.fillStyle = aoaDeg > 19 ? '#ff5c5c' : aoaDeg > 14 ? '#ffb84d' : '#7ef9c0';
    ctx.beginPath();
    ctx.moveTo(barX + barW + 2, py);
    ctx.lineTo(barX - 7, py - 5);
    ctx.lineTo(barX - 7, py + 5);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#7ef9c0';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${aoaDeg.toFixed(1)}°`, x + w / 2, y + h - 13);
    ctx.restore();
  }

  _renderGMeter(cx, cy, r, gForce, maxG) {
    const ctx = this.ctx;
    this._drawBezel(cx, cy, r, 'G-LOAD');

    const minVal = -3;
    const maxVal = 9;
    const startDeg = 135;
    const sweepDeg = 270;

    for (let g = minVal; g <= maxVal; g += 1) {
      const a = degToRad(startDeg + ((g - minVal) / (maxVal - minVal)) * sweepDeg);
      const major = g % 2 === 0 || g === 1;
      const inner = r - (major ? 12 : 7);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
      ctx.lineTo(cx + Math.cos(a) * (r - 2), cy + Math.sin(a) * (r - 2));
      ctx.strokeStyle = g >= 7 ? '#ff5c5c' : major ? '#d8e9f5' : '#6f8799';
      ctx.lineWidth = major ? 1.8 : 1;
      ctx.stroke();

      if (g % 2 === 0 || g === -3 || g === 9) {
        const tx = cx + Math.cos(a) * (r - 20);
        const ty = cy + Math.sin(a) * (r - 20);
        ctx.fillStyle = g >= 7 ? '#ff7c7c' : '#c2d8e8';
        ctx.font = 'bold 10px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(g), tx, ty);
      }
    }

    const peakAngle = degToRad(
      startDeg + ((clamp(maxG, minVal, maxVal) - minVal) / (maxVal - minVal)) * sweepDeg
    );
    ctx.beginPath();
    ctx.arc(
      cx + Math.cos(peakAngle) * (r - 8),
      cy + Math.sin(peakAngle) * (r - 8),
      3,
      0,
      TAU
    );
    ctx.fillStyle = '#ffb84d';
    ctx.fill();

    ctx.fillStyle = '#7ef9c0';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${gForce.toFixed(1)}G`, cx, cy + 25);

    const gAngle = degToRad(
      startDeg + ((clamp(gForce, minVal, maxVal) - minVal) / (maxVal - minVal)) * sweepDeg
    );
    this._drawNeedle(cx, cy, gAngle, r - 10, 8);
  }

  _renderDedStrip(telemetry) {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = '#091114';
    ctx.fillRect(294, 16, 436, 56);
    ctx.strokeStyle = '#3c5349';
    ctx.lineWidth = 2;
    ctx.strokeRect(294, 16, 436, 56);

    const gearText =
      telemetry.gearDeploy > 0.95 ? 'GEAR DN' : telemetry.gearDeploy < 0.05 ? 'GEAR UP' : 'GEAR TR';
    const gearColor =
      telemetry.gearDeploy > 0.95 ? '#52ff9a' : telemetry.gearDeploy < 0.05 ? '#8ea8ba' : '#ffb84d';

    const brkActive = telemetry.airbrakeDeploy > 0.05;
    const brkText = brkActive ? 'SPD BRK' : 'BRK IN';
    const brkColor = brkActive ? '#ffb84d' : '#8ea8ba';

    const pwrText = !telemetry.engineRunning
      ? 'ENG OFF'
      : telemetry.afterburnerRatio > 0.05
        ? 'AB LIT'
        : telemetry.abAllowed
          ? 'MIL/AB'
          : 'MIL LCK';
    const pwrColor = !telemetry.engineRunning
      ? '#ff5c5c'
      : telemetry.afterburnerRatio > 0.05
        ? '#ffb84d'
        : '#6aff9e';

    // Top line: RPM, Thrust, Ref modes
    ctx.fillStyle = '#6aff9e';
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(
      `N2 ${Math.round(telemetry.engineRpmPercent)}%  ${Math.round(telemetry.thrustKn)}kN`,
      308,
      36
    );
    ctx.textAlign = 'right';
    ctx.fillStyle = '#9dc8d8';
    ctx.fillText(`${this.altMode} · ${this.hsiMode}`, 716, 36);

    // Bottom annunciator pills
    const pills = [
      [308, gearText, gearColor],
      [404, brkText, brkColor],
      [500, pwrText, pwrColor],
      [596, telemetry.parkingBrake ? 'PBK SET' : 'PBK OFF', telemetry.parkingBrake ? '#ffb84d' : '#7b93a6']
    ];
    for (const [px, txt, col] of pills) {
      ctx.fillStyle = '#0e171c';
      ctx.fillRect(px, 44, 88, 22);
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.4;
      ctx.strokeRect(px, 44, 88, 22);
      ctx.fillStyle = col;
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, px + 44, 55);
    }

    ctx.restore();
  }

  _renderADI(cx, cy, r, pitchDeg, rollDeg, navData = null) {
    const ctx = this.ctx;
    this._drawBezel(cx, cy, r, null);

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r - 2, 0, TAU);
    ctx.clip();

    ctx.translate(cx, cy);
    ctx.rotate(degToRad(rollDeg));

    const pxPerDeg = 2.2;
    const pitchOffset = clamp(pitchDeg, -60, 60) * pxPerDeg;

    ctx.fillStyle = '#256bb0';
    ctx.fillRect(-r * 2, -r * 2 + pitchOffset, r * 4, r * 2);
    ctx.fillStyle = '#6f4b2b';
    ctx.fillRect(-r * 2, pitchOffset, r * 4, r * 2);

    ctx.beginPath();
    ctx.moveTo(-r * 1.6, pitchOffset);
    ctx.lineTo(r * 1.6, pitchOffset);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let p = -30; p <= 30; p += 10) {
      if (p === 0) continue;
      const y = pitchOffset - p * pxPerDeg;
      const halfW = p % 20 === 0 ? 30 : 18;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-halfW, y);
      ctx.lineTo(halfW, y);
      ctx.stroke();
      if (p % 20 === 0) {
        ctx.fillText(String(Math.abs(p)), -halfW - 12, y);
        ctx.fillText(String(Math.abs(p)), halfW + 12, y);
      }
    }

    ctx.restore();

    ctx.save();
    ctx.translate(cx, cy);
    for (const deg of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
      const a = degToRad(-90 + deg);
      const len = deg % 30 === 0 ? 10 : 6;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (r - len), Math.sin(a) * (r - len));
      ctx.lineTo(Math.cos(a) * (r - 2), Math.sin(a) * (r - 2));
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = deg === 0 ? 2.2 : 1.4;
      ctx.stroke();
    }

    // Fixed yellow aircraft symbol
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-30, 0);
    ctx.lineTo(-9, 0);
    ctx.lineTo(-3, 6);
    ctx.moveTo(3, 6);
    ctx.lineTo(9, 0);
    ctx.lineTo(30, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 2.8, 0, TAU);
    ctx.fillStyle = '#ffd23f';
    ctx.fill();

    // ILS Localizer & Glideslope needles when locked
    if (navData?.ilsLocked) {
      const locPx = clamp(-navData.locDots * 22, -r * 0.68, r * 0.68);
      const gsPx = clamp(navData.gsDots * 22, -r * 0.68, r * 0.68);
      ctx.strokeStyle = '#ff9f1c';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(locPx, -r * 0.68);
      ctx.lineTo(locPx, r * 0.68);
      ctx.moveTo(-r * 0.68, gsPx);
      ctx.lineTo(r * 0.68, gsPx);
      ctx.stroke();
    }

    if (this.adiDigital) {
      ctx.fillStyle = 'rgba(8, 12, 16, 0.72)';
      ctx.fillRect(-44, r - 28, 88, 18);
      ctx.fillStyle = '#7ef9c0';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        `P${Math.round(pitchDeg)}° R${Math.round(rollDeg)}°`,
        0,
        r - 19
      );
    }

    ctx.restore();
  }

  _renderHeading(cx, cy, r, headingVal, navData = null) {
    const ctx = this.ctx;
    this._drawBezel(cx, cy, r, null);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-degToRad(headingVal));

    for (let deg = 0; deg < 360; deg += 10) {
      const a = degToRad(deg - 90);
      const major = deg % 30 === 0;
      const inner = r - (major ? 14 : 8);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
      ctx.lineTo(Math.cos(a) * (r - 3), Math.sin(a) * (r - 3));
      ctx.strokeStyle = major ? '#e2f1ff' : '#6c8496';
      ctx.lineWidth = major ? 1.8 : 1.1;
      ctx.stroke();

      if (major) {
        const label =
          deg === 0
            ? 'N'
            : deg === 90
              ? 'E'
              : deg === 180
                ? 'S'
                : deg === 270
                  ? 'W'
                  : String(deg / 10);
        const tx = Math.cos(a) * (r - 25);
        const ty = Math.sin(a) * (r - 25);
        ctx.save();
        ctx.translate(tx, ty);
        ctx.rotate(degToRad(deg));
        ctx.fillStyle = deg % 90 === 0 ? '#7ef9c0' : '#cfe2f0';
        ctx.font = 'bold 13px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, 0, 0);
        ctx.restore();
      }
    }

    // TACAN cyan bearing arrow & ILS CDI bar
    if (navData) {
      const brgRad = degToRad(navData.bearingDeg - 90);
      ctx.save();
      ctx.strokeStyle = '#38d9ff';
      ctx.fillStyle = '#38d9ff';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(brgRad) * (r - 12), Math.sin(brgRad) * (r - 12));
      ctx.lineTo(Math.cos(brgRad) * (r - 30), Math.sin(brgRad) * (r - 30));
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(Math.cos(brgRad) * (r - 10), Math.sin(brgRad) * (r - 10), 4, 0, TAU);
      ctx.fill();
      ctx.restore();

      if (navData.ilsLocked) {
        const cdiX = clamp(-navData.locDots * 14, -36, 36);
        ctx.strokeStyle = '#ffb84d';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(cdiX, -28);
        ctx.lineTo(cdiX, 28);
        ctx.stroke();
      }
    }

    ctx.strokeStyle = '#7ef9c0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.lineTo(0, 12);
    ctx.moveTo(-10, 2);
    ctx.lineTo(10, 2);
    ctx.moveTo(-5, 9);
    ctx.lineTo(5, 9);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#ffb84d';
    ctx.beginPath();
    ctx.moveTo(cx, cy - r + 12);
    ctx.lineTo(cx - 6, cy - r + 2);
    ctx.lineTo(cx + 6, cy - r + 2);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#06090d';
    ctx.fillRect(cx - 34, cy + 24, 68, 18);
    ctx.strokeStyle = '#3c4c5c';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - 34, cy + 24, 68, 18);
    ctx.fillStyle = '#7ef9c0';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      `${this.hsiMode} ${String(Math.round(headingVal) % 360).padStart(3, '0')}°`,
      cx,
      cy + 33
    );

    if (navData?.station) {
      ctx.fillStyle = '#38d9ff';
      ctx.font = 'bold 10px monospace';
      ctx.fillText(`${navData.station.id} ${navData.dmeNm.toFixed(1)}`, cx, cy - 28);
    }
  }

  _renderAltimeter(cx, cy, r, altFt) {
    const ctx = this.ctx;
    this._drawBezel(cx, cy, r, `ALT ${this.altMode}`);

    const startDeg = -90;
    for (let i = 0; i < 50; i++) {
      const a = degToRad(startDeg + (i / 50) * 360);
      const major = i % 5 === 0;
      const inner = r - (major ? 12 : 7);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
      ctx.lineTo(cx + Math.cos(a) * (r - 2), cy + Math.sin(a) * (r - 2));
      ctx.strokeStyle = major ? '#d8e9f5' : '#6f8799';
      ctx.lineWidth = major ? 1.8 : 1;
      ctx.stroke();

      if (major) {
        const tx = cx + Math.cos(a) * (r - 22);
        const ty = cy + Math.sin(a) * (r - 22);
        ctx.fillStyle = '#c2d8e8';
        ctx.font = 'bold 11px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(i / 5), tx, ty);
      }
    }

    ctx.fillStyle = '#06090d';
    ctx.fillRect(cx - 28, cy + 14, 56, 18);
    ctx.strokeStyle = '#3c4c5c';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - 28, cy + 14, 56, 18);
    ctx.fillStyle = '#7ef9c0';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(Math.round(altFt)).padStart(5, '0'), cx, cy + 23);

    const thousandsAngle = degToRad(startDeg + ((altFt % 10000) / 10000) * 360);
    const hundredsAngle = degToRad(startDeg + ((altFt % 1000) / 1000) * 360);
    this._drawNeedle(cx, cy, thousandsAngle, r * 0.54, 8, '#ffb84d', 3.8);
    this._drawNeedle(cx, cy, hundredsAngle, r - 9, 10, '#f4f7fa', 2.2);
  }

  _renderEnginePanel(cx, cy, r, telemetry) {
    const ctx = this.ctx;
    this._drawBezel(cx, cy, r, 'ENG N2');

    const minRpm = 0;
    const maxRpm = 110;
    const startDeg = 135;
    const sweepDeg = 270;

    for (let rpm = 0; rpm <= maxRpm; rpm += 10) {
      const a = degToRad(startDeg + ((rpm - minRpm) / (maxRpm - minRpm)) * sweepDeg);
      const major = rpm % 20 === 0 || rpm === 100;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - (major ? 11 : 6)), cy + Math.sin(a) * (r - (major ? 11 : 6)));
      ctx.lineTo(cx + Math.cos(a) * (r - 2), cy + Math.sin(a) * (r - 2));
      ctx.strokeStyle = rpm >= 100 ? '#ffb84d' : major ? '#d8e9f5' : '#6f8799';
      ctx.lineWidth = major ? 1.8 : 1;
      ctx.stroke();
    }

    const rpmAngle = degToRad(
      startDeg +
        ((clamp(telemetry.engineRpmPercent, minRpm, maxRpm) - minRpm) / (maxRpm - minRpm)) *
          sweepDeg
    );
    this._drawNeedle(
      cx,
      cy,
      rpmAngle,
      r - 9,
      8,
      !telemetry.engineRunning
        ? '#ff5c5c'
        : telemetry.afterburnerRatio > 0.05
          ? '#ffb84d'
          : '#7ef9c0',
      2.4
    );

    ctx.fillStyle = '#d8f3ff';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${Math.round(telemetry.engineRpmPercent)}%`, cx, cy + 21);

    const statusTxt = !telemetry.engineRunning ? 'OFF' : telemetry.afterburnerRatio > 0.05 ? 'AB' : telemetry.abAllowed ? 'MIL' : 'LCK';
    const statusCol = !telemetry.engineRunning ? '#ff5c5c' : telemetry.afterburnerRatio > 0.05 ? '#12161a' : '#8ea8ba';
    const statusBg = telemetry.afterburnerRatio > 0.05 ? '#ffb84d' : '#18222c';
    ctx.fillStyle = statusBg;
    ctx.fillRect(cx - 18, cy + 30, 36, 14);
    ctx.fillStyle = statusCol;
    ctx.font = 'bold 10px monospace';
    ctx.textBaseline = 'middle';
    ctx.fillText(statusTxt, cx, cy + 37);
  }

  _renderVSI(cx, cy, r, vsFpm) {
    const ctx = this.ctx;
    this._drawBezel(cx, cy, r, 'VSI x1K');

    const maxFpm = 6000;
    for (let k = -6; k <= 6; k += 1) {
      const a = degToRad(180 + (k / 6) * 145);
      const major = k % 2 === 0;
      const inner = r - (major ? 12 : 7);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
      ctx.lineTo(cx + Math.cos(a) * (r - 2), cy + Math.sin(a) * (r - 2));
      ctx.strokeStyle = major ? '#d8e9f5' : '#6f8799';
      ctx.lineWidth = major ? 1.8 : 1;
      ctx.stroke();

      if (major) {
        const tx = cx + Math.cos(a) * (r - 22);
        const ty = cy + Math.sin(a) * (r - 22);
        ctx.fillStyle = '#c2d8e8';
        ctx.font = 'bold 11px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(Math.abs(k)), tx, ty);
      }
    }

    if (this.vsiDigital) {
      const roundedVs = Math.round(vsFpm / 50) * 50;
      ctx.fillStyle = '#06090d';
      ctx.fillRect(cx - 26, cy + 20, 52, 16);
      ctx.strokeStyle = '#3c4c5c';
      ctx.lineWidth = 1;
      ctx.strokeRect(cx - 26, cy + 20, 52, 16);
      ctx.fillStyle = '#7ef9c0';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${roundedVs >= 0 ? '+' : ''}${roundedVs}`, cx, cy + 28);
    }

    const clamped = clamp(vsFpm, -maxFpm, maxFpm);
    const angle = degToRad(180 + (clamped / maxFpm) * 145);
    this._drawNeedle(cx, cy, angle, r - 10, 9, '#7ef9c0', 2.4);
  }

  _render(telemetry, navData = null) {
    const ctx = this.ctx;
    ctx.fillStyle = '#182028';
    ctx.fillRect(0, 0, 1024, 512);

    // Panel border & screw heads
    ctx.strokeStyle = '#3b4856';
    ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, 1016, 504);

    // Left MFD (ASI + AoA + G-Meter or SYS telemetry)
    this._renderLeftMfd(telemetry, navData);

    // Center Avionics Stack (DED strip + ADI + HSI)
    this._renderDedStrip(telemetry);
    this._renderADI(512, 198, 106, telemetry.pitchDeg, telemetry.rollDeg, navData);
    this._renderHeading(
      512,
      400,
      90,
      this.hsiMode === 'TRK' ? telemetry.groundTrackDeg : telemetry.headingDeg,
      navData
    );

    // Right MFD / Engine & Flight Cluster (ALT + RPM + VSI, clear of right console)
    this._drawMfdFrame(746, 20, 262, 472, 'MFD-R · FLT/ENG');
    this._renderAltimeter(
      822,
      148,
      68,
      this.altMode === 'MSL' ? telemetry.baroAltitudeFeet : telemetry.altitudeFeet
    );
    this._renderEnginePanel(944, 148, 52, telemetry);
    this._renderVSI(848, 368, 76, telemetry.verticalSpeedFpm);
  }

  dispose() {
    this.texture.dispose();
  }
}
