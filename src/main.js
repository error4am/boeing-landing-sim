import * as THREE from 'three';
import './styles.css';
import { Environment, HOME_ORIGIN, getGroundHeight } from './environment/Environment.js';
import { GlobeView } from './environment/GlobeView.js';
import { F16Aircraft, GEAR_HEIGHT } from './aircraft/F16Aircraft.js';
import { F16Cockpit } from './cockpit/F16Cockpit.js';
import { CockpitInteraction } from './cockpit/CockpitInteraction.js';
import { FlightControls } from './controls/FlightControls.js';
import { FlightPhysics } from './physics/FlightPhysics.js';
import { CameraManager } from './camera/CameraManager.js';
import { FlightHUD } from './hud/FlightHUD.js';
import { FlightAudio } from './audio/FlightAudio.js';
import { AtcChecklistSystem } from './avionics/AtcChecklistSystem.js';
import { NavSystem } from './avionics/NavSystem.js';

const container = document.getElementById('app');

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
  logarithmicDepthBuffer: true
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();

const environment = new Environment(scene, renderer);
const aircraft = new F16Aircraft();
const cockpit = new F16Cockpit();
aircraft.mesh.add(cockpit.group);
scene.add(aircraft.mesh);

const physics = new FlightPhysics({
  gearHeight: GEAR_HEIGHT,
  getGroundHeight
});

const navSystem = new NavSystem();
const controls = new FlightControls(renderer.domElement);
const audio = new FlightAudio();
const cameraManager = new CameraManager(window.innerWidth / window.innerHeight, {
  onCockpitVisibilityChange: (isInterior) => {
    aircraft.setCockpitView(isInterior);
    cockpit.setVisible(isInterior);
  }
});
let globeMode = false;

const hud = new FlightHUD(container, {
  onGlobeClick: () => setGlobeMode(!globeMode)
});

let exteriorLightsOn = true;

function cycleNavStation() {
  audio.unlock();
  navSystem.cycleStation();
  const navData = navSystem.compute(physics.position);
  atcChecklist.notifyStationChange(navData);
  cockpit.instruments.markDirty();
  audio.playSwitchClick();
}

const atcChecklist = new AtcChecklistSystem(container, {
  audio,
  onNavClick: cycleNavStation,
  onAtcClick: () => {
    audio.unlock();
    const navData = navSystem.compute(physics.position);
    atcChecklist.requestClearance(
      physics.getTelemetry(),
      physics.position,
      environment.getPapiStatus(physics.position, navData.station),
      navData
    );
  }
});

const globeView = new GlobeView(container, renderer.domElement, {
  aspect: (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
  onClose: () => setGlobeMode(false),
  onFlyTo: (dest) => {
    if (!dest) return;
    audio.unlock();
    if (dest.isHome) {
      environment.setOrigin(HOME_ORIGIN.lat, HOME_ORIGIN.lon, true, HOME_ORIGIN.name);
      physics.reset();
      controls.reset();
      navSystem.reset();
      cameraManager.recenter();
      cameraManager.snapTo(physics);
      cockpit.instruments.markDirty();
      atcChecklist.reset();
    } else {
      environment.setOrigin(dest.lat, dest.lon, false, dest.name || 'Satellite Region');
      physics.teleportAirborne(1400, 145);
      controls.setThrottle(0.72);
      cameraManager.recenter();
      cameraManager.snapTo(physics);
      cockpit.instruments.markDirty();
    }
    setGlobeMode(false);
    environment.update(cameraManager.camera.position, physics.position, 0.016, physics.getWindInfo());
  }
});

function setGlobeMode(active) {
  globeMode = Boolean(active);
  controls.setInputPaused(globeMode);
  const geo = environment.getGeoCoords(physics.position);
  globeView.setActive(globeMode, geo);
  hud.root.hidden = globeMode;
  atcChecklist.checklistEl.hidden = globeMode;
  atcChecklist.atcEl.hidden = globeMode;
}

function unlockAudio() {
  audio.unlock();
}
window.addEventListener('pointerdown', unlockAudio, { passive: true });
window.addEventListener('keydown', unlockAudio, { passive: true });

function handleCockpitAction(actionId) {
  audio.unlock();
  switch (actionId) {
    case 'left-mfd':
      cockpit.instruments.toggleLeftMfdMode();
      audio.playSwitchClick();
      break;
    case 'g-meter':
      physics.resetPeakG();
      cockpit.instruments.markDirty();
      audio.playSwitchClick();
      break;
    case 'adi':
      cockpit.instruments.toggleAdiDigital();
      audio.playSwitchClick();
      break;
    case 'hsi':
      cockpit.instruments.toggleHsiMode();
      audio.playSwitchClick();
      break;
    case 'altimeter':
      cockpit.instruments.toggleAltMode();
      audio.playSwitchClick();
      break;
    case 'vsi':
      cockpit.instruments.toggleVsiDigital();
      audio.playSwitchClick();
      break;
    case 'ded-strip':
      cockpit.instruments.toggleAltMode();
      cockpit.instruments.toggleHsiMode();
      audio.playSwitchClick();
      break;
    case 'rpm-gauge':
      physics.toggleAfterburnerGate();
      cockpit.instruments.markDirty();
      audio.playSwitchClick();
      break;
    case 'gear-handle':
      if (physics.toggleGear()) {
        audio.playHydraulic('gear');
      }
      audio.playSwitchClick();
      break;
    case 'airbrake-switch':
      physics.toggleAirbrake();
      audio.playHydraulic('brake');
      audio.playSwitchClick();
      break;
    case 'parking-brake':
      physics.toggleParkingBrake();
      cockpit.instruments.markDirty();
      audio.playSwitchClick();
      break;
    case 'engine-master':
      physics.toggleEngine();
      cockpit.instruments.markDirty();
      audio.playSwitchClick();
      break;
    case 'ext-lights':
      exteriorLightsOn = !exteriorLightsOn;
      aircraft.setExteriorLights(exteriorLightsOn);
      audio.playSwitchClick();
      break;
    case 'wind-preset': {
      const windInfo = physics.cycleWindPreset();
      atcChecklist.notifyWindChange(windInfo);
      cockpit.instruments.markDirty();
      audio.playSwitchClick();
      break;
    }
    case 'nav-select': {
      navSystem.cycleStation();
      const navData = navSystem.compute(physics.position);
      atcChecklist.notifyStationChange(navData);
      cockpit.instruments.markDirty();
      audio.playSwitchClick();
      break;
    }
    case 'throttle-lever': {
      const t = controls.throttle;
      const next = t < 0.25 ? 0.5 : t < 0.7 ? 0.8 : t < 0.95 ? 1.0 : 0.0;
      controls.setThrottle(next);
      audio.playSwitchClick();
      break;
    }
    case 'hud-brightness':
      hud.cycleHudMode();
      audio.playSwitchClick();
      break;
    case 'cockpit-lights':
      cockpit.cycleLightingMode();
      audio.playSwitchClick();
      break;
    case 'audio-mute':
      audio.toggleMute();
      audio.playSwitchClick();
      break;
    case 'master-caution':
      audio.silenceCaution(6);
      audio.playSwitchClick();
      break;
  }
}

const cockpitInteraction = new CockpitInteraction(
  container,
  renderer.domElement,
  cockpit,
  handleCockpitAction
);

aircraft.mesh.position.copy(physics.position);
aircraft.mesh.quaternion.copy(physics.quaternion);
cameraManager.snapTo(physics);
environment.update(cameraManager.camera.position, physics.position, 0.016, physics.getWindInfo());

function getCameraHudInfo() {
  const { pitchOffsetDeg, yawOffsetDeg } = cameraManager.getLookOffsetDeg(physics);
  return {
    distance: cameraManager.getDistance(),
    isCockpit: cameraManager.isCockpitView(),
    isExternalOrbiting: cameraManager.isExternalOrbiting(),
    fov: cameraManager.getFov(),
    pitchOffsetDeg,
    yawOffsetDeg,
    muted: audio.isMuted()
  };
}

const initialTelemetry = physics.getTelemetry();
const initialNav = navSystem.compute(physics.position);
initialNav.geo = environment.getGeoCoords(physics.position);
hud.update(initialTelemetry, getCameraHudInfo(), initialNav);
atcChecklist.update(
  initialTelemetry,
  controls.getState(),
  physics.position,
  { exteriorLightsOn },
  environment.getPapiStatus(physics.position, initialNav.station),
  initialNav
);

function handleResize() {
  const width = container.clientWidth || window.innerWidth;
  const height = container.clientHeight || window.innerHeight;
  if (width <= 0 || height <= 0) return;
  renderer.setSize(width, height, false);
  cameraManager.resize(width, height);
  globeView.resize(width, height);
}

window.addEventListener('resize', handleResize);
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(handleResize).observe(container);
}

let lastTime = performance.now();

function animate(now) {
  requestAnimationFrame(animate);

  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  controls.update(dt);

  if (controls.consumeGlobeToggle()) {
    setGlobeMode(!globeMode);
  }

  if (globeMode) {
    globeView.update(dt, environment.getGeoCoords(physics.position));
    globeView.render(renderer);
    return;
  }

  if (controls.consumeReset()) {
    environment.setOrigin(HOME_ORIGIN.lat, HOME_ORIGIN.lon, true, HOME_ORIGIN.name);
    physics.reset();
    controls.reset();
    navSystem.reset();
    cameraManager.recenter();
    cameraManager.snapTo(physics);
    cockpit.instruments.markDirty();
    atcChecklist.reset();
  }

  if (controls.consumeCameraToggle()) {
    cameraManager.toggleMode();
  }

  if (controls.consumeRecenterCamera()) {
    cameraManager.recenter();
  }

  if (controls.consumeGearToggle()) {
    if (physics.toggleGear()) {
      audio.playHydraulic('gear');
    }
  }

  if (controls.consumeAirbrakeToggle()) {
    physics.toggleAirbrake();
    audio.playHydraulic('brake');
  }

  if (controls.consumeParkingBrakeToggle()) {
    physics.toggleParkingBrake();
    cockpit.instruments.markDirty();
    audio.playSwitchClick();
  }

  if (controls.consumeLightToggle()) {
    cockpit.cycleLightingMode();
    audio.playSwitchClick();
  }

  if (controls.consumeMuteToggle()) {
    audio.toggleMute();
  }

  if (controls.consumeChecklistToggle()) {
    atcChecklist.toggleCollapsed();
  }

  if (controls.consumeNavToggle()) {
    cycleNavStation();
  }

  if (controls.consumeWindCycle()) {
    const windInfo = physics.cycleWindPreset();
    atcChecklist.notifyWindChange(windInfo);
    cockpit.instruments.markDirty();
    audio.playSwitchClick();
  }

  if (controls.consumeAtcRequest()) {
    const navData = navSystem.compute(physics.position);
    atcChecklist.requestClearance(
      physics.getTelemetry(),
      physics.position,
      environment.getPapiStatus(physics.position, navData.station),
      navData
    );
  }

  const controlState = controls.getState();
  cameraManager.addLookDelta(controlState.lookDeltaX, controlState.lookDeltaY);
  cameraManager.adjustDistance(controlState.cameraDistanceDelta);

  physics.update(dt, controlState);
  if (physics.consumeTouchdown()) {
    audio.playTouchdown();
  }

  const telemetry = physics.getTelemetry();
  const navData = navSystem.compute(physics.position);
  navData.geo = environment.getGeoCoords(physics.position);

  aircraft.mesh.position.copy(physics.position);
  aircraft.mesh.quaternion.copy(physics.quaternion);
  aircraft.updateControlSurfaces(
    controlState,
    physics.engineThrottle,
    telemetry.gearDeploy,
    telemetry.airbrakeDeploy,
    telemetry.afterburnerRatio,
    telemetry
  );

  cameraManager.update(dt, physics, getGroundHeight);

  const pointerInfo = controls.getPointerInfo();
  const pendingClick = controls.consumeClick();
  cockpitInteraction.update(
    cameraManager.isCockpitView(),
    cameraManager.camera,
    pointerInfo,
    pendingClick
  );

  cockpit.update(
    telemetry,
    controlState,
    dt,
    {
      exteriorLightsOn,
      hudMode: hud.hudMode,
      muted: audio.isMuted(),
      cautionAck: audio.isCautionSilenced()
    },
    navData
  );

  audio.update(telemetry, cameraManager.isCockpitView(), dt);
  environment.update(cameraManager.camera.position, physics.position, dt, physics.getWindInfo());

  const papiStatus = environment.getPapiStatus(physics.position, navData.station);
  hud.update(telemetry, getCameraHudInfo(), navData);
  atcChecklist.update(
    telemetry,
    controlState,
    physics.position,
    { exteriorLightsOn },
    papiStatus,
    navData
  );

  renderer.render(scene, cameraManager.camera);
}

requestAnimationFrame(animate);
