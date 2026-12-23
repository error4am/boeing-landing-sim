/**
 * Real-time Pre-Flight / Takeoff / Approach-Landing Checklists and
 * Multi-Airbase ATC Tower Radio / GPWS / Touchdown Callout System.
 */
export class AtcChecklistSystem {
  constructor(container, { audio = null, onAtcClick = null, onNavClick = null } = {}) {
    this.audio = audio;
    this.collapsed = false;

    this._controlsChecked = false;
    this._rotated = false;
    this._hasTakenOff = false;
    this._calloutFlags = new Set();
    this._lastGpwsTime = 0;
    this._cache = {};

    this._buildDom(container, onAtcClick, onNavClick);
    this.reset();
  }

  _buildDom(container, onAtcClick, onNavClick) {
    this.checklistEl = document.createElement('div');
    this.checklistEl.className = 'hud-panel checklist-card';
    this.checklistEl.innerHTML = `
      <div class="checklist-header" data-chk="toggle" title="Toggle Checklist (K)">
        <span class="hud-label" data-chk="phase">PRE-FLIGHT CHECKS</span>
        <span class="checklist-count" data-chk="count">0/6 [K]</span>
      </div>
      <div class="checklist-body" data-chk="body"></div>
    `;
    container.appendChild(this.checklistEl);

    this.atcEl = document.createElement('div');
    this.atcEl.className = 'hud-panel atc-card';
    this.atcEl.innerHTML = `
      <div class="atc-header">
        <span class="hud-label" data-atc="meta">KTMP 118.40 · 300/8KT</span>
        <div class="atc-actions">
          <button class="atc-btn" type="button" data-atc="nav" title="Cycle NAV Airport (N)">NAV [N]</button>
          <button class="atc-btn" type="button" data-atc="req" title="Request ATC Clearance (T)">ATC [T]</button>
        </div>
      </div>
      <div class="hud-sub" data-atc="navline">DME 0.0 NM · PAPI N/A</div>
      <div class="atc-msg" data-atc="msg"></div>
    `;
    container.appendChild(this.atcEl);

    const stopCanvasBubble = (e) => e.stopPropagation();
    this.checklistEl.addEventListener('pointerdown', stopCanvasBubble);
    this.atcEl.addEventListener('pointerdown', stopCanvasBubble);

    this._els = {
      phase: this.checklistEl.querySelector('[data-chk="phase"]'),
      count: this.checklistEl.querySelector('[data-chk="count"]'),
      body: this.checklistEl.querySelector('[data-chk="body"]'),
      toggle: this.checklistEl.querySelector('[data-chk="toggle"]'),
      meta: this.atcEl.querySelector('[data-atc="meta"]'),
      nav: this.atcEl.querySelector('[data-atc="navline"]'),
      msg: this.atcEl.querySelector('[data-atc="msg"]'),
      navBtn: this.atcEl.querySelector('[data-atc="nav"]'),
      reqBtn: this.atcEl.querySelector('[data-atc="req"]')
    };

    this._els.toggle.addEventListener('click', () => this.toggleCollapsed());
    this._els.navBtn.addEventListener('click', () => {
      if (onNavClick) onNavClick();
    });
    this._els.reqBtn.addEventListener('click', () => {
      if (onAtcClick) onAtcClick();
      else this.requestClearance();
    });
  }

  toggleCollapsed() {
    this.collapsed = !this.collapsed;
    this._els.body.hidden = this.collapsed;
    this.checklistEl.classList.toggle('is-collapsed', this.collapsed);
  }

  _speak(text) {
    try {
      if (this.audio?.isMuted?.()) return;
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 1.06;
      u.pitch = 0.96;
      u.volume = 0.55;
      window.speechSynthesis.speak(u);
    } catch {
      // Ignore speech synthesis errors
    }
  }

  _transmit(message, { speak = false, urgent = false, isRadio = true } = {}) {
    if (this._cache.msg !== message) {
      this._cache.msg = message;
      this._els.msg.textContent = message;
      this._els.msg.classList.toggle('is-urgent', urgent);
    }
    if (isRadio) {
      this.audio?.playRadioBeep?.();
    } else {
      this.audio?.playCalloutBeep?.(urgent);
    }
    if (speak) {
      this._speak(message);
    }
  }

  notifyStationChange(navData) {
    if (!navData?.station) return;
    const s = navData.station;
    this._transmit(
      `${s.towerName}: Tuned ${s.id} (${s.freq}), TACAN ${s.tacan}, ILS ${s.ilsFreq}, DME ${navData.dmeNm.toFixed(1)} NM.`,
      { isRadio: true }
    );
  }

  notifyWindChange(windInfo) {
    if (!windInfo) return;
    this._transmit(
      `ATIS: Wind ${String(windInfo.fromDeg).padStart(3, '0')}° at ${windInfo.speedKts} kts (${windInfo.name}).`,
      { isRadio: true }
    );
  }

  reset() {
    this._controlsChecked = false;
    this._rotated = false;
    this._hasTakenOff = false;
    this._calloutFlags.clear();
    this._lastGpwsTime = 0;
    this._cache = {};
    this._transmit(
      'TEMPASS TWR: Viper 1-1 holding RWY 36. Complete pre-flight checks or press T for clearance.',
      { isRadio: false }
    );
  }

  requestClearance(telemetry, position, papiStatus, navData) {
    if (!telemetry) return;
    const st = navData?.station;
    const groundAb = telemetry.onGround ? navData?.landedAirport : null;
    const twr = groundAb?.towerName || st?.towerName || 'TEMPASS TWR';
    const rwyLabel = navData?.activeRunway || '36';
    const windStr =
      telemetry.windSpeedKts > 0
        ? `${String(telemetry.windFromDeg).padStart(3, '0')} at ${telemetry.windSpeedKts} kts`
        : 'calm';

    if (telemetry.onGround) {
      if (telemetry.parkingBrake) {
        this._transmit(
          `${twr}: Viper 1-1, release parking brake [P], wind ${windStr}, cleared for takeoff RWY ${rwyLabel}.`,
          { speak: true }
        );
      } else {
        this._transmit(
          `${twr}: Viper 1-1, wind ${windStr}, Runway ${rwyLabel} cleared for takeoff.`,
          { speak: true }
        );
      }
    } else {
      const gearNote =
        telemetry.gearDeploy > 0.95 ? 'gear verified down' : 'confirm gear down [G]';
      const guideNote = navData?.ilsLocked
        ? `ILS ${rwyLabel} locked, DME ${navData.dmeNm.toFixed(1)} NM`
        : papiStatus && papiStatus.hint !== 'N/A'
          ? `PAPI ${papiStatus.whites}W/${papiStatus.reds}R (${papiStatus.hint})`
          : `join final RWY ${rwyLabel} (${navData ? `${navData.dmeNm.toFixed(1)} NM` : 'KTMP'})`;
      this._transmit(
        `${twr}: Viper 1-1, wind ${windStr}, cleared to land RWY ${rwyLabel}, ${gearNote}, ${guideNote}.`,
        { speak: true }
      );
    }
  }

  update(telemetry, controls, position, uiState, papiStatus, navData = null) {
    if (!telemetry) return;

    if (
      Math.abs(controls?.pitch ?? 0) > 0.15 ||
      Math.abs(controls?.roll ?? 0) > 0.15 ||
      Math.abs(controls?.yaw ?? 0) > 0.15 ||
      telemetry.groundSpeedKnots > 20
    ) {
      this._controlsChecked = true;
    }

    if (telemetry.onGround && telemetry.airspeedKnots >= 145) {
      this._rotated = true;
    }

    if (!telemetry.onGround && telemetry.altitudeFeet > 80) {
      this._hasTakenOff = true;
    }

    // Multi-leg full-stop reset: once landed and stopped, start a fresh takeoff leg
    if (
      this._calloutFlags.has('landed') &&
      telemetry.onGround &&
      telemetry.groundSpeedKnots < 5
    ) {
      this._hasTakenOff = false;
      this._rotated = false;
      this._calloutFlags.delete('landed');
      this._calloutFlags.delete('80kts');
      this._calloutFlags.delete('rotate');
      this._calloutFlags.delete('posrate');
      for (const callAlt of [500, 200, 100, 50, 20]) {
        this._calloutFlags.delete(`rad_${callAlt}`);
      }
    }

    // Touch-and-go reset: after landing and climbing out without stopping
    if (
      this._calloutFlags.has('landed') &&
      !telemetry.onGround &&
      telemetry.altitudeFeet > 100
    ) {
      this._calloutFlags.delete('landed');
      for (const callAlt of [500, 200, 100, 50, 20]) {
        this._calloutFlags.delete(`rad_${callAlt}`);
      }
    }

    const activeStation = navData?.station || { id: 'KTMP', originX: 0, originZ: 0, towerName: 'TEMPASS TWR', freq: '118.40' };
    const landedAirport = navData?.landedAirport || null;
    const alignAb = landedAirport || activeStation;
    const onRunway = Boolean(landedAirport) || Boolean(navData?.onRunway) ||
      (Math.abs(position.x - activeStation.originX) <= 24 &&
        position.z - activeStation.originZ <= 105 &&
        position.z - activeStation.originZ >= -2305);

    const aligned36 = telemetry.headingDeg < 15 || telemetry.headingDeg > 345;
    const aligned18 = Math.abs(telemetry.headingDeg - 180) < 15;
    const rwyAligned =
      Math.abs(position.x - alignAb.originX) <= 20 && (aligned36 || aligned18);

    let phase = 'PRE-FLIGHT CHECKS';
    let items;

    const nearApproach =
      this._hasTakenOff &&
      (telemetry.gearDeploy > 0.1 ||
        telemetry.verticalSpeedFpm < -250 ||
        (telemetry.altitudeFeet < 2500 && (navData?.dmeNm ?? 99) < 5.5));

    if (telemetry.onGround && telemetry.groundSpeedKnots < 18 && !this._hasTakenOff) {
      phase = 'PRE-FLIGHT CHECKS';
      items = [
        ['ENGINE N2 >= 60%', telemetry.engineRunning && telemetry.engineRpmPercent >= 60],
        ['GEAR DOWN & LOCKED', telemetry.gearDeploy > 0.95],
        ['SPEEDBRAKES IN', telemetry.airbrakeDeploy < 0.05],
        ['EXTERIOR LIGHTS ON', Boolean(uiState?.exteriorLightsOn)],
        ['PARKING BRAKE OFF', !telemetry.parkingBrake],
        ['CONTROLS FREE', this._controlsChecked]
      ];
    } else if (
      !this._hasTakenOff ||
      (telemetry.altitudeFeet < 1400 && telemetry.verticalSpeedFpm > -200 && !nearApproach)
    ) {
      phase = 'TAKEOFF CHECKS';
      items = [
        ['RWY ALIGNED', rwyAligned],
        ['MIL / AB POWER', telemetry.throttlePercent >= 80],
        ['ROTATE > 145 KTS', this._rotated],
        ['POS RATE · GEAR UP', !telemetry.onGround && telemetry.altitudeFeet > 60 && telemetry.gearDeploy < 0.05]
      ];
    } else if ((telemetry.onGround && this._hasTakenOff) || nearApproach) {
      phase = 'APPROACH / LANDING';
      items = [
        ['SPEED < 210 KTS', telemetry.airspeedKnots < 210],
        ['GEAR DOWN & LOCKED', telemetry.gearDeploy > 0.95],
        [
          'ILS / PAPI ON PATH',
          Boolean(navData?.ilsLocked && Math.abs(navData.locDots) < 1.0 && Math.abs(navData.gsDots) < 1.0) ||
            papiStatus?.hint === 'ON GLIDESLOPE' ||
            (telemetry.onGround && onRunway)
        ],
        ['TOUCHDOWN RWY', telemetry.onGround && onRunway]
      ];
    } else {
      phase = 'ENROUTE / CRUISE';
      items = [
        ['GEAR UP & LOCKED', telemetry.gearDeploy < 0.05],
        ['SPEEDBRAKES IN', telemetry.airbrakeDeploy < 0.05],
        ['NAV TUNED', Boolean(navData?.station)],
        ['APPROACH < 6 NM / ILS', Boolean(navData?.ilsLocked || (navData?.dmeNm ?? 99) < 6.0)]
      ];
    }

    const doneCount = items.reduce((acc, [, ok]) => acc + (ok ? 1 : 0), 0);
    const countText = `${doneCount}/${items.length} [K]`;

    if (this._cache.phase !== phase) {
      this._cache.phase = phase;
      this._els.phase.textContent = phase;
    }
    if (this._cache.count !== countText) {
      this._cache.count = countText;
      this._els.count.textContent = countText;
    }

    const html = items
      .map(
        ([label, ok]) =>
          `<div class="checklist-row ${ok ? 'is-ok' : 'is-pending'}">` +
          `<span class="checklist-box">${ok ? '✓' : '·'}</span>` +
          `<span>${label}</span></div>`
      )
      .join('');

    if (this._cache.html !== html) {
      this._cache.html = html;
      this._els.body.innerHTML = html;
    }

    // Update ATC card header & Nav/Wind line
    const windTag =
      telemetry.windSpeedKts > 0
        ? `${String(telemetry.windFromDeg).padStart(3, '0')}/${telemetry.windSpeedKts}KT`
        : 'CALM';
    const metaText = `${activeStation.id} ${activeStation.freq} · ${windTag}`;
    if (this._cache.meta !== metaText) {
      this._cache.meta = metaText;
      this._els.meta.textContent = metaText;
    }

    const dmeStr = navData ? `DME ${navData.dmeNm.toFixed(1)}NM` : 'DME 0.0NM';
    const guideStr = navData?.ilsLocked
      ? 'ILS LOCKED'
      : papiStatus && papiStatus.hint !== 'N/A'
        ? `PAPI ${papiStatus.whites}W/${papiStatus.reds}R`
        : 'PAPI N/A';
    const navLine = `${dmeStr} · ${guideStr}`;
    if (this._cache.navLine !== navLine) {
      this._cache.navLine = navLine;
      this._els.nav.textContent = navLine;
    }

    // Takeoff callouts (gated on throttle >= 40% so landing rollout never triggers them)
    if (
      telemetry.onGround &&
      telemetry.throttlePercent >= 40 &&
      telemetry.airspeedKnots >= 80 &&
      !this._calloutFlags.has('80kts')
    ) {
      this._calloutFlags.add('80kts');
      this._transmit('CALLOUT: 80 knots, airspeed alive.', { isRadio: false });
    }
    if (
      telemetry.onGround &&
      telemetry.throttlePercent >= 40 &&
      telemetry.airspeedKnots >= 145 &&
      !this._calloutFlags.has('rotate')
    ) {
      this._calloutFlags.add('rotate');
      this._transmit('CALLOUT: Rotate — pull stick back [S].', { isRadio: false, speak: true });
    }
    if (
      !telemetry.onGround &&
      telemetry.altitudeFeet > 60 &&
      telemetry.verticalSpeedFpm > 300 &&
      !this._calloutFlags.has('posrate')
    ) {
      this._calloutFlags.add('posrate');
      this._transmit('CALLOUT: Positive rate — gear up [G].', { isRadio: false, speak: true });
    }

    // Approach radar altimeter & GPWS (lowest-first so stale higher callouts never fire late)
    const onApproach = telemetry.gearDeploy > 0.5 || (navData?.dmeNm ?? 99) < 4.5;
    if (this._hasTakenOff && !telemetry.onGround && telemetry.verticalSpeedFpm < -180 && onApproach) {
      const alt = telemetry.altitudeFeet;
      if (alt < 400 && telemetry.verticalSpeedFpm < -1800 && telemetry.gearDeploy < 0.8) {
        const now = performance.now();
        if (now - this._lastGpwsTime > 3000) {
          this._lastGpwsTime = now;
          this._transmit('GPWS: PULL UP · CHECK GEAR!', {
            isRadio: false,
            urgent: true,
            speak: true
          });
        }
      } else {
        const thresholds = [20, 50, 100, 200, 500];
        for (let i = 0; i < thresholds.length; i++) {
          const callAlt = thresholds[i];
          const key = `rad_${callAlt}`;
          if (alt <= callAlt && !this._calloutFlags.has(key)) {
            for (let j = i; j < thresholds.length; j++) {
              this._calloutFlags.add(`rad_${thresholds[j]}`);
            }
            this._transmit(`ALT CALLOUT: ${callAlt} feet.`, { isRadio: false });
            break;
          }
        }
      }
    }

    // Touchdown landing grade & welcome on any airport (or off-field/gear-up warning)
    if (this._hasTakenOff && telemetry.onGround && !this._calloutFlags.has('landed')) {
      this._calloutFlags.add('landed');
      const fpm = telemetry.lastTouchdownFpm || 0;
      const kts = telemetry.lastTouchdownKts || Math.round(telemetry.airspeedKnots);
      const grade = telemetry.lastTouchdownGrade || 'GOOD';
      if (grade === 'GEAR UP' || grade === 'OFF-RWY' || !landedAirport) {
        this._transmit(
          `ALERT: ${grade} touchdown (-${fpm} FPM, ${kts} KTS). Hold Space to stop.`,
          { speak: true, urgent: true, isRadio: false }
        );
      } else {
        const offM = telemetry.lastTouchdownOffCenterM || 0;
        const side = Math.abs(offM) < 0.8 ? 'CL' : offM > 0 ? 'R' : 'L';
        const offsetText = side === 'CL' ? 'CL' : `${Math.abs(offM).toFixed(1)}m ${side}`;
        this._transmit(
          `${landedAirport.towerName}: Touchdown ${grade} (-${fpm} FPM, ${kts} KTS, ${offsetText}). Welcome to ${landedAirport.name}. Hold Space for brakes.`,
          { speak: true }
        );
      }
    }
  }

  dispose() {
    this.checklistEl.remove();
    this.atcEl.remove();
  }
}
