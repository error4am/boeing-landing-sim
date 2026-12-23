export const AIRBASES = [
  {
    id: 'KTMP',
    name: 'Tempass Airbase',
    towerName: 'TEMPASS TWR',
    freq: '118.40',
    ilsFreq: '109.50',
    tacan: '42X',
    originX: 0,
    originZ: 0,
    runwayHeadingDeg: 0,
    threshold: { x: 0, z: 100 },
    touchdown: { x: 0, z: -190 }
  },
  {
    id: 'KRDG',
    name: 'Ridgeway Field',
    towerName: 'RIDGEWAY TWR',
    freq: '120.25',
    ilsFreq: '111.10',
    tacan: '55X',
    originX: 2800,
    originZ: -10800,
    runwayHeadingDeg: 0,
    threshold: { x: 2800, z: -10700 },
    touchdown: { x: 2800, z: -10990 }
  },
  {
    id: 'KFLC',
    name: 'Falcon Field',
    towerName: 'FALCON TWR',
    freq: '121.70',
    ilsFreq: '110.30',
    tacan: '78X',
    originX: 9500,
    originZ: -19500,
    runwayHeadingDeg: 0,
    threshold: { x: 9500, z: -19400 },
    touchdown: { x: 9500, z: -19690 }
  }
];

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * TACAN DME/Bearing and Runway 36 ILS Localizer / Glideslope navigation computer.
 */
export class NavSystem {
  constructor() {
    this.activeIndex = 0;
  }

  reset() {
    this.activeIndex = 0;
  }

  cycleStation() {
    this.activeIndex = (this.activeIndex + 1) % AIRBASES.length;
    return this.getActiveStation();
  }

  getActiveStation() {
    return AIRBASES[this.activeIndex];
  }

  isOnAnyRunway(x, z) {
    for (let i = 0; i < AIRBASES.length; i++) {
      const ab = AIRBASES[i];
      const lx = x - ab.originX;
      const lz = z - ab.originZ;
      if (Math.abs(lx) <= 24 && lz <= 105 && lz >= -2305) {
        return ab;
      }
    }
    return null;
  }

  getNearestAirport(aircraftPosition) {
    let best = AIRBASES[0];
    let bestDist = Infinity;
    for (let i = 0; i < AIRBASES.length; i++) {
      const ab = AIRBASES[i];
      const d = Math.hypot(ab.touchdown.x - aircraftPosition.x, ab.touchdown.z - aircraftPosition.z);
      if (d < bestDist) {
        bestDist = d;
        best = ab;
      }
    }
    return best;
  }

  compute(aircraftPosition) {
    const station = this.getActiveStation();
    const centerZ = station.originZ - 1100;
    const isRwy36 = aircraftPosition.z >= centerZ;
    const activeRunway = isRwy36 ? '36' : '18';
    const tdX = station.originX;
    const tdZ = isRwy36 ? station.originZ - 190 : station.originZ - 2010;
    const distApproach = isRwy36 ? aircraftPosition.z - tdZ : tdZ - aircraftPosition.z;
    const latSign = isRwy36 ? 1 : -1;

    const dx = tdX - aircraftPosition.x;
    const dz = tdZ - aircraftPosition.z;
    const horizMeters = Math.hypot(dx, dz);
    const slantMeters = Math.hypot(horizMeters, aircraftPosition.y);

    const dmeNm = slantMeters / 1852;
    const bearingDeg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;

    // Bidirectional RWY 36 / RWY 18 ILS localizer & glideslope (within 16 NM / +/- 38 deg)
    const inRange = distApproach > 15 && dmeNm <= 16.0;
    const locDeg =
      distApproach > 15
        ? latSign * ((aircraftPosition.x - tdX) / distApproach) * (180 / Math.PI)
        : 0;

    // Positive locDeg means aircraft is RIGHT of approach centerline -> needle steers LEFT (-locDots)
    const locValid = inRange && Math.abs(locDeg) <= 38;
    const locDots = locValid ? clamp(locDeg / 1.0, -2.5, 2.5) : 0;

    const gsAngleDeg =
      distApproach > 15 ? (Math.atan2(aircraftPosition.y, distApproach) * 180) / Math.PI : 3.0;
    const gsErrorDeg = gsAngleDeg - 3.0;
    const gsValid = locValid && aircraftPosition.y >= 3 && gsAngleDeg >= 0.5 && gsAngleDeg <= 8.5;
    const gsDots = gsValid ? clamp(gsErrorDeg / 0.28, -2.5, 2.5) : 0;

    const ilsLocked = locValid && gsValid;
    const lx = aircraftPosition.x - station.originX;
    const lz = aircraftPosition.z - station.originZ;
    const onRunway = Math.abs(lx) <= 24 && lz <= 105 && lz >= -2305;
    const landedAirport = this.isOnAnyRunway(aircraftPosition.x, aircraftPosition.z);

    return {
      station,
      activeRunway,
      dmeNm,
      bearingDeg,
      locDeg,
      locDots,
      gsAngleDeg,
      gsErrorDeg,
      gsDots,
      ilsLocked,
      onRunway,
      landedAirport
    };
  }
}
