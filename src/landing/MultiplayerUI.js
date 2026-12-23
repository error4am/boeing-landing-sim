import { SPOTTER_VANTAGES } from './SpotterController.js';

const REACTIONS = [
  { id: 'butter', label: 'Butter!' },
  { id: 'flare', label: 'Nice Flare' },
  { id: 'hard', label: 'Hard!' },
  { id: 'goaround', label: 'Go Around' }
];

/**
 * Multiplayer UI overlay:
 * - Room Modal (create room, copy invite URL, join by code, swap roles, leave)
 * - Compact 2-Player Scoreboard (role badges, attempts, best landing grade + FPM)
 * - Ground Spotter Dock (vantages 1–4, Auto-Track [T], quick reactions)
 * - Floating Reaction Toast
 */
export class MultiplayerUI {
  constructor(parent, callbacks) {
    this.cb = callbacks;
    this.reactionTimer = 0;

    // ── Room Modal ──
    this.modalBackdrop = document.createElement('div');
    this.modalBackdrop.className = 'mp-backdrop';
    this.modalBackdrop.innerHTML = `
      <div class="mp-modal" role="dialog" aria-modal="true" aria-label="Two-player multiplayer room">
        <div class="mp-modal-header">
          <h2>2-Player Landing Room</h2>
          <button type="button" class="mp-close" data-mp="close" aria-label="Close">&times;</button>
        </div>
        <p class="mp-sub">Create a room and share the link with a friend. One flies the Boeing while the other roams freely on the ground watching!</p>

        <div data-mp="lobby">
          <label class="mp-field">
            <span>Your Callsign</span>
            <input type="text" data-mp="name" maxlength="16" value="Captain" placeholder="Captain" />
          </label>
          <div class="mp-row">
            <button type="button" class="mp-btn mp-btn-primary" data-mp="create">Create Room</button>
          </div>
          <div class="mp-divider"><span>or join a friend</span></div>
          <div class="mp-row">
            <input type="text" data-mp="codeInput" maxlength="8" placeholder="ROOM CODE" class="mp-code-input" />
            <button type="button" class="mp-btn" data-mp="join">Join</button>
          </div>
        </div>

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
            <button type="button" class="mp-btn mp-btn-sm" data-mp="copy">Copy Link</button>
          </div>
          <div class="mp-link-box" data-mp="inviteUrl"></div>
          <div class="mp-row mp-active-actions">
            <button type="button" class="mp-btn mp-btn-primary" data-mp="swap">Swap Roles</button>
            <button type="button" class="mp-btn mp-btn-danger" data-mp="leave">Leave Room</button>
          </div>
        </div>
      </div>
    `;
    parent.appendChild(this.modalBackdrop);

    // ── Compact 2-Player Scoreboard (visible only when in a room) ──
    this.scoreboard = document.createElement('div');
    this.scoreboard.className = 'mp-scoreboard';
    this.scoreboard.innerHTML = `
      <div class="mp-sb-row" data-sb="local">
        <span class="mp-role-tag" data-sb="lRole">PILOT</span>
        <span class="mp-sb-name" data-sb="lName">You</span>
        <span class="mp-sb-best" data-sb="lBest">—</span>
      </div>
      <div class="mp-sb-row" data-sb="peer">
        <span class="mp-role-tag spotter" data-sb="pRole">SPOTTER</span>
        <span class="mp-sb-name" data-sb="pName">Waiting...</span>
        <span class="mp-sb-best" data-sb="pBest">—</span>
      </div>
    `;
    parent.appendChild(this.scoreboard);

    // ── Ground Spotter Dock (visible only in Spotter role) ──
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
        <button type="button" class="dock-btn active" data-mp="track"><kbd>T</kbd>Track Plane</button>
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
    this.modalBackdrop.querySelectorAll('[data-mp]').forEach((el) => {
      this.els[el.dataset.mp] = el;
    });
    this.sb = {};
    this.scoreboard.querySelectorAll('[data-sb]').forEach((el) => {
      this.sb[el.dataset.sb] = el;
    });
    this.btnTrack = this.spotterDock.querySelector('[data-mp="track"]');

    // Bind events
    this.els.close.addEventListener('click', () => this.hideModal());
    this.modalBackdrop.addEventListener('click', (e) => {
      if (e.target === this.modalBackdrop) this.hideModal();
    });
    this.els.create.addEventListener('click', () => {
      this.cb.onCreateRoom(this.els.name.value);
    });
    this.els.join.addEventListener('click', () => {
      this.cb.onJoinRoom(this.els.codeInput.value, this.els.name.value);
    });
    this.els.codeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.cb.onJoinRoom(this.els.codeInput.value, this.els.name.value);
    });
    this.els.copy.addEventListener('click', async () => {
      const url = this.els.inviteUrl.textContent;
      try {
        await navigator.clipboard.writeText(url);
      } catch {
        // Fallback selection copy
        const range = document.createRange();
        range.selectNodeContents(this.els.inviteUrl);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
      this.els.copy.textContent = 'Copied!';
      setTimeout(() => {
        this.els.copy.textContent = 'Copy Link';
      }, 1500);
    });
    this.els.swap.addEventListener('click', () => {
      this.cb.onSwapRoles();
      this.hideModal();
    });
    this.els.leave.addEventListener('click', () => {
      this.cb.onLeaveRoom();
    });

    this.spotterDock.querySelectorAll('[data-vantage]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.cb.onVantage(Number(btn.dataset.vantage));
      });
    });
    this.btnTrack.addEventListener('click', () => {
      this.cb.onToggleTrack();
    });
    this.spotterDock.querySelectorAll('[data-react]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rx = REACTIONS.find((r) => r.id === btn.dataset.react);
        if (rx) this.cb.onReaction(rx);
      });
    });
  }

  get callsign() {
    return this.els.name.value.trim() || 'Player';
  }

  setCallsign(val) {
    this.els.name.value = val;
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

  setRoomState({ inRoom, code, inviteUrl, statusText, statusState, connected }) {
    this.els.lobby.hidden = inRoom;
    this.els.active.hidden = !inRoom;
    this.els.status.textContent = statusText || '';
    this.els.dot.className = `mp-dot ${statusState || 'idle'}`;
    this.els.roomCode.textContent = code || '------';
    this.els.inviteUrl.textContent = inviteUrl || '';
    this.els.swap.disabled = !connected;
    this.scoreboard.classList.toggle('visible', inRoom);
  }

  setSpotterMode(active) {
    this.spotterDock.classList.toggle('visible', active);
  }

  setTrackActive(active) {
    this.btnTrack.classList.toggle('active', active);
  }

  updateScoreboard({ localName, localRole, localBest, peerName, peerRole, peerBest, connected }) {
    this.sb.lName.textContent = localName || 'You';
    this.sb.lRole.textContent = localRole === 'pilot' ? 'PILOT' : 'SPOTTER';
    this.sb.lRole.className = `mp-role-tag ${localRole === 'spotter' ? 'spotter' : ''}`;
    this.sb.lBest.textContent = localBest ? `${localBest.grade} ${localBest.sinkFpm}` : '—';

    this.sb.pName.textContent = connected ? peerName : 'Waiting...';
    this.sb.pRole.textContent = peerRole === 'pilot' ? 'PILOT' : 'SPOTTER';
    this.sb.pRole.className = `mp-role-tag ${peerRole === 'spotter' ? 'spotter' : ''}`;
    this.sb.pBest.textContent = peerBest ? `${peerBest.grade} ${peerBest.sinkFpm}` : '—';
  }

  showReaction(sender, label) {
    this.reactToast.innerHTML = `<span class="mp-rx-from">${sender}</span> <span class="mp-rx-text">${label}</span>`;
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
}
