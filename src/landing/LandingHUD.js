/**
 * Minimal glassmorphic aviation HUD with PAPI dots, Wind toggle, 2P Room trigger,
 * subtle Radio Altimeter flare callout (<= 200 FT), Pilot/Spotter control hints,
 * touchdown toast & landing scorecard (with Swap Roles in multiplayer).
 */
export class LandingHUD {
  constructor(parent, { onReset, onCycleCamera, onToggleMute, onCycleWind, onToggleRoom, onSwapRoles, onOpenMenu }) {
    this.onReset = onReset;
    this.onCycleCamera = onCycleCamera;
    this.onToggleMute = onToggleMute;
    this.onCycleWind = onCycleWind;
    this.onToggleRoom = onToggleRoom;
    this.onSwapRoles = onSwapRoles;
    this.onOpenMenu = onOpenMenu;
    this.toastTimer = 0;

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

    this.scoreBackdrop = document.createElement('div');
    this.scoreBackdrop.className = 'scorecard-backdrop';
    this.scoreBackdrop.innerHTML = `
      <div class="scorecard" role="dialog" aria-modal="true" aria-label="Landing scorecard">
        <div class="scorecard-header">
          <h2 class="scorecard-title" data-s="title">Landing Complete</h2>
          <span class="grade-badge" data-s="badge">SMOOTH</span>
        </div>
        <p class="scorecard-sub" data-s="sub">Safe arrival on Runway 36.</p>
        <div class="scorecard-grid">
          <div class="stat-box"><div class="label">Touchdown V/S</div><div class="val" data-s="sink">-140 FPM</div></div>
          <div class="stat-box"><div class="label">Touchdown Speed</div><div class="val" data-s="spd">136 KT</div></div>
          <div class="stat-box"><div class="label">Centerline Offset</div><div class="val" data-s="off">1.2 m</div></div>
          <div class="stat-box"><div class="label">Rollout Distance</div><div class="val" data-s="roll">1,120 m</div></div>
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
    this.toastEl.classList.remove('visible');
    this.scoreBackdrop.classList.remove('visible');
    this.raEl.classList.remove('visible');
  }

  update(hud, papiStatus, dt, { isSpotter = false, mpConnected = false } = {}) {
    this.els.ias.innerHTML = `${hud.iasKts}<small>KT</small>`;
    this.els.alt.innerHTML = `${hud.altAglFt}<small>FT</small>`;
    this.els.vs.innerHTML = `${hud.vsFpm}<small>FPM</small>`;
    this.els.vs.className = `pill-value ${hud.vsFpm < -1000 ? 'bad' : hud.vsFpm < -780 ? 'warn' : ''}`;
    this.els.hdg.innerHTML = `${String(hud.hdgDeg).padStart(3, '0')}<small>°</small>`;
    this.els.thr.innerHTML = hud.reverseActive ? `REV` : `${hud.thrPct}<small>%</small>`;
    this.els.thr.className = `pill-value ${hud.reverseActive ? 'warn' : ''}`;

    this.els.flaps.textContent = `${hud.flapsDeg}°`;
    this.els.gear.textContent = hud.gearDown ? (hud.gearExtension > 0.95 ? 'DN' : 'TRANS') : 'UP';
    this.els.gear.className = `pill-value ${hud.gearDown && hud.gearExtension > 0.95 ? 'ok' : hud.gearWarning ? 'bad' : 'warn'}`;

    this.els.splr.textContent = hud.spoilersDeployed ? 'OUT' : hud.spoilersArmed ? 'ARM' : 'OFF';
    this.els.splr.className = `pill-value ${hud.spoilersDeployed ? 'warn' : ''}`;

    this.els.brk.textContent = hud.brakesOn ? 'ON' : 'OFF';
    this.els.brk.className = `pill-value ${hud.brakesOn ? 'bad' : ''}`;

    for (let i = 0; i < 4; i++) {
      this.papiDots[i].className = `papi-dot ${papiStatus[i] ? 'white' : 'red'}`;
    }

    if (!isSpotter && !hud.onGround && hud.altAglFt <= 200 && hud.altAglFt >= 2) {
      const displayFt = hud.altAglFt > 50 ? Math.round(hud.altAglFt / 10) * 10 : hud.altAglFt;
      this.raEl.textContent = `${displayFt} FT`;
      this.raEl.className = `radio-alt visible ${hud.altAglFt <= 30 ? 'flare' : ''}`;
    } else {
      this.raEl.className = 'radio-alt';
    }

    if (hud.stallWarning) {
      this.warningEl.textContent = 'STALL';
      this.warningEl.className = 'warning-banner visible danger';
    } else if (hud.gearWarning) {
      this.warningEl.textContent = 'GEAR UP';
      this.warningEl.className = 'warning-banner visible danger';
    } else if (hud.sinkRateWarning) {
      this.warningEl.textContent = 'SINK RATE';
      this.warningEl.className = 'warning-banner visible caution';
    } else if (hud.reverseActive) {
      this.warningEl.textContent = 'REVERSE THRUST';
      this.warningEl.className = 'warning-banner visible info';
    } else {
      this.warningEl.className = 'warning-banner';
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toastEl.classList.remove('visible');
      }
    }

    if ((hud.rolloutComplete || hud.crashed) && hud.touchdownRecord) {
      const r = hud.touchdownRecord;
      this.sEls.title.textContent = hud.crashed ? 'Landing Failed' : 'Landing Complete';
      this.sEls.badge.textContent = r.grade;
      this.sEls.badge.className = `grade-badge grade-${r.gradeKey}`;
      this.sEls.sub.textContent = r.subtitle;
      this.sEls.sink.textContent = `-${r.sinkFpm} FPM`;
      this.sEls.spd.textContent = `${r.speedKts} KT`;
      this.sEls.off.textContent =
        r.centerlineOffsetM === 0
          ? '0.0 m'
          : `${Math.abs(r.centerlineOffsetM).toFixed(1)} m ${r.centerlineOffsetM < 0 ? 'L' : 'R'}`;
      this.sEls.roll.textContent = hud.crashed ? '—' : `${r.rolloutDistM.toLocaleString()} m`;
      this.sEls.retry.hidden = isSpotter;
      this.sEls.swap.hidden = !mpConnected;
      this.scoreBackdrop.classList.add('visible');
    }
  }
}
