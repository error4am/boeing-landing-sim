import * as THREE from 'three';

export const GEAR_HEIGHT = 1.65;

function enableShadows(object) {
  object.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

function createWingShape(points) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    shape.lineTo(points[i][0], points[i][1]);
  }
  shape.closePath();
  return shape;
}

function createAirframeTexture() {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#c8d0d9';
  ctx.fillRect(0, 0, size, size);

  // Subtle tonal panel patches
  for (let y = 0; y < size; y += 128) {
    for (let x = 0; x < size; x += 128) {
      const shade = 192 + ((x * 7 + y * 13) % 20);
      ctx.fillStyle = `rgb(${shade},${shade + 4},${shade + 9})`;
      ctx.fillRect(x, y, 128, 128);
    }
  }

  // Fine aerospace panel seams
  ctx.strokeStyle = 'rgba(40, 48, 58, 0.24)';
  ctx.lineWidth = 2;
  for (let i = 64; i < size; i += 128) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Inspection hatches & rivet dots
  ctx.strokeStyle = 'rgba(35, 42, 52, 0.3)';
  ctx.fillStyle = 'rgba(48, 56, 66, 0.22)';
  ctx.lineWidth = 1.5;
  for (let y = 96; y < size; y += 256) {
    for (let x = 96; x < size; x += 256) {
      ctx.strokeRect(x, y, 42, 28);
      for (let r = 0; r < 6; r++) {
        ctx.fillRect(x - 18 + r * 14, y - 10, 2, 2);
      }
    }
  }

  // Low-vis maintenance walkway line
  ctx.fillStyle = 'rgba(65, 74, 86, 0.18)';
  ctx.fillRect(0, 496, size, 12);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 2);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/**
 * High-detail procedural 3D model of the F-16C Fighting Falcon (1:1 scale, meters).
 * Nose faces -Z, starboard wing is +X, vertical tail is +Y.
 * Landing gear tires rest at y = -GEAR_HEIGHT (-1.65 m).
 */
export class F16Aircraft {
  constructor() {
    this.mesh = new THREE.Group();
    this.mesh.name = 'F16FightingFalcon';

    this.leftFlaperonPivot = new THREE.Group();
    this.rightFlaperonPivot = new THREE.Group();
    this.leftStabilatorPivot = new THREE.Group();
    this.rightStabilatorPivot = new THREE.Group();
    this.rudderPivot = new THREE.Group();

    this.noseGearPivot = new THREE.Group();
    this.leftMainGearPivot = new THREE.Group();
    this.rightMainGearPivot = new THREE.Group();
    this.noseDoorLeft = new THREE.Group();
    this.noseDoorRight = new THREE.Group();
    this.mainDoorLeft = new THREE.Group();
    this.mainDoorRight = new THREE.Group();
    this.airbrakePetals = [];
    this._exteriorLightsOn = true;

    this._airframeTexture = createAirframeTexture();
    this._materials = this._createMaterials();

    this._buildFuselageAndNose();
    this._buildCockpitAndCanopy();
    this._buildChinIntake();
    this._buildLERX();
    this._buildWingsAndFlaperons();
    this._buildTailAndControlSurfaces();
    this._buildAirbrakes();
    this._buildExhaustAndAfterburner();
    this._buildLandingGear();
    this._buildVaporRibbons();

    enableShadows(this.mesh);
    this.canopyMesh.castShadow = false;
    this.plumeOuterMesh.castShadow = false;
    this.plumeOuterMesh.receiveShadow = false;
    this.plumeInnerMesh.castShadow = false;
    this.plumeInnerMesh.receiveShadow = false;
    this.leftVapor.castShadow = false;
    this.rightVapor.castShadow = false;
  }

  _createMaterials() {
    return {
      upperGrey: new THREE.MeshStandardMaterial({
        color: 0x6b7785,
        map: this._airframeTexture,
        roughness: 0.44,
        metalness: 0.28
      }),
      lowerGrey: new THREE.MeshStandardMaterial({
        color: 0x9ea8b4,
        map: this._airframeTexture,
        roughness: 0.48,
        metalness: 0.22
      }),
      radome: new THREE.MeshStandardMaterial({
        color: 0x3d444e,
        roughness: 0.42,
        metalness: 0.16
      }),
      tailAccent: new THREE.MeshStandardMaterial({
        color: 0x323943,
        roughness: 0.46,
        metalness: 0.25
      }),
      darkMetal: new THREE.MeshStandardMaterial({
        color: 0x262a32,
        roughness: 0.34,
        metalness: 0.78
      }),
      chrome: new THREE.MeshStandardMaterial({
        color: 0xdbe2ea,
        roughness: 0.18,
        metalness: 0.9
      }),
      bayPrimer: new THREE.MeshStandardMaterial({
        color: 0x8f3428,
        roughness: 0.6,
        metalness: 0.25
      }),
      intakeDark: new THREE.MeshStandardMaterial({
        color: 0x111418,
        roughness: 0.85,
        metalness: 0.12
      }),
      canopy: new THREE.MeshPhysicalMaterial({
        color: 0xffdf9a,
        roughness: 0.06,
        metalness: 0.08,
        transmission: 0.52,
        transparent: true,
        opacity: 0.72,
        ior: 1.48,
        reflectivity: 0.85
      }),
      strut: new THREE.MeshStandardMaterial({
        color: 0xd4dae2,
        roughness: 0.34,
        metalness: 0.65
      }),
      tire: new THREE.MeshStandardMaterial({
        color: 0x17191d,
        roughness: 0.88,
        metalness: 0.06
      }),
      navRed: new THREE.MeshBasicMaterial({ color: 0xff3b30 }),
      navGreen: new THREE.MeshBasicMaterial({ color: 0x34c759 }),
      navWhite: new THREE.MeshBasicMaterial({ color: 0xf4f8ff }),
      beaconRed: new THREE.MeshBasicMaterial({ color: 0xff2d20 }),
      landingBulb: new THREE.MeshBasicMaterial({ color: 0xfff8dc }),
      afterburnerCore: new THREE.MeshBasicMaterial({
        color: 0xffb347,
        transparent: true,
        opacity: 0
      }),
      afterburnerInner: new THREE.MeshBasicMaterial({
        color: 0x8fd6ff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide
      }),
      afterburnerPlume: new THREE.MeshBasicMaterial({
        color: 0xff7b29,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide
      }),
      vapor: new THREE.MeshBasicMaterial({
        color: 0xf4f9ff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide
      })
    };
  }

  _buildFuselageAndNose() {
    // 32-segment ogive radome (-7.5 to -4.7)
    const radomePts = [
      new THREE.Vector2(0.0, 7.5),
      new THREE.Vector2(0.07, 7.28),
      new THREE.Vector2(0.22, 6.72),
      new THREE.Vector2(0.42, 5.85),
      new THREE.Vector2(0.6, 4.7)
    ];
    const radomeGeo = new THREE.LatheGeometry(radomePts, 32);
    radomeGeo.rotateX(-Math.PI / 2);
    const radome = new THREE.Mesh(radomeGeo, this._materials.radome);
    radome.scale.set(1.0, 0.9, 1.0);
    this.mesh.add(radome);

    // Metallic pitot tube needle at nose tip (-7.5 to -8.12)
    const pitotGeo = new THREE.CylinderGeometry(0.008, 0.024, 0.64, 10);
    pitotGeo.rotateX(-Math.PI / 2);
    const pitot = new THREE.Mesh(pitotGeo, this._materials.chrome);
    pitot.position.set(0, 0, -7.8);
    this.mesh.add(pitot);

    // Radome lightning diverter strips
    for (const angle of [0.4, -0.4, 2.74, -2.74]) {
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(0.015, 0.015, 1.45),
        this._materials.chrome
      );
      strip.position.set(Math.cos(angle) * 0.34, Math.sin(angle) * 0.3, -6.15);
      strip.rotation.y = Math.cos(angle) * 0.16;
      this.mesh.add(strip);
    }

    // Main 32-segment sculpted fuselage (-4.7 to +6.5)
    const bodyPts = [
      new THREE.Vector2(0.6, 4.7),
      new THREE.Vector2(0.71, 3.6),
      new THREE.Vector2(0.77, 2.0),
      new THREE.Vector2(0.78, -0.5),
      new THREE.Vector2(0.77, -4.8),
      new THREE.Vector2(0.71, -6.5)
    ];
    const bodyGeo = new THREE.LatheGeometry(bodyPts, 32);
    bodyGeo.rotateX(-Math.PI / 2);
    const body = new THREE.Mesh(bodyGeo, this._materials.upperGrey);
    body.scale.set(1.1, 0.87, 1.0);
    this.mesh.add(body);

    // Dorsal spine fairing & aerial refueling receptacle plate
    const spineGeo = new THREE.CylinderGeometry(0.24, 0.36, 7.6, 18);
    spineGeo.rotateX(Math.PI / 2);
    const spine = new THREE.Mesh(spineGeo, this._materials.upperGrey);
    spine.position.set(0, 0.62, 2.3);
    spine.scale.set(1.16, 0.68, 1.0);
    this.mesh.add(spine);

    const refuelPlate = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.03, 0.55),
      this._materials.tailAccent
    );
    refuelPlate.position.set(0, 0.87, 0.4);
    this.mesh.add(refuelPlate);

    // Dorsal & ventral UHF/IFF blade antennas
    const topAnt = new THREE.Mesh(
      new THREE.BoxGeometry(0.025, 0.22, 0.26),
      this._materials.tailAccent
    );
    topAnt.position.set(0, 0.96, -0.55);
    topAnt.rotation.x = 0.28;
    this.mesh.add(topAnt);

    const bellyAnt = new THREE.Mesh(
      new THREE.BoxGeometry(0.025, 0.18, 0.22),
      this._materials.tailAccent
    );
    bellyAnt.position.set(0, -0.88, -0.35);
    bellyAnt.rotation.x = -0.24;
    this.mesh.add(bellyAnt);
  }

  _buildCockpitAndCanopy() {
    // Exterior cockpit tub / glare shield (hidden when interior cockpit view is active)
    const tubGeo = new THREE.BoxGeometry(0.62, 0.32, 2.6);
    this.exteriorTubMesh = new THREE.Mesh(tubGeo, this._materials.intakeDark);
    this.exteriorTubMesh.position.set(0, 0.62, -2.7);
    this.mesh.add(this.exteriorTubMesh);

    // Reclined ACES II headrest + pilot helmet with reflective visor
    const seatGeo = new THREE.BoxGeometry(0.32, 0.5, 0.24);
    this.exteriorSeatMesh = new THREE.Mesh(seatGeo, this._materials.darkMetal);
    this.exteriorSeatMesh.position.set(0, 0.86, -1.96);
    this.exteriorSeatMesh.rotation.x = -0.45;
    this.mesh.add(this.exteriorSeatMesh);

    const helmetGroup = new THREE.Group();
    const helmetBall = new THREE.Mesh(
      new THREE.SphereGeometry(0.145, 14, 12),
      this._materials.lowerGrey
    );
    const visor = new THREE.Mesh(
      new THREE.SphereGeometry(0.148, 12, 10, -0.9, 1.8, 0.3, 0.75),
      this._materials.darkMetal
    );
    visor.rotation.y = Math.PI;
    helmetGroup.add(helmetBall, visor);
    helmetGroup.position.set(0, 0.99, -2.26);
    this.helmetMesh = helmetGroup;
    this.mesh.add(this.helmetMesh);

    // 32-segment frameless gold-smoke teardrop bubble canopy
    const canopyGeo = new THREE.SphereGeometry(0.5, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.62);
    canopyGeo.scale(0.86, 1.15, 3.35);
    this.canopyMesh = new THREE.Mesh(canopyGeo, this._materials.canopy);
    this.canopyMesh.position.set(0, 0.62, -2.65);
    this.mesh.add(this.canopyMesh);

    // Exterior canopy sill trim
    for (const sign of [-1, 1]) {
      const sill = new THREE.Mesh(
        new THREE.BoxGeometry(0.04, 0.04, 2.85),
        this._materials.tailAccent
      );
      sill.position.set(0.41 * sign, 0.65, -2.65);
      this.mesh.add(sill);
    }
  }

  _buildChinIntake() {
    const intakeGroup = new THREE.Group();

    // Smiling ventral scoop cowl
    const scoopGeo = new THREE.CylinderGeometry(0.49, 0.46, 3.35, 24, 1, false, 0, Math.PI);
    scoopGeo.rotateX(Math.PI / 2);
    scoopGeo.rotateZ(Math.PI / 2);
    const scoop = new THREE.Mesh(scoopGeo, this._materials.lowerGrey);
    scoop.position.set(0, -0.52, -2.15);
    scoop.scale.set(1.26, 0.86, 1.0);
    intakeGroup.add(scoop);

    // Dark recessed intake throat
    const throatGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.25, 24, 1, false, 0, Math.PI);
    throatGeo.rotateX(Math.PI / 2);
    throatGeo.rotateZ(Math.PI / 2);
    const throat = new THREE.Mesh(throatGeo, this._materials.intakeDark);
    throat.position.set(0, -0.53, -3.74);
    throat.scale.set(1.18, 0.78, 1.0);
    intakeGroup.add(throat);

    // Compressor fan spinner & blades visible inside throat
    const fanGroup = new THREE.Group();
    fanGroup.position.set(0, -0.62, -3.55);
    const spinner = new THREE.Mesh(
      new THREE.ConeGeometry(0.09, 0.2, 12),
      this._materials.chrome
    );
    spinner.rotation.x = -Math.PI / 2;
    fanGroup.add(spinner);

    const bladeGeo = new THREE.BoxGeometry(0.03, 0.3, 0.015);
    for (let i = 0; i < 12; i++) {
      const blade = new THREE.Mesh(bladeGeo, this._materials.darkMetal);
      const a = (i / 12) * Math.PI * 2;
      blade.position.set(Math.cos(a) * 0.16, Math.sin(a) * 0.14, 0.04);
      blade.rotation.z = a + 0.35;
      fanGroup.add(blade);
    }
    intakeGroup.add(fanGroup);

    // Sharp boundary-layer splitter plate
    const splitterGeo = new THREE.BoxGeometry(0.94, 0.12, 0.6);
    const splitter = new THREE.Mesh(splitterGeo, this._materials.lowerGrey);
    splitter.position.set(0, -0.49, -3.6);
    intakeGroup.add(splitter);

    // Smooth belly duct fairing
    const ductGeo = new THREE.CylinderGeometry(0.45, 0.44, 5.2, 18);
    ductGeo.rotateX(Math.PI / 2);
    const duct = new THREE.Mesh(ductGeo, this._materials.lowerGrey);
    duct.position.set(0, -0.56, 0.85);
    duct.scale.set(1.12, 0.65, 1.0);
    intakeGroup.add(duct);

    this.mesh.add(intakeGroup);
  }

  _buildLERX() {
    const buildSideLerx = (sign) => {
      const pts = [
        [0.62 * sign, -4.05],
        [0.98 * sign, -2.7],
        [1.24 * sign, -1.0],
        [1.42 * sign, 0.35],
        [0.68 * sign, 0.35]
      ];
      const shape = createWingShape(pts);
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.14,
        bevelEnabled: true,
        bevelThickness: 0.045,
        bevelSize: 0.045,
        bevelSegments: 3
      });
      geo.rotateX(Math.PI / 2);
      const mesh = new THREE.Mesh(geo, this._materials.upperGrey);
      mesh.position.y = 0.12;
      this.mesh.add(mesh);
    };

    buildSideLerx(1);
    buildSideLerx(-1);
  }

  _buildWingsAndFlaperons() {
    this._navLights = [];
    this._strobeLights = [];

    const buildWing = (sign, flaperonPivot) => {
      const wingPts = [
        [0.75 * sign, -0.52],
        [4.88 * sign, 2.75],
        [4.88 * sign, 3.65],
        [3.6 * sign, 3.65],
        [3.6 * sign, 3.05],
        [1.2 * sign, 3.05],
        [1.2 * sign, 3.65],
        [0.75 * sign, 3.65]
      ];
      const wingShape = createWingShape(wingPts);
      const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
        depth: 0.12,
        bevelEnabled: true,
        bevelThickness: 0.035,
        bevelSize: 0.04,
        bevelSegments: 2
      });
      wingGeo.rotateX(Math.PI / 2);
      const wingMesh = new THREE.Mesh(wingGeo, this._materials.upperGrey);
      wingMesh.position.y = 0.08;
      this.mesh.add(wingMesh);

      // Under-wing flaperon actuator fairings (2 per wing)
      for (const xPos of [1.85, 3.15]) {
        const pod = new THREE.Mesh(
          new THREE.ConeGeometry(0.055, 0.52, 8),
          this._materials.lowerGrey
        );
        pod.rotation.x = Math.PI / 2;
        pod.position.set(xPos * sign, -0.05, 3.18);
        this.mesh.add(pod);
      }

      // Clean aerodynamic wingtip fairing rail (no weapons)
      const tipGeo = new THREE.CylinderGeometry(0.055, 0.055, 1.45, 12);
      tipGeo.rotateX(Math.PI / 2);
      const tipMesh = new THREE.Mesh(tipGeo, this._materials.radome);
      tipMesh.position.set(4.93 * sign, 0.02, 3.22);
      this.mesh.add(tipMesh);

      // Forward nav light & aft white strobe tip
      const navMat = sign > 0 ? this._materials.navGreen : this._materials.navRed;
      const navLight = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), navMat);
      navLight.position.set(4.98 * sign, 0.02, 2.52);
      this._navLights.push(navLight);
      this.mesh.add(navLight);

      const strobeLight = new THREE.Mesh(
        new THREE.SphereGeometry(0.045, 8, 8),
        this._materials.navWhite
      );
      strobeLight.position.set(4.96 * sign, 0.02, 3.92);
      this._strobeLights.push(strobeLight);
      this.mesh.add(strobeLight);

      // Animated Flaperon hinged at z = 3.05
      flaperonPivot.position.set(2.4 * sign, 0.03, 3.05);
      const flapGeo = new THREE.BoxGeometry(2.34, 0.085, 0.62);
      const flapMesh = new THREE.Mesh(flapGeo, this._materials.lowerGrey);
      flapMesh.position.set(0, 0, 0.31);
      flaperonPivot.add(flapMesh);
      this.mesh.add(flaperonPivot);
    };

    buildWing(-1, this.leftFlaperonPivot);
    buildWing(1, this.rightFlaperonPivot);
  }

  _buildTailAndControlSurfaces() {
    // All-moving horizontal stabilators (hinged at z = 5.25)
    const buildStab = (sign, pivot) => {
      pivot.position.set(0.75 * sign, -0.02, 5.25);

      const stabPts = [
        [0, -0.75],
        [2.08 * sign, 0.55],
        [2.08 * sign, 1.35],
        [0.08 * sign, 1.28]
      ];
      const shape = createWingShape(stabPts);
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.09,
        bevelEnabled: true,
        bevelThickness: 0.025,
        bevelSize: 0.03,
        bevelSegments: 2
      });
      geo.rotateX(Math.PI / 2);
      const mesh = new THREE.Mesh(geo, this._materials.upperGrey);
      mesh.position.y = 0.04;
      pivot.add(mesh);
      this.mesh.add(pivot);
    };

    buildStab(-1, this.leftStabilatorPivot);
    buildStab(1, this.rightStabilatorPivot);

    // Tall swept vertical stabilizer
    const finShape = new THREE.Shape();
    finShape.moveTo(2.4, 0.45);
    finShape.lineTo(4.78, 3.25);
    finShape.lineTo(6.16, 3.25);
    finShape.lineTo(5.86, 2.35);
    finShape.lineTo(5.3, 2.35);
    finShape.lineTo(5.55, 0.65);
    finShape.lineTo(6.05, 0.65);
    finShape.lineTo(6.05, 0.45);
    finShape.closePath();

    const finGeo = new THREE.ExtrudeGeometry(finShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2
    });
    finGeo.translate(0, 0, -0.07);
    finGeo.rotateY(-Math.PI / 2);
    const finMesh = new THREE.Mesh(finGeo, this._materials.upperGrey);
    this.mesh.add(finMesh);

    // Low-vis squadron dark tail tip band + top red beacon
    const tipCap = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.24, 1.38),
      this._materials.tailAccent
    );
    tipCap.position.set(0, 3.12, 5.45);
    this.mesh.add(tipCap);

    this._tailBeacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.06, 8, 8),
      this._materials.beaconRed
    );
    this._tailBeacon.position.set(0, 3.27, 5.95);
    this.mesh.add(this._tailBeacon);

    // Elongated RWR / parabrake fairing pod at vertical tail base
    const podGeo = new THREE.CylinderGeometry(0.14, 0.2, 3.1, 14);
    podGeo.rotateX(Math.PI / 2);
    const pod = new THREE.Mesh(podGeo, this._materials.tailAccent);
    pod.position.set(0, 0.56, 5.05);
    this.mesh.add(pod);

    // Animated Rudder hinged along fin trailing edge
    this.rudderPivot.position.set(0, 0.65, 5.58);
    const rudderShape = new THREE.Shape();
    rudderShape.moveTo(0, 0);
    rudderShape.lineTo(0.28, 1.7);
    rudderShape.lineTo(0.95, 1.7);
    rudderShape.lineTo(0.68, 0);
    rudderShape.closePath();

    const rudderGeo = new THREE.ExtrudeGeometry(rudderShape, {
      depth: 0.1,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 1
    });
    rudderGeo.translate(0, 0, -0.05);
    rudderGeo.rotateY(-Math.PI / 2);
    const rudderMesh = new THREE.Mesh(rudderGeo, this._materials.lowerGrey);
    this.rudderPivot.add(rudderMesh);
    this.mesh.add(this.rudderPivot);

    // Twin angled ventral fins under aft fuselage
    const buildVentralFin = (sign) => {
      const vGeo = new THREE.BoxGeometry(0.055, 0.6, 1.4);
      const vFin = new THREE.Mesh(vGeo, this._materials.lowerGrey);
      vFin.position.set(0.46 * sign, -0.68, 5.2);
      vFin.rotation.z = sign * 0.38;
      this.mesh.add(vFin);
    };
    buildVentralFin(-1);
    buildVentralFin(1);
  }

  _buildAirbrakes() {
    // Split aft clamshell speedbrake petals + red-primer interior bays
    const petalGeo = new THREE.BoxGeometry(0.055, 0.24, 0.74);
    const wellGeo = new THREE.BoxGeometry(0.03, 0.48, 0.72);
    const linkGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.36, 8);

    const buildPair = (sideSign) => {
      const mount = new THREE.Group();
      mount.position.set(0.68 * sideSign, 0, 5.75);
      mount.rotation.z = sideSign * 0.15;

      const well = new THREE.Mesh(wellGeo, this._materials.bayPrimer);
      well.position.set(-0.02 * sideSign, 0, 0.36);
      mount.add(well);

      const upperPivot = new THREE.Group();
      upperPivot.position.set(0, 0.14, 0);
      const upperMesh = new THREE.Mesh(petalGeo, this._materials.darkMetal);
      upperMesh.position.set(0, 0, 0.37);
      const upperLink = new THREE.Mesh(linkGeo, this._materials.chrome);
      upperLink.rotation.x = Math.PI / 2;
      upperLink.position.set(-0.04 * sideSign, -0.04, 0.24);
      upperPivot.add(upperMesh, upperLink);

      const lowerPivot = new THREE.Group();
      lowerPivot.position.set(0, -0.14, 0);
      const lowerMesh = new THREE.Mesh(petalGeo, this._materials.darkMetal);
      lowerMesh.position.set(0, 0, 0.37);
      const lowerLink = new THREE.Mesh(linkGeo, this._materials.chrome);
      lowerLink.rotation.x = Math.PI / 2;
      lowerLink.position.set(-0.04 * sideSign, 0.04, 0.24);
      lowerPivot.add(lowerMesh, lowerLink);

      mount.add(upperPivot, lowerPivot);
      this.mesh.add(mount);

      this.airbrakePetals.push(
        { pivot: upperPivot, axis: 'x', dir: 1 },
        { pivot: lowerPivot, axis: 'x', dir: -1 },
        { pivot: upperPivot, axis: 'y', dir: sideSign },
        { pivot: lowerPivot, axis: 'y', dir: sideSign }
      );
    };

    buildPair(-1);
    buildPair(1);
  }

  _buildExhaustAndAfterburner() {
    // Metallic shroud collar
    const collarGeo = new THREE.CylinderGeometry(0.61, 0.58, 0.32, 24, 1, true);
    collarGeo.rotateX(Math.PI / 2);
    const collar = new THREE.Mesh(collarGeo, this._materials.chrome);
    collar.material.side = THREE.DoubleSide;
    collar.position.set(0, 0, 6.52);
    this.mesh.add(collar);

    // 16 overlapping F110 turkey-feather exhaust petals
    const petalGeo = new THREE.BoxGeometry(0.18, 0.035, 0.92);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const petal = new THREE.Mesh(petalGeo, this._materials.darkMetal);
      petal.position.set(Math.cos(a) * 0.52, Math.sin(a) * 0.52, 7.05);
      petal.rotation.z = a + Math.PI / 2;
      petal.rotation.x = 0.08;
      this.mesh.add(petal);
    }

    // Flameholder ring + glowing core
    const core = new THREE.Mesh(
      new THREE.CircleGeometry(0.41, 20),
      this._materials.afterburnerCore
    );
    core.position.set(0, 0, 7.05);
    this.mesh.add(core);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.28, 0.025, 8, 20),
      this._materials.darkMetal
    );
    ring.position.set(0, 0, 7.08);
    this.mesh.add(ring);

    // Dual-stage afterburner plumes (inner blue-white shock cone + outer orange flame)
    const innerGeo = new THREE.ConeGeometry(0.28, 2.2, 16, 1, true);
    innerGeo.translate(0, -1.1, 0);
    innerGeo.rotateX(-Math.PI / 2);
    this.plumeInnerMesh = new THREE.Mesh(innerGeo, this._materials.afterburnerInner);
    this.plumeInnerMesh.position.set(0, 0, 7.35);
    this.plumeInnerMesh.visible = false;
    this.mesh.add(this.plumeInnerMesh);

    const outerGeo = new THREE.ConeGeometry(0.46, 4.1, 18, 1, true);
    outerGeo.translate(0, -2.05, 0);
    outerGeo.rotateX(-Math.PI / 2);
    this.plumeOuterMesh = new THREE.Mesh(outerGeo, this._materials.afterburnerPlume);
    this.plumeOuterMesh.position.set(0, 0, 7.35);
    this.plumeOuterMesh.visible = false;
    this.mesh.add(this.plumeOuterMesh);
  }

  _buildLandingGear() {
    const createWheel = (radius, width) => {
      const wheelGroup = new THREE.Group();
      const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 20);
      tireGeo.rotateZ(Math.PI / 2);
      const tire = new THREE.Mesh(tireGeo, this._materials.tire);

      const hubGeo = new THREE.CylinderGeometry(radius * 0.54, radius * 0.54, width + 0.02, 14);
      hubGeo.rotateZ(Math.PI / 2);
      const hub = new THREE.Mesh(hubGeo, this._materials.strut);

      wheelGroup.add(tire, hub);
      return wheelGroup;
    };

    // Nose landing gear (-3.2): strut + chrome oleo + torque link + taxi lamp + bay doors
    const noseRadius = 0.24;
    this.noseGearPivot.position.set(0, -0.58, -3.2);
    const noseUpper = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.52, 12),
      this._materials.strut
    );
    noseUpper.position.set(0, -0.26, 0);
    const noseOleo = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.036, 0.42, 12),
      this._materials.chrome
    );
    noseOleo.position.set(0, -0.62, 0);
    const torqueLink = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.24, 0.1),
      this._materials.strut
    );
    torqueLink.position.set(0, -0.56, 0.07);

    const lampHousing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.08, 10),
      this._materials.darkMetal
    );
    lampHousing.rotation.x = Math.PI / 2;
    lampHousing.position.set(0, -0.45, -0.08);
    this._noseLampLens = new THREE.Mesh(
      new THREE.CircleGeometry(0.045, 10),
      this._materials.landingBulb
    );
    this._noseLampLens.rotation.y = Math.PI;
    this._noseLampLens.position.set(0, -0.45, -0.122);

    this.landingSpot = new THREE.SpotLight(0xfff4d6, 3.2, 160, Math.PI / 7, 0.45, 1.2);
    this.landingSpot.position.set(0, -0.45, -0.15);
    this.landingSpot.target.position.set(0, -2.5, -24);
    this.noseGearPivot.add(this.landingSpot, this.landingSpot.target);

    const noseWheel = createWheel(noseRadius, 0.16);
    noseWheel.position.set(0, -GEAR_HEIGHT + noseRadius + 0.58, 0);
    this.noseGearPivot.add(noseUpper, noseOleo, torqueLink, lampHousing, this._noseLampLens, noseWheel);
    this.mesh.add(this.noseGearPivot);

    // Nose bay doors
    const noseDoorGeo = new THREE.BoxGeometry(0.22, 0.02, 0.85);
    this.noseDoorLeft.position.set(-0.22, -0.78, -2.95);
    const ndl = new THREE.Mesh(noseDoorGeo, this._materials.lowerGrey);
    ndl.position.set(0.1, 0, 0);
    this.noseDoorLeft.add(ndl);

    this.noseDoorRight.position.set(0.22, -0.78, -2.95);
    const ndr = new THREE.Mesh(noseDoorGeo, this._materials.lowerGrey);
    ndr.position.set(-0.1, 0, 0);
    this.noseDoorRight.add(ndr);
    this.mesh.add(this.noseDoorLeft, this.noseDoorRight);

    // Main landing gear (1.15): splayed struts + chrome oleo + drag brace + bay doors
    const mainRadius = 0.34;
    const buildMainGear = (sign, pivot, doorPivot) => {
      pivot.position.set(0.58 * sign, -0.45, 1.15);

      const strut = new THREE.Mesh(
        new THREE.CylinderGeometry(0.062, 0.058, 0.72, 12),
        this._materials.strut
      );
      strut.position.set(0.2 * sign, -0.32, 0);
      strut.rotation.z = sign * 0.42;

      const oleo = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.04, 0.42, 12),
        this._materials.chrome
      );
      oleo.position.set(0.42 * sign, -0.68, 0);
      oleo.rotation.z = sign * 0.42;

      const brace = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.025, 0.65, 8),
        this._materials.strut
      );
      brace.position.set(0.18 * sign, -0.48, -0.22);
      brace.rotation.x = 0.48;
      brace.rotation.z = sign * 0.22;

      const wheel = createWheel(mainRadius, 0.24);
      wheel.position.set(0.58 * sign, -GEAR_HEIGHT + mainRadius + 0.45, 0);
      pivot.add(strut, oleo, brace, wheel);
      this.mesh.add(pivot);

      doorPivot.position.set(0.48 * sign, -0.76, 0.9);
      const mDoor = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.025, 0.95),
        this._materials.lowerGrey
      );
      mDoor.position.set(-0.14 * sign, 0, 0);
      doorPivot.add(mDoor);
      this.mesh.add(doorPivot);
    };

    buildMainGear(-1, this.leftMainGearPivot, this.mainDoorLeft);
    buildMainGear(1, this.rightMainGearPivot, this.mainDoorRight);
  }

  _buildVaporRibbons() {
    const ribbonGeo = new THREE.PlaneGeometry(0.12, 4.5);
    ribbonGeo.rotateX(-Math.PI / 2);
    ribbonGeo.translate(0, 0, 2.25);

    this.leftVapor = new THREE.Mesh(ribbonGeo, this._materials.vapor);
    this.leftVapor.position.set(-4.98, 0.02, 3.9);
    this.leftVapor.visible = false;

    this.rightVapor = new THREE.Mesh(ribbonGeo, this._materials.vapor);
    this.rightVapor.position.set(4.98, 0.02, 3.9);
    this.rightVapor.visible = false;

    this.mesh.add(this.leftVapor, this.rightVapor);
  }

  setExteriorLights(on) {
    this._exteriorLightsOn = Boolean(on);
    for (let i = 0; i < this._navLights.length; i++) {
      this._navLights[i].visible = this._exteriorLightsOn;
    }
    for (let i = 0; i < this._strobeLights.length; i++) {
      this._strobeLights[i].visible = this._exteriorLightsOn;
    }
    this._tailBeacon.visible = this._exteriorLightsOn;
    this._noseLampLens.visible = this._exteriorLightsOn;
    this.landingSpot.visible = this._exteriorLightsOn && this.noseGearPivot.visible;
  }

  setCockpitView(isCockpit) {
    this.exteriorTubMesh.visible = !isCockpit;
    this.exteriorSeatMesh.visible = !isCockpit;
    this.helmetMesh.visible = !isCockpit;

    if (isCockpit) {
      this._materials.canopy.opacity = 0.14;
      this._materials.canopy.transmission = 0.0;
      this._materials.canopy.side = THREE.DoubleSide;
      this._materials.canopy.depthWrite = false;
    } else {
      this._materials.canopy.opacity = 0.72;
      this._materials.canopy.transmission = 0.52;
      this._materials.canopy.side = THREE.FrontSide;
      this._materials.canopy.depthWrite = true;
    }
    this._materials.canopy.needsUpdate = true;
  }

  updateControlSurfaces(
    controls,
    thrustRatio,
    gearDeploy = 1,
    airbrakeDeploy = 0,
    afterburnerRatio = null,
    telemetry = null
  ) {
    const maxFlaperon = THREE.MathUtils.degToRad(24);
    const maxStabilator = THREE.MathUtils.degToRad(22);
    const maxRudder = THREE.MathUtils.degToRad(24);

    // Differential roll flaperons
    this.leftFlaperonPivot.rotation.x = -controls.roll * maxFlaperon;
    this.rightFlaperonPivot.rotation.x = controls.roll * maxFlaperon;

    // Synchronous pitch stabilators
    const stabAngle = -controls.pitch * maxStabilator;
    this.leftStabilatorPivot.rotation.x = stabAngle;
    this.rightStabilatorPivot.rotation.x = stabAngle;

    // Rudder yaw
    this.rudderPivot.rotation.y = -controls.yaw * maxRudder;

    // Retractable landing gear + hinged bay doors
    const clampedGear = THREE.MathUtils.clamp(gearDeploy, 0, 1);
    const retract = 1 - clampedGear;
    const gearVisible = clampedGear > 0.04;
    this.noseGearPivot.visible = gearVisible;
    this.leftMainGearPivot.visible = gearVisible;
    this.rightMainGearPivot.visible = gearVisible;
    this.landingSpot.visible = this._exteriorLightsOn && clampedGear > 0.65;

    this.noseGearPivot.rotation.x = retract * (Math.PI * 0.52);
    this.leftMainGearPivot.rotation.x = retract * (Math.PI * 0.52);
    this.rightMainGearPivot.rotation.x = retract * (Math.PI * 0.52);
    this.leftMainGearPivot.rotation.z = -retract * 0.35;
    this.rightMainGearPivot.rotation.z = retract * 0.35;

    // Oleo suspension strut compression when on ground
    const compY = (telemetry?.gearCompression ?? 0) * 0.14 * clampedGear;
    this.noseGearPivot.position.y = -0.58 + compY;
    this.leftMainGearPivot.position.y = -0.45 + compY;
    this.rightMainGearPivot.position.y = -0.45 + compY;

    // Doors swing open cleanly during transit and while down, close flush when gear up
    const doorOpen = THREE.MathUtils.clamp(clampedGear * 1.4, 0, 1);
    this.noseDoorLeft.rotation.z = -doorOpen * 1.35;
    this.noseDoorRight.rotation.z = doorOpen * 1.35;
    this.mainDoorLeft.rotation.z = -doorOpen * 1.3;
    this.mainDoorRight.rotation.z = doorOpen * 1.3;

    // Split aft airbrakes
    const brakeAngle = THREE.MathUtils.clamp(airbrakeDeploy, 0, 1) * THREE.MathUtils.degToRad(42);
    for (let i = 0; i < this.airbrakePetals.length; i++) {
      const p = this.airbrakePetals[i];
      if (p.axis === 'x') {
        p.pivot.rotation.x = p.dir * brakeAngle * 0.72;
      } else {
        p.pivot.rotation.y = p.dir * brakeAngle * 0.85;
      }
    }

    // Thrust-linked exhaust glow & dual-stage afterburner plume
    const engineRunning = telemetry ? telemetry.engineRunning : true;
    const t = engineRunning ? THREE.MathUtils.clamp(thrustRatio, 0, 1) : 0;
    this._materials.afterburnerCore.opacity = t > 0.1 ? (t - 0.1) * 0.92 : 0;

    const ab = afterburnerRatio !== null ? afterburnerRatio : t > 0.55 ? (t - 0.55) / 0.45 : 0;
    if (ab > 0.03) {
      const shimmer = 0.94 + Math.sin(performance.now() * 0.045) * 0.06;
      this.plumeOuterMesh.visible = true;
      this.plumeInnerMesh.visible = true;
      this.plumeOuterMesh.scale.set(
        (0.68 + ab * 0.4) * shimmer,
        (0.68 + ab * 0.4) * shimmer,
        (0.45 + ab * 1.05) * shimmer
      );
      this.plumeInnerMesh.scale.set(
        (0.65 + ab * 0.35) * shimmer,
        (0.65 + ab * 0.35) * shimmer,
        (0.45 + ab * 0.95) * shimmer
      );
      this._materials.afterburnerPlume.opacity = (0.24 + ab * 0.58) * shimmer;
      this._materials.afterburnerInner.opacity = (0.3 + ab * 0.6) * shimmer;
    } else {
      this.plumeOuterMesh.visible = false;
      this.plumeInnerMesh.visible = false;
      this._materials.afterburnerPlume.opacity = 0;
      this._materials.afterburnerInner.opacity = 0;
    }

    // High-G / High-AoA wingtip vortex vapor ribbons
    if (telemetry && !telemetry.onGround && telemetry.airspeedKnots > 140) {
      const gExcess = Math.max(0, Math.abs(telemetry.gForce) - 2.8) / 3.5;
      const aoaExcess = Math.max(0, Math.abs(telemetry.aoaDeg) - 11) / 8;
      const vaporAlpha = THREE.MathUtils.clamp(Math.max(gExcess, aoaExcess), 0, 0.48);
      if (vaporAlpha > 0.02) {
        this.leftVapor.visible = true;
        this.rightVapor.visible = true;
        this._materials.vapor.opacity = vaporAlpha;
        const lenScale = 0.6 + vaporAlpha * 1.4;
        this.leftVapor.scale.set(1, 1, lenScale);
        this.rightVapor.scale.set(1, 1, lenScale);
      } else {
        this.leftVapor.visible = false;
        this.rightVapor.visible = false;
      }
    } else {
      this.leftVapor.visible = false;
      this.rightVapor.visible = false;
    }
  }
}
