import { formatLatLon } from '../environment/SatelliteGlobe.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const PITCH_RUNGS = [-45, -30, -20, -15, -10, -5, 5, 10, 15, 20, 30, 45];

function formatHeading(deg) {
  const rounded = ((Math.round(deg) % 360) + 360) % 360;
  const padded = String(rounded).padStart(3, '0');
  const cardinal = CARDINALS[Math.round(rounded / 45) % 8];
  return `${padded}° ${cardinal}`;
}

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

/**
 * Fighter-style HUD displaying Airspeed, Altitude, Heading, Pitch Ladder,
 * Flight Path Marker (FPM), AoA, G-load, RPM/Throttle, and Gear/Airbrake status.
 */
export class FlightHUD {
  constructor(container, { onGlobeClick = null } = {}) {
    this.root = document.createElement('div');
    this.root.className = 'hud-root';

    this.root.innerHTML = `
      <svg class="hud-svg" data-hud="svg" aria-hidden="true">
        <defs>
          <clipPath id="hud-ladder-clip">
            <rect data-hud="clip-rect" x="0" y="0" width="420" height="320" rx="6"></rect>
          </clipPath>
        </defs>
        <g clip-path="url(#hud-ladder-clip)">
          <g data-hud="pitch-ladder"></g>
          <g data-hud="waterline"></g>
          <g data-hud="fpm"></g>
        </g>
      </svg>

      <div class="hud-top-center">
        <div class="hud-heading-tape-wrap">
          <svg width="260" height="30" viewBox="0 0 260 30" data-hud="hdg-tape"></svg>
        </div>
        <div class="hud-panel hud-heading-box">
          <div class="hud-label">HDG</div>
          <div class="hud-value-md" data-hud="heading">000° N</div>
        </div>
        <div class="hud-status-banner" data-hud="status">ON GROUND</div>
      </div>

      <div class="hud-left-column">
        <div class="hud-panel hud-tape-card">
          <svg class="hud-tape-svg" viewBox="0 0 34 120" data-hud="spd-tape"></svg>
          <div class="hud-readout-block">
            <div class="hud-label">AIRSPEED</div>
            <div>
              <span class="hud-value-lg" data-hud="airspeed">0</span>
              <span class="hud-unit">KTS</span>
            </div>
            <div class="hud-sub" data-hud="mach">M 0.00</div>
          </div>
        </div>
        <div class="hud-panel hud-mini-strip">
          <span class="hud-mini-metric" data-hud="aoa">AOA 0.0°</span>
          <span class="hud-mini-metric" data-hud="gload">1.0 G</span>
        </div>
      </div>

      <div class="hud-right-column">
        <div class="hud-panel hud-tape-card">
          <div class="hud-readout-block is-right">
            <div class="hud-label">ALTITUDE</div>
            <div>
              <span class="hud-value-lg" data-hud="altitude">0</span>
              <span class="hud-unit">FT</span>
            </div>
            <div class="hud-sub" data-hud="vsi">+0 FPM</div>
          </div>
          <svg class="hud-tape-svg" viewBox="0 0 34 120" data-hud="alt-tape"></svg>
        </div>
        <div class="hud-panel hud-nav-card" data-hud="nav-card">
          <div class="hud-nav-row">
            <span class="hud-label" data-hud="nav-id">KTMP</span>
            <span class="hud-value-sm" data-hud="nav-dme">0.0 NM</span>
          </div>
          <div class="hud-sub" data-hud="nav-brg">BRG 000° · TACAN</div>
          <div class="hud-sub is-amber" data-hud="nav-ils" hidden>LOC +0.0 · GS +0.0</div>
          <div class="hud-sub hud-geo-line" data-hud="geo">34.91°N 117.88°W</div>
          <button type="button" class="hud-globe-btn" data-hud="globe-btn">3D GLOBE [O]</button>
        </div>
      </div>

      <div class="hud-panel hud-bottom-left">
        <div class="hud-throttle-header">
          <span class="hud-label">THR / RPM</span>
          <span class="hud-value-md" data-hud="throttle">0% · 62%</span>
        </div>
        <div class="hud-throttle-track">
          <div class="hud-throttle-fill" data-hud="throttle-bar"></div>
        </div>
        <div class="hud-systems-row">
          <span class="hud-badge is-active" data-hud="gear">GEAR DN</span>
          <span class="hud-badge" data-hud="brake">BRK IN</span>
          <span class="hud-badge" data-hud="ab">MIL</span>
          <span class="hud-badge" data-hud="extra" hidden></span>
        </div>
      </div>

      <div class="hud-panel hud-bottom-right">
        <div class="hud-cam-dist" data-hud="camera">EXT 22 m</div>
        <div>W/S Pitch · A/D Roll · Q/E Yaw · Shift/Ctrl Thr</div>
        <div>Drag Look · V Center · C Cam · O Globe · K Check · T ATC</div>
        <div>N Nav · U Wind · Space Brk · G Gear · B Airbrk · R Reset</div>
      </div>
    `;

    container.appendChild(this.root);

    this._els = {
      svg: this.root.querySelector('[data-hud="svg"]'),
      clipRect: this.root.querySelector('[data-hud="clip-rect"]'),
      pitchLadder: this.root.querySelector('[data-hud="pitch-ladder"]'),
      waterline: this.root.querySelector('[data-hud="waterline"]'),
      fpm: this.root.querySelector('[data-hud="fpm"]'),
      hdgTape: this.root.querySelector('[data-hud="hdg-tape"]'),
      spdTape: this.root.querySelector('[data-hud="spd-tape"]'),
      altTape: this.root.querySelector('[data-hud="alt-tape"]'),
      heading: this.root.querySelector('[data-hud="heading"]'),
      status: this.root.querySelector('[data-hud="status"]'),
      airspeed: this.root.querySelector('[data-hud="airspeed"]'),
      mach: this.root.querySelector('[data-hud="mach"]'),
      aoa: this.root.querySelector('[data-hud="aoa"]'),
      gload: this.root.querySelector('[data-hud="gload"]'),
      altitude: this.root.querySelector('[data-hud="altitude"]'),
      vsi: this.root.querySelector('[data-hud="vsi"]'),
      navCard: this.root.querySelector('[data-hud="nav-card"]'),
      navId: this.root.querySelector('[data-hud="nav-id"]'),
      navDme: this.root.querySelector('[data-hud="nav-dme"]'),
      navBrg: this.root.querySelector('[data-hud="nav-brg"]'),
      navIls: this.root.querySelector('[data-hud="nav-ils"]'),
      geo: this.root.querySelector('[data-hud="geo"]'),
      globeBtn: this.root.querySelector('[data-hud="globe-btn"]'),
      throttle: this.root.querySelector('[data-hud="throttle"]'),
      throttleBar: this.root.querySelector('[data-hud="throttle-bar"]'),
      gear: this.root.querySelector('[data-hud="gear"]'),
      brake: this.root.querySelector('[data-hud="brake"]'),
      ab: this.root.querySelector('[data-hud="ab"]'),
      extra: this.root.querySelector('[data-hud="extra"]'),
      camera: this.root.querySelector('[data-hud="camera"]')
    };

    this._els.globeBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    this._els.globeBtn.addEventListener('click', () => {
      if (onGlobeClick) onGlobeClick();
    });

    this.hudMode = 'BRIGHT'; // 'BRIGHT' | 'DIM' | 'OFF'
    this._cache = {};
    this._buildStaticSvgSymbology();
  }

  _buildStaticSvgSymbology() {
    // Aircraft nose waterline reference (-v-)
    const wl = this._els.waterline;
    wl.appendChild(
      createSvgEl('path', {
        d: 'M -18 0 L -6 0 L 0 6 L 6 0 L 18 0',
        fill: 'none',
        stroke: '#6aff9e',
        'stroke-width': 2,
        'stroke-linecap': 'round'
      })
    );

    // Flight path marker (winged circle)
    const fpm = this._els.fpm;
    fpm.appendChild(
      createSvgEl('circle', {
        cx: 0,
        cy: 0,
        r: 7,
        fill: 'none',
        stroke: '#6aff9e',
        'stroke-width': 2
      })
    );
    fpm.appendChild(
      createSvgEl('path', {
        d: 'M -18 0 L -7 0 M 7 0 L 18 0 M 0 -7 L 0 -13',
        fill: 'none',
        stroke: '#6aff9e',
        'stroke-width': 2,
        'stroke-linecap': 'round'
      })
    );

    // External HUD ILS Localizer & Glideslope crosshairs
    this._ilsGroup = createSvgEl('g', { visibility: 'hidden' });
    this._ilsLocLine = createSvgEl('line', {
      x1: 0,
      y1: -62,
      x2: 0,
      y2: 62,
      stroke: '#ffb84d',
      'stroke-width': 1.8,
      'stroke-dasharray': '6 4'
    });
    this._ilsGsLine = createSvgEl('line', {
      x1: -62,
      y1: 0,
      x2: 62,
      y2: 0,
      stroke: '#ffb84d',
      'stroke-width': 1.8,
      'stroke-dasharray': '6 4'
    });
    this._ilsGroup.append(this._ilsLocLine, this._ilsGsLine);
    this._els.svg.querySelector('g').appendChild(this._ilsGroup);

    // Build pitch ladder pool (horizon + rungs updated dynamically in pxPerDeg)
    this._horizonLine = createSvgEl('path', {
      d: 'M -145 0 L -24 0 M 24 0 L 145 0',
      fill: 'none',
      stroke: '#6aff9e',
      'stroke-width': 2
    });
    this._els.pitchLadder.appendChild(this._horizonLine);

    this._rungNodes = PITCH_RUNGS.map((deg) => {
      const g = createSvgEl('g');
      const isNeg = deg < 0;
      const tickDir = isNeg ? -5 : 5;
      const path = createSvgEl('path', {
        d: `M -68 ${tickDir} L -68 0 L -20 0 M 20 0 L 68 0 L 68 ${tickDir}`,
        fill: 'none',
        stroke: '#6aff9e',
        'stroke-width': 1.6,
        ...(isNeg ? { 'stroke-dasharray': '6 4' } : {})
      });
      const labelL = createSvgEl('text', {
        x: -74,
        y: 3,
        fill: '#6aff9e',
        'font-size': 11,
        'font-weight': 'bold',
        'text-anchor': 'end'
      });
      labelL.textContent = String(Math.abs(deg));

      const labelR = createSvgEl('text', {
        x: 74,
        y: 3,
        fill: '#6aff9e',
        'font-size': 11,
        'font-weight': 'bold',
        'text-anchor': 'start'
      });
      labelR.textContent = String(Math.abs(deg));

      g.append(path, labelL, labelR);
      this._els.pitchLadder.appendChild(g);
      return { deg, g };
    });
  }

  cycleHudMode() {
    if (this.hudMode === 'BRIGHT') {
      this.hudMode = 'DIM';
    } else if (this.hudMode === 'DIM') {
      this.hudMode = 'OFF';
    } else {
      this.hudMode = 'BRIGHT';
    }
    return this.hudMode;
  }

  _setText(key, value) {
    if (this._cache[key] !== value) {
      this._cache[key] = value;
      this._els[key].textContent = value;
    }
  }

  _updateHeadingTape(headingDeg, bearingDeg = null) {
    const svg = this._els.hdgTape;
    const rounded = Math.round(headingDeg * 2) / 2;
    const roundedBrg = bearingDeg === null ? null : Math.round(bearingDeg);
    const cacheKey = `${rounded}|${roundedBrg}`;
    if (this._cache.hdgTapeVal === cacheKey) return;
    this._cache.hdgTapeVal = cacheKey;

    const pxPerDeg = 4.2;
    const cx = 130;
    let html = `<polygon points="${cx},28 ${cx - 4},22 ${cx + 4},22" fill="#ffb84d" />`;

    const startDeg = Math.floor((headingDeg - 30) / 5) * 5;
    const endDeg = startDeg + 65;

    for (let d = startDeg; d <= endDeg; d += 5) {
      const diff = d - headingDeg;
      const x = cx + diff * pxPerDeg;
      if (x < -10 || x > 270) continue;

      const norm = ((d % 360) + 360) % 360;
      const major = norm % 10 === 0;
      const yTop = major ? 12 : 17;
      html += `<line x1="${x.toFixed(1)}" y1="${yTop}" x2="${x.toFixed(1)}" y2="21" stroke="#6aff9e" stroke-width="${major ? 1.5 : 1}" />`;

      if (major) {
        const label =
          norm === 0
            ? 'N'
            : norm === 90
              ? 'E'
              : norm === 180
                ? 'S'
                : norm === 270
                  ? 'W'
                  : String(norm / 10).padStart(2, '0');
        html += `<text x="${x.toFixed(1)}" y="10" fill="${norm % 90 === 0 ? '#d8f3ff' : '#6aff9e'}" font-size="9" font-weight="bold" text-anchor="middle">${label}</text>`;
      }
    }

    // Amber TACAN bearing bug on heading tape
    if (bearingDeg !== null && Number.isFinite(bearingDeg)) {
      let rel = ((bearingDeg - headingDeg + 540) % 360) - 180;
      if (Math.abs(rel) > 28) {
        const edgeX = rel < 0 ? 10 : 250;
        const label = rel < 0 ? '<' : '>';
        html += `<text x="${edgeX}" y="27" fill="#ffb84d" font-size="11" font-weight="bold" text-anchor="middle">${label}</text>`;
      } else {
        const bx = cx + rel * pxPerDeg;
        html += `<polygon points="${bx.toFixed(1)},21 ${(bx - 4.5).toFixed(1)},28 ${(bx + 4.5).toFixed(1)},28" fill="none" stroke="#ffb84d" stroke-width="1.6" />`;
      }
    }

    svg.innerHTML = html;
  }

  _updateVerticalTape(svg, cacheKey, value, step, pxPerUnit, alignRight) {
    const quantized = Math.round(value * 4) / 4;
    if (this._cache[cacheKey] === quantized) return;
    this._cache[cacheKey] = quantized;

    const cy = 60;
    const xBase = alignRight ? 2 : 32;
    const dir = alignRight ? 1 : -1;
    let html = `<polygon points="${xBase},${cy} ${xBase + dir * 6},${cy - 4} ${xBase + dir * 6},${cy + 4}" fill="#ffb84d" />`;

    const span = 65 / pxPerUnit;
    const start = Math.floor((value - span) / step) * step;
    const end = value + span;

    for (let v = start; v <= end; v += step) {
      if (v < 0) continue;
      const y = cy - (v - value) * pxPerUnit;
      if (y < -6 || y > 126) continue;

      const major = Math.round(v / step) % 2 === 0;
      const tickLen = major ? 11 : 6;
      html += `<line x1="${xBase}" y1="${y.toFixed(1)}" x2="${xBase + dir * tickLen}" y2="${y.toFixed(1)}" stroke="#6aff9e" stroke-width="${major ? 1.5 : 1}" />`;
    }
    svg.innerHTML = html;
  }

  _updateVectorSymbology(telemetry, cameraInfo, navData = null) {
    const w = this.root.clientWidth || window.innerWidth;
    const h = this.root.clientHeight || window.innerHeight;
    if (w <= 0 || h <= 0) return;

    const isCockpit = Boolean(cameraInfo?.isCockpit);
    const isOrbiting = Boolean(cameraInfo?.isExternalOrbiting);
    const yawOffsetDeg = cameraInfo?.yawOffsetDeg ?? 0;

    if (this.hudMode === 'OFF' || isOrbiting || isCockpit) {
      this._els.svg.style.opacity = '0';
      this._ilsGroup.setAttribute('visibility', 'hidden');
      return;
    }
    this._els.svg.style.opacity = this.hudMode === 'DIM' ? '0.38' : '1';

    this._els.svg.setAttribute('viewBox', `0 0 ${w} ${h}`);

    const fov = cameraInfo?.fov ?? 60;
    const camPitchOffset = cameraInfo?.pitchOffsetDeg ?? 0;
    const focalPx = (h * 0.5) / Math.tan(((fov * Math.PI) / 180) * 0.5);
    const pxPerDeg = focalPx * (Math.PI / 180);

    const cx = w * 0.5;
    const cy = h * 0.5;

    // Aircraft nose waterline relative to camera view direction
    const waterlineX = cx - yawOffsetDeg * pxPerDeg;
    const waterlineY = cy + camPitchOffset * pxPerDeg;

    let clipW;
    let clipH;
    let clipX;
    let clipY;

    if (isCockpit) {
      clipW = Math.min(w * 0.42, Math.max(220, 29 * pxPerDeg));
      clipX = waterlineX - clipW * 0.5;
      const topY = Math.max(h * 0.14, waterlineY - 19 * pxPerDeg);
      const bottomY = Math.min(cy + h * 0.055, waterlineY + 11 * pxPerDeg);
      clipY = topY;
      clipH = Math.max(80, bottomY - topY);
    } else {
      clipW = Math.min(440, w * 0.46);
      clipH = Math.min(340, h * 0.56);
      clipX = (w - clipW) * 0.5;
      clipY = (h - clipH) * 0.5 - h * 0.02;
    }

    this._els.clipRect.setAttribute('x', clipX.toFixed(1));
    this._els.clipRect.setAttribute('y', clipY.toFixed(1));
    this._els.clipRect.setAttribute('width', clipW.toFixed(1));
    this._els.clipRect.setAttribute('height', clipH.toFixed(1));

    this._els.waterline.setAttribute(
      'transform',
      `translate(${waterlineX.toFixed(1)}, ${waterlineY.toFixed(1)})`
    );

    // Pitch ladder rotated by +rollDeg around waterline
    this._els.pitchLadder.setAttribute(
      'transform',
      `translate(${waterlineX.toFixed(1)}, ${waterlineY.toFixed(1)}) rotate(${telemetry.rollDeg.toFixed(2)})`
    );

    const horizonLocalY = telemetry.pitchDeg * pxPerDeg;
    this._horizonLine.setAttribute('transform', `translate(0, ${horizonLocalY.toFixed(1)})`);

    for (let i = 0; i < this._rungNodes.length; i++) {
      const { deg, g } = this._rungNodes[i];
      const rungY = (telemetry.pitchDeg - deg) * pxPerDeg;
      g.setAttribute('transform', `translate(0, ${rungY.toFixed(1)})`);
    }

    // Flight Path Marker (FPM)
    const maxYawOffset = clipW * 0.44;
    const maxPitchOffset = clipH * 0.48;
    const fpmDx = Math.max(-maxYawOffset, Math.min(maxYawOffset, telemetry.fpvYawDeg * pxPerDeg));
    const fpmDy = Math.max(
      -maxPitchOffset,
      Math.min(maxPitchOffset, -telemetry.fpvPitchDeg * pxPerDeg)
    );
    const fpmX = waterlineX + fpmDx;
    const fpmY = waterlineY + fpmDy;

    this._els.fpm.setAttribute('transform', `translate(${fpmX.toFixed(1)}, ${fpmY.toFixed(1)})`);
    this._els.fpm.setAttribute('opacity', telemetry.airspeedKnots < 15 ? '0.45' : '1');

    // External ILS localizer / glideslope crosshairs when gear is down & locked onto ILS
    if (navData?.ilsLocked && telemetry.gearDeploy > 0.5) {
      const locOffset = Math.max(-72, Math.min(72, -navData.locDots * 24));
      const gsOffset = Math.max(-72, Math.min(72, navData.gsDots * 24));
      this._ilsGroup.setAttribute('visibility', 'visible');
      this._ilsLocLine.setAttribute(
        'transform',
        `translate(${(waterlineX + locOffset).toFixed(1)}, ${waterlineY.toFixed(1)})`
      );
      this._ilsGsLine.setAttribute(
        'transform',
        `translate(${waterlineX.toFixed(1)}, ${(waterlineY + gsOffset).toFixed(1)})`
      );
    } else {
      this._ilsGroup.setAttribute('visibility', 'hidden');
    }
  }

  update(telemetry, cameraInfo, navData = null) {
    const camDist = typeof cameraInfo === 'number' ? cameraInfo : (cameraInfo?.distance ?? 22);
    const isCockpit = typeof cameraInfo === 'object' ? Boolean(cameraInfo?.isCockpit) : false;

    if (this._cache.isCockpit !== isCockpit) {
      this._cache.isCockpit = isCockpit;
      this.root.classList.toggle('is-cockpit', isCockpit);
    }

    this._setText('airspeed', String(Math.round(telemetry.airspeedKnots)));
    this._setText('mach', `M ${telemetry.mach.toFixed(2)}`);
    this._setText('altitude', String(Math.round(telemetry.altitudeFeet)));

    const vs = Math.round(telemetry.verticalSpeedFpm / 10) * 10;
    this._setText('vsi', `${vs >= 0 ? '+' : ''}${vs} FPM`);

    this._setText('heading', formatHeading(telemetry.headingDeg));
    this._setText('aoa', `AOA ${telemetry.aoaDeg.toFixed(1)}°`);
    this._setText('gload', `${telemetry.gForce.toFixed(1)} G`);

    this._setText(
      'throttle',
      `${telemetry.throttlePercent}% · ${Math.round(telemetry.engineRpmPercent)}%`
    );
    this._setText('status', telemetry.status);
    this._setText('camera', isCockpit ? 'COCKPIT' : `EXT ${Math.round(camDist)} m`);

    // AoA color state
    const aoaState = telemetry.isStalling ? 'danger' : telemetry.stallWarning ? 'warning' : 'normal';
    if (this._cache.aoaState !== aoaState) {
      this._cache.aoaState = aoaState;
      this._els.aoa.classList.remove('is-warning', 'is-danger');
      if (aoaState === 'warning') this._els.aoa.classList.add('is-warning');
      if (aoaState === 'danger') this._els.aoa.classList.add('is-danger');
    }

    // Throttle bar & AB indicator
    if (this._cache.throttleWidth !== telemetry.throttlePercent) {
      this._cache.throttleWidth = telemetry.throttlePercent;
      this._els.throttleBar.style.width = `${telemetry.throttlePercent}%`;
      this._els.throttleBar.classList.toggle('is-afterburner', telemetry.throttlePercent > 80);
    }

    const abOn = telemetry.afterburnerRatio > 0.05;
    const pwrLabel = !telemetry.engineRunning
      ? 'OFF'
      : abOn
        ? 'AB'
        : telemetry.abAllowed
          ? 'MIL'
          : 'LCK';
    this._setText('ab', pwrLabel);
    if (this._cache.abOn !== abOn) {
      this._cache.abOn = abOn;
      this._els.ab.classList.toggle('is-amber', abOn);
    }

    const extraParts = [];
    if (telemetry.parkingBrake) extraParts.push('PBK');
    if (cameraInfo?.muted) extraParts.push('MUTE');
    const extraText = extraParts.join(' ');
    if (this._cache.extraText !== extraText) {
      this._cache.extraText = extraText;
      this._els.extra.hidden = extraText.length === 0;
      this._els.extra.textContent = extraText;
      this._els.extra.classList.toggle('is-amber', telemetry.parkingBrake);
    }

    // Gear & Airbrake badges
    const gearText =
      telemetry.gearDeploy > 0.95 ? 'GEAR DN' : telemetry.gearDeploy < 0.05 ? 'GEAR UP' : 'GEAR TR';
    this._setText('gear', gearText);
    const gearState =
      telemetry.gearDeploy > 0.95 ? 'dn' : telemetry.gearDeploy < 0.05 ? 'up' : 'tr';
    if (this._cache.gearState !== gearState) {
      this._cache.gearState = gearState;
      this._els.gear.classList.remove('is-active', 'is-amber');
      if (gearState === 'dn') this._els.gear.classList.add('is-active');
      if (gearState === 'tr') this._els.gear.classList.add('is-amber');
    }

    const brkOut = telemetry.airbrakeDeploy > 0.05;
    this._setText('brake', brkOut ? 'BRK OUT' : 'BRK IN');
    if (this._cache.brkOut !== brkOut) {
      this._cache.brkOut = brkOut;
      this._els.brake.classList.toggle('is-amber', brkOut);
    }

    // Flight status banner severity
    if (this._cache.statusLevel !== telemetry.statusLevel) {
      this._cache.statusLevel = telemetry.statusLevel;
      this._els.status.classList.remove('is-warning', 'is-danger');
      if (telemetry.statusLevel === 'warning') {
        this._els.status.classList.add('is-warning');
      } else if (telemetry.statusLevel === 'danger') {
        this._els.status.classList.add('is-danger');
      }
    }

    // NAV / ILS panel & live satellite coordinates
    const isHome = navData?.geo ? Boolean(navData.geo.isHome) : true;
    if (navData?.geo) {
      this._setText('geo', formatLatLon(navData.geo.lat, navData.geo.lon));
    }

    if (navData?.station && isHome) {
      this._els.navCard.hidden = false;
      this._setText('navId', navData.station.id);
      this._setText('navDme', `${navData.dmeNm.toFixed(1)} NM`);
      const brgStr = String(Math.round(navData.bearingDeg) % 360).padStart(3, '0');
      const rwyStr = navData.activeRunway || '36';
      this._setText('navBrg', `BRG ${brgStr}° · ${navData.ilsLocked ? `ILS ${rwyStr}` : 'TACAN'}`);
      if (navData.ilsLocked) {
        this._els.navIls.hidden = false;
        const locStr = `${navData.locDots >= 0 ? '+' : ''}${navData.locDots.toFixed(1)}`;
        const gsStr = `${navData.gsDots >= 0 ? '+' : ''}${navData.gsDots.toFixed(1)}`;
        this._setText('navIls', `LOC ${locStr} · GS ${gsStr}`);
      } else {
        this._els.navIls.hidden = true;
      }
    } else if (navData?.geo) {
      this._els.navCard.hidden = false;
      this._setText('navId', 'SAT');
      this._setText('navDme', (navData.geo.regionName || 'WORLD').toUpperCase().slice(0, 18));
      this._setText('navBrg', 'GLOBAL IMAGERY');
      this._els.navIls.hidden = true;
    } else {
      this._els.navCard.hidden = true;
    }

    // Tapes & dynamic pitch ladder / FPM
    this._updateHeadingTape(telemetry.headingDeg, isHome ? (navData?.bearingDeg ?? null) : null);
    this._updateVerticalTape(this._els.spdTape, 'spdTape', telemetry.airspeedKnots, 20, 0.75, false);
    this._updateVerticalTape(this._els.altTape, 'altTape', telemetry.altitudeFeet, 100, 0.16, true);
    this._updateVectorSymbology(
      telemetry,
      typeof cameraInfo === 'object' ? cameraInfo : null,
      isHome ? navData : null
    );
  }

  dispose() {
    this.root.remove();
  }
}
