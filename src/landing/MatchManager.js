/**
 * Host-authoritative turn-based match state machine for TEMPASS 2-Player Multiplayer.
 *
 * Phases:
 *   lobby -> turn_intro (3s) -> flying (120s max) -> turn_summary (6s) -> ... -> match_over
 * In 'free' mode:
 *   lobby -> flying (casual sandbox with manual role swap)
 */

export const ROUND_OPTIONS = [1, 3, 5];

export const CONDITION_MODES = [
  { id: 'same', label: 'Same', sub: 'Fair' },
  { id: 'escalating', label: 'Escalating', sub: 'Ramps up' }
];

export const MATCH_MODES = [
  { id: 'turn', label: 'Turn Match', sub: 'Scored' },
  { id: 'free', label: 'Free Play', sub: 'Casual' }
];

export function getRoundConditions(roundNum, cfg) {
  if (cfg.conditions !== 'escalating') {
    return {
      approachId: cfg.approachId || 'short',
      windIndex: typeof cfg.windIndex === 'number' ? cfg.windIndex : 1,
      envId: cfg.envId || 'golden'
    };
  }
  const r = Math.max(1, Math.min(5, roundNum));
  if (r === 1) return { approachId: cfg.approachId || 'short', windIndex: 1, envId: 'golden' };
  if (r === 2) return { approachId: cfg.approachId || 'short', windIndex: 2, envId: 'night' };
  if (r === 3) return { approachId: cfg.approachId || 'short', windIndex: 2, envId: 'rain' };
  if (r === 4) return { approachId: 'flare', windIndex: 2, envId: 'night' };
  return { approachId: 'long', windIndex: 2, envId: 'rain' };
}

function emptyPlayer(name) {
  return {
    name: (name || 'Player').trim().slice(0, 16) || 'Player',
    totalScore: 0,
    rounds: [],
    bestSinkFpm: null
  };
}

export class MatchManager {
  constructor() {
    this.state = {
      phase: 'lobby', // 'lobby' | 'turn_intro' | 'flying' | 'turn_summary' | 'match_over'
      mode: 'turn', // 'turn' | 'free'
      totalRounds: 3,
      conditions: 'same', // 'same' | 'escalating'
      approachId: 'short',
      windIndex: 1,
      envId: 'golden',
      terrainSeed: 4821,
      round: 1,
      turnHalf: 0, // 0 = firstPilot, 1 = second pilot
      firstPilot: 'host',
      activePilot: 'host',
      countdown: 0,
      turnTimer: 120,
      roundCond: { approachId: 'short', windIndex: 1, envId: 'golden' },
      players: {
        host: emptyPlayer('Captain'),
        guest: emptyPlayer('Spotter')
      },
      lastTurnResult: null,
      winner: null
    };
  }

  resetToLobby({ hostName, guestName, terrainSeed, approachId, windIndex, envId } = {}) {
    const prev = this.state;
    this.state = {
      ...prev,
      phase: 'lobby',
      round: 1,
      turnHalf: 0,
      activePilot: prev.firstPilot,
      countdown: 0,
      turnTimer: 120,
      terrainSeed: typeof terrainSeed === 'number' ? terrainSeed : prev.terrainSeed,
      approachId: approachId || prev.approachId,
      windIndex: typeof windIndex === 'number' ? windIndex : prev.windIndex,
      envId: envId || prev.envId,
      roundCond: getRoundConditions(1, {
        conditions: prev.conditions,
        approachId: approachId || prev.approachId,
        windIndex: typeof windIndex === 'number' ? windIndex : prev.windIndex,
        envId: envId || prev.envId
      }),
      players: {
        host: emptyPlayer(hostName ?? prev.players.host.name),
        guest: emptyPlayer(guestName ?? prev.players.guest.name)
      },
      lastTurnResult: null,
      winner: null
    };
  }

  updateConfig(patch) {
    if (this.state.phase !== 'lobby' || !patch) return;
    if (patch.mode === 'turn' || patch.mode === 'free') this.state.mode = patch.mode;
    if (ROUND_OPTIONS.includes(patch.totalRounds)) this.state.totalRounds = patch.totalRounds;
    if (patch.conditions === 'same' || patch.conditions === 'escalating') {
      this.state.conditions = patch.conditions;
    }
    if (['flare', 'short', 'long'].includes(patch.approachId)) {
      this.state.approachId = patch.approachId;
    }
    if (typeof patch.windIndex === 'number') this.state.windIndex = patch.windIndex;
    if (['golden', 'night', 'rain'].includes(patch.envId)) this.state.envId = patch.envId;
    if (typeof patch.terrainSeed === 'number') this.state.terrainSeed = patch.terrainSeed;
    this.state.roundCond = getRoundConditions(1, this.state);
  }

  setPlayerName(key, name) {
    if (key !== 'host' && key !== 'guest') return;
    const clean = (name || (key === 'host' ? 'Captain' : 'Spotter')).trim().slice(0, 16);
    this.state.players[key].name = clean || (key === 'host' ? 'Captain' : 'Spotter');
  }

  startMatch(connected) {
    if (!connected) return false;
    const s = this.state;
    s.players.host = emptyPlayer(s.players.host.name);
    s.players.guest = emptyPlayer(s.players.guest.name);
    s.lastTurnResult = null;
    s.winner = null;
    s.round = 1;
    s.turnHalf = 0;
    s.activePilot = s.firstPilot;
    s.roundCond = getRoundConditions(1, s);

    if (s.mode === 'free') {
      s.phase = 'flying';
      s.countdown = 0;
      s.turnTimer = 0;
    } else {
      s.phase = 'turn_intro';
      s.countdown = 3.0;
      s.turnTimer = 120;
    }
    return true;
  }

  startRematch(connected) {
    if (!connected) return false;
    this.state.firstPilot = this.state.firstPilot === 'host' ? 'guest' : 'host';
    return this.startMatch(connected);
  }

  swapFreePlayPilot() {
    if (this.state.mode !== 'free') return;
    this.state.activePilot = this.state.activePilot === 'host' ? 'guest' : 'host';
  }

  recordTurnResult(record, { dnf = false } = {}) {
    const s = this.state;
    if (s.mode !== 'turn' || s.phase !== 'flying') return false;

    const pilotKey = s.activePilot;
    const player = s.players[pilotKey];
    const safe = !dnf && record && record.grade !== 'CRASH' && record.grade !== 'OFF RUNWAY';
    const score = safe ? Math.max(0, Math.min(100, Math.round(record.score ?? 0))) : 0;

    player.rounds.push({
      round: s.round,
      score,
      grade: dnf ? 'TIME OUT' : record?.grade || 'CRASH',
      gradeKey: dnf ? 'crash' : record?.gradeKey || 'crash',
      sinkFpm: dnf ? null : record?.sinkFpm ?? null
    });
    player.totalScore = player.rounds.reduce((sum, r) => sum + (r.score || 0), 0);
    if (safe && typeof record.sinkFpm === 'number') {
      if (player.bestSinkFpm === null || record.sinkFpm < player.bestSinkFpm) {
        player.bestSinkFpm = record.sinkFpm;
      }
    }

    s.lastTurnResult = {
      ...(record || {}),
      pilotKey,
      pilotName: player.name,
      round: s.round,
      score,
      dnf,
      grade: dnf ? 'TIME OUT' : record?.grade || 'CRASH',
      gradeKey: dnf ? 'crash' : record?.gradeKey || 'crash',
      subtitle: dnf ? 'Approach timer expired before landing.' : record?.subtitle || ''
    };
    s.phase = 'turn_summary';
    s.countdown = 6.0;
    return true;
  }

  advanceFromSummary() {
    const s = this.state;
    if (s.phase !== 'turn_summary') return false;

    if (s.turnHalf === 0) {
      s.turnHalf = 1;
      s.activePilot = s.firstPilot === 'host' ? 'guest' : 'host';
      s.phase = 'turn_intro';
      s.countdown = 3.0;
      s.turnTimer = 120;
      return true;
    }

    if (s.round < s.totalRounds) {
      s.round += 1;
      s.turnHalf = 0;
      s.activePilot = s.firstPilot;
      s.roundCond = getRoundConditions(s.round, s);
      s.phase = 'turn_intro';
      s.countdown = 3.0;
      s.turnTimer = 120;
      return true;
    }

    // Match finished — compute winner (tiebreak: lowest safe touchdown V/S)
    const h = s.players.host;
    const g = s.players.guest;
    let key = 'tie';
    let name = 'DRAW';
    let tiebreakReason = '';

    if (h.totalScore > g.totalScore) {
      key = 'host';
      name = h.name;
    } else if (g.totalScore > h.totalScore) {
      key = 'guest';
      name = g.name;
    } else if (h.bestSinkFpm !== null && g.bestSinkFpm === null) {
      key = 'host';
      name = h.name;
      tiebreakReason = 'Tiebreaker: Safe touchdown';
    } else if (g.bestSinkFpm !== null && h.bestSinkFpm === null) {
      key = 'guest';
      name = g.name;
      tiebreakReason = 'Tiebreaker: Safe touchdown';
    } else if (h.bestSinkFpm !== null && g.bestSinkFpm !== null && h.bestSinkFpm !== g.bestSinkFpm) {
      if (h.bestSinkFpm < g.bestSinkFpm) {
        key = 'host';
        name = h.name;
        tiebreakReason = `Tiebreaker: Softer touchdown (-${h.bestSinkFpm} vs -${g.bestSinkFpm} FPM)`;
      } else {
        key = 'guest';
        name = g.name;
        tiebreakReason = `Tiebreaker: Softer touchdown (-${g.bestSinkFpm} vs -${h.bestSinkFpm} FPM)`;
      }
    }

    s.winner = {
      key,
      name,
      hostTotal: h.totalScore,
      guestTotal: g.totalScore,
      tiebreakReason
    };
    s.phase = 'match_over';
    s.countdown = 0;
    return true;
  }

  tick(dt, isHost) {
    const s = this.state;
    if (s.mode !== 'turn') return { event: null };

    if (s.phase === 'turn_intro') {
      s.countdown = Math.max(0, s.countdown - dt);
      if (isHost && s.countdown <= 0) {
        s.phase = 'flying';
        s.turnTimer = 120;
        return { event: 'start_flying' };
      }
    } else if (s.phase === 'flying') {
      s.turnTimer = Math.max(0, s.turnTimer - dt);
      if (isHost && s.turnTimer <= 0) {
        this.recordTurnResult(null, { dnf: true });
        return { event: 'timeout' };
      }
    } else if (s.phase === 'turn_summary') {
      s.countdown = Math.max(0, s.countdown - dt);
      if (isHost && s.countdown <= 0) {
        this.advanceFromSummary();
        return { event: 'advance_summary' };
      }
    }
    return { event: null };
  }

  applyRemoteState(next) {
    if (!next || typeof next !== 'object') return;
    this.state = JSON.parse(JSON.stringify(next));
  }

  getLocalRole(isHost) {
    const localKey = isHost ? 'host' : 'guest';
    return this.state.activePilot === localKey ? 'pilot' : 'spotter';
  }

  getTurnKey() {
    const s = this.state;
    return `${s.mode}:${s.round}:${s.turnHalf}:${s.activePilot}`;
  }

  getNextPilotName() {
    const s = this.state;
    if (s.turnHalf === 0) {
      const nextKey = s.firstPilot === 'host' ? 'guest' : 'host';
      return s.players[nextKey].name;
    }
    if (s.round < s.totalRounds) {
      return s.players[s.firstPilot].name;
    }
    return null;
  }

  serialize() {
    return JSON.parse(JSON.stringify(this.state));
  }
}
