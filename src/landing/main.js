import * as THREE from 'three';
import './styles.css';
import { LandingWorld, ENVIRONMENT_PRESETS, getTerrainSeed } from './World.js';
import { BoeingAircraft } from './BoeingAircraft.js';
import { BoeingPhysics } from './BoeingPhysics.js';
import { CameraRig } from './CameraRig.js';
import { LandingAudio } from './LandingAudio.js';
import { LandingHUD } from './LandingHUD.js';
import { MultiplayerNet, buildInviteUrl } from './MultiplayerNet.js';
import { SpotterController } from './SpotterController.js';
import { SpotterAvatar } from './SpotterAvatar.js';
import { MultiplayerUI } from './MultiplayerUI.js';
import { MatchManager } from './MatchManager.js';
import { GameMenu, saveLandingRecord } from './GameMenu.js';

const app = document.getElementById('app');

const nativeDpr = window.devicePixelRatio || 1;
const minDpr = 0.85;
const maxDpr = Math.min(nativeDpr, 1.75);
let currentDpr = Math.min(nativeDpr, 1.5);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(currentDpr);
renderer.setSize(Math.max(1, window.innerWidth), Math.max(1, window.innerHeight), false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.domElement.id = 'landing-canvas';
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, 0.5, 14500);
const pipCamera = new THREE.PerspectiveCamera(42, 300 / 176, 0.5, 14500);

const world = new LandingWorld(scene);
world.buildEnvironmentMap(renderer);
world.setViewportScale(window.innerHeight, currentDpr, camera.fov);

const aircraft = new BoeingAircraft(scene);
const physics = new BoeingPhysics();
const cameraRig = new CameraRig(camera, renderer.domElement);
const spotter = new SpotterController(camera, renderer.domElement);
const spotterAvatar = new SpotterAvatar(scene);
const audio = new LandingAudio();
const net = new MultiplayerNet();
const match = new MatchManager();

// App & multiplayer state
let appState = 'menu'; // 'menu' | 'playing' | 'paused'
let localRole = 'pilot'; // 'pilot' | 'spotter'
let planeSendAccum = 0;
let spotterSendAccum = 0;
let matchSyncAccum = 0;
let sentRolloutComplete = false;
let sentTurnCompleteKey = '';
let lastTurnKey = '';
let lastPhase = 'lobby';
let currentEnvId = 'golden';

// Picture-in-Picture (PiP) state
const SPOTTER_PIP_MODES = ['TRACK', 'CHASE', 'NOSE'];
let pipOpen = true;
let pipModeIdx = 0;

// Reusable scratch vectors (zero per-frame GC allocations)
const _markerVec = new THREE.Vector3();
const _pipOffset = new THREE.Vector3();
const _pipTarget = new THREE.Vector3();
const _spotterPos = new THREE.Vector3(42, 2, -220);
let spotterMoving = false;
let spotterYaw = Math.PI;

// Smoothly interpolated remote aircraft state (used when localRole === 'spotter')
const remotePlane = {
  position: new THREE.Vector3(0, 112.7, 1850),
  targetPos: new THREE.Vector3(0, 112.7, 1850),
  velocity: new THREE.Vector3(0, -3.82, -72.9),
  quaternion: new THREE.Quaternion(),
  targetQuat: new THREE.Quaternion(),
  engineN1: 46,
  reverseRatio: 0,
  flapAngleDeg: 30,
  spoilersDeployed: 0,
  rollInput: 0,
  pitchInput: 0,
  yawInput: 0,
  gearExtension: 1,
  noseSteerRad: 0,
  noseCompression: 0,
  leftMainCompression: 0,
  rightMainCompression: 0,
  onGround: false,
  groundSpeedMps: 73,
  wingFlex: 0.032,
  hud: physics.getHudSnapshot(),
  lastRecvTime: 0
};

function isInActiveMatch() {
  return net.inRoom && match.state.phase !== 'lobby';
}

function isCompetitiveTurn() {
  return isInActiveMatch() && match.state.mode === 'turn';
}

function broadcastMatchState() {
  if (net.isHost && net.connected) {
    net.send('match_state', match.serialize());
  }
}

function setAppState(next) {
  appState = next;
  hud.setVisible(next !== 'menu');
  menu.setState(next, { isSpotter: localRole === 'spotter' });
  if (next === 'menu') {
    mpUI.setSpotterMode(false);
    mpUI.setPipVisible(false, false);
    mpUI.updatePlaneMarker({ visible: false });
  } else {
    mpUI.setSpotterMode(localRole === 'spotter');
  }
}

function syncRoomUI() {
  hud.setRoomButtonState(net.connected, net.inRoom);
  if (!net.inRoom) return;
  mpUI.setRoomState({
    inRoom: net.inRoom,
    code: net.roomCode,
    inviteUrl: buildInviteUrl(net.roomCode),
    statusText: net.connected
      ? `Connected: ${net.peerName}`
      : net.isHost
      ? `Waiting for friend in ${net.roomCode}...`
      : `Connecting to ${net.roomCode}...`,
    statusState: net.connected ? 'connected' : 'waiting',
    connected: net.connected,
    isHost: net.isHost
  });
  mpUI.syncLobbyMatch(match.state, {
    connected: net.connected,
    isHost: net.isHost,
    localName: net.localName
  });
}

function applyEnvironment(envId, broadcast = true) {
  currentEnvId = world.setEnvironment(envId, renderer);
  camera.far = currentEnvId === 'rain' ? 6200 : 14500;
  camera.updateProjectionMatrix();
  aircraft.setEnvironmentMode(currentEnvId);
  physics.setWetRunway(currentEnvId === 'rain');
  audio.setRainActive(currentEnvId === 'rain');
  hud.setEnvLabel(currentEnvId);
  menu.syncSettings({ envId: currentEnvId });
  if (broadcast && net.connected && !isCompetitiveTurn()) {
    net.send('env', { envId: currentEnvId });
  }
}

function cycleEnvironment() {
  const ids = ENVIRONMENT_PRESETS.map((e) => e.id);
  const idx = ids.indexOf(currentEnvId);
  const next = ids[(idx + 1) % ids.length];
  applyEnvironment(next, true);
}

function applyRole(role) {
  localRole = role;
  hud.setControlMode(role);
  hud.hideOverlays();
  mpUI.hideModal();
  if (appState !== 'menu') {
    menu.setState('playing', { isSpotter: role === 'spotter' });
  }
  mpUI.setSpotterMode(appState !== 'menu' && role === 'spotter');
  sentRolloutComplete = false;
  spotterMoving = false;

  if (role === 'spotter') {
    spotter.enable();
    spotterAvatar.setVisible(false);
    remotePlane.position.copy(physics.position);
    remotePlane.targetPos.copy(physics.position);
    remotePlane.quaternion.copy(physics.quaternion);
    remotePlane.targetQuat.copy(physics.quaternion);
    remotePlane.hud = {
      ...physics.getHudSnapshot(),
      rolloutComplete: false,
      crashed: false,
      touchdownRecord: null
    };
    remotePlane.lastRecvTime = 0;
    pipModeIdx = 0;
  } else {
    spotter.disable();
    cameraRig.resetOrbit();
    spotterAvatar.setVisible(net.connected);
    spotterAvatar.setName(net.peerName || 'SPOTTER');
    physics.resetToApproach();
    aircraft.clearSmoke();
    audio.resetCallouts();
  }
}

function applyMatchState() {
  const s = match.state;

  // Keep terrain seed synced across both players
  if (typeof s.terrainSeed === 'number' && s.terrainSeed !== getTerrainSeed()) {
    world.rebuildTerrain(s.terrainSeed);
    menu.setTerrainSeed(s.terrainSeed);
  }

  if (s.phase === 'lobby') {
    lastPhase = 'lobby';
    lastTurnKey = '';
    sentTurnCompleteKey = '';
    setAppState('menu');
    syncRoomUI();
    if (net.inRoom) mpUI.showModal();
    mpUI.updateMatchHUD(s, { isHost: net.isHost, connected: net.connected, inMatch: false });
    return;
  }

  // Active match phases: turn_intro | flying | turn_summary | match_over
  mpUI.hideModal();
  hud.hideOverlays();
  const wasLobby = lastPhase === 'lobby';
  const nextTurnKey = match.getTurnKey();
  const turnChanged = nextTurnKey !== lastTurnKey || wasLobby;
  lastTurnKey = nextTurnKey;
  lastPhase = s.phase;

  if (wasLobby) {
    pipOpen = true;
  }

  if (turnChanged) {
    sentTurnCompleteKey = '';
    const cond = s.roundCond || { approachId: s.approachId, windIndex: s.windIndex, envId: s.envId };
    physics.setApproachPreset(cond.approachId || 'short');
    physics.setWindIndex(typeof cond.windIndex === 'number' ? cond.windIndex : 1);
    hud.setWindLabel(physics.windPreset);
    applyEnvironment(cond.envId || 'golden', false);

    const nextRole = match.getLocalRole(net.isHost);
    applyRole(nextRole);
    if (nextRole === 'pilot' && net.connected) {
      net.send('reset', { seed: getTerrainSeed() });
    }
  }

  if (appState !== 'playing') {
    setAppState('playing');
  }

  syncRoomUI();
  mpUI.updateMatchHUD(s, { isHost: net.isHost, connected: net.connected, inMatch: true });
}

function resetApproach(broadcast = true) {
  if (localRole !== 'pilot') return;
  if (isCompetitiveTurn()) return; // Locked during scored turns
  physics.resetToApproach();
  aircraft.clearSmoke();
  cameraRig.resetOrbit();
  audio.resetCallouts();
  hud.hideOverlays();
  if (broadcast && net.connected) {
    net.send('reset', { seed: getTerrainSeed() });
  }
}

function swapFreePlayRoles(broadcast = true) {
  if (!net.connected || isCompetitiveTurn()) return;
  hud.hideOverlays();
  mpUI.hideModal();
  if (net.isHost) {
    match.swapFreePlayPilot();
    broadcastMatchState();
    applyMatchState();
  } else if (broadcast) {
    net.send('req_swap', {});
  }
}

function leaveRoomToMenu() {
  net.leave();
  match.resetToLobby({
    hostName: mpUI.callsign,
    guestName: 'Spotter',
    terrainSeed: getTerrainSeed(),
    approachId: menu.selectedApproach,
    windIndex: physics.windIndex,
    envId: currentEnvId
  });
  lastPhase = 'lobby';
  lastTurnKey = '';
  sentTurnCompleteKey = '';
  spotterAvatar.setVisible(false);
  mpUI.clearInviteMode();
  mpUI.setRoomState({ inRoom: false, connected: false, statusText: 'Solo mode', statusState: 'idle', isHost: false });
  mpUI.updateMatchHUD(match.state, { isHost: false, connected: false, inMatch: false });
  mpUI.hideModal();
  applyRole('pilot');
  setAppState('menu');
  hud.setRoomButtonState(false, false);
}

const hud = new LandingHUD(app, {
  onReset: () => resetApproach(true),
  onCycleCamera: () => {
    if (localRole === 'pilot') {
      const mode = cameraRig.cycleMode();
      hud.setCameraLabel(mode);
      menu.syncSettings({ cameraMode: mode });
    }
  },
  onToggleMute: () => {
    audio.unlock();
    hud.setMuteLabel(audio.toggleMute());
  },
  onCycleEnv: () => cycleEnvironment(),
  onCycleWind: () => {
    if (localRole !== 'pilot' || isCompetitiveTurn()) return;
    const preset = physics.cycleWind();
    hud.setWindLabel(preset);
    menu.syncSettings({ windIndex: physics.windIndex });
    if (net.connected) net.send('wind', { index: physics.windIndex });
  },
  onToggleRoom: () => {
    mpUI.toggleModal();
  },
  onSwapRoles: () => {
    if (isCompetitiveTurn() && match.state.phase === 'turn_summary') {
      if (net.isHost) {
        match.advanceFromSummary();
        broadcastMatchState();
        applyMatchState();
      } else {
        net.send('req_next_turn', {});
      }
      return;
    }
    swapFreePlayRoles(true);
  },
  onOpenMenu: (goHome = false) => {
    if (goHome) {
      if (net.inRoom) leaveRoomToMenu();
      else {
        applyRole('pilot');
        setAppState('menu');
      }
    } else {
      setAppState(appState === 'paused' ? 'playing' : 'paused');
    }
  }
});
hud.setWindLabel(physics.windPreset);

const menu = new GameMenu(app, {
  onSelectApproach: (id, restartNow = false) => {
    physics.setApproachPreset(id);
    physics.resetToApproach();
    aircraft.clearSmoke();
    if (restartNow && appState === 'paused') {
      hud.hideOverlays();
      audio.resetCallouts();
    }
  },
  onSelectWind: (idx) => {
    const preset = physics.setWindIndex(idx);
    hud.setWindLabel(preset);
  },
  onSelectEnv: (envId) => {
    applyEnvironment(envId, false);
  },
  onSelectCamera: (mode) => {
    cameraRig.setModeByName(mode);
    hud.setCameraLabel(mode);
  },
  onRandomizeTerrain: () => {
    const nextSeed = 1000 + Math.floor(Math.random() * 8999);
    world.rebuildTerrain(nextSeed);
    menu.setTerrainSeed(nextSeed);
    if (net.inRoom && net.isHost && match.state.phase === 'lobby') {
      match.updateConfig({ terrainSeed: nextSeed });
      broadcastMatchState();
    }
  },
  onPlaySolo: () => {
    audio.unlock();
    if (net.inRoom) leaveRoomToMenu();
    applyRole('pilot');
    cameraRig.setModeByName(menu.selectedCamera);
    hud.setCameraLabel(menu.selectedCamera);
    setAppState('playing');
  },
  onOpenMultiplayer: () => {
    audio.unlock();
    mpUI.showModal();
  },
  onResume: () => setAppState('playing'),
  onRestart: () => {
    resetApproach(true);
    setAppState('playing');
  },
  onReturnToMenu: () => {
    if (net.inRoom) leaveRoomToMenu();
    else {
      applyRole('pilot');
      setAppState('menu');
    }
  }
});

const mpUI = new MultiplayerUI(app, {
  onCreateRoom: (name) => {
    const info = net.createRoom(name);
    match.resetToLobby({
      hostName: net.localName,
      guestName: 'Waiting...',
      terrainSeed: getTerrainSeed(),
      approachId: menu.selectedApproach,
      windIndex: physics.windIndex,
      envId: currentEnvId
    });
    lastPhase = 'lobby';
    lastTurnKey = '';
    setAppState('menu');
    mpUI.setRoomState({
      inRoom: true,
      code: info.code,
      inviteUrl: info.inviteUrl,
      statusText: `Waiting for friend in ${info.code}...`,
      statusState: 'waiting',
      connected: false,
      isHost: true
    });
    mpUI.syncLobbyMatch(match.state, { connected: false, isHost: true, localName: net.localName });
    hud.setRoomButtonState(false, true);
  },
  onJoinRoom: (code, name) => {
    const ok = net.joinRoom(code, name);
    if (!ok) return;
    mpUI.clearInviteMode();
    lastPhase = 'lobby';
    lastTurnKey = '';
    setAppState('menu');
    const clean = net.roomCode;
    mpUI.setRoomState({
      inRoom: true,
      code: clean,
      inviteUrl: buildInviteUrl(clean),
      statusText: `Joining room ${clean}...`,
      statusState: 'waiting',
      connected: false,
      isHost: false
    });
    mpUI.syncLobbyMatch(match.state, { connected: false, isHost: false, localName: net.localName });
    hud.setRoomButtonState(false, true);
  },
  onRename: (name) => {
    const clean = net.setLocalName(name);
    const key = net.isHost ? 'host' : 'guest';
    match.setPlayerName(key, clean);
    if (net.connected) {
      net.send('nickname', { name: clean });
      if (net.isHost) broadcastMatchState();
    }
    syncRoomUI();
  },
  onUpdateConfig: (patch) => {
    if (!net.isHost || match.state.phase !== 'lobby') return;
    match.updateConfig(patch);
    broadcastMatchState();
    syncRoomUI();
  },
  onStartMatch: () => {
    // Hard guard: never start before both players connect
    if (!net.isHost || !net.connected) return;
    const started = match.startMatch(true);
    if (!started) return;
    broadcastMatchState();
    applyMatchState();
  },
  onNextTurn: () => {
    if (!isCompetitiveTurn() || match.state.phase !== 'turn_summary') return;
    if (net.isHost) {
      match.advanceFromSummary();
      broadcastMatchState();
      applyMatchState();
    } else {
      net.send('req_next_turn', {});
    }
  },
  onRematch: () => {
    if (!net.connected) return;
    if (net.isHost) {
      match.startRematch(true);
      broadcastMatchState();
      applyMatchState();
    } else {
      net.send('req_rematch', {});
      mpUI.showReaction('ROOM', 'Rematch requested!');
    }
  },
  onBackToLobby: () => {
    if (!net.isHost) return;
    match.resetToLobby({
      hostName: match.state.players.host.name,
      guestName: match.state.players.guest.name,
      terrainSeed: getTerrainSeed(),
      approachId: match.state.approachId,
      windIndex: match.state.windIndex,
      envId: match.state.envId
    });
    broadcastMatchState();
    applyMatchState();
  },
  onSwapRoles: () => {
    if (isCompetitiveTurn() && match.state.phase === 'turn_summary') {
      if (net.isHost) {
        match.advanceFromSummary();
        broadcastMatchState();
        applyMatchState();
      } else {
        net.send('req_next_turn', {});
      }
      return;
    }
    swapFreePlayRoles(true);
  },
  onLeaveRoom: () => leaveRoomToMenu(),
  onCyclePipMode: () => {
    if (localRole === 'spotter') {
      pipModeIdx = (pipModeIdx + 1) % SPOTTER_PIP_MODES.length;
    }
  },
  onTogglePip: () => {
    pipOpen = !pipOpen;
  },
  onVantage: (idx) => {
    if (localRole === 'spotter') {
      spotter.teleportToVantage(idx);
    }
  },
  onToggleTrack: () => {
    if (localRole === 'spotter') {
      spotter.toggleAutoTrack();
    }
  },
  onReaction: (rx) => {
    mpUI.showReaction(net.localName || 'You', rx.label);
    net.send('reaction', { from: net.localName || 'Spotter', label: rx.label });
  }
});

spotter.onTrackChange = (active) => {
  mpUI.setTrackActive(active);
};

// Networking callbacks
net.onStatus = (text, state) => {
  if (!net.inRoom) return;
  mpUI.setRoomState({
    inRoom: net.inRoom,
    code: net.roomCode,
    inviteUrl: buildInviteUrl(net.roomCode),
    statusText: text,
    statusState: state,
    connected: net.connected,
    isHost: net.isHost
  });
};

net.onPeerConnected = ({ name, isHost }) => {
  mpUI.showReaction('ROOM', `${name} joined!`);
  if (isHost) {
    match.setPlayerName('host', net.localName);
    match.setPlayerName('guest', name);
    broadcastMatchState();
  } else {
    match.setPlayerName('guest', net.localName);
    match.setPlayerName('host', name);
  }
  syncRoomUI();
  mpUI.showModal(); // Stay in Match Lobby until Host explicitly clicks Start Match!
};

net.onPeerDisconnected = () => {
  spotterAvatar.setVisible(false);
  mpUI.showReaction('ROOM', 'Friend disconnected');
  if (net.isHost) {
    match.resetToLobby({
      hostName: net.localName,
      guestName: 'Waiting...',
      terrainSeed: getTerrainSeed(),
      approachId: match.state.approachId,
      windIndex: match.state.windIndex,
      envId: match.state.envId
    });
    lastPhase = 'lobby';
    lastTurnKey = '';
    setAppState('menu');
    mpUI.showModal();
  } else {
    leaveRoomToMenu();
    return;
  }
  syncRoomUI();
};

net.onMessage = (type, p) => {
  if (type === 'match_state' && !net.isHost && p) {
    match.applyRemoteState(p);
    applyMatchState();
  } else if (type === 'nickname' && p?.name) {
    const peerKey = net.isHost ? 'guest' : 'host';
    net.peerName = String(p.name).slice(0, 16);
    match.setPlayerName(peerKey, net.peerName);
    spotterAvatar.setName(net.peerName);
    if (net.isHost) broadcastMatchState();
    syncRoomUI();
  } else if (type === 'req_next_turn' && net.isHost) {
    if (match.state.phase === 'turn_summary') {
      match.advanceFromSummary();
      broadcastMatchState();
      applyMatchState();
    }
  } else if (type === 'req_rematch' && net.isHost) {
    if (net.connected) {
      match.startRematch(true);
      broadcastMatchState();
      applyMatchState();
    }
  } else if (type === 'req_swap' && net.isHost) {
    swapFreePlayRoles(false);
  } else if (type === 'turn_complete' && net.isHost && p?.record) {
    if (match.recordTurnResult(p.record)) {
      broadcastMatchState();
      applyMatchState();
    }
  } else if (type === 'plane' && localRole === 'spotter') {
    remotePlane.targetPos.set(p.px, p.py, p.pz);
    remotePlane.velocity.set(p.vx, p.vy, p.vz);
    remotePlane.targetQuat.set(p.qx, p.qy, p.qz, p.qw);
    remotePlane.engineN1 = p.n1;
    remotePlane.reverseRatio = p.rev;
    remotePlane.flapAngleDeg = p.flp;
    remotePlane.spoilersDeployed = p.spl;
    remotePlane.rollInput = p.ri;
    remotePlane.pitchInput = p.pi;
    remotePlane.yawInput = p.yi;
    remotePlane.gearExtension = p.gr;
    remotePlane.noseSteerRad = p.ns;
    remotePlane.noseCompression = p.nc;
    remotePlane.leftMainCompression = p.lc;
    remotePlane.rightMainCompression = p.rc;
    remotePlane.onGround = Boolean(p.og);
    remotePlane.groundSpeedMps = p.gs;
    remotePlane.wingFlex = p.wf;
    if (p.hud) remotePlane.hud = p.hud;
    if (remotePlane.lastRecvTime === 0) {
      remotePlane.position.copy(remotePlane.targetPos);
      remotePlane.quaternion.copy(remotePlane.targetQuat);
    }
    remotePlane.lastRecvTime = performance.now();
  } else if (type === 'spotter' && localRole === 'pilot') {
    _spotterPos.set(p.x, p.y + 1.75, p.z);
    spotterMoving = Boolean(p.moving);
    spotterYaw = typeof p.yaw === 'number' ? p.yaw : spotterYaw;
    spotterAvatar.setVisible(true);
    spotterAvatar.setName(net.peerName || 'SPOTTER');
    spotterAvatar.setPose(p);
  } else if (type === 'smoke' && localRole === 'spotter') {
    aircraft.spawnTireSmoke(new THREE.Vector3(p.x, p.y, p.z), p.c || 6);
  } else if (type === 'touchdown' && localRole === 'spotter') {
    hud.showTouchdownToast(p);
    remotePlane.hud.touchdownRecord = p;
    const dist = spotter.position.distanceTo(remotePlane.position);
    audio.playTouchdownChirp(p.sinkFpm, false, dist);
  } else if (type === 'nose_touchdown' && localRole === 'spotter') {
    const dist = spotter.position.distanceTo(remotePlane.position);
    audio.playTouchdownChirp(p.sinkFpm, true, dist);
  } else if (type === 'rollout_complete' && localRole === 'spotter') {
    remotePlane.hud.rolloutComplete = true;
    remotePlane.hud.touchdownRecord = p;
  } else if (type === 'env' && p?.envId) {
    applyEnvironment(p.envId, false);
  } else if (type === 'wind' && typeof p?.index === 'number') {
    physics.setWindIndex(p.index);
    hud.setWindLabel(physics.windPreset);
  } else if (type === 'reset' && localRole === 'spotter') {
    if (p && typeof p.seed === 'number' && p.seed !== getTerrainSeed()) {
      world.rebuildTerrain(p.seed);
      menu.setTerrainSeed(p.seed);
    }
    aircraft.clearSmoke();
    hud.hideOverlays();
    remotePlane.lastRecvTime = 0;
  } else if (type === 'reaction') {
    mpUI.showReaction(p.from || net.peerName || 'Friend', p.label);
  }
};

// Local pilot physics callbacks
physics.onTireSmoke = (pos, count) => {
  aircraft.spawnTireSmoke(pos, count);
  if (localRole === 'pilot' && net.connected) {
    net.send('smoke', { x: pos.x, y: pos.y, z: pos.z, c: count });
  }
};

physics.onTouchdown = (record) => {
  if (localRole !== 'pilot') return;
  hud.showTouchdownToast(record);
  audio.playTouchdownChirp(record.sinkFpm, false, 0);
  const saved = saveLandingRecord(record);
  menu.refreshPersonalBest(saved);
  if (net.connected) {
    net.send('touchdown', record);
  }
};

physics.onNoseTouchdown = (sinkFpm) => {
  if (localRole !== 'pilot') return;
  audio.playTouchdownChirp(sinkFpm, true, 0);
  if (net.connected) net.send('nose_touchdown', { sinkFpm });
};

// Keyboard controls
const keys = new Set();
window.addEventListener('pointerdown', () => audio.unlock(), { once: true });

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  const code = e.code;

  if (code === 'KeyP' && !e.repeat) {
    hud.togglePerf();
    return;
  }

  if (code === 'KeyV' && !e.repeat && isInActiveMatch()) {
    pipOpen = !pipOpen;
    return;
  }

  if (code === 'Escape' && !e.repeat) {
    if (mpUI.modalBackdrop.classList.contains('visible')) {
      if (!net.inRoom || isInActiveMatch()) mpUI.hideModal();
    } else if (appState === 'menu' && menu.controlsOpen) {
      menu.setControlsOpen(false);
    } else if (appState === 'playing') {
      setAppState('paused');
    } else if (appState === 'paused') {
      setAppState('playing');
    }
    return;
  }

  if (appState !== 'playing') return;
  audio.unlock();
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
    e.preventDefault();
  }

  if (!e.repeat) {
    if (localRole === 'pilot') {
      if (code === 'KeyF') physics.cycleFlaps();
      else if (code === 'KeyG') physics.toggleGear();
      else if (code === 'KeyX') physics.toggleReverse();
      else if (code === 'KeyU' && !isCompetitiveTurn()) {
        const preset = physics.cycleWind();
        hud.setWindLabel(preset);
        menu.syncSettings({ windIndex: physics.windIndex });
      } else if (code === 'KeyC') {
        const mode = cameraRig.cycleMode();
        hud.setCameraLabel(mode);
        menu.syncSettings({ cameraMode: mode });
      } else if (code === 'KeyR') resetApproach(true);
    } else {
      if (code === 'KeyT') spotter.toggleAutoTrack();
      else if (code === 'Digit1') spotter.teleportToVantage(0);
      else if (code === 'Digit2') spotter.teleportToVantage(1);
      else if (code === 'Digit3') spotter.teleportToVantage(2);
      else if (code === 'Digit4') spotter.teleportToVantage(3);
    }

    if (code === 'KeyM') hud.setMuteLabel(audio.toggleMute());
    if (code === 'KeyL' && !isCompetitiveTurn()) cycleEnvironment();
  }

  keys.add(code);
});

window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

function syncCanvasSize() {
  const w = Math.max(1, Math.floor(app.clientWidth || window.innerWidth));
  const h = Math.max(1, Math.floor(app.clientHeight || window.innerHeight));
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(currentDpr);
  renderer.setSize(w, h, false);
  world.setViewportScale(h, currentDpr, camera.fov);
}
const resizeObserver = new ResizeObserver(syncCanvasSize);
resizeObserver.observe(app);
window.addEventListener('resize', syncCanvasSize);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) syncCanvasSize();
});

// Invite link (?room=XXXXXX): show Nickname + Join prompt — NEVER auto-join or auto-start!
const initialParams = new URLSearchParams(window.location.search);
const urlRoom = initialParams.get('room');
setAppState('menu');
if (urlRoom) {
  mpUI.setInviteCode(urlRoom);
  mpUI.showModal();
}

function updatePipCameraForRole(planeState) {
  if (localRole === 'spotter') {
    const mode = SPOTTER_PIP_MODES[pipModeIdx] || 'TRACK';
    if (mode === 'TRACK') {
      pipCamera.position.copy(spotter.position);
      _pipTarget.copy(planeState.position);
      pipCamera.lookAt(_pipTarget);
      const dist = Math.max(25, spotter.position.distanceTo(planeState.position));
      pipCamera.fov = Math.max(10, Math.min(48, (54 * 260) / dist));
    } else if (mode === 'CHASE') {
      _pipOffset.set(0, 9.5, 44).applyQuaternion(planeState.quaternion);
      pipCamera.position.copy(planeState.position).add(_pipOffset);
      pipCamera.position.y = Math.max(2.5, pipCamera.position.y);
      _pipTarget.set(0, 1.5, -18).applyQuaternion(planeState.quaternion).add(planeState.position);
      pipCamera.lookAt(_pipTarget);
      pipCamera.fov = 48;
    } else {
      // NOSE approach view
      _pipOffset.set(0, 0.9, -15.8).applyQuaternion(planeState.quaternion);
      pipCamera.position.copy(planeState.position).add(_pipOffset);
      _pipTarget.set(0, -1.6, -120).applyQuaternion(planeState.quaternion).add(planeState.position);
      pipCamera.lookAt(_pipTarget);
      pipCamera.fov = 52;
    }
    return mode;
  }

  // Pilot sees a live view right behind the ground Spotter watching their Boeing come in
  _pipOffset.subVectors(_spotterPos, planeState.position);
  _pipOffset.y = 0;
  const hLen = Math.hypot(_pipOffset.x, _pipOffset.z) || 1;
  _pipOffset.x = (_pipOffset.x / hLen) * 5.8;
  _pipOffset.z = (_pipOffset.z / hLen) * 5.8;
  pipCamera.position.set(_spotterPos.x + _pipOffset.x, _spotterPos.y + 2.2, _spotterPos.z + _pipOffset.z);
  pipCamera.lookAt(planeState.position);
  const dist = Math.max(25, pipCamera.position.distanceTo(planeState.position));
  pipCamera.fov = Math.max(16, Math.min(52, (54 * 220) / dist));
  return null;
}

function getPilotStatusLabel(planeHud) {
  if (isCompetitiveTurn() && match.state.phase === 'turn_intro') return 'COUNTDOWN';
  if (planeHud?.goAroundActive) return 'GO AROUND';
  if (planeHud?.onGround) return planeHud?.reverseActive ? 'REVERSING' : 'ROLLING OUT';
  if ((planeHud?.altAglFt ?? 999) <= 65) return 'FLARING';
  return 'APPROACHING';
}

function projectTargetMarker(worldPos, { variant, callsign, status, distM, altText, onGround }) {
  const w = app.clientWidth || window.innerWidth;
  const h = app.clientHeight || window.innerHeight;
  const distText = distM >= 1000 ? `${(distM / 1852).toFixed(1)} NM` : `${Math.round(distM)} m`;

  _markerVec.copy(worldPos).project(camera);
  const inFront = _markerVec.z < 1 && _markerVec.z > -1;
  const onScreen = inFront && Math.abs(_markerVec.x) <= 0.86 && Math.abs(_markerVec.y) <= 0.86;

  if (onScreen) {
    mpUI.updateTargetMarker({
      visible: true,
      variant,
      onScreen: true,
      x: (_markerVec.x * 0.5 + 0.5) * w,
      y: (-_markerVec.y * 0.5 + 0.5) * h,
      callsign,
      status,
      distText,
      altText,
      onGround
    });
    return;
  }

  let nx = _markerVec.x;
  let ny = -_markerVec.y;
  if (_markerVec.z >= 1) {
    nx = -nx;
    ny = -ny;
  }
  const angleRad = Math.atan2(ny, nx);
  const marginX = 76;
  const marginTop = 128;
  const marginBottom = 84;
  const rx = (w * 0.5) - marginX;
  const ry = (h * 0.5) - Math.max(marginTop, marginBottom);
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const scale = Math.min(Math.abs(cos) > 0.001 ? rx / Math.abs(cos) : Infinity, Math.abs(sin) > 0.001 ? ry / Math.abs(sin) : Infinity);
  mpUI.updateTargetMarker({
    visible: true,
    variant,
    onScreen: false,
    x: Math.max(marginX, Math.min(w - marginX, w * 0.5 + cos * scale)),
    y: Math.max(marginTop, Math.min(h - marginBottom, h * 0.5 + sin * scale)),
    angleRad,
    callsign,
    status,
    distText,
    altText,
    onGround
  });
}

function updatePeerMarker(planePos, planeHud) {
  if (!isInActiveMatch() || appState !== 'playing') {
    mpUI.updateTargetMarker({ visible: false });
    return;
  }

  if (localRole === 'spotter') {
    const pilotKey = match.state.activePilot;
    const callsign = (match.state.players[pilotKey]?.name || net.peerName || 'PILOT').toUpperCase();
    const status = getPilotStatusLabel(planeHud);
    const distM = spotter.position.distanceTo(planePos);
    const altText = planeHud?.onGround ? 'ON RWY' : `${planeHud?.altAglFt ?? 0} FT`;
    _pipTarget.set(planePos.x, planePos.y + 3.8, planePos.z);
    projectTargetMarker(_pipTarget, {
      variant: 'pilot',
      callsign,
      status,
      distM,
      altText,
      onGround: Boolean(planeHud?.onGround)
    });
    return;
  }

  // Pilot sees the ground Spotter's nickname & activity marker ("vice versa")
  if (!net.connected) {
    mpUI.updateTargetMarker({ visible: false });
    return;
  }
  const spotterKey = match.state.activePilot === 'host' ? 'guest' : 'host';
  const callsign = (match.state.players[spotterKey]?.name || net.peerName || 'SPOTTER').toUpperCase();
  const status = spotterMoving ? 'WALKING' : 'WATCHING';
  const distM = planePos.distanceTo(_spotterPos);
  _pipTarget.set(_spotterPos.x, _spotterPos.y + 2.4, _spotterPos.z);
  projectTargetMarker(_pipTarget, {
    variant: 'spotter',
    callsign,
    status,
    distM,
    altText: '',
    onGround: true
  });
}

let lastTime = performance.now();
let perfFrames = 0;
let perfAccum = 0;
let dprAccum = -1.5;
let lastFps = 60;

function reportPerf() {
  const info = renderer.info.render;
  const stats = {
    fps: Math.round(lastFps),
    calls: info.calls,
    tris: info.triangles,
    visibleChunks: world.cullStats.visibleChunks,
    highLodChunks: world.cullStats.highLodChunks,
    totalChunks: world.cullStats.totalChunks,
    visibleClouds: world.cullStats.visibleClouds,
    totalClouds: world.cullStats.totalClouds,
    dpr: currentDpr
  };
  window.__perf = stats;
  hud.updatePerf(stats);
}

function animate(now) {
  requestAnimationFrame(animate);
  if (document.hidden) {
    lastTime = now;
    return;
  }
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  // Tick competitive turn-based match timer & countdowns
  if (isInActiveMatch()) {
    const { event } = match.tick(dt, net.isHost);
    if (event && net.isHost) {
      broadcastMatchState();
      applyMatchState();
    }
    if (net.isHost && net.connected) {
      matchSyncAccum += dt;
      if (matchSyncAccum >= 1.8) {
        matchSyncAccum = 0;
        broadcastMatchState();
      }
    }
    mpUI.updateMatchHUD(match.state, { isHost: net.isHost, connected: net.connected, inMatch: true });
  }

  // Live cinematic orbiting showcase while on the Main Menu / Lobby
  if (appState === 'menu') {
    renderer.shadowMap.autoUpdate = true;
    aircraft.syncFromPhysics(physics, dt);
    cameraRig.updateMenuOrbit(physics.position, dt);
    camera.updateMatrixWorld();
    world.update(dt, physics.position, camera.position, camera, null);
    world.updatePapi(physics.position);
    mpUI.tick(dt);
    renderer.render(scene, camera);
  } else {
    const freezeSolo = appState === 'paused' && !net.connected;
    const freezeTurnIntro = isCompetitiveTurn() && match.state.phase === 'turn_intro';
    const freezeTurnOver =
      isCompetitiveTurn() && (match.state.phase === 'turn_summary' || match.state.phase === 'match_over');
    renderer.shadowMap.autoUpdate = !freezeSolo;

    let activePlaneState = physics;
    let activeHudSnap = null;

    if (localRole === 'pilot') {
      if (!freezeSolo && !freezeTurnIntro && !freezeTurnOver) {
        const pitch =
          appState === 'playing'
            ? (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) -
              (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0)
            : 0;
        const roll =
          appState === 'playing'
            ? (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
              (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0)
            : 0;
        const yaw =
          appState === 'playing' ? (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0) : 0;
        const throttleDelta =
          appState === 'playing'
            ? (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 1 : 0) -
              (keys.has('ControlLeft') || keys.has('ControlRight') ? 1 : 0)
            : 0;
        const trimDelta =
          appState === 'playing'
            ? (keys.has('BracketRight') ? 1 : 0) - (keys.has('BracketLeft') ? 1 : 0)
            : 0;
        const brakes = appState === 'playing' && (keys.has('Space') || keys.has('KeyB'));

        physics.step(dt, { pitch, roll, yaw, throttleDelta, trimDelta, brakes });
      }

      aircraft.syncFromPhysics(physics, freezeSolo ? 0 : dt);
      cameraRig.update(physics, dt);
      camera.updateMatrixWorld();
      activeHudSnap = physics.getHudSnapshot();

      // Report turn completion in competitive Turn Match
      if (
        isCompetitiveTurn() &&
        match.state.phase === 'flying' &&
        (activeHudSnap.rolloutComplete || activeHudSnap.crashed) &&
        activeHudSnap.touchdownRecord
      ) {
        const tk = match.getTurnKey();
        if (sentTurnCompleteKey !== tk) {
          sentTurnCompleteKey = tk;
          if (net.isHost) {
            match.recordTurnResult(activeHudSnap.touchdownRecord);
            broadcastMatchState();
            applyMatchState();
          } else {
            net.send('turn_complete', { record: activeHudSnap.touchdownRecord });
          }
        }
      }

      if (activeHudSnap.rolloutComplete && !sentRolloutComplete) {
        sentRolloutComplete = true;
        if (net.connected && activeHudSnap.touchdownRecord) {
          net.send('rollout_complete', activeHudSnap.touchdownRecord);
        }
      } else if (!activeHudSnap.rolloutComplete) {
        sentRolloutComplete = false;
      }

      if (net.connected) {
        planeSendAccum += dt;
        if (planeSendAccum >= 0.04) {
          planeSendAccum = 0;
          net.send('plane', {
            px: Number(physics.position.x.toFixed(2)),
            py: Number(physics.position.y.toFixed(2)),
            pz: Number(physics.position.z.toFixed(2)),
            vx: Number(physics.velocity.x.toFixed(2)),
            vy: Number(physics.velocity.y.toFixed(2)),
            vz: Number(physics.velocity.z.toFixed(2)),
            qx: Number(physics.quaternion.x.toFixed(4)),
            qy: Number(physics.quaternion.y.toFixed(4)),
            qz: Number(physics.quaternion.z.toFixed(4)),
            qw: Number(physics.quaternion.w.toFixed(4)),
            n1: Number(physics.engineN1.toFixed(1)),
            rev: Number(physics.reverseRatio.toFixed(2)),
            flp: Number(physics.flapAngleDeg.toFixed(1)),
            spl: Number(physics.spoilersDeployed.toFixed(2)),
            ri: Number(physics.rollInput.toFixed(2)),
            pi: Number(physics.pitchInput.toFixed(2)),
            yi: Number(physics.yawInput.toFixed(2)),
            gr: Number(physics.gearExtension.toFixed(2)),
            ns: Number(physics.noseSteerRad.toFixed(2)),
            nc: Number(physics.noseCompression.toFixed(3)),
            lc: Number(physics.leftMainCompression.toFixed(3)),
            rc: Number(physics.rightMainCompression.toFixed(3)),
            og: physics.onGround ? 1 : 0,
            gs: Number(physics.groundSpeedMps.toFixed(1)),
            wf: Number(physics.wingFlex.toFixed(3)),
            hud: {
              iasKts: activeHudSnap.iasKts,
              gsKts: activeHudSnap.gsKts,
              altAglFt: activeHudSnap.altAglFt,
              vsFpm: activeHudSnap.vsFpm,
              hdgDeg: activeHudSnap.hdgDeg,
              thrPct: activeHudSnap.thrPct,
              engineN1: activeHudSnap.engineN1,
              flapsDeg: activeHudSnap.flapsDeg,
              gearDown: activeHudSnap.gearDown,
              gearExtension: activeHudSnap.gearExtension,
              spoilersDeployed: activeHudSnap.spoilersDeployed,
              spoilersArmed: activeHudSnap.spoilersArmed,
              brakesOn: activeHudSnap.brakesOn,
              reverseActive: activeHudSnap.reverseActive,
              onGround: activeHudSnap.onGround,
              onRunway: activeHudSnap.onRunway,
              stallWarning: activeHudSnap.stallWarning,
              sinkRateWarning: activeHudSnap.sinkRateWarning,
              gearWarning: activeHudSnap.gearWarning,
              goAroundActive: activeHudSnap.goAroundActive,
              rolloutComplete: activeHudSnap.rolloutComplete,
              crashed: activeHudSnap.crashed,
              touchdownRecord: activeHudSnap.touchdownRecord
            }
          });
        }
      }
      spotterAvatar.update(dt);
    } else {
      activePlaneState = remotePlane;
      const lerpRate = 1 - Math.exp(-14 * dt);
      if (remotePlane.lastRecvTime > 0) {
        remotePlane.targetPos.addScaledVector(remotePlane.velocity, dt);
      }
      remotePlane.position.lerp(remotePlane.targetPos, lerpRate);
      remotePlane.quaternion.slerp(remotePlane.targetQuat, lerpRate);

      aircraft.syncFromPhysics(remotePlane, dt);
      spotter.update(dt, appState === 'playing' ? keys : new Set(), remotePlane.position);
      camera.updateMatrixWorld();
      activeHudSnap = remotePlane.hud;

      if (net.connected) {
        spotterSendAccum += dt;
        if (spotterSendAccum >= 0.066) {
          spotterSendAccum = 0;
          net.send('spotter', spotter.getPose());
        }
      }
    }

    // Configure Live Picture-in-Picture (PiP) Cam during active multiplayer matches
    const showPipChrome = isInActiveMatch() && appState === 'playing';
    let activePipCam = null;
    if (showPipChrome) {
      const modeLabel = updatePipCameraForRole(activePlaneState);
      mpUI.setPipVisible(true, pipOpen, {
        title: localRole === 'spotter' ? 'PLANE CAM' : 'SPOTTER CAM',
        modeLabel
      });
      if (pipOpen) {
        const rect = mpUI.getPipViewportRect();
        if (rect && rect.width > 12 && rect.height > 12) {
          pipCamera.aspect = rect.width / rect.height;
          pipCamera.far = camera.far;
          pipCamera.updateProjectionMatrix();
          pipCamera.updateMatrixWorld();
          activePipCam = pipCamera;
          mpUI.updatePipTelemetry(
            `${activeHudSnap.iasKts} KT · ${activeHudSnap.altAglFt} FT · ${activeHudSnap.vsFpm} FPM`
          );
        }
      }
    } else {
      mpUI.setPipVisible(false, false);
    }

    world.update(freezeSolo ? 0 : dt, activePlaneState.position, camera.position, camera, activePipCam);
    const papi = world.updatePapi(activePlaneState.position);

    hud.update(activeHudSnap, papi.status, freezeSolo ? 0 : dt, {
      isSpotter: localRole === 'spotter',
      mpConnected: net.connected,
      suppressScorecard: isCompetitiveTurn()
    });
    const distM = localRole === 'spotter' ? spotter.position.distanceTo(activePlaneState.position) : 0;
    audio.update(activeHudSnap, dt, distM);
    updatePeerMarker(activePlaneState.position, activeHudSnap);

    mpUI.tick(dt);

    // Main full-screen render pass
    renderer.render(scene, camera);

    // Live PiP scissor viewport pass (reuses WebGL context & skips duplicate shadow map pass)
    if (activePipCam) {
      const rect = mpUI.getPipViewportRect();
      if (rect && rect.width > 12 && rect.height > 12) {
        const canvasW = Math.max(1, Math.floor(app.clientWidth || window.innerWidth));
        const canvasH = Math.max(1, Math.floor(app.clientHeight || window.innerHeight));
        const px = Math.round(rect.left);
        const py = Math.round(canvasH - rect.bottom);
        const pw = Math.round(rect.width);
        const ph = Math.round(rect.height);

        const prevShadowAuto = renderer.shadowMap.autoUpdate;
        renderer.shadowMap.autoUpdate = false;
        world.setSkyCenter(activePipCam.position);
        world.setViewportScale(ph, currentDpr, activePipCam.fov);

        renderer.setScissorTest(true);
        renderer.setScissor(px, py, pw, ph);
        renderer.setViewport(px, py, pw, ph);
        renderer.clearDepth();
        renderer.render(scene, activePipCam);

        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, canvasW, canvasH);
        world.setSkyCenter(camera.position);
        world.setViewportScale(canvasH, currentDpr, camera.fov);
        renderer.shadowMap.autoUpdate = prevShadowAuto;
      }
    }
  }

  // Smoothed FPS readout & adaptive DPR scaling
  perfFrames++;
  perfAccum += dt;
  dprAccum += dt;
  if (perfAccum >= 0.5) {
    lastFps = perfFrames / perfAccum;
    perfFrames = 0;
    perfAccum = 0;
    reportPerf();
  }
  if (dprAccum >= 1.5 && appState !== 'paused') {
    dprAccum = 0;
    if (lastFps < 42 && currentDpr > minDpr + 0.01) {
      currentDpr = Math.max(minDpr, Number((currentDpr - 0.15).toFixed(2)));
      syncCanvasSize();
    } else if (lastFps > 56 && currentDpr < maxDpr - 0.01) {
      currentDpr = Math.min(maxDpr, Number((currentDpr + 0.1).toFixed(2)));
      syncCanvasSize();
    }
  }
}

// Initial frame
aircraft.syncFromPhysics(physics, 0.016);
cameraRig.updateMenuOrbit(physics.position, 0.016);
camera.updateMatrixWorld();
world.update(0.016, physics.position, camera.position, camera, null);
world.updatePapi(physics.position);
renderer.render(scene, camera);
reportPerf();

requestAnimationFrame(animate);
