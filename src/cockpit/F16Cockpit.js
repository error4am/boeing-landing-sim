import * as THREE from 'three';
import { CockpitInstruments } from '../avionics/CockpitInstruments.js';
import { HudCombiner3D } from './HudCombiner3D.js';

export const PILOT_EYE_OFFSET = new THREE.Vector3(0, 1.06, -2.14);

function createConsoleTexture(side) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#252e39';
  ctx.fillRect(0, 0, 512, 256);

  const panels =
    side === 'left'
      ? ['ENG', 'FUEL', 'ELEC', 'TRIM']
      : ['COMM', 'SNSR', 'ECS', 'LIGHT'];

  const panelW = 116;
  for (let i = 0; i < 4; i++) {
    const px = 10 + i * 124;
    ctx.fillStyle = '#1b222c';
    ctx.fillRect(px, 14, panelW, 228);
    ctx.strokeStyle = '#5a6b7e';
    ctx.lineWidth = 2;
    ctx.strokeRect(px, 14, panelW, 228);

    ctx.fillStyle = '#7ef9c0';
    ctx.font = 'bold 18px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(panels[i], px + panelW / 2, 42);

    for (let r = 0; r < 3; r++) {
      const sy = 80 + r * 54;
      ctx.fillStyle = '#84b8a8';
      ctx.fillRect(px + 14, sy - 8, 44, 6);

      ctx.fillStyle = '#8b99ab';
      ctx.fillRect(px + 28, sy + 4, 16, 20);
      ctx.fillStyle = '#dbe6f2';
      ctx.fillRect(px + 31, sy + 6, 10, 8);

      ctx.beginPath();
      ctx.arc(px + 84, sy + 10, 13, 0, Math.PI * 2);
      ctx.fillStyle = '#2f3a47';
      ctx.fill();
      ctx.strokeStyle = '#7ef9c0';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(px + 84, sy + 10);
      ctx.lineTo(
        px + 84 + Math.cos(-0.6 + r * 0.7) * 10,
        sy + 10 + Math.sin(-0.6 + r * 0.7) * 10
      );
      ctx.strokeStyle = '#d8f3ff';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(px + 18, sy + 14, 4, 0, Math.PI * 2);
      ctx.fillStyle = r === 1 && i === 1 ? '#ffb84d' : '#52ff9a';
      ctx.fill();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function tagInteractive(obj, meta) {
  obj.userData.interactive = meta;
  obj.traverse((child) => {
    child.userData.interactive = meta;
  });
}

/**
 * Sculpted, interactive first-person F-16C Block 50 cockpit interior.
 * Includes curved glare shield, HUD optics & combiner, clickable main panel,
 * 3D clickable gear/brake/engine/lighting/HUD switches, angled backlit consoles,
 * detailed HOTAS, rear-view mirrors, and reclined ACES II ejection seat.
 */
export class F16Cockpit {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'F16CockpitInterior';
    this.group.visible = false;

    this.instruments = new CockpitInstruments();
    this.hudCombiner = new HudCombiner3D();
    this._leftConsoleTex = createConsoleTexture('left');
    this._rightConsoleTex = createConsoleTexture('right');
    this._materials = this._createMaterials();
    this._interactiveObjects = [];

    this.lightingMode = 'DAY'; // 'DAY' | 'NVG' | 'LOW'

    this._buildTubAndConsoles();
    this._buildInstrumentPanelAndGlareShield();
    this._buildHudCombiner();
    this._buildCanopyFrameAndMirrors();
    this._buildEjectionSeat();
    this._buildAnimatedAndClickableControls();
    this._buildLighting();
  }

  _createMaterials() {
    return {
      cockpitDark: new THREE.MeshStandardMaterial({
        color: 0x38414e,
        roughness: 0.7,
        metalness: 0.22
      }),
      panelGrey: new THREE.MeshStandardMaterial({
        color: 0x4f5c6c,
        roughness: 0.6,
        metalness: 0.28
      }),
      frameBlack: new THREE.MeshStandardMaterial({
        color: 0x262e38,
        roughness: 0.56,
        metalness: 0.36
      }),
      gripAccent: new THREE.MeshStandardMaterial({
        color: 0x677588,
        roughness: 0.46,
        metalness: 0.38
      }),
      chrome: new THREE.MeshStandardMaterial({
        color: 0xdce4ed,
        roughness: 0.22,
        metalness: 0.88
      }),
      cushion: new THREE.MeshStandardMaterial({
        color: 0x2f363e,
        roughness: 0.88,
        metalness: 0.08
      }),
      harness: new THREE.MeshStandardMaterial({
        color: 0x5c6452,
        roughness: 0.8,
        metalness: 0.1
      }),
      cautionYellow: new THREE.MeshBasicMaterial({ color: 0xf5c83b }),
      redCap: new THREE.MeshStandardMaterial({
        color: 0xc9382c,
        roughness: 0.45,
        metalness: 0.2
      }),
      trimButton: new THREE.MeshBasicMaterial({ color: 0xff5c5c }),
      throttleMarker: new THREE.MeshBasicMaterial({ color: 0x7ef9c0 }),
      hudLens: new THREE.MeshBasicMaterial({ color: 0x42d684 }),
      mirrorGlass: new THREE.MeshStandardMaterial({
        color: 0x9bb5c7,
        roughness: 0.08,
        metalness: 0.92
      }),
      leftConsoleScreen: new THREE.MeshBasicMaterial({ map: this._leftConsoleTex }),
      rightConsoleScreen: new THREE.MeshBasicMaterial({ map: this._rightConsoleTex }),
      instrumentScreen: new THREE.MeshBasicMaterial({ map: this.instruments.texture }),
      combinerGlass: new THREE.MeshPhysicalMaterial({
        color: 0x62ffaf,
        roughness: 0.05,
        metalness: 0.0,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false
      }),
      aoaSlow: new THREE.MeshBasicMaterial({ color: 0x331616 }),
      aoaOnSpeed: new THREE.MeshBasicMaterial({ color: 0x16331e }),
      aoaFast: new THREE.MeshBasicMaterial({ color: 0x332814 }),
      masterCaution: new THREE.MeshBasicMaterial({ color: 0x3a2a12 }),
      gearLed: new THREE.MeshBasicMaterial({ color: 0x52ff9a }),
      brakeLed: new THREE.MeshBasicMaterial({ color: 0x26323c }),
      gearKnob: new THREE.MeshStandardMaterial({
        color: 0xe6edf5,
        roughness: 0.35,
        metalness: 0.25
      })
    };
  }

  _registerInteractive(obj, meta) {
    tagInteractive(obj, meta);
    this._interactiveObjects.push(obj);
  }

  _buildTubAndConsoles() {
    // Cockpit floor & lower rudder pedal well
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(0.74, 0.04, 1.75),
      this._materials.cockpitDark
    );
    floor.position.set(0, 0.34, -2.48);
    this.group.add(floor);

    for (const sign of [-1, 1]) {
      const pedal = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.09, 0.03),
        this._materials.gripAccent
      );
      pedal.position.set(0.12 * sign, 0.42, -2.92);
      pedal.rotation.x = -0.35;
      this.group.add(pedal);
    }

    // Sidewalls & angled backlit consoles (kept outside |x| >= 0.315 for clear panel view)
    for (const sign of [-1, 1]) {
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 0.44, 1.7),
        this._materials.cockpitDark
      );
      wall.position.set(0.41 * sign, 0.54, -2.48);
      this.group.add(wall);

      const consoleGroup = new THREE.Group();
      consoleGroup.position.set(0.32 * sign, 0.48, -2.36);
      consoleGroup.rotation.z = sign * 0.08;

      const consoleBox = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.22, 1.18),
        this._materials.panelGrey
      );
      const plate = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.015, 1.12),
        this._materials.frameBlack
      );
      plate.position.y = 0.112;

      const deckGeo = new THREE.PlaneGeometry(1.08, 0.145);
      deckGeo.rotateX(-Math.PI / 2);
      deckGeo.rotateY(sign < 0 ? Math.PI / 2 : -Math.PI / 2);
      const deckMat =
        sign < 0 ? this._materials.leftConsoleScreen : this._materials.rightConsoleScreen;
      const deck = new THREE.Mesh(deckGeo, deckMat);
      deck.position.y = 0.122;

      // Raised 3D switch guards & rotary knobs along rear console deck
      for (let k = 0; k < 3; k++) {
        const knob = new THREE.Mesh(
          new THREE.CylinderGeometry(0.012, 0.014, 0.016, 10),
          this._materials.gripAccent
        );
        knob.position.set(-0.03 * sign, 0.13, 0.14 + k * 0.16);
        consoleGroup.add(knob);
      }

      consoleGroup.add(consoleBox, plate, deck);
      this.group.add(consoleGroup);
    }
  }

  _buildInstrumentPanelAndGlareShield() {
    // 3D outer panel housing & metallic bezel trim
    const backing = new THREE.Mesh(
      new THREE.BoxGeometry(0.74, 0.41, 0.12),
      this._materials.cockpitDark
    );
    backing.position.set(0, 0.635, -3.03);
    backing.rotation.x = -0.18;
    this.group.add(backing);

    // Clickable main instrument display plane (1024x512 CanvasTexture)
    const panelGeo = new THREE.PlaneGeometry(0.66, 0.34);
    this.panelMesh = new THREE.Mesh(panelGeo, this._materials.instrumentScreen);
    this.panelMesh.position.set(0, 0.64, -2.96);
    this.panelMesh.rotation.x = -0.18;
    this.group.add(this.panelMesh);
    this._registerInteractive(this.panelMesh, {
      id: 'instrument-panel',
      isPanelCanvas: true
    });

    // Sculpted curved glare shield hood (3 arched segments, zero dial overlap)
    const glareGroup = new THREE.Group();
    const centerHood = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.032, 0.24),
      this._materials.frameBlack
    );
    centerHood.position.set(0, 0.85, -3.08);
    centerHood.rotation.x = 0.04;
    glareGroup.add(centerHood);

    for (const sign of [-1, 1]) {
      const wingHood = new THREE.Mesh(
        new THREE.BoxGeometry(0.2, 0.03, 0.22),
        this._materials.frameBlack
      );
      wingHood.position.set(0.29 * sign, 0.835, -3.07);
      wingHood.rotation.z = -sign * 0.14;
      wingHood.rotation.x = 0.04;
      glareGroup.add(wingHood);
    }
    this.group.add(glareGroup);

    // Left eyebrow AoA Indexer Pod
    const indexerHousing = new THREE.Mesh(
      new THREE.BoxGeometry(0.038, 0.09, 0.034),
      this._materials.frameBlack
    );
    indexerHousing.position.set(-0.18, 0.92, -3.05);
    this.group.add(indexerHousing);

    const ledGeo = new THREE.BoxGeometry(0.018, 0.018, 0.012);
    this.aoaFastLed = new THREE.Mesh(ledGeo, this._materials.aoaFast);
    this.aoaFastLed.position.set(-0.18, 0.946, -3.034);
    this.aoaOnSpeedLed = new THREE.Mesh(ledGeo, this._materials.aoaOnSpeed);
    this.aoaOnSpeedLed.position.set(-0.18, 0.92, -3.034);
    this.aoaSlowLed = new THREE.Mesh(ledGeo, this._materials.aoaSlow);
    this.aoaSlowLed.position.set(-0.18, 0.894, -3.034);
    this.group.add(this.aoaFastLed, this.aoaOnSpeedLed, this.aoaSlowLed);

    // Right eyebrow Master Caution & Systems Pod (clickable Master Caution)
    const warnPod = new THREE.Mesh(
      new THREE.BoxGeometry(0.082, 0.056, 0.034),
      this._materials.frameBlack
    );
    warnPod.position.set(0.2, 0.898, -3.04);
    this.group.add(warnPod);

    this.masterCautionMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.042, 0.022, 0.014),
      this._materials.masterCaution
    );
    this.masterCautionMesh.position.set(0.188, 0.908, -3.022);
    this.group.add(this.masterCautionMesh);
    this._registerInteractive(this.masterCautionMesh, {
      id: 'master-caution',
      label: 'MASTER CAUTION',
      hint: 'Click to acknowledge / silence tone'
    });

    this.gearEyebrowLed = new THREE.Mesh(
      new THREE.BoxGeometry(0.016, 0.014, 0.014),
      this._materials.gearLed
    );
    this.gearEyebrowLed.position.set(0.222, 0.908, -3.022);
    this.brakeEyebrowLed = new THREE.Mesh(
      new THREE.BoxGeometry(0.016, 0.014, 0.014),
      this._materials.brakeLed
    );
    this.brakeEyebrowLed.position.set(0.222, 0.886, -3.022);
    this.group.add(this.gearEyebrowLed, this.brakeEyebrowLed);
  }

  _buildHudCombiner() {
    // F-16 HUD pedestal + recessed green projection lens + twin combiner brackets
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.036, 0.14),
      this._materials.frameBlack
    );
    base.position.set(0, 0.88, -3.05);
    this.group.add(base);

    const lens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.052, 0.052, 0.01, 18),
      this._materials.hudLens
    );
    lens.position.set(0, 0.896, -3.03);
    this.group.add(lens);

    for (const sign of [-1, 1]) {
      const strut = new THREE.Mesh(
        new THREE.BoxGeometry(0.018, 0.25, 0.024),
        this._materials.frameBlack
      );
      strut.position.set(0.14 * sign, 1.015, -3.04);
      strut.rotation.x = -0.35;
      this.group.add(strut);
    }

    const combiner = new THREE.Mesh(
      new THREE.PlaneGeometry(0.26, 0.25),
      this.hudCombiner.material
    );
    combiner.position.set(0, 1.03, -3.04);
    combiner.rotation.x = -0.35;
    this.group.add(combiner);
  }

  _buildCanopyFrameAndMirrors() {
    // Canopy sill rails, yellow/black latches, and rear-view mirrors
    for (const sign of [-1, 1]) {
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(0.045, 0.045, 1.65),
        this._materials.frameBlack
      );
      rail.position.set(0.39 * sign, 0.74, -2.48);
      this.group.add(rail);

      const latch = new THREE.Mesh(
        new THREE.BoxGeometry(0.018, 0.02, 0.09),
        this._materials.cautionYellow
      );
      latch.position.set(0.37 * sign, 0.76, -2.62);
      this.group.add(latch);

      // Compact canopy-mounted rear-view mirror housing
      const mirrorGroup = new THREE.Group();
      mirrorGroup.position.set(0.28 * sign, 1.07, -2.86);
      mirrorGroup.rotation.y = -sign * 0.35;
      const housing = new THREE.Mesh(
        new THREE.BoxGeometry(0.068, 0.036, 0.022),
        this._materials.frameBlack
      );
      const glass = new THREE.Mesh(
        new THREE.PlaneGeometry(0.056, 0.026),
        this._materials.mirrorGlass
      );
      glass.position.z = 0.012;
      mirrorGroup.add(housing, glass);
      this.group.add(mirrorGroup);
    }

    // Aft canopy bow arch behind pilot seat
    const bow = new THREE.Mesh(
      new THREE.TorusGeometry(0.41, 0.034, 10, 24, Math.PI),
      this._materials.frameBlack
    );
    bow.position.set(0, 0.74, -1.72);
    this.group.add(bow);
  }

  _buildEjectionSeat() {
    // 30-deg reclined ACES II ejection seat behind/beneath pilot eye (z >= -1.86)
    const seatGroup = new THREE.Group();
    seatGroup.position.set(0, 0.36, -2.02);

    const pan = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.08, 0.36),
      this._materials.cushion
    );
    pan.position.set(0, 0.04, 0.06);
    seatGroup.add(pan);

    const backrest = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.56, 0.08),
      this._materials.cushion
    );
    backrest.position.set(0, 0.34, 0.23);
    backrest.rotation.x = -0.34;
    seatGroup.add(backrest);

    const headrest = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.22, 0.1),
      this._materials.frameBlack
    );
    headrest.position.set(0, 0.66, 0.34);
    headrest.rotation.x = -0.25;
    seatGroup.add(headrest);

    // Shoulder harness straps
    for (const sign of [-1, 1]) {
      const strap = new THREE.Mesh(
        new THREE.BoxGeometry(0.045, 0.44, 0.02),
        this._materials.harness
      );
      strap.position.set(0.08 * sign, 0.34, 0.18);
      strap.rotation.x = -0.34;
      seatGroup.add(strap);
    }

    // Center yellow/black ejection pull handle between pilot's knees
    const ejHandle = new THREE.Mesh(
      new THREE.TorusGeometry(0.04, 0.009, 8, 14),
      this._materials.cautionYellow
    );
    ejHandle.position.set(0, 0.11, -0.12);
    ejHandle.rotation.x = 0.6;
    seatGroup.add(ejHandle);

    this.group.add(seatGroup);
  }

  _createSwitchBase(x, y, z, col = 0x262e38) {
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(0.046, 0.016, 0.052),
      this._materials.frameBlack
    );
    base.position.set(x, y, z);
    this.group.add(base);
  }

  _buildAnimatedAndClickableControls() {
    // 1. 3D Clickable Landing Gear Handle (left panel flank)
    this.gearHandlePivot = new THREE.Group();
    this.gearHandlePivot.position.set(-0.33, 0.72, -2.9);
    const gearArm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 0.065, 8),
      this._materials.chrome
    );
    gearArm.rotation.x = Math.PI / 2;
    gearArm.position.z = 0.032;
    const gearKnob = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.016, 14),
      this._materials.gearKnob
    );
    gearKnob.rotation.z = Math.PI / 2;
    gearKnob.position.z = 0.065;
    this.gearHandlePivot.add(gearArm, gearKnob);
    this.group.add(this.gearHandlePivot);
    this._registerInteractive(this.gearHandlePivot, {
      id: 'gear-handle',
      label: 'LANDING GEAR HANDLE',
      hint: 'Click or press G'
    });

    // 2. Left console HOTAS Throttle (clickable to step detents)
    const throttleTrack = new THREE.Mesh(
      new THREE.BoxGeometry(0.064, 0.03, 0.26),
      this._materials.frameBlack
    );
    throttleTrack.position.set(-0.3, 0.615, -2.56);
    this.group.add(throttleTrack);

    const thrMark = new THREE.Mesh(
      new THREE.BoxGeometry(0.008, 0.004, 0.22),
      this._materials.throttleMarker
    );
    thrMark.position.set(-0.268, 0.632, -2.56);
    this.group.add(thrMark);

    this.throttleGrip = new THREE.Group();
    this.throttleGrip.position.set(-0.3, 0.655, -2.48);
    const gripBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.072, 0.05, 0.062),
      this._materials.gripAccent
    );
    const gripCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.076, 12),
      this._materials.frameBlack
    );
    gripCap.rotation.z = Math.PI / 2;
    gripCap.position.y = 0.022;
    const detent = new THREE.Mesh(
      new THREE.BoxGeometry(0.014, 0.014, 0.02),
      this._materials.chrome
    );
    detent.position.set(0.032, 0.01, -0.025);
    this.throttleGrip.add(gripBody, gripCap, detent);
    this.group.add(this.throttleGrip);
    this._registerInteractive(this.throttleGrip, {
      id: 'throttle-lever',
      label: 'THROTTLE DETENT',
      hint: 'Click to step IDLE / 50% / MIL / AB'
    });

    // 3. Left console forward clickable switches: Airbrake, Parking Brake, Engine Master, Ext Lights
    this._createSwitchBase(-0.315, 0.605, -2.76);
    this.airbrakeSwitchPivot = new THREE.Group();
    this.airbrakeSwitchPivot.position.set(-0.315, 0.615, -2.76);
    const brkTog = new THREE.Mesh(
      new THREE.BoxGeometry(0.016, 0.032, 0.014),
      this._materials.chrome
    );
    brkTog.position.y = 0.016;
    this.airbrakeSwitchPivot.add(brkTog);
    this.group.add(this.airbrakeSwitchPivot);
    this._registerInteractive(this.airbrakeSwitchPivot, {
      id: 'airbrake-switch',
      label: 'SPEEDBRAKE SWITCH',
      hint: 'Click or press B'
    });

    this._createSwitchBase(-0.315, 0.605, -2.84);
    this.parkingBrakePivot = new THREE.Group();
    this.parkingBrakePivot.position.set(-0.315, 0.615, -2.84);
    const pbkShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.006, 0.006, 0.036, 8),
      this._materials.cautionYellow
    );
    pbkShaft.position.y = 0.018;
    const pbkHead = new THREE.Mesh(
      new THREE.BoxGeometry(0.026, 0.014, 0.016),
      this._materials.cautionYellow
    );
    pbkHead.position.y = 0.036;
    this.parkingBrakePivot.add(pbkShaft, pbkHead);
    this.group.add(this.parkingBrakePivot);
    this._registerInteractive(this.parkingBrakePivot, {
      id: 'parking-brake',
      label: 'PARKING BRAKE',
      hint: 'Click or press P'
    });

    this._createSwitchBase(-0.315, 0.605, -2.32);
    this.engineSwitchPivot = new THREE.Group();
    this.engineSwitchPivot.position.set(-0.315, 0.615, -2.32);
    const engCap = new THREE.Mesh(
      new THREE.BoxGeometry(0.022, 0.034, 0.022),
      this._materials.redCap
    );
    engCap.position.y = 0.017;
    this.engineSwitchPivot.add(engCap);
    this.group.add(this.engineSwitchPivot);
    this._registerInteractive(this.engineSwitchPivot, {
      id: 'engine-master',
      label: 'ENGINE MASTER',
      hint: 'Click to toggle Engine Run / Cutoff'
    });

    this._createSwitchBase(-0.315, 0.605, -2.23);
    this.extLightSwitchPivot = new THREE.Group();
    this.extLightSwitchPivot.position.set(-0.315, 0.615, -2.23);
    const extTog = new THREE.Mesh(
      new THREE.CylinderGeometry(0.006, 0.006, 0.03, 8),
      this._materials.chrome
    );
    extTog.position.y = 0.015;
    this.extLightSwitchPivot.add(extTog);
    this.group.add(this.extLightSwitchPivot);
    this._registerInteractive(this.extLightSwitchPivot, {
      id: 'ext-lights',
      label: 'EXTERIOR LIGHTS',
      hint: 'Click to toggle Nav & Landing Lights'
    });

    this._createSwitchBase(-0.315, 0.605, -2.41);
    this.windSwitchPivot = new THREE.Group();
    this.windSwitchPivot.position.set(-0.315, 0.615, -2.41);
    const windTog = new THREE.Mesh(
      new THREE.CylinderGeometry(0.007, 0.007, 0.032, 8),
      this._materials.cautionYellow
    );
    windTog.position.y = 0.016;
    this.windSwitchPivot.add(windTog);
    this.group.add(this.windSwitchPivot);
    this._registerInteractive(this.windSwitchPivot, {
      id: 'wind-preset',
      label: 'WIND PRESET',
      hint: 'Click or press U (CALM / BREEZE / CROSS / GUSTY)'
    });

    // 4. Right console F-16 Force-Sensing Sidestick + Forearm Rest
    this.sidestickPivot = new THREE.Group();
    this.sidestickPivot.position.set(0.305, 0.605, -2.56);

    const boot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.03, 0.03, 12),
      this._materials.cushion
    );
    boot.position.y = 0.015;
    const stickShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.019, 0.1, 10),
      this._materials.frameBlack
    );
    stickShaft.position.y = 0.065;
    const stickGrip = new THREE.Mesh(
      new THREE.BoxGeometry(0.034, 0.078, 0.042),
      this._materials.gripAccent
    );
    stickGrip.position.y = 0.13;
    const trimHat = new THREE.Mesh(
      new THREE.BoxGeometry(0.014, 0.014, 0.012),
      this._materials.trimButton
    );
    trimHat.position.set(0, 0.155, 0.023);
    const pickleBtn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.005, 0.005, 0.008, 8),
      this._materials.chrome
    );
    pickleBtn.rotation.x = Math.PI / 2;
    pickleBtn.position.set(-0.012, 0.145, 0.022);
    this.sidestickPivot.add(boot, stickShaft, stickGrip, trimHat, pickleBtn);
    this.group.add(this.sidestickPivot);

    const armRest = new THREE.Mesh(
      new THREE.BoxGeometry(0.085, 0.04, 0.24),
      this._materials.cushion
    );
    armRest.position.set(0.31, 0.62, -2.32);
    this.group.add(armRest);

    // 5. Right console forward clickable knobs: HUD Brightness, Cockpit Lights, Audio Mute
    const buildKnob = (x, y, z, mat) => {
      const k = new THREE.Group();
      k.position.set(x, y, z);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.022, 12), mat);
      body.position.y = 0.011;
      const ptr = new THREE.Mesh(
        new THREE.BoxGeometry(0.004, 0.006, 0.016),
        this._materials.throttleMarker
      );
      ptr.position.set(0, 0.022, -0.005);
      k.add(body, ptr);
      this.group.add(k);
      return k;
    };

    this.hudKnobPivot = buildKnob(0.315, 0.605, -2.76, this._materials.gripAccent);
    this._registerInteractive(this.hudKnobPivot, {
      id: 'hud-brightness',
      label: 'HUD BRIGHTNESS',
      hint: 'Click to cycle BRIGHT / DIM / OFF'
    });

    this.lightKnobPivot = buildKnob(0.315, 0.605, -2.84, this._materials.gripAccent);
    this._registerInteractive(this.lightKnobPivot, {
      id: 'cockpit-lights',
      label: 'COCKPIT LIGHTING',
      hint: 'Click or press L (DAY / NVG / LOW)'
    });

    this.muteKnobPivot = buildKnob(0.315, 0.605, -2.23, this._materials.gripAccent);
    this._registerInteractive(this.muteKnobPivot, {
      id: 'audio-mute',
      label: 'AUDIO MASTER',
      hint: 'Click or press M to Mute / Unmute'
    });

    this.navKnobPivot = buildKnob(0.315, 0.605, -2.32, this._materials.gripAccent);
    this._registerInteractive(this.navKnobPivot, {
      id: 'nav-select',
      label: 'NAV / TACAN',
      hint: 'Click or press N (KTMP / KFLC)'
    });
  }

  _buildLighting() {
    this.overheadLight = new THREE.PointLight(0xf5f9ff, 2.8, 3.8, 1.0);
    this.overheadLight.position.set(0, 1.12, -2.38);
    this.group.add(this.overheadLight);

    this.consoleLight = new THREE.PointLight(0x7ef9c0, 1.4, 2.5, 1.0);
    this.consoleLight.position.set(0, 0.82, -2.6);
    this.group.add(this.consoleLight);

    this.seatFillLight = new THREE.PointLight(0xdce6f2, 1.1, 2.8, 1.0);
    this.seatFillLight.position.set(0, 0.96, -1.92);
    this.group.add(this.seatFillLight);
  }

  cycleLightingMode() {
    if (this.lightingMode === 'DAY') {
      this.lightingMode = 'NVG';
      this.overheadLight.color.setHex(0x62ff9e);
      this.overheadLight.intensity = 1.9;
      this.consoleLight.color.setHex(0x42ff8c);
      this.consoleLight.intensity = 1.8;
      this.seatFillLight.intensity = 0.5;
    } else if (this.lightingMode === 'NVG') {
      this.lightingMode = 'LOW';
      this.overheadLight.color.setHex(0xd8e8ff);
      this.overheadLight.intensity = 0.85;
      this.consoleLight.color.setHex(0x7ef9c0);
      this.consoleLight.intensity = 0.9;
      this.seatFillLight.intensity = 0.35;
    } else {
      this.lightingMode = 'DAY';
      this.overheadLight.color.setHex(0xf5f9ff);
      this.overheadLight.intensity = 2.8;
      this.consoleLight.color.setHex(0x7ef9c0);
      this.consoleLight.intensity = 1.4;
      this.seatFillLight.intensity = 1.1;
    }
    return this.lightingMode;
  }

  getInteractiveObjects() {
    return this._interactiveObjects;
  }

  setVisible(visible) {
    this.group.visible = visible;
  }

  update(telemetry, controls, dt, uiState = {}, navData = null) {
    if (!this.group.visible) return;

    this.instruments.update(telemetry, dt, navData);

    const hudMode = uiState.hudMode || 'BRIGHT';
    this.hudCombiner.setHudMode(hudMode);
    this.hudCombiner.update(telemetry, navData, dt);

    // Animate throttle grip fore/aft along left console
    const thr = THREE.MathUtils.clamp(controls.throttle ?? 0, 0, 1);
    this.throttleGrip.position.z = -2.48 - thr * 0.16;

    // Subtle sidestick tilt matching pitch/roll input
    this.sidestickPivot.rotation.x = -(controls.pitch ?? 0) * 0.14;
    this.sidestickPivot.rotation.z = (controls.roll ?? 0) * 0.14;

    // Animate 3D cockpit switches & knobs to reflect actual simulation state
    this.gearHandlePivot.rotation.x = (1 - (telemetry.gearTarget ?? 1)) * 0.55 - 0.15;
    this.airbrakeSwitchPivot.rotation.x = (telemetry.airbrakeTarget ?? 0) > 0.5 ? 0.45 : -0.35;
    this.parkingBrakePivot.rotation.x = telemetry.parkingBrake ? 0.5 : -0.3;
    this.engineSwitchPivot.rotation.x = telemetry.engineRunning ? -0.35 : 0.45;
    this.extLightSwitchPivot.rotation.x = uiState.exteriorLightsOn === false ? 0.4 : -0.35;
    this.windSwitchPivot.rotation.x = ((telemetry.windSpeedKts ?? 0) / 22) * 0.7 - 0.35;

    this.hudKnobPivot.rotation.y = hudMode === 'BRIGHT' ? 0.6 : hudMode === 'DIM' ? 0 : -0.6;
    this.lightKnobPivot.rotation.y =
      this.lightingMode === 'DAY' ? 0.6 : this.lightingMode === 'NVG' ? 0 : -0.6;
    this.muteKnobPivot.rotation.y = uiState.muted ? -0.6 : 0.5;
    this.navKnobPivot.rotation.y = navData?.station?.id === 'KFLC' ? 0.55 : -0.55;

    // Eyebrow AoA indexer lights
    const aoa = telemetry.aoaDeg ?? 0;
    this._materials.aoaSlow.color.setHex(aoa > 14 ? 0xff453a : 0x331616);
    this._materials.aoaOnSpeed.color.setHex(aoa >= 9 && aoa <= 14 ? 0x32d74b : 0x16331e);
    this._materials.aoaFast.color.setHex(aoa < 9 && !telemetry.onGround ? 0xffb84d : 0x332814);

    // Eyebrow Master Caution, Gear, Brake LEDs
    const cautionActive = telemetry.isStalling || telemetry.stallWarning || !telemetry.engineRunning;
    const blink = Math.floor(performance.now() / 260) % 2 === 0;
    this._materials.masterCaution.color.setHex(
      cautionActive && (blink || uiState.cautionAck) ? 0xffb84d : 0x3a2a12
    );
    this._materials.gearLed.color.setHex(
      telemetry.gearDeploy > 0.95 ? 0x52ff9a : telemetry.gearDeploy < 0.05 ? 0x1c2822 : 0xffb84d
    );
    this._materials.brakeLed.color.setHex(telemetry.airbrakeDeploy > 0.05 ? 0xffb84d : 0x26323c);
  }

  dispose() {
    this.instruments.dispose();
    this.hudCombiner.dispose();
    this._leftConsoleTex.dispose();
    this._rightConsoleTex.dispose();
  }
}
