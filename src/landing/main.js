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

// App & multiplayer state
let appState = 'menu'; // 'menu' | 'playing' | 'paused'
let localRole = 'pilot'; // 'pilot' | 'spotter'
let localBest = null;
let peerBest = null;
let planeSendAccum = 0;
let spotterSendAccum = 0;
let sentRolloutComplete = false;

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

function isBetterLanding(a, b) {
  if (!a || a.grade === 'CRASH' || a.grade === 'OFF RUNWAY') return false;
  if (!b) return true;
  return a.sinkFpm < b.sinkFpm;
}

function setAppState(next) {
  appState = next;
  hud.setVisible(next !== 'menu');
  menu.setState(next, { isSpotter: localRole === 'spotter' });
  if (next === 'menu') {
    mpUI.setSpotterMode(false);
  } else {
    mpUI.setSpotterMode(localRole === 'spotter');
  }
}

function syncScoreboardUI() {
  const peerRole = localRole === 'pilot' ? 'spotter' : 'pilot';
  mpUI.updateScoreboard({
    localName: net.localName || mpUI.callsign,
    localRole,
    localBest,
    peerName: net.peerName,
    peerRole,
    peerBest,
    connected: net.connected
  });
  hud.setRoomButtonState(net.connected, net.inRoom);
}

function applyRole(role) {
  localRole = role;
  hud.setControlMode(role);
  mpUI.setSpotterMode(appState !== 'menu' && role === 'spotter');
  hud.hideOverlays();

  if (role === 'spotter') {
    spotter.enable();
    spotterAvatar.setVisible(false);
    remotePlane.position.copy(physics.position);
    remotePlane.targetPos.copy(physics.position);
    remotePlane.quaternion.copy(physics.quaternion);
    remotePlane.targetQuat.copy(physics.quaternion);
    remotePlane.hud = physics.getHudSnapshot();
  } else {
    spotter.disable();
    cameraRig.resetOrbit();
    spotterAvatar.setVisible(net.connected);
    spotterAvatar.setName(net.peerName || 'SPOTTER');
    physics.resetToApproach();
    aircraft.clearSmoke();
    audio.resetCallouts();
  }
  syncScoreboardUI();
}

function resetApproach(broadcast = true) {
  if (localRole !== 'pilot') return;
  physics.resetToApproach();
  aircraft.clearSmoke();
  cameraRig.resetOrbit();
  audio.resetCallouts();
  hud.hideOverlays();
  if (broadcast && net.connected) {
    net.send('reset', { seed: getTerrainSeed() });
  }
}

function swapRoles(broadcast = true) {
  if (!net.connected) return;
  const nextRole = localRole === 'pilot' ? 'spotter' : 'pilot';
  applyRole(nextRole);
  if (appState !== 'playing') setAppState('playing');
  if (broadcast) {
    net.send('swap_roles', { newPilot: nextRole === 'spotter' ? 'you' : 'me' });
  }
}

let currentEnvId = 'golden';

function applyEnvironment(envId, broadcast = true) {
  currentEnvId = world.setEnvironment(envId, renderer);
  camera.far = currentEnvId === 'rain' ? 6200 : 14500;
  camera.updateProjectionMatrix();
  aircraft.setEnvironmentMode(currentEnvId);
  physics.setWetRunway(currentEnvId === 'rain');
  audio.setRainActive(currentEnvId === 'rain');
  hud.setEnvLabel(currentEnvId);
  menu.syncSettings({ envId: currentEnvId });
  if (broadcast && net.connected) {
    net.send('env', { envId: currentEnvId });
  }
}

function cycleEnvironment() {
  const ids = ENVIRONMENT_PRESETS.map((e) => e.id);
  const idx = ids.indexOf(currentEnvId);
  const next = ids[(idx + 1) % ids.length];
  applyEnvironment(next, true);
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
    if (localRole !== 'pilot') return;
    const preset = physics.cycleWind();
    hud.setWindLabel(preset);
    menu.syncSettings({ windIndex: physics.windIndex });
    if (net.connected) net.send('wind', { index: physics.windIndex });
  },
  onToggleRoom: () => {
    mpUI.toggleModal();
  },
  onSwapRoles: () => swapRoles(true),
  onOpenMenu: (goHome = false) => {
    if (goHome) {
      if (net.inRoom) {
        net.leave();
        localBest = null;
        peerBest = null;
        spotterAvatar.setVisible(false);
        mpUI.setRoomState({ inRoom: false, connected: false, statusText: 'Solo mode', statusState: 'idle' });
      }
      applyRole('pilot');
      setAppState('menu');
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
      if (net.connected) net.send('reset', {});
    }
  },
  onSelectWind: (idx) => {
    const preset = physics.setWindIndex(idx);
    hud.setWindLabel(preset);
  },
  onSelectEnv: (envId) => {
    applyEnvironment(envId, true);
  },
  onSelectCamera: (mode) => {
    cameraRig.setModeByName(mode);
    hud.setCameraLabel(mode);
  },
  onRandomizeTerrain: () => {
    const nextSeed = 1000 + Math.floor(Math.random() * 8999);
    world.rebuildTerrain(nextSeed);
    menu.setTerrainSeed(nextSeed);
    if (net.connected) net.send('reset', { seed: nextSeed });
  },
  onPlaySolo: () => {
    audio.unlock();
    if (net.inRoom) {
      net.leave();
      localBest = null;
      peerBest = null;
      spotterAvatar.setVisible(false);
      mpUI.setRoomState({ inRoom: false, connected: false, statusText: 'Solo mode', statusState: 'idle' });
    }
    applyRole('pilot');
    cameraRig.setModeByName(menu.selectedCamera);
    hud.setCameraLabel(menu.selectedCamera);
    setAppState('playing');
  },
  onOpenMultiplayer: () => {
    audio.unlock();
    mpUI.showModal();
  },
  onResume: () => {
    setAppState('playing');
  },
  onRestart: () => {
    resetApproach(true);
    setAppState('playing');
  },
  onReturnToMenu: () => {
    if (net.inRoom) {
      net.leave();
      localBest = null;
      peerBest = null;
      spotterAvatar.setVisible(false);
      mpUI.setRoomState({ inRoom: false, connected: false, statusText: 'Solo mode', statusState: 'idle' });
    }
    applyRole('pilot');
    setAppState('menu');
  }
});

const mpUI = new MultiplayerUI(app, {
  onCreateRoom: (name) => {
    const info = net.createRoom(name);
    localBest = null;
    peerBest = null;
    applyRole('pilot');
    setAppState('playing');
    mpUI.setRoomState({
      inRoom: true,
      code: info.code,
      inviteUrl: info.inviteUrl,
      statusText: `Waiting for friend in ${info.code}...`,
      statusState: 'waiting',
      connected: false
    });
    syncScoreboardUI();
  },
  onJoinRoom: (code, name) => {
    const ok = net.joinRoom(code, name);
    if (!ok) return;
    localBest = null;
    peerBest = null;
    applyRole('spotter');
    setAppState('playing');
    const clean = net.roomCode;
    mpUI.setRoomState({
      inRoom: true,
      code: clean,
      inviteUrl: buildInviteUrl(clean),
      statusText: `Joining room ${clean}...`,
      statusState: 'waiting',
      connected: false
    });
    syncScoreboardUI();
  },
  onSwapRoles: () => swapRoles(true),
  onLeaveRoom: () => {
    net.leave();
    localBest = null;
    peerBest = null;
    applyRole('pilot');
    spotterAvatar.setVisible(false);
    mpUI.setRoomState({ inRoom: false, connected: false, statusText: 'Solo mode', statusState: 'idle' });
    syncScoreboardUI();
  },
  onVantage: (idx) => {
    if (localRole === 'spotter') {
      spotter.teleportToVantage(idx);
      spotter.setAutoTrack(true);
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
    connected: net.connected
  });
};

net.onPeerConnected = ({ name, isHost }) => {
  mpUI.setRoomState({
    inRoom: true,
    code: net.roomCode,
    inviteUrl: buildInviteUrl(net.roomCode),
    statusText: `Connected: ${name}`,
    statusState: 'connected',
    connected: true
  });
  mpUI.showReaction('ROOM', `${name} joined!`);
  if (isHost) {
    applyRole('pilot');
    setAppState('playing');
    spotterAvatar.setVisible(true);
    spotterAvatar.setName(name);
    net.send('reset', { seed: getTerrainSeed() });
  } else {
    applyRole('spotter');
    setAppState('playing');
    mpUI.hideModal();
  }
  syncScoreboardUI();
};

net.onPeerDisconnected = () => {
  spotterAvatar.setVisible(false);
  mpUI.showReaction('ROOM', 'Friend disconnected');
  if (localRole === 'spotter') {
    applyRole('pilot');
  }
  syncScoreboardUI();
};

net.onMessage = (type, p) => {
  if (type === 'plane' && localRole === 'spotter') {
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
    if (isBetterLanding(p, peerBest)) {
      peerBest = { grade: p.grade, sinkFpm: p.sinkFpm };
      syncScoreboardUI();
    }
  } else if (type === 'nose_touchdown' && localRole === 'spotter') {
    const dist = spotter.position.distanceTo(remotePlane.position);
    audio.playTouchdownChirp(p.sinkFpm, true, dist);
  } else if (type === 'rollout_complete' && localRole === 'spotter') {
    remotePlane.hud.rolloutComplete = true;
    remotePlane.hud.touchdownRecord = p;
  } else if (type === 'env' && p?.envId) {
    applyEnvironment(p.envId, false);
  } else if (type === 'reset' && localRole === 'spotter') {
    if (p && typeof p.seed === 'number' && p.seed !== getTerrainSeed()) {
      world.rebuildTerrain(p.seed);
      menu.setTerrainSeed(p.seed);
    }
    aircraft.clearSmoke();
    hud.hideOverlays();
    remotePlane.lastRecvTime = 0;
  } else if (type === 'swap_roles') {
    applyRole(p.newPilot === 'you' ? 'pilot' : 'spotter');
    setAppState('playing');
    mpUI.showReaction('SWAP', localRole === 'pilot' ? 'Your turn to fly!' : 'Watching friend land!');
  } else if (type === 'reaction') {
    mpUI.showReaction(p.from || net.peerName || 'Friend', p.label);
  } else if (type === 'score' && p) {
    peerBest = p;
    syncScoreboardUI();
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

  // Persist local Personal Best on successful on-runway landings
  const saved = saveLandingRecord(record);
  menu.refreshPersonalBest(saved);

  if (isBetterLanding(record, localBest)) {
    localBest = { grade: record.grade, sinkFpm: record.sinkFpm };
    syncScoreboardUI();
    if (net.connected) net.send('score', localBest);
  }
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

  // Escape handles closing modals / toggling Pause Menu cleanly
  if (code === 'Escape' && !e.repeat) {
    if (mpUI.modalBackdrop.classList.contains('visible')) {
      mpUI.hideModal();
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
      else if (code === 'KeyU') {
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
      else if (code === 'Digit1') {
        spotter.teleportToVantage(0);
        spotter.setAutoTrack(true);
      } else if (code === 'Digit2') {
        spotter.teleportToVantage(1);
        spotter.setAutoTrack(true);
      } else if (code === 'Digit3') {
        spotter.teleportToVantage(2);
        spotter.setAutoTrack(true);
      } else if (code === 'Digit4') {
        spotter.teleportToVantage(3);
        spotter.setAutoTrack(true);
      }
    }

    if (code === 'KeyM') hud.setMuteLabel(audio.toggleMute());
    if (code === 'KeyL') cycleEnvironment();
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

// Fast-path: if opened via a friend's invite link (?room=XXXXXX), skip title menu & join directly!
const initialParams = new URLSearchParams(window.location.search);
const urlRoom = initialParams.get('room');
if (urlRoom) {
  const defaultSpotter = 'Spotter';
  mpUI.setCallsign(defaultSpotter);
  mpUI.showModal();
  applyRole('spotter');
  setAppState('playing');
  net.joinRoom(urlRoom, defaultSpotter);
  mpUI.setRoomState({
    inRoom: true,
    code: urlRoom.toUpperCase(),
    inviteUrl: buildInviteUrl(urlRoom),
    statusText: `Joining room ${urlRoom.toUpperCase()}...`,
    statusState: 'waiting',
    connected: false
  });
  syncScoreboardUI();
} else {
  setAppState('menu');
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

  // Live cinematic orbiting showcase while on the Main Menu
  if (appState === 'menu') {
    renderer.shadowMap.autoUpdate = true;
    aircraft.syncFromPhysics(physics, dt); // fans spin, strobes blink, smoke clears
    cameraRig.updateMenuOrbit(physics.position, dt);
    camera.updateMatrixWorld();
    world.update(dt, physics.position, camera.position, camera); // clouds drift, rain falls, culling & LOD!
    world.updatePapi(physics.position);
    mpUI.tick(dt);
    renderer.render(scene, camera);
  } else {
    // Solo pause holds physics & shadow map cleanly in place
    const freezeSolo = appState === 'paused' && !net.connected;
    renderer.shadowMap.autoUpdate = !freezeSolo;

    if (localRole === 'pilot') {
      if (!freezeSolo) {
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
      world.update(freezeSolo ? 0 : dt, physics.position, camera.position, camera);
      const papi = world.updatePapi(physics.position);
      spotterAvatar.update(dt);

      const snap = physics.getHudSnapshot();
      hud.update(snap, papi.status, freezeSolo ? 0 : dt, { isSpotter: false, mpConnected: net.connected });
      audio.update(snap, dt, 0);

      if (snap.rolloutComplete && !sentRolloutComplete) {
        sentRolloutComplete = true;
        if (net.connected && snap.touchdownRecord) {
          net.send('rollout_complete', snap.touchdownRecord);
        }
      } else if (!snap.rolloutComplete) {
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
              iasKts: snap.iasKts,
              gsKts: snap.gsKts,
              altAglFt: snap.altAglFt,
              vsFpm: snap.vsFpm,
              hdgDeg: snap.hdgDeg,
              thrPct: snap.thrPct,
              engineN1: snap.engineN1,
              flapsDeg: snap.flapsDeg,
              gearDown: snap.gearDown,
              gearExtension: snap.gearExtension,
              spoilersDeployed: snap.spoilersDeployed,
              spoilersArmed: snap.spoilersArmed,
              brakesOn: snap.brakesOn,
              reverseActive: snap.reverseActive,
              onGround: snap.onGround,
              onRunway: snap.onRunway,
              stallWarning: snap.stallWarning,
              sinkRateWarning: snap.sinkRateWarning,
              gearWarning: snap.gearWarning,
              goAroundActive: snap.goAroundActive,
              rolloutComplete: snap.rolloutComplete,
              crashed: snap.crashed,
              touchdownRecord: snap.touchdownRecord
            }
          });
        }
      }
    } else {
      const lerpRate = 1 - Math.exp(-14 * dt);
      if (remotePlane.lastRecvTime > 0) {
        remotePlane.targetPos.addScaledVector(remotePlane.velocity, dt);
      }
      remotePlane.position.lerp(remotePlane.targetPos, lerpRate);
      remotePlane.quaternion.slerp(remotePlane.targetQuat, lerpRate);

      aircraft.syncFromPhysics(remotePlane, dt);
      spotter.update(dt, appState === 'playing' ? keys : new Set(), remotePlane.position);
      camera.updateMatrixWorld();
      world.update(dt, remotePlane.position, camera.position, camera);
      const papi = world.updatePapi(remotePlane.position);
      const distM = spotter.position.distanceTo(remotePlane.position);

      hud.update(remotePlane.hud, papi.status, dt, { isSpotter: true, mpConnected: net.connected });
      audio.update(remotePlane.hud, dt, distM);

      if (net.connected) {
        spotterSendAccum += dt;
        if (spotterSendAccum >= 0.066) {
          spotterSendAccum = 0;
          net.send('spotter', spotter.getPose());
        }
      }
    }

    mpUI.tick(dt);
    renderer.render(scene, camera);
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
if (appState === 'menu') {
  cameraRig.updateMenuOrbit(physics.position, 0.016);
} else if (localRole === 'pilot') {
  cameraRig.update(physics, 0.016);
} else {
  spotter.update(0.016, keys, physics.position);
}
camera.updateMatrixWorld();
world.update(0.016, physics.position, camera.position, camera);
world.updatePapi(physics.position);
renderer.render(scene, camera);
reportPerf();

requestAnimationFrame(animate);
