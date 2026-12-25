import { APPROACH_PRESETS, WIND_PRESETS } from './BoeingPhysics.js';
import { CAMERA_MODES } from './CameraRig.js';
import { ENVIRONMENT_PRESETS } from './World.js';

const STORAGE_KEY = 'b737_landing_best_v1';

export function loadPersonalBest() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : { landings: 0, best: null };
  } catch {
    return { landings: 0, best: null };
  }
}

export function saveLandingRecord(record) {
  const data = loadPersonalBest();
  if (!record || record.grade === 'CRASH' || record.grade === 'OFF RUNWAY') {
    return data;
  }
  data.landings = (data.landings || 0) + 1;
  if (!data.best || record.sinkFpm < data.best.sinkFpm) {
    data.best = {
      grade: record.grade,
      gradeKey: record.gradeKey,
      sinkFpm: record.sinkFpm,
      speedKts: record.speedKts,
      centerlineOffsetM: record.centerlineOffsetM
    };
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
  return data;
}

/**
 * Flight-simulator Main Menu (over live cinematic orbiting 3D Boeing 737-800)
 * and In-Game Pause Menu (Esc) with approach presets, wind selection, starting
 * camera selection, controls/briefing panel, 2P multiplayer entry, and
 * localStorage Personal Best card.
 */
export class GameMenu {
  constructor(parent, callbacks) {
    this.cb = callbacks;
    this.selectedApproach = 'short';
    this.selectedWind = 1;
    this.selectedEnv = 'golden';
    this.selectedCamera = 'CHASE';
    this.controlsOpen = false;
    this.controlsTab = 'pilot';

    // ── Main Menu (left-docked sleek aviation panel leaving 3D aircraft framed right) ──
    this.mainEl = document.createElement('div');
    this.mainEl.className = 'menu-screen visible';
    this.mainEl.innerHTML = `
      <div class="menu-panel">
        <div class="menu-kicker">RWY 36 · FINAL APPROACH</div>
        <h1 class="menu-title">TEMPASS</h1>
        <div class="menu-subtitle">Boeing 737-800 · Landing Simulator</div>

        <div class="menu-best" data-m="bestCard">
          <div>
            <div class="menu-label">Personal Best</div>
            <div class="menu-best-val" data-m="bestVal">No landings yet</div>
          </div>
          <div class="menu-best-count" data-m="bestCount">0 safe</div>
        </div>

        <div class="menu-section">
          <div class="menu-label">Approach Distance</div>
          <div class="menu-seg" data-seg="approach">
            ${APPROACH_PRESETS.map(
              (p) => `<button type="button" class="seg-btn${p.id === 'short' ? ' active' : ''}" data-val="${p.id}"><strong>${p.label}</strong><span>${p.sub}</span></button>`
            ).join('')}
          </div>
        </div>

        <div class="menu-section">
          <div class="menu-label">Time &amp; Weather</div>
          <div class="menu-seg" data-seg="env">
            ${ENVIRONMENT_PRESETS.map(
              (ev) => `<button type="button" class="seg-btn${ev.id === 'golden' ? ' active' : ''}" data-val="${ev.id}"><strong>${ev.label}</strong><span>${ev.sub}</span></button>`
            ).join('')}
          </div>
        </div>

        <div class="menu-section">
          <div class="menu-label">Wind Conditions</div>
          <div class="menu-seg" data-seg="wind">
            ${WIND_PRESETS.map(
              (w, i) => `<button type="button" class="seg-btn${i === 1 ? ' active' : ''}" data-val="${i}"><strong>${w.name}</strong><span>${w.speedKts} KT</span></button>`
            ).join('')}
          </div>
        </div>

        <div class="menu-section">
          <div class="menu-label">Starting Camera</div>
          <div class="menu-seg menu-seg-4" data-seg="camera">
            ${CAMERA_MODES.map(
              (c) => `<button type="button" class="seg-btn${c === 'CHASE' ? ' active' : ''}" data-val="${c}"><strong>${c}</strong></button>`
            ).join('')}
          </div>
        </div>

        <div class="menu-seed-row">
          <div>
            <div class="menu-label">Terrain Seed</div>
            <div class="menu-seed-val" data-m="seedVal">#4821</div>
          </div>
          <button type="button" class="menu-seed-btn" data-m="newTerrain">NEW TERRAIN</button>
        </div>

        <div class="menu-actions">
          <button type="button" class="menu-btn menu-btn-play" data-m="play">FLY SOLO</button>
          <button type="button" class="menu-btn menu-btn-mp" data-m="mp">2-PLAYER MULTIPLAYER</button>
          <button type="button" class="menu-btn menu-btn-ghost" data-m="controls">CONTROLS &amp; BRIEFING</button>
        </div>
      </div>

      <div class="menu-controls-panel" data-m="controlsPanel" hidden>
        <div class="mc-header">
          <div class="mc-tabs">
            <button type="button" class="mc-tab active" data-tab="pilot">Pilot Controls</button>
            <button type="button" class="mc-tab" data-tab="spotter">Ground Spotter</button>
            <button type="button" class="mc-tab" data-tab="brief">Flare Briefing</button>
          </div>
          <button type="button" class="mp-close" data-m="closeControls" aria-label="Close controls">&times;</button>
        </div>
        <div class="mc-body" data-m="controlsBody"></div>
      </div>
    `;
    parent.appendChild(this.mainEl);

    // ── In-Game Pause Menu (Esc) ──
    this.pauseEl = document.createElement('div');
    this.pauseEl.className = 'pause-backdrop';
    this.pauseEl.innerHTML = `
      <div class="pause-card" role="dialog" aria-modal="true" aria-label="Pause menu">
        <div class="menu-kicker">TEMPASS · PAUSED</div>
        <h2 class="pause-title">Flight Menu</h2>

        <div class="menu-section">
          <div class="menu-label">Approach</div>
          <div class="menu-seg" data-pseg="approach">
            ${APPROACH_PRESETS.map(
              (p) => `<button type="button" class="seg-btn${p.id === 'short' ? ' active' : ''}" data-val="${p.id}"><strong>${p.label}</strong><span>${p.sub}</span></button>`
            ).join('')}
          </div>
        </div>

        <div class="menu-section">
          <div class="menu-label">Time &amp; Weather</div>
          <div class="menu-seg" data-pseg="env">
            ${ENVIRONMENT_PRESETS.map(
              (ev) => `<button type="button" class="seg-btn${ev.id === 'golden' ? ' active' : ''}" data-val="${ev.id}"><strong>${ev.label}</strong><span>${ev.sub}</span></button>`
            ).join('')}
          </div>
        </div>

        <div class="menu-section">
          <div class="menu-label">Wind</div>
          <div class="menu-seg" data-pseg="wind">
            ${WIND_PRESETS.map(
              (w, i) => `<button type="button" class="seg-btn${i === 1 ? ' active' : ''}" data-val="${i}"><strong>${w.name}</strong><span>${w.speedKts} KT</span></button>`
            ).join('')}
          </div>
        </div>

        <div class="pause-actions">
          <button type="button" class="menu-btn menu-btn-play" data-p="resume">RESUME <span class="btn-kbd">ESC</span></button>
          <button type="button" class="menu-btn" data-p="restart">RESTART APPROACH <span class="btn-kbd">R</span></button>
          <button type="button" class="menu-btn menu-btn-mp" data-p="mp">2-PLAYER ROOM</button>
          <button type="button" class="menu-btn menu-btn-ghost" data-p="home">MAIN MENU</button>
        </div>
      </div>
    `;
    parent.appendChild(this.pauseEl);

    this.mEls = {};
    this.mainEl.querySelectorAll('[data-m]').forEach((el) => {
      this.mEls[el.dataset.m] = el;
    });
    this.pEls = {};
    this.pauseEl.querySelectorAll('[data-p]').forEach((el) => {
      this.pEls[el.dataset.p] = el;
    });

    this._bindEvents();
    this._renderControlsTab('pilot');
    this.refreshPersonalBest(loadPersonalBest());
  }

  _bindEvents() {
    // Segmented selectors in Main Menu
    this.mainEl.querySelectorAll('[data-seg]').forEach((group) => {
      const kind = group.dataset.seg;
      group.querySelectorAll('.seg-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = btn.dataset.val;
          if (kind === 'approach') {
            this.selectedApproach = val;
            this._syncSegSelection('approach', val);
            this.cb.onSelectApproach(val);
          } else if (kind === 'env') {
            this.selectedEnv = val;
            this._syncSegSelection('env', val);
            if (this.cb.onSelectEnv) this.cb.onSelectEnv(val);
          } else if (kind === 'wind') {
            this.selectedWind = Number(val);
            this._syncSegSelection('wind', val);
            this.cb.onSelectWind(Number(val));
          } else if (kind === 'env') {
            this.selectedEnv = val;
            this._syncSegSelection('env', val);
            if (this.cb.onSelectEnv) this.cb.onSelectEnv(val);
          } else if (kind === 'camera') {
            this.selectedCamera = val;
            this._syncSegSelection('camera', val);
            this.cb.onSelectCamera(val);
          }
        });
      });
    });

    // Segmented selectors in Pause Menu
    this.pauseEl.querySelectorAll('[data-pseg]').forEach((group) => {
      const kind = group.dataset.pseg;
      group.querySelectorAll('.seg-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = btn.dataset.val;
          if (kind === 'approach') {
            this.selectedApproach = val;
            this._syncSegSelection('approach', val);
            this.cb.onSelectApproach(val, true);
          } else if (kind === 'env') {
            this.selectedEnv = val;
            this._syncSegSelection('env', val);
            if (this.cb.onSelectEnv) this.cb.onSelectEnv(val);
          } else if (kind === 'wind') {
            this.selectedWind = Number(val);
            this._syncSegSelection('wind', val);
            this.cb.onSelectWind(Number(val));
          }
        });
      });
    });

    // Main Menu buttons
    this.mEls.play.addEventListener('click', () => {
      this.setControlsOpen(false);
      this.cb.onPlaySolo();
    });
    this.mEls.mp.addEventListener('click', () => this.cb.onOpenMultiplayer());
    this.mEls.controls.addEventListener('click', () => {
      this.setControlsOpen(!this.controlsOpen);
    });
    this.mEls.closeControls.addEventListener('click', () => this.setControlsOpen(false));
    this.mEls.newTerrain.addEventListener('click', () => {
      if (this.cb.onRandomizeTerrain) this.cb.onRandomizeTerrain();
    });

    // Controls tabs
    this.mainEl.querySelectorAll('.mc-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        this.mainEl.querySelectorAll('.mc-tab').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        this._renderControlsTab(tab.dataset.tab);
      });
    });

    // Pause Menu buttons
    this.pEls.resume.addEventListener('click', () => this.cb.onResume());
    this.pEls.restart.addEventListener('click', () => this.cb.onRestart());
    this.pEls.mp.addEventListener('click', () => this.cb.onOpenMultiplayer());
    this.pEls.home.addEventListener('click', () => this.cb.onReturnToMenu());
    this.pauseEl.addEventListener('click', (e) => {
      if (e.target === this.pauseEl) this.cb.onResume();
    });
  }

  _syncSegSelection(kind, val) {
    const strVal = String(val);
    this.mainEl.querySelectorAll(`[data-seg="${kind}"] .seg-btn`).forEach((b) => {
      b.classList.toggle('active', b.dataset.val === strVal);
    });
    this.pauseEl.querySelectorAll(`[data-pseg="${kind}"] .seg-btn`).forEach((b) => {
      b.classList.toggle('active', b.dataset.val === strVal);
    });
  }

  syncSettings({ approachId, windIndex, envId, cameraMode }) {
    if (approachId) {
      this.selectedApproach = approachId;
      this._syncSegSelection('approach', approachId);
    }
    if (typeof windIndex === 'number') {
      this.selectedWind = windIndex;
      this._syncSegSelection('wind', windIndex);
    }
    if (envId) {
      this.selectedEnv = envId;
      this._syncSegSelection('env', envId);
    }
    if (cameraMode) {
      this.selectedCamera = cameraMode;
      this._syncSegSelection('camera', cameraMode);
    }
  }

  setControlsOpen(open) {
    this.controlsOpen = open;
    this.mEls.controlsPanel.hidden = !open;
  }

  _renderControlsTab(tab) {
    this.controlsTab = tab;
    if (tab === 'pilot') {
      this.mEls.controlsBody.innerHTML = `
        <div class="mc-grid">
          <div><kbd>W / S</kbd><span>Pitch Down / Flare Up</span></div>
          <div><kbd>A / D</kbd><span>Bank Left / Right</span></div>
          <div><kbd>Q / E</kbd><span>Rudder / Nosewheel</span></div>
          <div><kbd>Shift / Ctrl</kbd><span>Throttle Up / Down</span></div>
          <div><kbd>[ / ]</kbd><span>Pitch Trim Adjust</span></div>
          <div><kbd>F</kbd><span>Flaps (0/15/30/40°)</span></div>
          <div><kbd>G</kbd><span>Landing Gear</span></div>
          <div><kbd>Space / B</kbd><span>Wheel Brakes</span></div>
          <div><kbd>X</kbd><span>Reverse Thrust</span></div>
          <div><kbd>U</kbd><span>Cycle Wind Preset</span></div>
          <div><kbd>C</kbd><span>Cycle Camera View</span></div>
          <div><kbd>R</kbd><span>Reset Approach</span></div>
        </div>
      `;
    } else if (tab === 'spotter') {
      this.mEls.controlsBody.innerHTML = `
        <div class="mc-grid">
          <div><kbd>WASD</kbd><span>Walk Freely on Ground</span></div>
          <div><kbd>Shift</kbd><span>Sprint Faster</span></div>
          <div><kbd>Space</kbd><span>Jump</span></div>
          <div><kbd>Drag</kbd><span>Look Around</span></div>
          <div><kbd>Wheel / Z</kbd><span>Binocular Zoom</span></div>
          <div><kbd>T</kbd><span>Auto-Track Plane</span></div>
          <div><kbd>1</kbd><span>Threshold Under-Pass</span></div>
          <div><kbd>2</kbd><span>Aiming Point Side</span></div>
          <div><kbd>3</kbd><span>Mid-Runway Rollout</span></div>
          <div><kbd>4</kbd><span>Green Hilltop Overlook</span></div>
        </div>
      `;
    } else {
      this.mEls.controlsBody.innerHTML = `
        <div class="mc-brief">
          <div class="mc-step"><strong>1. Follow the PAPI</strong><span>Keep <b>2 white &amp; 2 red</b> lights beside the aiming point for an exact 3.0° glideslope at ~142 KT.</span></div>
          <div class="mc-step"><strong>2. Flare at 30 FT</strong><span>When the amber radio altimeter hits <b>30 FT</b>, gently hold <b>S</b> to arrest descent and cut throttle with <b>Ctrl</b>.</span></div>
          <div class="mc-step"><strong>3. Touchdown &amp; Stop</strong><span>Spoilers deploy automatically. Hold <b>Space</b> for wheel brakes and press <b>X</b> for reverse thrust. Aim under <b>100 FPM</b> for <b>BUTTER</b>!</span></div>
        </div>
      `;
    }
  }

  setTerrainSeed(seed) {
    if (this.mEls.seedVal) {
      this.mEls.seedVal.textContent = `#${seed}`;
    }
  }

  refreshPersonalBest(data) {
    const count = data?.landings || 0;
    this.mEls.bestCount.textContent = `${count} safe`;
    if (data?.best) {
      const b = data.best;
      const cl = b.centerlineOffsetM === 0 ? 'CL' : `${Math.abs(b.centerlineOffsetM).toFixed(1)}m`;
      this.mEls.bestVal.innerHTML = `<span class="grade-badge grade-${b.gradeKey}">${b.grade}</span> <span class="mb-num">${b.sinkFpm} FPM · ${cl}</span>`;
    } else {
      this.mEls.bestVal.textContent = 'No landings yet';
    }
  }

  setState(state, { isSpotter = false } = {}) {
    this.mainEl.classList.toggle('visible', state === 'menu');
    this.pauseEl.classList.toggle('visible', state === 'paused');
    if (state !== 'menu') {
      this.setControlsOpen(false);
    }
    this.pEls.restart.hidden = isSpotter;
    this.pauseEl.querySelector('[data-pseg="approach"]').parentElement.hidden = isSpotter;
    this.pauseEl.querySelector('[data-pseg="wind"]').parentElement.hidden = isSpotter;
  }
}
