const WIDTH = 17;
const HEIGHT = 13;
export const MAX_TURNS = 14;

function mulberry32(seed) {
  return function random() {
    let t = seed += 0x6D2B79F5;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createCity(seed = 1) {
  const random = mulberry32(seed >>> 0);
  const grid = Array.from({ length: HEIGHT }, () => Array(WIDTH).fill(0));
  // Main avenues and cross streets.
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      if (x % 4 === 0 || y % 4 === 0) grid[y][x] = 1;
    }
  }
  // A single, connected alley cuts through each city block. It creates
  // alternate routes without making the map a random maze.
  for (let by = 0; by < 3; by += 1) {
    for (let bx = 0; bx < 4; bx += 1) {
      const x0 = bx * 4;
      const y0 = by * 4;
      if (random() > 0.48) {
        const alleyX = x0 + (random() > 0.5 ? 1 : 3);
        for (let y = y0 + 1; y < Math.min(y0 + 4, HEIGHT); y += 1) grid[y][alleyX] = 1;
      } else {
        const alleyY = y0 + (random() > 0.5 ? 1 : 3);
        for (let x = x0 + 1; x < Math.min(x0 + 4, WIDTH); x += 1) grid[alleyY][x] = 1;
      }
    }
  }
  // A few connected cut-throughs add route choices without isolated tiles.
  const plazas = [
    { x: 2, y: 6 }, { x: 6, y: 2 }, { x: 10, y: 10 },
    { x: 14, y: 6 }, { x: 6, y: 10 }, { x: 10, y: 2 }
  ];
  for (const p of plazas) {
    if (random() <= 0.32) continue;
    if (p.x % 4 !== 0) {
      const top = Math.floor(p.y / 4) * 4;
      const bottom = Math.min(top + 4, HEIGHT - 1);
      for (let y = top; y <= bottom; y += 1) grid[y][p.x] = 1;
    } else {
      const left = Math.floor(p.x / 4) * 4;
      const right = Math.min(left + 4, WIDTH - 1);
      for (let x = left; x <= right; x += 1) grid[p.y][x] = 1;
    }
  }

  // Rotate-symmetric layout means neither role gets a structurally easier city.
  const source = grid.map((row) => [...row]);
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      const oppositeY = HEIGHT - 1 - y;
      const oppositeX = WIDTH - 1 - x;
      const index = y * WIDTH + x;
      const oppositeIndex = oppositeY * WIDTH + oppositeX;
      if (index < oppositeIndex) grid[oppositeY][oppositeX] = source[y][x];
    }
  }

  return { width: WIDTH, height: HEIGHT, grid, seed };
}

const same = (a, b) => a && b && a.x === b.x && a.y === b.y;
const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const point = (x, y) => ({ x, y });

function roundSetup(roundIndex) {
  if (roundIndex === 0) {
    return {
      runnerSpawn: point(0, 12),
      hunterSpawn: point(16, 0),
      packages: [point(4, 8), point(12, 8)],
      exit: point(16, 12)
    };
  }
  return {
    runnerSpawn: point(16, 0),
    hunterSpawn: point(0, 12),
    packages: [point(12, 4), point(4, 4)],
    exit: point(0, 0)
  };
}

export function createRoundState(city, roundIndex, runnerIndex, scores = [0, 0]) {
  const setup = roundSetup(roundIndex);
  return {
    city,
    roundIndex,
    runnerIndex,
    hunterIndex: 1 - runnerIndex,
    runner: { ...setup.runnerSpawn },
    hunter: { ...setup.hunterSpawn },
    packages: setup.packages.map((p) => ({ ...p, collected: false })),
    exit: setup.exit,
    turn: 0,
    maxTurns: MAX_TURNS,
    runnerCharges: { sprint: 2, ghost: 2 },
    hunterCharges: { boost: 2, scan: 2 },
    lastKnownRunner: { ...setup.runnerSpawn },
    lastSeenTurn: 0,
    lastSignal: 'start',
    scanReveal: false,
    runnerHiddenThisTurn: false,
    pending: [null, null],
    scores: [...scores],
    phase: 'playing',
    outcome: null,
    lastEvent: 'The chase is on. Secure both intel drops, then reach the extraction point.'
  };
}

export function createMatch(seed, firstRunner = 0) {
  return {
    city: createCity(seed),
    roundIndex: 0,
    firstRunner,
    scores: [0, 0],
    round: null,
    matchWinner: null
  };
}

function isWalkable(city, p) {
  return Number.isInteger(p?.x) && Number.isInteger(p?.y)
    && p.x >= 0 && p.x < city.width && p.y >= 0 && p.y < city.height
    && city.grid[p.y][p.x] === 1;
}

function validatePath(city, start, path, maxSteps) {
  if (!Array.isArray(path) || path.length > maxSteps) return { ok: false, reason: 'That route is too long for this move.' };
  let cursor = start;
  const clean = [];
  for (const raw of path) {
    if (!raw || !Number.isInteger(raw.x) || !Number.isInteger(raw.y)) return { ok: false, reason: 'Invalid route.' };
    const next = point(raw.x, raw.y);
    if (!isWalkable(city, next) || distance(cursor, next) !== 1) return { ok: false, reason: 'That route crosses a blocked street.' };
    clean.push(next);
    cursor = next;
  }
  return { ok: true, path: clean, end: cursor };
}

export function validatePlan(round, playerIndex, plan) {
  if (!round || round.phase !== 'playing') return { ok: false, reason: 'This round is not accepting moves.' };
  if (round.pending[playerIndex]) return { ok: false, reason: 'Your move is already locked.' };
  if (!plan || !Array.isArray(plan.path)) return { ok: false, reason: 'Choose a route first.' };
  const isRunner = playerIndex === round.runnerIndex;
  const ability = String(plan.ability || (isRunner ? 'move' : 'patrol'));
  let maxSteps = 2;
  if (isRunner) {
    if (!['move', 'sprint', 'ghost'].includes(ability)) return { ok: false, reason: 'Unknown runner action.' };
    if (ability === 'sprint') {
      if (round.runnerCharges.sprint < 1) return { ok: false, reason: 'No sprint charges left.' };
      maxSteps = 3;
    }
    if (ability === 'ghost') {
      if (round.runnerCharges.ghost < 1) return { ok: false, reason: 'No ghost charges left.' };
      maxSteps = 1;
    }
    const checked = validatePath(round.city, round.runner, plan.path, maxSteps);
    return checked.ok ? { ok: true, plan: { path: checked.path, ability } } : checked;
  }
  if (!['patrol', 'boost', 'scan'].includes(ability)) return { ok: false, reason: 'Unknown hunter action.' };
  if (ability === 'boost') {
    if (round.hunterCharges.boost < 1) return { ok: false, reason: 'No boost charges left.' };
    maxSteps = 3;
  }
  if (ability === 'scan') {
    if (round.hunterCharges.scan < 1) return { ok: false, reason: 'No scan charges left.' };
    maxSteps = 1;
  }
  const checked = validatePath(round.city, round.hunter, plan.path, maxSteps);
  return checked.ok ? { ok: true, plan: { path: checked.path, ability } } : checked;
}

function pathIncludes(path, p) {
  return path.some((cell) => same(cell, p));
}

function finishRound(round, reason, winnerIndex) {
  round.phase = 'round-end';
  round.outcome = { reason, winnerIndex, turns: round.turn, packagesCollected: round.packages.filter((p) => p.collected).length };
  if (winnerIndex === round.runnerIndex) {
    const points = 12 + Math.max(0, round.maxTurns - round.turn);
    round.scores[round.runnerIndex] += points;
    round.lastEvent = `RUNNER ESCAPED — clean getaway in ${round.turn} turns. +${points} points.`;
  } else {
    const points = 12 + Math.max(0, round.maxTurns - round.turn);
    round.scores[round.hunterIndex] += points;
    const partial = round.packages.filter((p) => p.collected).length;
    round.scores[round.runnerIndex] += partial * 2;
    round.lastEvent = reason === 'timeout'
      ? `THE DISTRICT LOCKED DOWN — the runner failed to extract. +${points} points to the hunter.`
      : `RUNNER CAUGHT — the hunter closed the net in ${round.turn} turns. +${points} points.`;
  }
}

export function resolveTurn(round, plans) {
  if (!round || round.phase !== 'playing') return { ok: false, reason: 'Round is not active.' };
  const runnerPlan = plans[round.runnerIndex];
  const hunterPlan = plans[round.hunterIndex];
  if (!runnerPlan || !hunterPlan) return { ok: false, reason: 'Both players must lock a move.' };

  const previousRunner = { ...round.runner };
  const previousHunter = { ...round.hunter };
  const runnerPath = runnerPlan.path;
  const hunterPath = hunterPlan.path;
  if (runnerPlan.ability === 'sprint') round.runnerCharges.sprint -= 1;
  if (runnerPlan.ability === 'ghost') round.runnerCharges.ghost -= 1;
  if (hunterPlan.ability === 'boost') round.hunterCharges.boost -= 1;
  if (hunterPlan.ability === 'scan') round.hunterCharges.scan -= 1;

  if (runnerPath.length) round.runner = { ...runnerPath[runnerPath.length - 1] };
  if (hunterPath.length) round.hunter = { ...hunterPath[hunterPath.length - 1] };
  round.turn += 1;

  for (const pack of round.packages) {
    if (!pack.collected && (same(round.runner, pack) || pathIncludes(runnerPath, pack))) pack.collected = true;
  }

  const ghosted = runnerPlan.ability === 'ghost';
  round.runnerHiddenThisTurn = ghosted;
  const scanned = hunterPlan.ability === 'scan' && distance(round.hunter, round.runner) <= 4 && !ghosted;
  round.scanReveal = scanned;
  const visible = distance(round.hunter, round.runner) <= 2 && !ghosted;
  if (visible || scanned) {
    round.lastKnownRunner = { ...round.runner };
    round.lastSeenTurn = round.turn;
    round.lastSignal = scanned ? 'scan' : 'visual';
  } else if (runnerPlan.ability === 'sprint') {
    round.lastKnownRunner = { ...previousRunner };
    round.lastSeenTurn = round.turn;
    round.lastSignal = 'trail';
  }

  const crossed = runnerPath.some((p) => same(p, round.hunter))
    || hunterPath.some((p) => same(p, round.runner))
    || runnerPath.some((p) => hunterPath.some((q) => same(p, q)));
  const captured = same(round.runner, round.hunter) || distance(round.hunter, round.runner) <= 1 || crossed;
  if (captured) {
    finishRound(round, 'captured', round.hunterIndex);
  } else if (round.packages.every((p) => p.collected) && same(round.runner, round.exit)) {
    finishRound(round, 'escaped', round.runnerIndex);
  } else if (round.turn >= round.maxTurns) {
    finishRound(round, 'timeout', round.hunterIndex);
  } else {
    const got = round.packages.filter((p) => p.collected).length;
    const left = 2 - got;
    round.lastEvent = `${got ? `${got}/2 intel secured` : 'No intel secured yet'} · ${left ? `${left} intel drop${left === 1 ? '' : 's'} remaining` : 'Reach the extraction zone'} · Turn ${round.turn}/${round.maxTurns}.`;
  }

  round.pending = [null, null];
  return {
    ok: true,
    captured,
    escaped: round.phase === 'round-end' && round.outcome?.reason === 'escaped',
    previousRunner,
    previousHunter
  };
}

export function getPlayerView(round, playerIndex, matchScores = round.scores) {
  const isRunner = playerIndex === round.runnerIndex;
  const runnerVisible = isRunner || (distance(round.hunter, round.runner) <= 2 && !round.runnerHiddenThisTurn);
  const visibleByScan = !isRunner && round.scanReveal;
  const canSeeRunner = isRunner || runnerVisible || visibleByScan;
  const pending = round.pending.map((p, i) => ({ locked: Boolean(p), playerIndex: i }));
  return {
    city: round.city,
    roundIndex: round.roundIndex,
    roundNumber: round.roundIndex + 1,
    role: isRunner ? 'runner' : 'hunter',
    runnerIndex: round.runnerIndex,
    hunterIndex: round.hunterIndex,
    ownIndex: playerIndex,
    runner: canSeeRunner ? { ...round.runner } : null,
    hunter: { ...round.hunter },
    lastKnownRunner: !isRunner && !canSeeRunner ? { ...round.lastKnownRunner } : null,
    lastSeenAge: !isRunner && !canSeeRunner ? Math.max(0, round.turn - round.lastSeenTurn) : 0,
    lastSignal: !isRunner && !canSeeRunner ? round.lastSignal : null,
    packages: round.packages.map((p) => ({ ...p })),
    exit: { ...round.exit },
    ownCharges: isRunner ? { ...round.runnerCharges } : { ...round.hunterCharges },
    turn: round.turn,
    maxTurns: round.maxTurns,
    pending,
    ownLocked: Boolean(round.pending[playerIndex]),
    opponentLocked: Boolean(round.pending[1 - playerIndex]),
    phase: round.phase,
    outcome: round.outcome ? { ...round.outcome } : null,
    scores: [...matchScores],
    roundScores: [...round.scores],
    lastEvent: round.turn === 0
      ? (isRunner ? 'Collect both gold Intel drops, then reach the green extraction point (E).' : 'Track the runner and close to within one tile to make the capture.')
      : round.lastEvent
  };
}

export function startRoundForMatch(match, roundIndex) {
  match.roundIndex = roundIndex;
  const runnerIndex = roundIndex === 0 ? match.firstRunner : 1 - match.firstRunner;
  match.round = createRoundState(match.city, roundIndex, runnerIndex, match.scores);
  return match.round;
}

export function completeRoundForMatch(match) {
  if (!match.round || match.round.phase !== 'round-end') return { finished: false };
  match.scores = [...match.round.scores];
  if (match.roundIndex === 0) {
    return { finished: false, nextRound: 1 };
  }
  const [a, b] = match.scores;
  match.matchWinner = a === b ? null : (a > b ? 0 : 1);
  return { finished: true, winner: match.matchWinner, scores: [...match.scores] };
}
