import * as THREE from 'three';

const PITCH_RUNGS = [-30, -20, -15, -10, -5, 5, 10, 15, 20, 30];

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * Renders true 3D collimated fighter HUD symbology onto a 512x512 CanvasTexture
 * mapped onto the cockpit combiner glass. Because it lives on the 3D combiner mesh,
 * the HUD stays physically locked inside the combiner at any head-look angle.
 */
export class HudCombiner3D {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 512;
    this.canvas.height = 512;
    this.ctx = this.canvas.getContext('2d');

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;

    this.material = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });

    this.hudMode = 'BRIGHT'; // 'BRIGHT' | 'DIM' | 'OFF'
    this._accum = 1;
    this._interval = 1 / 45;
  }

  setHudMode(mode) {
    this.hudMode = mode;
    if (mode === 'OFF') {
      this.material.opacity = 0;
    } else if (mode === 'DIM') {
      this.material.opacity = 0.42;
    } else {
      this.material.opacity = 0.94;
    }
  }

  update(telemetry, navData, dt = 0.016) {
    if (this.hudMode === 'OFF') return;
    this._accum += dt;
    if (this._accum < this._interval) return;
    this._accum = 0;

    this._render(telemetry, navData);
    this.texture.needsUpdate = true;
  }

  _render(telemetry, navData) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, 512, 512);

    // Subtle green combiner glass edge tint
    ctx.fillStyle = 'rgba(42, 220, 130, 0.08)';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = 'rgba(90, 255, 160, 0.25)';
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, 508, 508);

    // Calibrated optical scale for 0.26 x 0.25 m combiner at 0.90 m eye distance
    // Pilot eye (y=1.06) is 1.59 deg above combiner center (y=1.035)
    const pxPerDegX = 31.2;
    const pxPerDegY = 33.4;
    const wlX = 256;
    const wlY = 256 - 1.59 * pxPerDegY; // ~203 px

    const hudColor = '#66ff9e';
    ctx.strokeStyle = hudColor;
    ctx.fillStyle = hudColor;
    ctx.lineCap = 'round';

    // Clip central pitch ladder & FPM cleanly inside combiner margins
    ctx.save();
    ctx.beginPath();
    ctx.rect(58, 42, 396, 412);
    ctx.clip();

    // Pitch ladder rotated around waterline boresight
    ctx.save();
    ctx.translate(wlX, wlY);
    ctx.rotate((telemetry.rollDeg * Math.PI) / 180);

    // 0-deg horizon line
    const horizonY = telemetry.pitchDeg * pxPerDegY;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-165, horizonY);
    ctx.lineTo(-28, horizonY);
    ctx.moveTo(28, horizonY);
    ctx.lineTo(165, horizonY);
    ctx.stroke();

    // Pitch rungs
    ctx.font = 'bold 16px monospace';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < PITCH_RUNGS.length; i++) {
      const deg = PITCH_RUNGS[i];
      const ry = (telemetry.pitchDeg - deg) * pxPerDegY;
      if (ry < -340 || ry > 340) continue;

      const isNeg = deg < 0;
      const tick = isNeg ? -8 : 8;
      ctx.lineWidth = 2;
      ctx.setLineDash(isNeg ? [9, 6] : []);
      ctx.beginPath();
      ctx.moveTo(-92, ry + tick);
      ctx.lineTo(-92, ry);
      ctx.lineTo(-28, ry);
      ctx.moveTo(28, ry);
      ctx.lineTo(92, ry);
      ctx.lineTo(92, ry + tick);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.textAlign = 'right';
      ctx.fillText(String(Math.abs(deg)), -98, ry);
      ctx.textAlign = 'left';
      ctx.fillText(String(Math.abs(deg)), 98, ry);
    }
    ctx.restore();

    // Aircraft nose waterline (-v-)
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(wlX - 22, wlY);
    ctx.lineTo(wlX - 7, wlY);
    ctx.lineTo(wlX, wlY + 8);
    ctx.lineTo(wlX + 7, wlY);
    ctx.lineTo(wlX + 22, wlY);
    ctx.stroke();

    // Flight Path Marker (FPM)
    const fpmX = clamp(wlX + telemetry.fpvYawDeg * pxPerDegX, 82, 430);
    const fpmY = clamp(wlY - telemetry.fpvPitchDeg * pxPerDegY, 64, 434);
    ctx.save();
    ctx.globalAlpha = telemetry.airspeedKnots < 15 ? 0.5 : 1.0;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(fpmX, fpmY, 10, 0, Math.PI * 2);
    ctx.moveTo(fpmX - 24, fpmY);
    ctx.lineTo(fpmX - 10, fpmY);
    ctx.moveTo(fpmX + 10, fpmY);
    ctx.lineTo(fpmX + 24, fpmY);
    ctx.moveTo(fpmX, fpmY - 10);
    ctx.lineTo(fpmX, fpmY - 19);
    ctx.stroke();
    ctx.restore();

    // ILS Localizer & Glideslope Steering Crosshairs (when ILS locked)
    if (navData?.ilsLocked) {
      const locOffsetPx = clamp(-navData.locDots * 28, -90, 90);
      const gsOffsetPx = clamp(navData.gsDots * 28, -90, 90);
      ctx.save();
      ctx.strokeStyle = '#ffd24d';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      // Vertical localizer bar
      ctx.moveTo(wlX + locOffsetPx, wlY - 75);
      ctx.lineTo(wlX + locOffsetPx, wlY + 75);
      // Horizontal glideslope bar
      ctx.moveTo(wlX - 75, wlY + gsOffsetPx);
      ctx.lineTo(wlX + 75, wlY + gsOffsetPx);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();

    // Edge numeric symbology on combiner glass
    // Top Heading box
    const hdgStr = String(Math.round(telemetry.headingDeg) % 360).padStart(3, '0');
    ctx.lineWidth = 2;
    ctx.strokeRect(224, 10, 64, 28);
    ctx.font = 'bold 18px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(hdgStr, 256, 25);

    // Left IAS box
    ctx.strokeRect(10, 186, 62, 32);
    ctx.textAlign = 'right';
    ctx.fillText(String(Math.round(telemetry.airspeedKnots)), 66, 203);

    // Right Baro Altitude box
    ctx.strokeRect(432, 186, 70, 32);
    ctx.fillText(String(Math.round(telemetry.baroAltitudeFeet)), 496, 203);

    // Bottom-left AoA, G-load, Mach
    ctx.font = 'bold 15px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`A ${telemetry.aoaDeg.toFixed(1)}°`, 14, 464);
    ctx.fillText(`G ${telemetry.gForce.toFixed(1)}  M${telemetry.mach.toFixed(2)}`, 14, 488);

    // Bottom-right NAV ID, DME, ILS status
    ctx.textAlign = 'right';
    if (navData?.station) {
      ctx.fillText(
        `${navData.station.id} ${navData.dmeNm.toFixed(1)}NM`,
        498,
        464
      );
      ctx.fillStyle = navData.ilsLocked ? '#ffd24d' : hudColor;
      ctx.fillText(
        navData.ilsLocked ? 'ILS LOCKED' : `BRG ${String(Math.round(navData.bearingDeg) % 360).padStart(3, '0')}°`,
        498,
        488
      );
    }
  }

  dispose() {
    this.texture.dispose();
    this.material.dispose();
  }
}
