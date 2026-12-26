/**
 * Minimal glassmorphic aviation HUD with PAPI dots, Wind toggle, 2P Room trigger,
 * subtle Radio Altimeter flare callout (<= 200 FT), Pilot/Spotter control hints,
 * touchdown toast & landing scorecard (with Swap Roles in multiplayer).
 */
export class LandingHUD {
  constructor(parent, { onReset, onCycleCamera, onToggleMute, onCycleWind, onCycleEnv, onToggleRoom, onSwapRoles, onOpenMenu }) {
    this.onReset = onReset;
    this.onCycleCamera = onCycleCamera;
    this.onToggleMute = onToggleMute;
    this.onCycleWind = onCycleWind;
    this.onCycleEnv = onCycleEnv;
    this.onToggleRoom = onToggleRoom;
    this.onSwapRoles = onSwapRoles;
    this.onOpenMenu = onOpenMenu;
    this.toastTimer = 0;
    this._cache = {};
    this.perfVisible = true;

    this.root = document.createElement('div');
    this.root.className = 'hud-root';
    this.root.innerHTML = `
      <div class="hud-top">
        <div class="hud-cluster">
          <div class="pill"><span class="pill-label">IAS</span><span class="pill-value" data-f="ias">143<small>KT</small></span></div>
          <div class="pill"><span class="pill-label">ALT AGL</span><span class="pill-value" data-f="alt">348<small>FT</small></span></div>
          <div class="pill"><span class="pill-label">V/S</span><span class="pill-value" data-f="vs">-724<small>FPM</small></span></div>
          <div class="pill"><span class="pill-label">HDG</span><span class="pill-value" data-f="hdg">360<small>°</small></span></div>
          <div class="pill"><span class="pill-label">THR</span><span class="pill-value" data-f="thr">25<small>%</small></span></div>
          <div class="pill gs-pill">
            <span class="pill-label">PAPI</span>
            <div class="papi-dots" data-f="papi">
              <span class="papi-dot white"></span>
              <span class="papi-dot white"></span>
              <span class="papi-dot red"></span>
              <span class="papi-dot red"></span>
            </div>
          </div>
        </div>

        <div class="hud-cluster hud-cluster-right">
          <div class="pill compact"><span class="pill-label">FLAPS</span><span class="pill-value sky" data-f="flaps">30°</span></div>
          <div class="pill compact"><span class="pill-label">GEAR</span><span class="pill-value ok" data-f="gear">DN</span></div>
          <div class="pill compact"><span class="pill-label">SPLR</span><span class="pill-value" data-f="splr">ARM</span></div>
          <div class="pill compact"><span class="pill-label">BRK</span><span class="pill-value" data-f="brk">OFF</span></div>
          <div class="hud-actions">
            <button type="button" class="hud-btn hud-btn-mp" data-btn="room">2P ROOM</button>
            <button type="button" class="hud-btn" data-btn="env">GOLDEN<span class="kbd">[L]</span></button>
            <button type="button" class="hud-btn" data-btn="wind">LIGHT<span class="kbd">[U]</span></button>
            <button type="button" class="hud-btn" data-btn="cam">CHASE<span class="kbd">[C]</span></button>
            <button type="button" class="hud-btn" data-btn="mute">SFX<span class="kbd">[M]</span></button>
            <button type="button" class="hud-btn" data-btn="reset">RESET<span class="kbd">[R]</span></button>
            <button type="button" class="hud-btn" data-btn="menu">MENU<span class="kbd">[ESC]</span></button>
          </div>
        </div>
      </div>

      <div class="hud-bottom">
        <div class="controls-strip" data-f="hints"></div>
      </div>
    `;
    parent.appendChild(this.root);

    this.warningEl = document.createElement('div');
    this.warningEl.className = 'warning-banner';
    parent.appendChild(this.warningEl);

    this.toastEl = document.createElement('div');
    this.toastEl.className = 'touchdown-toast';
    parent.appendChild(this.toastEl);

    this.raEl = document.createElement('div');
    this.raEl.className = 'radio-alt';
    parent.appendChild(this.raEl);

    this.perfEl = document.createElement('div');
    this.perfEl.className = 'perf-pill';
    this.perfEl.textContent = '-- FPS';
    parent.appendChild(this.perfEl);

    this.scoreBackdrop = document.createElement('div');
    this.scoreBackdrop.className = 'scorecard-backdrop';
    this.scoreBackdrop.innerHTML = `
      <div class="scorecard scorecard-wide" role="dialog" aria-modal="true" aria-label="Landing scorecard">
        <div class="scorecard-header">
          <h2 class="scorecard-title" data-s="title">Landing Complete</h2>
          <div class="scorecard-badges">
            <span class="score-pill" data-s="score">92/100</span>
            <span class="grade-badge" data-s="badge">SMOOTH</span>
          </div>
        </div>
        <p class="scorecard-sub" data-s="sub">Safe arrival on Runway 36.</p>

        <div class="rwy-diagram-wrap">
          <svg class="rwy-diagram" viewBox="0 0 380 68" aria-label="Runway 36 touchdown and rollout diagram">
            <rect x="10" y="10" width="360" height="48" rx="3" fill="#232830" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>
            <rect x="28" y="12" width="44.4" height="44" fill="rgba(74, 222, 128, 0.2)" />
            <line x1="12" y1="16" x2="12" y2="52" stroke="#f1f5f9" stroke-width="2" stroke-dasharray="3 2"/>
            <line x1="46" y1="12" x2="46" y2="56" stroke="#4ade80" stroke-width="1.2" stroke-dasharray="3 3"/>
            <text x="46" y="66" fill="rgba(218,231,246,0.6)" font-size="7" text-anchor="middle" font-family="monospace">300m AIM</text>
            <text x="10" y="66" fill="rgba(218,231,246,0.55)" font-size="7" text-anchor="start" font-family="monospace">36</text>
            <text x="370" y="66" fill="rgba(218,231,246,0.55)" font-size="7" text-anchor="end" font-family="monospace">3000m</text>
            <line x1="16" y1="34" x2="366" y2="34" stroke="rgba(241,245,249,0.5)" stroke-width="1" stroke-dasharray="6 5"/>
            <line data-s="rollLine" x1="46" y1="34" x2="160" y2="34" stroke="#38bdf8" stroke-width="2.6" stroke-linecap="round"/>
            <circle data-s="tdDot" cx="46" cy="34" r="4.5" fill="#4ade80" stroke="#0b1320" stroke-width="1.5"/>
            <circle data-s="stopDot" cx="160" cy="34" r="3.2" fill="#38bdf8" stroke="#0b1320" stroke-width="1.2"/>
          </svg>
        </div>

        <div class="scorecard-grid scorecard-grid-3">
          <div class="stat-box"><div class="label">Touchdown V/S</div><div class="val" data-s="sink">-140 FPM</div></div>
          <div class="stat-box"><div class="label">Touchdown Speed</div><div class="val" data-s="spd">136 KT</div></div>
          <div class="stat-box"><div class="label">Centerline</div><div class="val" data-s="off">1.2 m</div></div>
          <div class="stat-box"><div class="label">Aim Point / TDZ</div><div class="val" data-s="tdz">IN ZONE</div></div>
          <div class="stat-box"><div class="label">Flare Pitch / Bank</div><div class="val" data-s="att">+4.2° / 0°</div></div>
          <div class="stat-box"><div class="label">Bounces / Rollout</div><div class="val" data-s="roll">0 · 1,120 m</div></div>
        </div>
        <div class="scorecard-actions">
          <button type="button" class="scorecard-btn" data-s="retry">Fly Approach Again [R]</button>
          <button type="button" class="scorecard-btn scorecard-btn-alt" data-s="swap" hidden>Swap Roles &amp; Next Turn</button>
          <button type="button" class="scorecard-btn scorecard-btn-ghost" data-s="menu">Main Menu</button>
        </div>
      </div>
    `;
    parent.appendChild(this.scoreBackdrop);

    this.els = {};
    this.root.querySelectorAll('[data-f]').forEach((el) => {
      this.els[el.dataset.f] = el;
    });
    this.papiDots = Array.from(this.els.papi.children);

    this.btnRoom = this.root.querySelector('[data-btn="room"]');
    this.btnEnv = this.root.querySelector('[data-btn="env"]');
    this.btnWind = this.root.querySelector('[data-btn="wind"]');
    this.btnCam = this.root.querySelector('[data-btn="cam"]');
    this.btnMute = this.root.querySelector('[data-btn="mute"]');
    this.btnReset = this.root.querySelector('[data-btn="reset"]');
    this.btnMenu = this.root.querySelector('[data-btn="menu"]');

    this.sEls = {};
    this.scoreBackdrop.querySelectorAll('[data-s]').forEach((el) => {
      this.sEls[el.dataset.s] = el;
    });

    this.btnRoom.addEventListener('click', () => this.onToggleRoom());
    this.btnEnv.addEventListener('click', () => {
      if (this.onCycleEnv) this.onCycleEnv();
    });
    this.btnWind.addEventListener('click', () => this.onCycleWind());
    this.btnCam.addEventListener('click', () => this.onCycleCamera());
    this.btnMute.addEventListener('click', () => this.onToggleMute());
    this.btnReset.addEventListener('click', () => this.onReset());
    this.btnMenu.addEventListener('click', () => this.onOpenMenu());
    this.sEls.retry.addEventListener('click', () => this.onReset());
    this.sEls.swap.addEventListener('click', () => this.onSwapRoles());
    this.sEls.menu.addEventListener('click', () => this.onOpenMenu(true));

    this.setControlMode('pilot');
  }

  setVisible(visible) {
    this.root.classList.toggle('hidden', !visible);
    if (!visible) {
      this.hideOverlays();
      this.warningEl.className = 'warning-banner';
    }
  }

  setControlMode(mode) {
    if (mode === 'spotter') {
      this.els.hints.innerHTML = `
        <span><kbd>WASD</kbd>Walk</span>
        <span><kbd>Shift</kbd>Sprint</span>
        <span><kbd>Space</kbd>Jump</span>
        <span><kbd>Drag</kbd>Look</span>
        <span><kbd>Wheel/Z</kbd>Zoom</span>
        <span><kbd>T</kbd>Track Plane</span>
        <span><kbd>1-4</kbd>Spots</span>
      `;
      this.btnCam.hidden = true;
      this.btnWind.hidden = true;
      this.btnReset.hidden = true;
    } else {
      this.els.hints.innerHTML = `
        <span><kbd>W/S</kbd>Pitch</span>
        <span><kbd>A/D</kbd>Roll</span>
        <span><kbd>Q/E</kbd>Steer</span>
        <span><kbd>Shift/Ctrl</kbd>Throttle</span>
        <span><kbd>[ / ]</kbd>Trim</span>
        <span><kbd>F</kbd>Flaps</span>
        <span><kbd>G</kbd>Gear</span>
        <span><kbd>Space</kbd>Brakes</span>
        <span><kbd>X</kbd>Rev</span>
        <span><kbd>U</kbd>Wind</span>
        <span><kbd>C</kbd>Cam</span>
        <span><kbd>R</kbd>Reset</span>
      `;
      this.btnCam.hidden = false;
      this.btnWind.hidden = false;
      this.btnReset.hidden = false;
    }
  }

  setRoomButtonState(connected, inRoom) {
    if (connected) {
      this.btnRoom.textContent = '2P LIVE';
      this.btnRoom.classList.add('connected');
    } else if (inRoom) {
      this.btnRoom.textContent = '2P WAIT';
      this.btnRoom.classList.remove('connected');
    } else {
      this.btnRoom.textContent = '2P ROOM';
      this.btnRoom.classList.remove('connected');
    }
    this.sEls.swap.hidden = !connected;
  }

  setEnvLabel(envId) {
    this.btnEnv.innerHTML = `${String(envId || 'golden').toUpperCase()}<span class="kbd">[L]</span>`;
  }

  setWindLabel(preset) {
    this.btnWind.innerHTML = `${preset.name}<span class="kbd">[U]</span>`;
  }

  setCameraLabel(name) {
    this.btnCam.innerHTML = `${name}<span class="kbd">[C]</span>`;
  }

  setMuteLabel(muted) {
    this.btnMute.innerHTML = `${muted ? 'MUTED' : 'SFX'}<span class="kbd">[M]</span>`;
  }

  showTouchdownToast(record) {
    const dir =
      record.centerlineOffsetM === 0
        ? 'CL'
        : record.centerlineOffsetM < 0
        ? `${Math.abs(record.centerlineOffsetM)}m L`
        : `${record.centerlineOffsetM}m R`;
    this.toastEl.innerHTML = `
      <span class="grade-badge grade-${record.gradeKey}">${record.grade}</span>
      <span>${record.sinkFpm} FPM</span>
      <span>${record.speedKts} KT</span>
      <span>${dir}</span>
    `;
    this.toastEl.classList.add('visible');
    this.toastTimer = 4.6;
  }

  hideOverlays() {
    this.toastTimer = 0;
    this._cache = {};
    this.perfVisible = true;
    this.toastEl.classList.remove('visible');
    this.scoreBackdrop.classList.remove('visible');
    this.raEl.classList.remove('visible');
  }

  _setHtml(key, el, val) {
    if (this._cache[key] === val) return;
    this._cache[key] = val;
    el.innerHTML = val;
  }

  _setText(key, el, val) {
    if (this._cache[key] === val) return;
    this._cache[key] = val;
    el.textContent = val;
  }

  _setClass(key, el, val) {
    if (this._cache[key] === val) return;
    this._cache[key] = val;
    el.className = val;
  }

  _setAttr(key, el, attr, val) {
    if (this._cache[key] === val) return;
    this._cache[key] = val;
    el.setAttribute(attr, val);
  }

  togglePerf() {
    this.perfVisible = !this.perfVisible;
    this.perfEl.classList.toggle('hidden', !this.perfVisible);
    return this.perfVisible;
  }

  updatePerf({ fps, calls, tris, visibleChunks, totalChunks, dpr }) {
    if (!this.perfVisible) return;
    const trisK = tris >= 1000 ? `${(tris / 1000).toFixed(1)}k` : `${tris}`;
    const text = `${Math.round(fps)} FPS · ${calls} calls · ${trisK} tris · ${visibleChunks}/${totalChunks} chunks · ${dpr.toFixed(2)}x`;
    this._setText('perf', this.perfEl, text);
  }

  update(hud, papiStatus, dt, { isSpotter = false, mpConnected = false } = {}) {
    this._setHtml('ias', this.els.ias, `${hud.iasKts}<small>KT</small>`);
    this._setHtml('alt', this.els.alt, `${hud.altAglFt}<small>FT</small>`);
    this._setHtml('vs', this.els.vs, `${hud.vsFpm}<small>FPM</small>`);
    this._setClass('vsCls', this.els.vs, `pill-value ${hud.vsFpm < -1000 ? 'bad' : hud.vsFpm < -780 ? 'warn' : ''}`);
    this._setHtml('hdg', this.els.hdg, `${String(hud.hdgDeg).padStart(3, '0')}<small>°</small>`);
    this._setHtml('thr', this.els.thr, hud.reverseActive ? `REV` : `${hud.thrPct}<small>%</small>`);
    this._setClass('thrCls', this.els.thr, `pill-value ${hud.reverseActive ? 'warn' : ''}`);

    this._setText('flaps', this.els.flaps, `${hud.flapsDeg}°`);
    this._setText('gear', this.els.gear, hud.gearDown ? (hud.gearExtension > 0.95 ? 'DN' : 'TRANS') : 'UP');
    this._setClass('gearCls', this.els.gear, `pill-value ${hud.gearDown && hud.gearExtension > 0.95 ? 'ok' : hud.gearWarning ? 'bad' : 'warn'}`);

    this._setText('splr', this.els.splr, hud.spoilersDeployed ? 'OUT' : hud.spoilersArmed ? 'ARM' : 'OFF');
    this._setClass('splrCls', this.els.splr, `pill-value ${hud.spoilersDeployed ? 'warn' : ''}`);

    this._setText('brk', this.els.brk, hud.brakesOn ? 'ON' : 'OFF');
    this._setClass('brkCls', this.els.brk, `pill-value ${hud.brakesOn ? 'bad' : ''}`);

    for (let i = 0; i < 4; i++) {
      this._setClass(`papi${i}`, this.papiDots[i], `papi-dot ${papiStatus[i] ? 'white' : 'red'}`);
    }

    if (!isSpotter && !hud.onGround && hud.altAglFt <= 200 && hud.altAglFt >= 2) {
      const displayFt = hud.altAglFt > 50 ? Math.round(hud.altAglFt / 10) * 10 : hud.altAglFt;
      this._setText('raTxt', this.raEl, `${displayFt} FT`);
      this._setClass('raCls', this.raEl, `radio-alt visible ${hud.altAglFt <= 30 ? 'flare' : ''}`);
    } else {
      this._setClass('raCls', this.raEl, 'radio-alt');
    }

    if (hud.stallWarning) {
      this._setText('warnTxt', this.warningEl, 'STALL');
      this._setClass('warnCls', this.warningEl, 'warning-banner visible danger');
    } else if (hud.gearWarning) {
      this._setText('warnTxt', this.warningEl, 'GEAR UP');
      this._setClass('warnCls', this.warningEl, 'warning-banner visible danger');
    } else if (hud.sinkRateWarning) {
      this._setText('warnTxt', this.warningEl, 'SINK RATE');
      this._setClass('warnCls', this.warningEl, 'warning-banner visible caution');
    } else if (hud.goAroundActive) {
      this._setText('warnTxt', this.warningEl, 'GO AROUND · TOGA');
      this._setClass('warnCls', this.warningEl, 'warning-banner visible info');
    } else if (hud.reverseActive) {
      this._setText('warnTxt', this.warningEl, 'REVERSE THRUST');
      this._setClass('warnCls', this.warningEl, 'warning-banner visible info');
    } else {
      this._setClass('warnCls', this.warningEl, 'warning-banner');
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toastEl.classList.remove('visible');
      }
    }

    if ((hud.rolloutComplete || hud.crashed) && hud.touchdownRecord) {
      const r = hud.touchdownRecord;
      this._setText('sTitle', this.sEls.title, hud.crashed ? 'Landing Failed' : 'Landing Complete');
      this._setText('sScore', this.sEls.score, `${r.score ?? 0}/100`);
      this._setText('sBadge', this.sEls.badge, r.grade);
      this._setClass('sBadgeCls', this.sEls.badge, `grade-badge grade-${r.gradeKey}`);
      this._setText('sSub', this.sEls.sub, r.subtitle);
      this._setText('sSink', this.sEls.sink, `-${r.sinkFpm} FPM`);
      this._setText('sSpd', this.sEls.spd, `${r.speedKts} KT`);
      this._setText(
        'sOff',
        this.sEls.off,
        r.centerlineOffsetM === 0
          ? '0.0 m'
          : `${Math.abs(r.centerlineOffsetM).toFixed(1)} m ${r.centerlineOffsetM < 0 ? 'L' : 'R'}`
      );
      const aimStr = r.aimErrorM >= 0 ? `+${r.aimErrorM}m` : `${r.aimErrorM}m`;
      this._setText('sTdz', this.sEls.tdz, `${r.tdzLabel || 'IN ZONE'} (${aimStr})`);
      this._setText('sAtt', this.sEls.att, `${r.pitchDeg >= 0 ? '+' : ''}${r.pitchDeg}° / ${r.bankDeg}°`);
      this._setText(
        'sRoll',
        this.sEls.roll,
        hud.crashed
          ? `${r.bounceCount || 0} · —`
          : `${r.bounceCount || 0} · ${r.rolloutDistM.toLocaleString()} m`
      );

      const mapX = (distM) => 10 + (Math.max(0, Math.min(3000, distM)) / 3000) * 360;
      const mapY = (offsetM) => 34 + (Math.max(-22, Math.min(22, offsetM)) / 22.5) * 22;
      const tdX = mapX(r.thresholdDistM ?? 300);
      const tdY = mapY(r.centerlineOffsetM ?? 0);
      const stopDist = r.stopZ !== undefined ? -r.stopZ : (r.thresholdDistM ?? 300) + (r.rolloutDistM || 0);
      const stopX = mapX(stopDist);
      const stopY = mapY(r.stopX ?? r.centerlineOffsetM ?? 0);

      this._setAttr('tdCx', this.sEls.tdDot, 'cx', tdX.toFixed(1));
      this._setAttr('tdCy', this.sEls.tdDot, 'cy', tdY.toFixed(1));
      this._setAttr('tdFill', this.sEls.tdDot, 'fill', r.grade === 'CRASH' ? '#f87171' : r.onRunway ? '#4ade80' : '#fbbf24');
      this._setAttr('stCx', this.sEls.stopDot, 'cx', stopX.toFixed(1));
      this._setAttr('stCy', this.sEls.stopDot, 'cy', stopY.toFixed(1));
      this._setAttr('rlX1', this.sEls.rollLine, 'x1', tdX.toFixed(1));
      this._setAttr('rlY1', this.sEls.rollLine, 'y1', tdY.toFixed(1));
      this._setAttr('rlX2', this.sEls.rollLine, 'x2', stopX.toFixed(1));
      this._setAttr('rlY2', this.sEls.rollLine, 'y2', stopY.toFixed(1));

      this.sEls.retry.hidden = isSpotter;
      this.sEls.swap.hidden = !mpConnected;
      this.scoreBackdrop.classList.add('visible');
    }
  }
}
