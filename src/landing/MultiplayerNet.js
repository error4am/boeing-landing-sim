import Peer from 'peerjs';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(len = 6) {
  let out = '';
  for (let i = 0; i < len; i++) {
    out += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return out;
}

export function buildInviteUrl(code) {
  const url = new URL(window.location.href);
  url.searchParams.set('room', code.toUpperCase());
  return url.toString();
}

/**
 * Dual-transport 2-player networking layer:
 * - PeerJS WebRTC DataChannel (cross-network / remote friend via shareable link)
 * - Same-browser BroadcastChannel (instant <10 ms handshake between local tabs)
 *
 * Whichever transport completes the hello/welcome handshake first becomes the
 * active transport so zero duplicate messages are ever emitted.
 */
export class MultiplayerNet {
  constructor() {
    this.roomCode = '';
    this.isHost = false;
    this.localName = 'Pilot';
    this.peerName = '';
    this.connected = false;
    this.inRoom = false;

    this.activeTransport = null; // 'bc' | 'rtc' | null
    this.peer = null;
    this.conn = null;
    this.bc = null;
    this._localSessionId = Math.random().toString(36).slice(2, 10);
    this._helloTimer = null;

    // Callbacks
    this.onStatus = null; // (text, state: 'idle' | 'waiting' | 'connected' | 'error') => void
    this.onPeerConnected = null; // ({ name, isHost, transport }) => void
    this.onPeerDisconnected = null; // () => void
    this.onMessage = null; // (type, payload) => void
  }

  _emitStatus(text, state = 'waiting') {
    if (this.onStatus) this.onStatus(text, state);
  }

  _setUrlRoom(code) {
    try {
      const url = new URL(window.location.href);
      if (code) url.searchParams.set('room', code);
      else url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
    } catch {
      // Ignore if history API unavailable
    }
  }

  setLocalName(name) {
    this.localName = (name || (this.isHost ? 'Captain' : 'Spotter')).trim().slice(0, 16) || 'Player';
    return this.localName;
  }

  createRoom(name) {
    this.leave();
    this.localName = (name || 'Captain').trim().slice(0, 18) || 'Captain';
    this.roomCode = generateRoomCode(6);
    this.isHost = true;
    this.inRoom = true;
    this.connected = false;
    this.activeTransport = null;
    this._setUrlRoom(this.roomCode);

    this._emitStatus(`Waiting for friend in ${this.roomCode}...`, 'waiting');
    this._startBroadcastChannel();
    this._startPeerHost();

    return {
      code: this.roomCode,
      inviteUrl: buildInviteUrl(this.roomCode)
    };
  }

  joinRoom(rawCode, name) {
    const code = (rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 4) {
      this._emitStatus('Invalid room code.', 'error');
      return false;
    }

    this.leave();
    this.localName = (name || 'Spotter').trim().slice(0, 18) || 'Spotter';
    this.roomCode = code;
    this.isHost = false;
    this.inRoom = true;
    this.connected = false;
    this.activeTransport = null;
    this._setUrlRoom(this.roomCode);

    this._emitStatus(`Joining room ${this.roomCode}...`, 'waiting');
    this._startBroadcastChannel();
    this._startPeerGuest();

    // Broadcast hello periodically until handshake completes
    this._sendBcRaw('hello', { name: this.localName, sid: this._localSessionId });
    this._helloTimer = setInterval(() => {
      if (this.connected) {
        clearInterval(this._helloTimer);
        this._helloTimer = null;
        return;
      }
      this._sendBcRaw('hello', { name: this.localName, sid: this._localSessionId });
    }, 600);

    return true;
  }

  _startBroadcastChannel() {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      this.bc = new BroadcastChannel(`b737land-${this.roomCode}`);
      this.bc.onmessage = (ev) => {
        const msg = ev.data;
        if (!msg || msg.sid === this._localSessionId) return;
        this._handleIncoming('bc', msg.t, msg.p);
      };
    } catch {
      this.bc = null;
    }
  }

  _sendBcRaw(type, payload) {
    if (!this.bc) return;
    try {
      this.bc.postMessage({ sid: this._localSessionId, t: type, p: payload });
    } catch {
      // Ignore closed channel errors
    }
  }

  _peerConfig() {
    return {
      debug: 0,
      config: {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' }
        ]
      }
    };
  }

  _startPeerHost() {
    try {
      this.peer = new Peer(`b737land-${this.roomCode}`, this._peerConfig());
      this.peer.on('open', () => {
        if (!this.connected) {
          this._emitStatus(`Room ${this.roomCode} live — share invite link`, 'waiting');
        }
      });
      this.peer.on('connection', (conn) => {
        if (this.connected && this.activeTransport === 'bc') {
          conn.close();
          return;
        }
        this._wireRtcConnection(conn);
      });
      this.peer.on('error', () => {
        // Same-browser BroadcastChannel remains available even if public signaling is unreachable
        if (!this.connected) {
          this._emitStatus(`Room ${this.roomCode} ready (local link active)`, 'waiting');
        }
      });
    } catch {
      // Fallback seamlessly to BroadcastChannel
    }
  }

  _startPeerGuest() {
    try {
      this.peer = new Peer(this._peerConfig());
      this.peer.on('open', () => {
        if (this.connected) return;
        const conn = this.peer.connect(`b737land-${this.roomCode}`, { reliable: true });
        this._wireRtcConnection(conn);
      });
      this.peer.on('error', () => {
        if (!this.connected) {
          this._emitStatus(`Connecting to ${this.roomCode}...`, 'waiting');
        }
      });
    } catch {
      // BroadcastChannel handles local tabs
    }
  }

  _wireRtcConnection(conn) {
    this.conn = conn;
    conn.on('open', () => {
      if (!this.isHost && !this.connected) {
        conn.send({ t: 'hello', p: { name: this.localName, sid: this._localSessionId } });
      }
    });
    conn.on('data', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      this._handleIncoming('rtc', msg.t, msg.p);
    });
    conn.on('close', () => {
      if (this.activeTransport === 'rtc') {
        this._handleDisconnect();
      }
    });
    conn.on('error', () => {
      if (this.activeTransport === 'rtc') {
        this._handleDisconnect();
      }
    });
  }

  _handleIncoming(transport, type, payload) {
    // Handshake: guest sends 'hello', host replies 'welcome'
    if (type === 'hello' && this.isHost) {
      if (this.connected && this.activeTransport !== transport) return;
      this.activeTransport = transport;
      this.connected = true;
      this.peerName = (payload?.name || 'Friend').slice(0, 18);
      this._sendOnTransport(transport, 'welcome', { name: this.localName });
      this._emitStatus(`Connected: ${this.peerName}`, 'connected');
      if (this.onPeerConnected) {
        this.onPeerConnected({ name: this.peerName, isHost: true, transport });
      }
      return;
    }

    if (type === 'welcome' && !this.isHost) {
      if (this.connected && this.activeTransport !== transport) return;
      this.activeTransport = transport;
      this.connected = true;
      this.peerName = (payload?.name || 'Host').slice(0, 18);
      if (this._helloTimer) {
        clearInterval(this._helloTimer);
        this._helloTimer = null;
      }
      this._emitStatus(`Connected: ${this.peerName}`, 'connected');
      if (this.onPeerConnected) {
        this.onPeerConnected({ name: this.peerName, isHost: false, transport });
      }
      return;
    }

    if (type === 'bye') {
      if (this.activeTransport === transport) {
        this._handleDisconnect();
      }
      return;
    }

    // Ignore packets from the inactive duplicate transport
    if (this.activeTransport && transport !== this.activeTransport) return;

    if (this.onMessage) {
      this.onMessage(type, payload);
    }
  }

  _handleDisconnect() {
    if (!this.connected) return;
    this.connected = false;
    this.activeTransport = null;
    this.peerName = '';
    this._emitStatus(this.isHost ? `Friend left — waiting in ${this.roomCode}...` : 'Disconnected from host.', 'waiting');
    if (this.onPeerDisconnected) {
      this.onPeerDisconnected();
    }
  }

  _sendOnTransport(transport, type, payload) {
    if (transport === 'bc') {
      this._sendBcRaw(type, payload);
    } else if (transport === 'rtc' && this.conn && this.conn.open) {
      try {
        this.conn.send({ t: type, p: payload });
      } catch {
        // Ignore transient channel errors
      }
    }
  }

  send(type, payload) {
    if (!this.connected || !this.activeTransport) return;
    this._sendOnTransport(this.activeTransport, type, payload);
  }

  leave() {
    if (this.connected) {
      this.send('bye', {});
    }
    if (this._helloTimer) {
      clearInterval(this._helloTimer);
      this._helloTimer = null;
    }
    if (this.conn) {
      try {
        this.conn.close();
      } catch {
        // ignore
      }
      this.conn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
    if (this.bc) {
      try {
        this.bc.close();
      } catch {
        // ignore
      }
      this.bc = null;
    }

    this.connected = false;
    this.inRoom = false;
    this.activeTransport = null;
    this.roomCode = '';
    this.peerName = '';
    this._setUrlRoom(null);
    this._emitStatus('Solo mode', 'idle');
  }
}
