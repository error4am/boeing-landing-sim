import { SPOTTER_VANTAGES } from './SpotterController.js';
import { ROUND_OPTIONS, CONDITION_MODES, MATCH_MODES } from './MatchManager.js';
import { APPROACH_PRESETS, WIND_PRESETS } from './BoeingPhysics.js';

const NICK_KEY = 'tempass_mp_nickname_v1';

const REACTIONS = [
  { id: 'butter', label: 'Butter!' },
  { id: 'flare', label: 'Nice Flare' },
  { id: 'high', label: 'Too High!' },
  { id: 'hard', label: 'Hard!' },
  { id: 'goaround', label: 'Go Around' }
];

function loadNickname() {
  try {
    return (localStorage.getItem(NICK_KEY) || '').trim().slice(0, 16);
  } catch {
    return '';
  }
}

function saveNickname(val) {
  try {
    const clean = (val || '').trim().slice(0, 16);
    if (clean) localStorage.setItem(NICK_KEY, clean);
  } catch {
    // ignore storage quota errors
  }
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatTimer(sec) {
  const s = Math.max(0, Math.ceil(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function formatCondLabel(cond) {
  if (!cond) return 'GOLDEN · LIGHT';
  const env = String(cond.envId || 'golden').toUpperCase();
  const w = WIND_PRESETS[cond.windIndex ?? 1]?.name || 'LIGHT';
  return `${env} · ${w}`;
}

/**
 * Full 2-Player Turn-Based Multiplayer UI:
 * - Pre-game Room Entry + Invite Nickname Flow (never auto-starts!)
 * - Match Lobby (2 player slots, inline editable nickname, round/mode/condition config, disabled START until connected)
 * - Upgraded Match Scoreboard (round indicator, timer, condition pill, round pips, total pts)
 * - 3-2-1 Turn Intro Banner
 * - Turn Summary & Handoff Overlay (with Runway 36 SVG touchdown diagram)
 * - Match Victory Podium & Rematch
 * - Live Picture-in-Picture (PiP) Camera Frame (transparent viewport for WebGL scissor)
 * - 3D-Projected Airborne Plane Marker + Off-Screen Directional Edge Arrow
 * - Ground Spotter Dock + Reaction Toast
 */
export class MultiplayerUI {
  constructor(parent, callbacks) {
    this.cb = callbacks;
    this.reactionTimer = 0;
    this.inviteCode = '';
    this._cache = {};
    const savedNick = loadNickname();

    // ── Room / Match Lobby Modal ──
    this.modalBackdrop = document.createElement('div');
    this.modalBackdrop.className = 'mp-backdrop';
    this.modalBackdrop.innerHTML = `
      <div class="mp-modal mp-modal-wide" role="dialog" aria-modal="true" aria-label="Two-player multiplayer lobby">
        <div class="mp-modal-header">
          <h2 data-mp="modalTitle">2-Player Match Room</h2>
          <button type="button" class="mp-close" data-mp="close" aria-label="Close">&times;</button>
        </div>

        <!-- ENTRY / INVITE VIEW -->
        <div data-mp="lobby">
          <div class="mp-invite-banner" data-mp="inviteBanner" hidden>
            Invited to Room <strong data-mp="inviteCodeLabel">------</strong> — enter your nickname to join!
          </div>
          <p class="mp-sub" data-mp="entrySub">Create a room and invite a friend. Take turns flying the Boeing while the other roams freely on the ground with a live Plane Cam.</p>

          <label class="mp-field">
            <span>Your Nickname</span>
            <input type="text" data-mp="name" maxlength="16" value="${esc(savedNick || '')}" placeholder="e.g. Captain Ace" autocomplete="off" />
          </label>

          <div data-mp="entryCreateWrap">
            <div class="mp-row">
              <button type="button" class="mp-btn mp-btn-primary" data-mp="create">Create Room</button>
            </div>
            <div class="mp-divider"><span>or join with code</span></div>
            <div class="mp-row">
              <input type="text" data-mp="codeInput" maxlength="8" placeholder="ROOM CODE" class="mp-code-input" />
              <button type="button" class="mp-btn" data-mp="join">Join</button>
            </div>
          </div>

          <div data-mp="entryInviteWrap" hidden>
            <div class="mp-row">
              <button type="button" class="mp-btn mp-btn-primary" data-mp="joinInvite">Join Room</button>
              <button type="button" class="mp-btn mp-btn-ghost" data-mp="cancelInvite">Cancel</button>
            </div>
          </div>
        </div>

        <!-- ACTIVE MATCH LOBBY -->
        <div data-mp="active" hidden>
          <div class="mp-status-bar">
            <span class="mp-dot waiting" data-mp="dot"></span>
            <span data-mp="status">Waiting for friend...</span>
          </div>

          <div class="mp-code-card">
            <div>
              <div class="mp-label">Room Code</div>
              <div class="mp-code-val" data-mp="roomCode">------</div>
            </div>
            <button type="button" class="mp-btn mp-btn-sm" data-mp="copy">Copy Invite Link</button>
          </div>
          <div class="mp-link-box" data-mp="inviteUrl"></div>

          <!-- 2-PLAYER ROSTER -->
          <div class="mp-roster">
            <div class="mp-roster-slot" data-mp="hostSlot">
              <span class="mp-slot-badge host">HOST</span>
              <span class="mp-slot-name" data-mp="hostName">Captain</span>
              <span class="mp-slot-state ok" data-mp="hostState">Ready</span>
            </div>
            <div class="mp-roster-slot" data-mp="guestSlot">
              <span class="mp-slot-badge guest">GUEST</span>
              <span class="mp-slot-name" data-mp="guestName">Waiting for friend...</span>
              <span class="mp-slot-state waiting" data-mp="guestState">Offline</span>
            </div>
          </div>

          <label class="mp-field mp-nick-inline">
            <span>Edit Your Nickname</span>
            <input type="text" data-mp="lobbyNick" maxlength="16" placeholder="Your nickname" autocomplete="off" />
          </label>

          <!-- MATCH CONFIGURATION (Host editable, Guest synced read-only) -->
          <div class="mp-config" data-mp="configBox">
            <div class="mp-cfg-row">
              <span class="mp-label">Mode</span>
              <div class="mp-seg" data-cfg="mode">
                ${MATCH_MODES.map((m) => `<button type="button" class="mp-seg-btn" data-val="${m.id}"><strong>${m.label}</strong></button>`).join('')}
              </div>
            </div>

            <div class="mp-cfg-row" data-mp="roundsRow">
              <span class="mp-label">Rounds</span>
              <div class="mp-seg" data-cfg="totalRounds">
                ${ROUND_OPTIONS.map((r) => `<button type="button" class="mp-seg-btn" data-val="${r}"><strong>${r} ${r === 1 ? 'Round' : 'Rounds'}</strong></button>`).join('')}
              </div>
            </div>

            <div class="mp-cfg-row" data-mp="condRow">
              <span class="mp-label">Conditions</span>
              <div class="mp-seg" data-cfg="conditions">
                ${CONDITION_MODES.map((c) => `<button type="button" class="mp-seg-btn" data-val="${c.id}"><strong>${c.label}</strong><span>${c.sub}</span></button>`).join('')}
              </div>
            </div>

            <div class="mp-cfg-row">
              <span class="mp-label">Approach</span>
              <div class="mp-seg" data-cfg="approachId">
                ${APPROACH_PRESETS.map((a) => `<button type="button" class="mp-seg-btn" data-val="${a.id}"><strong>${a.label}</strong><span>${a.sub}</span></button>`).join('')}
              </div>
            </div>
          </div>

          <div class="mp-lobby-footer">
            <button type="button" class="mp-btn mp-btn-primary" data-mp="start" disabled>Waiting for Friend...</button>
            <div class="mp-guest-wait" data-mp="guestWait" hidden>Waiting for Host to start match...</div>
          </div>

          <div class="mp-row mp-active-actions">
            <button type="button" class="mp-btn" data-mp="swap" hidden>Swap Roles</button>
            <button type="button" class="mp-btn mp-btn-danger" data-mp="leave">Leave Room</button>
          </div>
        </div>
      </div>
    `;
    parent.appendChild(this.modalBackdrop);

    // ── Upgraded Live Match Scoreboard ──
    this.scoreboard = document.createElement('div');
    this.scoreboard.className = 'mp-scoreboard';
    this.scoreboard.innerHTML = `
      <div class="mp-sb-head">
        <span class="mp-sb-round" data-sb="round">R1/3</span>
        <span class="mp-sb-cond" data-sb="cond">GOLDEN · LIGHT</span>
        <span class="mp-sb-timer" data-sb="timer">2:00</span>
      </div>
      <div class="mp-sb-row" data-sb="localRow">
        <span class="mp-role-tag" data-sb="lRole">PILOT</span>
        <span class="mp-sb-name" data-sb="lName">You</span>
        <span class="mp-sb-pips" data-sb="lPips"></span>
        <span class="mp-sb-best" data-sb="lBest">0</span>
      </div>
      <div class="mp-sb-row" data-sb="peerRow">
        <span class="mp-role-tag spotter" data-sb="pRole">SPOTTER</span>
        <span class="mp-sb-name" data-sb="pName">Waiting...</span>
        <span class="mp-sb-pips" data-sb="pPips"></span>
        <span class="mp-sb-best" data-sb="pBest">0</span>
      </div>
    `;
    parent.appendChild(this.scoreboard);

    // ── 3-2-1 Turn Intro Banner ──
    this.turnBanner = document.createElement('div');
    this.turnBanner.className = 'mp-turn-banner';
    this.turnBanner.innerHTML = `
      <div class="mtb-kicker" data-tb="kicker">ROUND 1 OF 3</div>
      <div class="mtb-title" data-tb="title">YOUR TURN — GET READY</div>
      <div class="mtb-sub" data-tb="sub">Golden Hour · Light Wind · Short Approach</div>
      <div class="mtb-count" data-tb="count">3</div>
    `;
    parent.appendChild(this.turnBanner);

    // ── Turn Summary & Handoff Overlay ──
    this.summaryBackdrop = document.createElement('div');
    this.summaryBackdrop.className = 'mp-summary-backdrop';
    this.summaryBackdrop.innerHTML = `
      <div class="scorecard scorecard-wide" role="dialog" aria-modal="true" aria-label="Turn summary">
        <div class="scorecard-header">
          <div>
            <div class="mp-label" data-sum="kicker">ROUND 1 TURN COMPLETE</div>
            <h2 class="scorecard-title" data-sum="title">Captain Landed</h2>
          </div>
          <div class="scorecard-badges">
            <span class="score-pill" data-sum="score">92/100</span>
            <span class="grade-badge" data-sum="badge">SMOOTH</span>
          </div>
        </div>
        <p class="scorecard-sub" data-sum="sub">Safe arrival on Runway 36.</p>

        <div class="rwy-diagram-wrap">
          <svg class="rwy-diagram" viewBox="0 0 380 68" aria-label="Runway 36 touchdown diagram">
            <rect x="10" y="10" width="360" height="48" rx="3" fill="#232830" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>
            <rect x="28" y="12" width="44.4" height="44" fill="rgba(74, 222, 128, 0.2)" />
            <line x1="12" y1="16" x2="12" y2="52" stroke="#f1f5f9" stroke-width="2" stroke-dasharray="3 2"/>
            <line x1="46" y1="12" x2="46" y2="56" stroke="#4ade80" stroke-width="1.2" stroke-dasharray="3 3"/>
            <text x="46" y="66" fill="rgba(218,231,246,0.6)" font-size="7" text-anchor="middle" font-family="monospace">300m AIM</text>
            <text x="10" y="66" fill="rgba(218,231,246,0.55)" font-size="7" text-anchor="start" font-family="monospace">36</text>
            <text x="370" y="66" fill="rgba(218,231,246,0.55)" font-size="7" text-anchor="end" font-family="monospace">3000m</text>
            <line x1="16" y1="34" x2="366" y2="34" stroke="rgba(241,245,249,0.5)" stroke-width="1" stroke-dasharray="6 5"/>
            <line data-sum="rollLine" x1="46" y1="34" x2="160" y2="34" stroke="#38bdf8" stroke-width="2.6" stroke-linecap="round"/>
            <circle data-sum="tdDot" cx="46" cy="34" r="4.5" fill="#4ade80" stroke="#0b1320" stroke-width="1.5"/>
            <circle data-sum="stopDot" cx="160" cy="34" r="3.2" fill="#38bdf8" stroke="#0b1320" stroke-width="1.2"/>
          </svg>
        </div>

        <div class="scorecard-grid">
          <div class="stat-box"><div class="label">Touchdown V/S</div><div class="val" data-sum="sink">-140 FPM</div></div>
          <div class="stat-box"><div class="label">Speed</div><div class="val" data-sum="spd">136 KT</div></div>
          <div class="stat-box"><div class="label">Centerline</div><div class="val" data-sum="off">1.2 m</div></div>
          <div class="stat-box"><div class="label">TDZ / Rollout</div><div class="val" data-sum="roll">IN ZONE · 980 m</div></div>
        </div>

        <div class="mp-sum-totals">
          <div class="mp-sum-p"><span data-sum="hName">Host</span><strong data-sum="hTotal">0 pts</strong></div>
          <span class="mp-sum-vs">VS</span>
          <div class="mp-sum-p"><span data-sum="gName">Guest</span><strong data-sum="gTotal">0 pts</strong></div>
        </div>

        <div class="mp-sum-next" data-sum="nextText">UP NEXT: SPOTTER IN 6s</div>
        <div class="scorecard-actions">
          <button type="button" class="scorecard-btn" data-sum="nextBtn">Start Next Turn</button>
        </div>
      </div>
    `;
    parent.appendChild(this.summaryBackdrop);

    // ── Match Victory Podium Overlay ──
    this.podiumBackdrop = document.createElement('div');
    this.podiumBackdrop.className = 'mp-podium-backdrop';
    this.podiumBackdrop.innerHTML = `
      <div class="scorecard scorecard-wide mp-podium-card" role="dialog" aria-modal="true" aria-label="Match results">
        <div class="mp-podium-kicker">MATCH COMPLETE</div>
        <h2 class="mp-podium-title" data-pod="title">CAPTAIN WINS!</h2>
        <div class="mp-podium-score" data-pod="score">268 vs 241 PTS</div>
        <div class="mp-podium-tie" data-pod="tie" hidden></div>

        <table class="mp-podium-table">
          <thead>
            <tr>
              <th>Round</th>
              <th data-pod="hCol">Host</th>
              <th data-pod="gCol">Guest</th>
            </tr>
          </thead>
          <tbody data-pod="rows"></tbody>
        </table>

        <div class="scorecard-actions">
          <button type="button" class="scorecard-btn" data-pod="rematch">Rematch</button>
          <button type="button" class="scorecard-btn scorecard-btn-alt" data-pod="lobby">Back to Lobby</button>
          <button type="button" class="scorecard-btn scorecard-btn-ghost" data-pod="leave">Leave Room</button>
        </div>
      </div>
    `;
    parent.appendChild(this.podiumBackdrop);

    // ── Live Picture-in-Picture (PiP) Mini Camera Frame ──
    this.pipFrame = document.createElement('div');
    this.pipFrame.className = 'pip-frame';
    this.pipFrame.hidden = true;
    this.pipFrame.innerHTML = `
      <div class="pip-head">
        <span class="pip-title"><span class="pip-live-dot"></span><span data-pip="label">PLANE CAM</span></span>
        <div class="pip-head-actions">
          <button type="button" class="pip-chip" data-pip="mode">TRACK</button>
          <button type="button" class="pip-chip" data-pip="hide" title="Hide camera [V]">&minus;</button>
        </div>
      </div>
      <div class="pip-viewport" data-pip="viewport"></div>
      <div class="pip-foot" data-pip="tele">142 KT · 340 FT · -680 FPM</div>
    `;
    parent.appendChild(this.pipFrame);

    this.pipMiniBtn = document.createElement('button');
    this.pipMiniBtn.type = 'button';
    this.pipMiniBtn.className = 'pip-mini-btn';
    this.pipMiniBtn.hidden = true;
    this.pipMiniBtn.innerHTML = `SHOW CAM <span class="kbd">[V]</span>`;
    parent.appendChild(this.pipMiniBtn);

    // ── 3D-Projected Airborne Plane Marker + Edge Arrow ──
    this.planeMarker = document.createElement('div');
    this.planeMarker.className = 'plane-marker';
    this.planeMarker.hidden = true;
    this.planeMarker.innerHTML = `
      <div class="pm-onscreen" data-pm="on">
        <div class="pm-reticle"></div>
        <div class="pm-tag">
          <strong data-pm="name">CAPTAIN</strong>
          <span data-pm="meta">1.2 NM · 340 FT</span>
        </div>
      </div>
      <div class="pm-offscreen" data-pm="off" hidden>
        <span class="pm-arrow" data-pm="arrow">&#9650;</span>
        <span data-pm="offText">CAPTAIN · 1.2 NM</span>
      </div>
    `;
    parent.appendChild(this.planeMarker);

    // ── Ground Spotter Dock (free-roam default: Track starts inactive) ──
    this.spotterDock = document.createElement('div');
    this.spotterDock.className = 'spotter-dock';
    const vButtons = SPOTTER_VANTAGES.map(
      (v, i) => `<button type="button" class="dock-btn" data-vantage="${i}"><kbd>${v.id}</kbd>${v.label}</button>`
    ).join('');
    const rButtons = REACTIONS.map(
      (r) => `<button type="button" class="dock-btn react" data-react="${r.id}">${r.label}</button>`
    ).join('');
    this.spotterDock.innerHTML = `
      <div class="dock-group">
        ${vButtons}
        <button type="button" class="dock-btn" data-mp="track"><kbd>T</kbd>Track</button>
      </div>
      <div class="dock-sep"></div>
      <div class="dock-group">${rButtons}</div>
    `;
    parent.appendChild(this.spotterDock);

    // ── Floating Reaction Toast ──
    this.reactToast = document.createElement('div');
    this.reactToast.className = 'mp-react-toast';
    parent.appendChild(this.reactToast);

    // Cache refs
    this.els = {};
    this.modalBackdrop.querySelectorAll('[data-mp]').forEach((el) => (this.els[el.dataset.mp] = el));
    this.sb = {};
    this.scoreboard.querySelectorAll('[data-sb]').forEach((el) => (this.sb[el.dataset.sb] = el));
    this.tb = {};
    this.turnBanner.querySelectorAll('[data-tb]').forEach((el) => (this.tb[el.dataset.tb] = el));
    this.sum = {};
    this.summaryBackdrop.querySelectorAll('[data-sum]').forEach((el) => (this.sum[el.dataset.sum] = el));
    this.pod = {};
    this.podiumBackdrop.querySelectorAll('[data-pod]').forEach((el) => (this.pod[el.dataset.pod] = el));
    this.pip = {};
    this.pipFrame.querySelectorAll('[data-pip]').forEach((el) => (this.pip[el.dataset.pip] = el));
    this.pm = {};
    this.planeMarker.querySelectorAll('[data-pm]').forEach((el) => (this.pm[el.dataset.pm] = el));
    this.btnTrack = this.spotterDock.querySelector('[data-mp="track"]');

    this._bindEvents();
  }

  _bindEvents() {
    this.els.close.addEventListener('click', () => this.hideModal());
    this.modalBackdrop.addEventListener('click', (e) => {
      if (e.target === this.modalBackdrop && !this.els.active.hidden) return;
      if (e.target === this.modalBackdrop) this.hideModal();
    });

    const validateNick = () => {
      const val = (this.els.name.value || '').trim().slice(0, 16);
      if (!val) {
        this.els.name.classList.add('mp-input-err');
        this.els.name.placeholder = 'Please enter a nickname';
        this.els.name.focus();
        return null;
      }
      this.els.name.classList.remove('mp-input-err');
      saveNickname(val);
      return val;
    };

    this.els.name.addEventListener('input', () => {
      if ((this.els.name.value || '').trim()) {
        this.els.name.classList.remove('mp-input-err');
      }
    });

    this.els.create.addEventListener('click', () => {
      const nick = validateNick();
      if (!nick) return;
      this.els.lobbyNick.value = nick;
      this.cb.onCreateRoom(nick);
    });
    this.els.join.addEventListener('click', () => {
      const nick = validateNick();
      if (!nick) return;
      this.els.lobbyNick.value = nick;
      this.cb.onJoinRoom(this.els.codeInput.value, nick);
    });
    this.els.codeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const nick = validateNick();
        if (!nick) return;
        this.els.lobbyNick.value = nick;
        this.cb.onJoinRoom(this.els.codeInput.value, nick);
      }
    });
    this.els.joinInvite.addEventListener('click', () => {
      const nick = validateNick();
      if (!nick) return;
      this.els.lobbyNick.value = nick;
      this.cb.onJoinRoom(this.inviteCode, nick);
    });
    this.els.name.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && this.inviteCode) {
        const nick = validateNick();
        if (!nick) return;
        this.els.lobbyNick.value = nick;
        this.cb.onJoinRoom(this.inviteCode, nick);
      }
    });
    this.els.cancelInvite.addEventListener('click', () => {
      this.clearInviteMode();
      this.hideModal();
    });

    // Inline editable nickname inside active lobby
    const commitLobbyNick = () => {
      const clean = (this.els.lobbyNick.value || '').trim().slice(0, 16);
      if (!clean) return;
      saveNickname(clean);
      this.els.name.value = clean;
      if (this.cb.onRename) this.cb.onRename(clean);
    };
    this.els.lobbyNick.addEventListener('change', commitLobbyNick);
    this.els.lobbyNick.addEventListener('blur', commitLobbyNick);
    this.els.lobbyNick.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.target.blur();
      }
    });

    // Match config segmented controls (Host only)
    this.modalBackdrop.querySelectorAll('[data-cfg]').forEach((group) => {
      const key = group.dataset.cfg;
      group.querySelectorAll('.mp-seg-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (btn.disabled) return;
          const raw = btn.dataset.val;
          const val = key === 'totalRounds' ? Number(raw) : raw;
          if (this.cb.onUpdateConfig) this.cb.onUpdateConfig({ [key]: val });
        });
      });
    });

    this.els.copy.addEventListener('click', async () => {
      const url = this.els.inviteUrl.textContent;
      try {
        await navigator.clipboard.writeText(url);
      } catch {
        const range = document.createRange();
        range.selectNodeContents(this.els.inviteUrl);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
      this.els.copy.textContent = 'Copied!';
      setTimeout(() => {
        this.els.copy.textContent = 'Copy Invite Link';
      }, 1500);
    });

    this.els.start.addEventListener('click', () => {
      if (this.els.start.disabled) return;
      if (this.cb.onStartMatch) this.cb.onStartMatch();
    });
    this.els.swap.addEventListener('click', () => {
      this.hideModal();
      this.cb.onSwapRoles();
    });
    this.els.leave.addEventListener('click', () => {
      this.cb.onLeaveRoom();
    });

    this.sum.nextBtn.addEventListener('click', () => {
      if (this.cb.onNextTurn) this.cb.onNextTurn();
    });
    this.pod.rematch.addEventListener('click', () => {
      if (this.cb.onRematch) this.cb.onRematch();
    });
    this.pod.lobby.addEventListener('click', () => {
      if (this.cb.onBackToLobby) this.cb.onBackToLobby();
    });
    this.pod.leave.addEventListener('click', () => {
      this.cb.onLeaveRoom();
    });

    this.pip.mode.addEventListener('click', () => {
      if (this.cb.onCyclePipMode) this.cb.onCyclePipMode();
    });
    this.pip.hide.addEventListener('click', () => {
      if (this.cb.onTogglePip) this.cb.onTogglePip();
    });
    this.pipMiniBtn.addEventListener('click', () => {
      if (this.cb.onTogglePip) this.cb.onTogglePip();
    });

    this.spotterDock.querySelectorAll('[data-vantage]').forEach((btn) => {
      btn.addEventListener('click', () => this.cb.onVantage(Number(btn.dataset.vantage)));
    });
    this.btnTrack.addEventListener('click', () => this.cb.onToggleTrack());
    this.spotterDock.querySelectorAll('[data-react]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rx = REACTIONS.find((r) => r.id === btn.dataset.react);
        if (rx) this.cb.onReaction(rx);
      });
    });
  }

  get callsign() {
    return this.els.name.value.trim() || loadNickname() || 'Player';
  }

  setCallsign(val) {
    const clean = (val || '').trim().slice(0, 16);
    this.els.name.value = clean;
    this.els.lobbyNick.value = clean;
  }

  setInviteCode(code) {
    const clean = (code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    this.inviteCode = clean;
    this.els.inviteBanner.hidden = !clean;
    this.els.inviteCodeLabel.textContent = clean;
    this.els.entryCreateWrap.hidden = Boolean(clean);
    this.els.entryInviteWrap.hidden = !clean;
    this.els.entrySub.textContent = clean
      ? 'Choose your nickname below. The match will stay in the lobby until the host starts!'
      : 'Create a room and invite a friend. Take turns flying the Boeing while the other roams freely on the ground with a live Plane Cam.';
    if (clean) {
      this.els.codeInput.value = clean;
      setTimeout(() => this.els.name.focus(), 60);
    }
  }

  clearInviteMode() {
    this.setInviteCode('');
  }

  showModal() {
    this.modalBackdrop.classList.add('visible');
  }

  hideModal() {
    this.modalBackdrop.classList.remove('visible');
  }

  toggleModal() {
    this.modalBackdrop.classList.toggle('visible');
  }

  setRoomState({ inRoom, code, inviteUrl, statusText, statusState, connected, isHost }) {
    this.els.lobby.hidden = inRoom;
    this.els.active.hidden = !inRoom;
    this.els.modalTitle.textContent = inRoom ? 'Match Lobby' : '2-Player Match Room';
    this.els.status.textContent = statusText || '';
    this.els.dot.className = `mp-dot ${statusState || 'idle'}`;
    this.els.roomCode.textContent = code || '------';
    this.els.inviteUrl.textContent = inviteUrl || '';

    if (inRoom && !this.els.lobbyNick.value) {
      this.els.lobbyNick.value = this.callsign;
    }

    if (!inRoom) {
      this.scoreboard.classList.remove('visible');
      this.turnBanner.classList.remove('visible');
      this.summaryBackdrop.classList.remove('visible');
      this.podiumBackdrop.classList.remove('visible');
      this.pipFrame.hidden = true;
      this.pipMiniBtn.hidden = true;
      this.planeMarker.hidden = true;
      return;
    }

    // Never allow Host to start before both players connect
    this.els.start.hidden = !isHost;
    this.els.guestWait.hidden = Boolean(isHost);
    if (isHost) {
      this.els.start.disabled = !connected;
      this.els.start.textContent = connected ? 'Start Match' : 'Waiting for Friend...';
    } else {
      this.els.guestWait.textContent = connected
        ? 'Waiting for Host to start match...'
        : 'Connecting to Host...';
    }
  }

  syncLobbyMatch(matchState, { connected, isHost, localName }) {
    if (!matchState) return;
    const h = matchState.players.host;
    const g = matchState.players.guest;
    this.els.hostName.textContent = h.name || 'Host';
    this.els.hostState.textContent = 'Ready';
    this.els.hostState.className = 'mp-slot-state ok';

    this.els.guestName.textContent = connected ? g.name || 'Friend' : 'Waiting for friend...';
    this.els.guestState.textContent = connected ? 'Ready' : 'Offline';
    this.els.guestState.className = `mp-slot-state ${connected ? 'ok' : 'waiting'}`;

    if (document.activeElement !== this.els.lobbyNick && localName) {
      this.els.lobbyNick.value = localName;
    }

    const isTurn = matchState.mode === 'turn';
    this.els.roundsRow.hidden = !isTurn;
    this.els.condRow.hidden = !isTurn;

    this.modalBackdrop.querySelectorAll('[data-cfg]').forEach((group) => {
      const key = group.dataset.cfg;
      const curVal = String(matchState[key]);
      group.querySelectorAll('.mp-seg-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.val === curVal);
        btn.disabled = !isHost;
      });
    });

    if (isHost) {
      this.els.start.disabled = !connected;
      this.els.start.textContent = !connected
        ? 'Waiting for Friend...'
        : isTurn
        ? 'Start Match'
        : 'Start Free Play';
    }
    this.els.swap.hidden = !(connected && matchState.mode === 'free' && matchState.phase === 'flying');
  }

  updateMatchHUD(matchState, { isHost, connected, inMatch }) {
    if (!inMatch || !matchState || matchState.phase === 'lobby') {
      this.scoreboard.classList.remove('visible');
      this.turnBanner.classList.remove('visible');
      this.summaryBackdrop.classList.remove('visible');
      this.podiumBackdrop.classList.remove('visible');
      return;
    }

    const s = matchState;
    const localKey = isHost ? 'host' : 'guest';
    const peerKey = isHost ? 'guest' : 'host';
    const localP = s.players[localKey];
    const peerP = s.players[peerKey];
    const localRole = s.activePilot === localKey ? 'pilot' : 'spotter';
    const peerRole = s.activePilot === peerKey ? 'pilot' : 'spotter';

    // Scoreboard
    this.scoreboard.classList.add('visible');
    const roundStr = s.mode === 'turn' ? `R${s.round}/${s.totalRounds}` : 'FREE PLAY';
    this._setText('sbRound', this.sb.round, roundStr);
    this._setText('sbCond', this.sb.cond, formatCondLabel(s.roundCond));
    this._setText('sbTimer', this.sb.timer, s.mode === 'turn' && s.phase === 'flying' ? formatTimer(s.turnTimer) : '');

    this._setText('sbLR', this.sb.lRole, localRole === 'pilot' ? 'PILOT' : 'SPOTTER');
    this._setClass('sbLRC', this.sb.lRole, `mp-role-tag ${localRole === 'spotter' ? 'spotter' : ''}`);
    this._setText('sbLN', this.sb.lName, localP.name);
    this._setText('sbLP', this.sb.lBest, s.mode === 'turn' ? `${localP.totalScore} pts` : 'LIVE');
    this._setHtml('sbLPips', this.sb.lPips, this._renderPips(localP, s.totalRounds, s.mode));

    this._setText('sbPR', this.sb.pRole, peerRole === 'pilot' ? 'PILOT' : 'SPOTTER');
    this._setClass('sbPRC', this.sb.pRole, `mp-role-tag ${peerRole === 'spotter' ? 'spotter' : ''}`);
    this._setText('sbPN', this.sb.pName, connected ? peerP.name : 'Offline');
    this._setText('sbPP', this.sb.pBest, s.mode === 'turn' ? `${peerP.totalScore} pts` : 'LIVE');
    this._setHtml('sbPPips', this.sb.pPips, this._renderPips(peerP, s.totalRounds, s.mode));

    // Turn Intro 3-2-1 Banner
    const showIntro = s.mode === 'turn' && s.phase === 'turn_intro';
    this.turnBanner.classList.toggle('visible', showIntro);
    if (showIntro) {
      const pilotName = s.players[s.activePilot].name;
      const amPilot = s.activePilot === localKey;
      this._setText('tbK', this.tb.kicker, `ROUND ${s.round} OF ${s.totalRounds}`);
      this._setText(
        'tbT',
        this.tb.title,
        amPilot ? 'YOUR TURN — FLY APPROACH' : `WATCHING ${pilotName.toUpperCase()}`
      );
      this._setText(
        'tbS',
        this.tb.sub,
        `${formatCondLabel(s.roundCond)}${amPilot ? ' · One attempt' : ' · Move freely on ground!'}`
      );
      this._setText('tbC', this.tb.count, String(Math.max(1, Math.ceil(s.countdown))));
    }

    // Turn Summary & Handoff Overlay
    const showSummary = s.mode === 'turn' && s.phase === 'turn_summary' && s.lastTurnResult;
    this.summaryBackdrop.classList.toggle('visible', Boolean(showSummary));
    if (showSummary) {
      const r = s.lastTurnResult;
      const nextIsFinal = s.turnHalf === 1 && s.round >= s.totalRounds;
      const nextName =
        s.turnHalf === 0
          ? s.players[s.firstPilot === 'host' ? 'guest' : 'host'].name
          : s.players[s.firstPilot].name;
      this._setText('sumK', this.sum.kicker, `ROUND ${r.round} OF ${s.totalRounds} · TURN COMPLETE`);
      this._setText('sumT', this.sum.title, `${r.pilotName} — ${r.dnf ? 'Time Out' : 'Touchdown'}`);
      this._setText('sumSc', this.sum.score, `${r.score}/100`);
      this._setText('sumB', this.sum.badge, r.grade);
      this._setClass('sumBC', this.sum.badge, `grade-badge grade-${r.gradeKey}`);
      this._setText('sumSub', this.sum.sub, r.subtitle || '');
      this._setText('sumSink', this.sum.sink, r.dnf ? '—' : `-${r.sinkFpm ?? 0} FPM`);
      this._setText('sumSpd', this.sum.spd, r.dnf ? '—' : `${r.speedKts ?? 0} KT`);
      this._setText(
        'sumOff',
        this.sum.off,
        r.dnf
          ? '—'
          : r.centerlineOffsetM === 0
          ? '0.0 m'
          : `${Math.abs(r.centerlineOffsetM || 0).toFixed(1)} m ${r.centerlineOffsetM < 0 ? 'L' : 'R'}`
      );
      this._setText(
        'sumRoll',
        this.sum.roll,
        r.dnf
          ? 'DNF'
          : `${r.tdzLabel || 'ZONE'} · ${(r.rolloutDistM ?? 0).toLocaleString()} m`
      );

      const mapX = (distM) => 10 + (Math.max(0, Math.min(3000, distM)) / 3000) * 360;
      const mapY = (offsetM) => 34 + (Math.max(-22, Math.min(22, offsetM)) / 22.5) * 22;
      const tdX = mapX(r.thresholdDistM ?? 300);
      const tdY = mapY(r.centerlineOffsetM ?? 0);
      const stopDist = r.stopZ !== undefined ? -r.stopZ : (r.thresholdDistM ?? 300) + (r.rolloutDistM || 0);
      const stopX = mapX(stopDist);
      const stopY = mapY(r.stopX ?? r.centerlineOffsetM ?? 0);
      this.sum.tdDot.setAttribute('cx', tdX.toFixed(1));
      this.sum.tdDot.setAttribute('cy', tdY.toFixed(1));
      this.sum.tdDot.setAttribute('fill', r.grade === 'CRASH' || r.dnf ? '#f87171' : r.onRunway ? '#4ade80' : '#fbbf24');
      this.sum.stopDot.setAttribute('cx', stopX.toFixed(1));
      this.sum.stopDot.setAttribute('cy', stopY.toFixed(1));
      this.sum.rollLine.setAttribute('x1', tdX.toFixed(1));
      this.sum.rollLine.setAttribute('y1', tdY.toFixed(1));
      this.sum.rollLine.setAttribute('x2', stopX.toFixed(1));
      this.sum.rollLine.setAttribute('y2', stopY.toFixed(1));

      this._setText('sumHN', this.sum.hName, s.players.host.name);
      this._setText('sumHT', this.sum.hTotal, `${s.players.host.totalScore} pts`);
      this._setText('sumGN', this.sum.gName, s.players.guest.name);
      this._setText('sumGT', this.sum.gTotal, `${s.players.guest.totalScore} pts`);

      const secs = Math.max(1, Math.ceil(s.countdown));
      this._setText(
        'sumNext',
        this.sum.nextText,
        nextIsFinal ? `FINAL RESULTS IN ${secs}s` : `UP NEXT: ${nextName.toUpperCase()} IN ${secs}s`
      );
      this.sum.nextBtn.textContent = nextIsFinal ? 'See Final Results' : `Start ${nextName}'s Turn`;
    }

    // Match Podium Overlay
    const showPodium = s.mode === 'turn' && s.phase === 'match_over' && s.winner;
    this.podiumBackdrop.classList.toggle('visible', Boolean(showPodium));
    if (showPodium) {
      const w = s.winner;
      const headline = w.key === 'tie' ? 'DRAW!' : `${w.name.toUpperCase()} WINS!`;
      this._setText('podT', this.pod.title, headline);
      this._setText('podS', this.pod.score, `${w.hostTotal} vs ${w.guestTotal} PTS`);
      this.pod.tie.hidden = !w.tiebreakReason;
      this._setText('podTie', this.pod.tie, w.tiebreakReason || '');
      this._setText('podHC', this.pod.hCol, s.players.host.name);
      this._setText('podGC', this.pod.gCol, s.players.guest.name);

      let rowsHtml = '';
      for (let i = 0; i < s.totalRounds; i++) {
        const hr = s.players.host.rounds[i];
        const gr = s.players.guest.rounds[i];
        rowsHtml += `<tr>
          <td>R${i + 1}</td>
          <td>${hr ? `<strong>${hr.score}</strong> <small>${esc(hr.grade)}</small>` : '—'}</td>
          <td>${gr ? `<strong>${gr.score}</strong> <small>${esc(gr.grade)}</small>` : '—'}</td>
        </tr>`;
      }
      this._setHtml('podRows', this.pod.rows, rowsHtml);
      this.pod.rematch.textContent = isHost ? 'Rematch' : 'Request Rematch';
      this.pod.lobby.hidden = !isHost;
    }
  }

  _renderPips(player, totalRounds, mode) {
    if (mode !== 'turn') return '';
    let out = '';
    for (let i = 0; i < totalRounds; i++) {
      const r = player.rounds[i];
      out += `<span class="mp-pip${r ? '' : ' empty'}">${r ? r.score : '–'}</span>`;
    }
    return out;
  }

  setPipVisible(show, isOpen, { title, modeLabel } = {}) {
    if (!show) {
      this.pipFrame.hidden = true;
      this.pipMiniBtn.hidden = true;
      return;
    }
    this.pipFrame.hidden = !isOpen;
    this.pipMiniBtn.hidden = isOpen;
    if (title) this._setText('pipTitle', this.pip.label, title);
    if (modeLabel) {
      this._setText('pipMode', this.pip.mode, modeLabel);
      this.pip.mode.hidden = false;
    } else {
      this.pip.mode.hidden = true;
    }
  }

  updatePipTelemetry(text) {
    if (this.pipFrame.hidden) return;
    this._setText('pipTele', this.pip.tele, text);
  }

  getPipViewportRect() {
    if (this.pipFrame.hidden) return null;
    return this.pip.viewport.getBoundingClientRect();
  }

  updatePlaneMarker(opts) {
    this.updateTargetMarker(opts);
  }

  updateTargetMarker({
    visible,
    variant = 'pilot',
    onScreen,
    x,
    y,
    angleRad,
    callsign,
    status,
    distText,
    altText,
    onGround
  }) {
    if (!visible) {
      this.planeMarker.hidden = true;
      return;
    }
    this.planeMarker.hidden = false;
    this.pm.on.hidden = !onScreen;
    this.pm.off.hidden = onScreen;
    this.planeMarker.classList.toggle('ground', Boolean(onGround) && variant === 'pilot');
    this.planeMarker.classList.toggle('spotter-target', variant === 'spotter');

    const title = status ? `${callsign || 'PEER'} · ${status}` : (callsign || 'PEER');
    const meta = altText ? `${distText} · ${altText}` : distText;

    if (onScreen) {
      this.pm.on.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      this._setText('pmName', this.pm.name, title);
      this._setText('pmMeta', this.pm.meta, meta);
    } else {
      this.pm.off.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      const deg = ((angleRad * 180) / Math.PI + 90).toFixed(1);
      this.pm.arrow.style.transform = `rotate(${deg}deg)`;
      this._setText('pmOff', this.pm.offText, `${title} · ${distText}`);
    }
  }

  setSpotterMode(active) {
    this.spotterDock.classList.toggle('visible', active);
    if (!active) {
      this.planeMarker.hidden = true;
    }
  }

  setTrackActive(active) {
    this.btnTrack.classList.toggle('active', active);
  }

  showReaction(sender, label) {
    this.reactToast.innerHTML = `<span class="mp-rx-from">${esc(sender)}</span> <span class="mp-rx-text">${esc(label)}</span>`;
    this.reactToast.classList.add('visible');
    this.reactionTimer = 3.0;
  }

  tick(dt) {
    if (this.reactionTimer > 0) {
      this.reactionTimer -= dt;
      if (this.reactionTimer <= 0) {
        this.reactToast.classList.remove('visible');
      }
    }
  }

  _setText(key, el, val) {
    if (this._cache[key] === val) return;
    this._cache[key] = val;
    el.textContent = val;
  }

  _setHtml(key, el, val) {
    if (this._cache[key] === val) return;
    this._cache[key] = val;
    el.innerHTML = val;
  }

  _setClass(key, el, val) {
    if (this._cache[key] === val) return;
    this._cache[key] = val;
    el.className = val;
  }
}
