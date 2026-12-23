import * as THREE from 'three';

const RUNWAY_LENGTH = 2400;
const RUNWAY_WIDTH = 45;
const RUNWAY_Z_START = 100;
const RUNWAY_Z_END = -2300;
const TAXIWAY_X = 125;
const TAXIWAY_WIDTH = 22;

function createPavedTexture(width, height, drawFn) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  drawFn(ctx, width, height);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createDistanceSignTexture(label) {
  return createPavedTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#111418';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#d8e2ec';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 84px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, w / 2, h / 2 + 4);
  });
}

function createWindsockTexture() {
  return createPavedTexture(256, 64, (ctx, w, h) => {
    const bands = 5;
    const bandW = w / bands;
    for (let i = 0; i < bands; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#ff6a1a' : '#f4f7fa';
      ctx.fillRect(i * bandW, 0, bandW + 1, h);
    }
  });
}

/**
 * Tempass Airbase infrastructure: parallel taxiway, connector taxiways with
 * hold-short markings, military parking apron, ATC control tower with rotating
 * radar, hardened aircraft shelters, main hangar, fuel farm, distance-remaining
 * signs, animated windsock, Southern Approach Lighting System (ALS), runway/taxiway
 * edge lights, and real-time glide-slope-reactive PAPI lights.
 */
export class Airport {
  constructor(
    parentGroup,
    { originX = 0, originZ = 0, name = 'TempassAirbase', runwayTexture = null, includeRunwayMesh = false } = {}
  ) {
    this.originX = originX;
    this.originZ = originZ;

    this.group = new THREE.Group();
    this.group.name = name;
    this.group.position.set(originX, 0, originZ);
    parentGroup.add(this.group);

    this._elapsed = 0;
    this._papiWhiteColor = new THREE.Color(0xfff7dc);
    this._papiRedColor = new THREE.Color(0xff2b22);

    if (includeRunwayMesh) {
      this._buildRunwayMesh(runwayTexture);
    }
    this._buildTaxiwaysAndApron();
    this._buildControlTower();
    this._buildHangarsAndFuelFarm();
    this._buildDistanceSignsAndWindsock();
    this._buildPapiLights();
    this._buildRunwayAndApproachLights();
  }

  _buildRunwayMesh(runwayTexture) {
    const centerZ = (RUNWAY_Z_START + RUNWAY_Z_END) * 0.5;
    const shoulderGeo = new THREE.PlaneGeometry(RUNWAY_WIDTH + 18, RUNWAY_LENGTH + 90);
    shoulderGeo.rotateX(-Math.PI / 2);
    const shoulderMat = new THREE.MeshLambertMaterial({
      color: 0x52574c,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1
    });
    const shoulder = new THREE.Mesh(shoulderGeo, shoulderMat);
    shoulder.position.set(0, 0.015, centerZ);
    shoulder.receiveShadow = true;
    this.group.add(shoulder);

    const runwayGeo = new THREE.PlaneGeometry(RUNWAY_WIDTH, RUNWAY_LENGTH);
    runwayGeo.rotateX(-Math.PI / 2);
    const runwayMat = new THREE.MeshLambertMaterial({
      map: runwayTexture,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    const runway = new THREE.Mesh(runwayGeo, runwayMat);
    runway.position.set(0, 0.03, centerZ);
    runway.receiveShadow = true;
    this.group.add(runway);
  }

  _buildTaxiwaysAndApron() {
    const asphaltMat = (tex) =>
      new THREE.MeshLambertMaterial({
        map: tex,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2
      });

    // 1. Parallel Taxiway (x = +125, z = +100 to -2300)
    const parallelTex = createPavedTexture(128, 1024, (ctx, w, h) => {
      ctx.fillStyle = '#31363e';
      ctx.fillRect(0, 0, w, h);
      // Yellow taxi centerline
      ctx.fillStyle = '#f2c63d';
      ctx.fillRect(w / 2 - 3, 0, 6, h);
      // Edge lines
      ctx.fillRect(10, 0, 3, h);
      ctx.fillRect(w - 13, 0, 3, h);
    });
    const parallelGeo = new THREE.PlaneGeometry(TAXIWAY_WIDTH, RUNWAY_LENGTH);
    parallelGeo.rotateX(-Math.PI / 2);
    const parallelMesh = new THREE.Mesh(parallelGeo, asphaltMat(parallelTex));
    parallelMesh.position.set(TAXIWAY_X, 0.025, (RUNWAY_Z_START + RUNWAY_Z_END) * 0.5);
    parallelMesh.receiveShadow = true;
    this.group.add(parallelMesh);

    // 2. 4 Connector Taxiways (A, B, C, D) with yellow hold-short double bars
    const connSpan = TAXIWAY_X - RUNWAY_WIDTH * 0.5;
    const connCenterX = RUNWAY_WIDTH * 0.5 + connSpan * 0.5;
    const connTex = createPavedTexture(512, 128, (ctx, w, h) => {
      ctx.fillStyle = '#31363e';
      ctx.fillRect(0, 0, w, h);
      // Yellow centerline
      ctx.fillStyle = '#f2c63d';
      ctx.fillRect(0, h / 2 - 3, w, 6);
      // Hold-short double solid + dashed bars near runway end (left side of connector)
      ctx.fillRect(42, 12, 6, h - 24);
      ctx.fillRect(54, 12, 6, h - 24);
      for (let y = 14; y < h - 14; y += 16) {
        ctx.fillRect(66, y, 5, 9);
      }
    });
    const connGeo = new THREE.PlaneGeometry(connSpan, 20);
    connGeo.rotateX(-Math.PI / 2);
    const connMat = asphaltMat(connTex);

    for (const zPos of [40, -580, -1450, -2240]) {
      const conn = new THREE.Mesh(connGeo, connMat);
      conn.position.set(connCenterX, 0.026, zPos);
      conn.receiveShadow = true;
      this.group.add(conn);
    }

    // 3. Military Parking Apron / Ramp (x = +155..+315, z = -240..-960)
    const apronTex = createPavedTexture(512, 1024, (ctx, w, h) => {
      ctx.fillStyle = '#474c52';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 2;
      for (let y = 0; y < h; y += 64) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      // Yellow parking bay lead-in lines & T-bars
      ctx.fillStyle = '#f2c63d';
      for (let i = 0; i < 4; i++) {
        const py = 120 + i * 240;
        ctx.fillRect(40, py - 3, 320, 6);
        ctx.fillRect(356, py - 24, 6, 48);
      }
    });
    const apronGeo = new THREE.PlaneGeometry(160, 720);
    apronGeo.rotateX(-Math.PI / 2);
    const apron = new THREE.Mesh(apronGeo, asphaltMat(apronTex));
    apron.position.set(235, 0.024, -600);
    apron.receiveShadow = true;
    this.group.add(apron);
  }

  _buildControlTower() {
    const tower = new THREE.Group();
    tower.position.set(210, 0, -600);

    const concreteMat = new THREE.MeshStandardMaterial({
      color: 0xc2c7cc,
      roughness: 0.78,
      metalness: 0.08
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x3a424d,
      roughness: 0.5,
      metalness: 0.35
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x264458,
      roughness: 0.12,
      metalness: 0.75
    });

    // Base operations building
    const baseBldg = new THREE.Mesh(new THREE.BoxGeometry(26, 7, 20), concreteMat);
    baseBldg.position.y = 3.5;
    baseBldg.castShadow = true;
    baseBldg.receiveShadow = true;
    tower.add(baseBldg);

    // Tapered tower shaft
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(3.8, 5.2, 26, 8),
      concreteMat
    );
    shaft.position.y = 18;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    tower.add(shaft);

    // Flared observation deck & catwalk
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 4.4, 2.2, 8), trimMat);
    deck.position.y = 31.8;
    deck.castShadow = true;
    tower.add(deck);

    // Panoramic angled glass cab
    const cab = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 5.8, 4.2, 8), glassMat);
    cab.position.y = 35.0;
    tower.add(cab);

    // Roof cap & communications antennas
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(7.4, 7.0, 1.0, 8), trimMat);
    roof.position.y = 37.6;
    roof.castShadow = true;
    tower.add(roof);

    // Rotating Airport Surveillance Radar (ASR)
    this.radarPivot = new THREE.Group();
    this.radarPivot.position.set(0, 39.2, 0);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.35, 2.2, 8), trimMat);
    const dish = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.3, 0.45), concreteMat);
    dish.position.y = 1.2;
    this.radarPivot.add(mast, dish);
    tower.add(this.radarPivot);

    // Red obstruction beacon
    this._towerBeaconMat = new THREE.MeshBasicMaterial({ color: 0xff2b22 });
    this.towerBeacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 8, 8),
      this._towerBeaconMat
    );
    this.towerBeacon.position.set(4.5, 39.6, 0);
    tower.add(this.towerBeacon);

    // Rotating green-and-white aerodrome beacon (high-visibility from miles away)
    this.aerodromeBeaconPivot = new THREE.Group();
    this.aerodromeBeaconPivot.position.set(0, 42.6, 0);
    const beaconArm = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.35, 0.35), trimMat);
    const greenLamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.85, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0x30ff7a, fog: false })
    );
    greenLamp.position.set(1.5, 0, 0);
    const whiteLamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.85, 10, 10),
      new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false })
    );
    whiteLamp.position.set(-1.5, 0, 0);
    this.aerodromeBeaconPivot.add(beaconArm, greenLamp, whiteLamp);
    tower.add(this.aerodromeBeaconPivot);

    this.group.add(tower);
  }

  _buildHangarsAndFuelFarm() {
    const shellMat = new THREE.MeshStandardMaterial({
      color: 0x7a8288,
      roughness: 0.72,
      metalness: 0.2
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0x4b545c,
      roughness: 0.6,
      metalness: 0.3
    });
    const darkInterior = new THREE.MeshBasicMaterial({ color: 0x15191e });
    const tankMat = new THREE.MeshStandardMaterial({
      color: 0xe2e7ec,
      roughness: 0.48,
      metalness: 0.15
    });

    // 4 Arched Hardened Aircraft Shelters (HAS)
    const archGeo = new THREE.CylinderGeometry(13, 13, 28, 16, 1, false, 0, Math.PI);
    archGeo.rotateZ(Math.PI / 2);
    archGeo.rotateY(Math.PI / 2);

    for (const zPos of [-310, -430, -550, -760]) {
      const shelter = new THREE.Group();
      shelter.position.set(324, 0, zPos);

      const arch = new THREE.Mesh(archGeo, shellMat);
      arch.scale.set(1.0, 0.65, 1.0);
      arch.castShadow = true;
      arch.receiveShadow = true;
      shelter.add(arch);

      const bayFace = new THREE.Mesh(new THREE.PlaneGeometry(18, 7.2), darkInterior);
      bayFace.rotation.y = -Math.PI / 2;
      bayFace.position.set(-14.05, 3.6, 0);
      shelter.add(bayFace);

      this.group.add(shelter);
    }

    // Large Main Maintenance Hangar
    const hangar = new THREE.Group();
    hangar.position.set(328, 0, -905);
    const body = new THREE.Mesh(new THREE.BoxGeometry(44, 15, 58), shellMat);
    body.position.y = 7.5;
    body.castShadow = true;
    body.receiveShadow = true;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(46, 2.2, 60), roofMat);
    roof.position.y = 15.6;
    const doorOpen = new THREE.Mesh(new THREE.PlaneGeometry(42, 11.5), darkInterior);
    doorOpen.rotation.y = -Math.PI / 2;
    doorOpen.position.set(-22.05, 5.75, 0);
    hangar.add(body, roof, doorOpen);
    this.group.add(hangar);

    // 3 Apron Floodlight Masts
    for (const zPos of [-320, -600, -880]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 18, 8), roofMat);
      pole.position.set(308, 9, zPos);
      const lampBar = new THREE.Mesh(
        new THREE.BoxGeometry(0.8, 0.6, 3.2),
        new THREE.MeshBasicMaterial({ color: 0xfff3d4 })
      );
      lampBar.position.set(307.2, 18, zPos);
      this.group.add(pole, lampBar);
    }

    // Aviation Fuel Storage Farm (2 tanks)
    for (const zPos of [-1020, -1052]) {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(9.5, 9.5, 11, 20), tankMat);
      tank.position.set(270, 5.5, zPos);
      tank.castShadow = true;
      tank.receiveShadow = true;
      this.group.add(tank);
    }
  }

  _buildDistanceSignsAndWindsock() {
    const postMat = new THREE.MeshStandardMaterial({ color: 0x3b424a, roughness: 0.7 });

    // Distance-remaining markers ("7".."1" thousand feet remaining) along West runway edge
    for (let k = 7; k >= 1; k--) {
      const zPos = RUNWAY_Z_END + k * 300;
      const signTex = createDistanceSignTexture(String(k));
      const signMat = new THREE.MeshBasicMaterial({ map: signTex });
      const signMesh = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.2, 2.2), [
        signMat,
        signMat,
        postMat,
        postMat,
        postMat,
        postMat
      ]);
      signMesh.position.set(-29, 1.35, zPos);
      this.group.add(signMesh);
    }

    // Animated Windsock on East side near Runway 36 threshold
    const sockPole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 6.5, 8), postMat);
    sockPole.position.set(46, 3.25, -60);
    this.group.add(sockPole);

    this.windsockPivot = new THREE.Group();
    this.windsockPivot.position.set(46, 6.3, -60);
    const sockGeo = new THREE.ConeGeometry(0.45, 2.6, 12, 1, true);
    sockGeo.translate(0, 1.3, 0);
    sockGeo.rotateZ(-Math.PI / 2);
    const sockMat = new THREE.MeshLambertMaterial({
      map: createWindsockTexture(),
      side: THREE.DoubleSide
    });
    this._sockMesh = new THREE.Mesh(sockGeo, sockMat);
    this.windsockPivot.add(this._sockMesh);
    this.group.add(this.windsockPivot);
  }

  _buildPapiLights() {
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x22262c, roughness: 0.7 });
    const createBar = (xStart, dirX, zPos) => {
      const lamps = [];
      for (let i = 0; i < 4; i++) {
        const x = xStart + dirX * i * 4.2;
        const box = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.7, 1.4), housingMat);
        box.position.set(x, 0.4, zPos);
        this.group.add(box);

        const bulbMat = new THREE.MeshBasicMaterial({ color: 0xff2b22 });
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 10), bulbMat);
        bulb.position.set(x, 0.45, zPos);
        this.group.add(bulb);
        lamps.push(bulbMat);
      }
      return lamps;
    };

    // Runway 36 PAPI (West side near -190m) and Runway 18 PAPI (East side near -2010m)
    this._papi36 = createBar(-31, -1, -190);
    this._papi18 = createBar(31, 1, -2010);
  }

  _buildRunwayAndApproachLights() {
    const bulbGeo = new THREE.SphereGeometry(0.28, 6, 6);
    const dummy = new THREE.Object3D();

    const addInstancedLights = (positions, colorHex) => {
      const mat = new THREE.MeshBasicMaterial({ color: colorHex });
      const mesh = new THREE.InstancedMesh(bulbGeo, mat, positions.length);
      for (let i = 0; i < positions.length; i++) {
        dummy.position.set(positions[i][0], positions[i][1], positions[i][2]);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      this.group.add(mesh);
    };

    // White runway edge lights (z = 100..-1700) + Amber caution edge lights (-1700..-2300)
    const whiteEdges = [];
    const amberEdges = [];
    const edgeX = RUNWAY_WIDTH * 0.5 + 1.6;
    for (let z = RUNWAY_Z_START; z >= RUNWAY_Z_END; z -= 60) {
      const target = z < -1700 ? amberEdges : whiteEdges;
      target.push([-edgeX, 0.25, z], [edgeX, 0.25, z]);
    }
    addInstancedLights(whiteEdges, 0xf8f9e4);
    addInstancedLights(amberEdges, 0xffae33);

    // Runway 36 centerline lead-in lights (first 1200 m, every 120 m)
    const centerlineLights = [];
    for (let z = RUNWAY_Z_START - 60; z >= RUNWAY_Z_START - 1200; z -= 120) {
      centerlineLights.push([0, 0.12, z]);
    }
    addInstancedLights(centerlineLights, 0xf8fbff);

    // Green threshold bar (z = 100) and Red runway end bar (z = -2300)
    const greenBar = [];
    const redBar = [];
    for (let x = -20; x <= 20; x += 4) {
      greenBar.push([x, 0.2, RUNWAY_Z_START + 1]);
      redBar.push([x, 0.2, RUNWAY_Z_END - 1]);
    }
    addInstancedLights(greenBar, 0x30e86a);
    addInstancedLights(redBar, 0xff2b22);

    // Blue taxiway edge lights along parallel taxiway & connectors
    const blueTaxi = [];
    for (let z = RUNWAY_Z_START; z >= RUNWAY_Z_END; z -= 65) {
      blueTaxi.push([TAXIWAY_X - 12, 0.22, z], [TAXIWAY_X + 12, 0.22, z]);
    }
    for (const cz of [40, -580, -1450, -2240]) {
      for (let x = 32; x <= TAXIWAY_X - 18; x += 22) {
        blueTaxi.push([x, 0.22, cz - 11], [x, 0.22, cz + 11]);
      }
    }
    addInstancedLights(blueTaxi, 0x3b8bff);

    // Southern Approach Lighting System (ALS) for Runway 36 (z = +130..+490)
    const alsStatic = [];
    for (let row = 0; row < 12; row++) {
      const z = 130 + row * 30;
      const halfBar = row === 9 ? 18 : 6; // Wide 300m decision crossbar
      for (let x = -halfBar; x <= halfBar; x += 3) {
        alsStatic.push([x, 0.35, z]);
      }
    }
    addInstancedLights(alsStatic, 0xf6f8ff);

    // Sequenced Flashing Rabbit Strobe running North toward Runway 36 threshold
    this._rabbitBall = new THREE.Mesh(
      new THREE.SphereGeometry(0.65, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xffffff })
    );
    this._rabbitBall.position.set(0, 0.7, 490);
    this.group.add(this._rabbitBall);
  }

  /**
   * Computes active Runway 36 or Runway 18 PAPI glideslope status for a world aircraft position.
   */
  getPapiStatus(aircraftPosition) {
    if (!aircraftPosition) return { whites: 2, reds: 2, hint: 'N/A', angleDeg: 0, runway: '36' };

    const lx = aircraftPosition.x - this.originX;
    const lz = aircraftPosition.z - this.originZ;
    const isRwy36 = lz >= -1100;
    const runway = isRwy36 ? '36' : '18';
    const dist = isRwy36 ? lz - -190 : -2010 - lz;
    if (dist < 20 || Math.abs(lx) > 1200 || aircraftPosition.y < 3) {
      return { whites: 2, reds: 2, hint: 'N/A', angleDeg: 0, runway };
    }

    const angleDeg = THREE.MathUtils.radToDeg(Math.atan2(aircraftPosition.y, dist));
    const thresholds = [2.5, 2.83, 3.17, 3.5];
    let whites = 0;
    for (let i = 0; i < 4; i++) {
      if (angleDeg >= thresholds[i]) whites++;
    }
    const reds = 4 - whites;
    const hint = whites === 2 ? 'ON GLIDESLOPE' : whites > 2 ? 'HIGH' : 'LOW';
    return { whites, reds, hint, angleDeg, runway };
  }

  update(dt, aircraftPosition, windInfo = null) {
    this._elapsed += dt;

    // Rotating airport radar dish & aerodrome beacon
    this.radarPivot.rotation.y += dt * 1.4;
    if (this.aerodromeBeaconPivot) {
      this.aerodromeBeaconPivot.rotation.y += dt * 1.1;
    }

    // Tower red obstruction beacon pulse
    const beaconOn = Math.floor(this._elapsed * 1.4) % 2 === 0;
    this._towerBeaconMat.color.setHex(beaconOn ? 0xff2b22 : 0x42100d);

    // Live wind-reactive windsock direction and droop
    const windSpd = windInfo?.speedKts ?? 8;
    const wx = windInfo?.windVecX ?? 2;
    const wz = windInfo?.windVecZ ?? 2;
    const baseYaw = windSpd > 0.5 ? Math.atan2(-wz, wx) : 0.3;
    const droop = -THREE.MathUtils.clamp(0.85 - (windSpd / 18) * 0.77, 0.06, 0.85);
    this.windsockPivot.rotation.y = baseYaw + Math.sin(this._elapsed * (1.5 + windSpd * 0.12)) * 0.12;
    this._sockMesh.rotation.z = droop + Math.sin(this._elapsed * 4.4) * 0.05;

    // Sequenced ALS rabbit strobe (sweeps from z = 490 -> 130 every 0.85s)
    const rabbitT = (this._elapsed % 0.85) / 0.85;
    this._rabbitBall.position.z = 490 - rabbitT * 360;

    // Dynamic PAPI 36 & PAPI 18 colors based on real aircraft glidepath
    if (aircraftPosition) {
      const lz = aircraftPosition.z - this.originZ;
      const thresholds = [2.5, 2.83, 3.17, 3.5];

      const dist36 = lz - -190;
      const angle36 =
        dist36 > 20 && aircraftPosition.y >= 3
          ? THREE.MathUtils.radToDeg(Math.atan2(aircraftPosition.y, dist36))
          : 3.0;
      for (let i = 0; i < 4; i++) {
        const isWhite = angle36 >= thresholds[i];
        this._papi36[i].color.copy(isWhite ? this._papiWhiteColor : this._papiRedColor);
      }

      const dist18 = -2010 - lz;
      const angle18 =
        dist18 > 20 && aircraftPosition.y >= 3
          ? THREE.MathUtils.radToDeg(Math.atan2(aircraftPosition.y, dist18))
          : 3.0;
      for (let i = 0; i < 4; i++) {
        const isWhite = angle18 >= thresholds[i];
        this._papi18[i].color.copy(isWhite ? this._papiWhiteColor : this._papiRedColor);
      }
    }
  }
}
