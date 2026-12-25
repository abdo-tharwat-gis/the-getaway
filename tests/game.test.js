import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCity, createRoundState, validatePlan, resolveTurn, getPlayerView
} from '../server/game.js';

function connected(city, from, to) {
  const queue = [from];
  const seen = new Set([`${from.x},${from.y}`]);
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  while (queue.length) {
    const p = queue.shift();
    if (p.x === to.x && p.y === to.y) return true;
    for (const [dx, dy] of dirs) {
      const n = { x: p.x + dx, y: p.y + dy };
      const key = `${n.x},${n.y}`;
      if (n.x < 0 || n.y < 0 || n.x >= city.width || n.y >= city.height) continue;
      if (city.grid[n.y][n.x] !== 1 || seen.has(key)) continue;
      seen.add(key);
      queue.push(n);
    }
  }
  return false;
}

test('generated city connects both starts, intel drops, and exits', () => {
  for (let seed = 1; seed <= 50; seed += 1) {
    const city = createCity(seed);
    const points = [
      { x: 0, y: 12 }, { x: 16, y: 0 }, { x: 4, y: 8 },
      { x: 12, y: 8 }, { x: 16, y: 12 }, { x: 12, y: 4 },
      { x: 4, y: 4 }, { x: 0, y: 0 }
    ];
    for (const a of points) for (const b of points) assert.equal(connected(city, a, b), true, `seed ${seed}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`);
    for (let y = 0; y < city.height; y += 1) {
      for (let x = 0; x < city.width; x += 1) {
        assert.equal(city.grid[y][x], city.grid[city.height - 1 - y][city.width - 1 - x]);
      }
    }
  }
});

test('runner cannot submit a path through a building or exceed movement range', () => {
  const city = createCity(42);
  const round = createRoundState(city, 0, 0);
  const tooFar = validatePlan(round, 0, { ability: 'move', path: [{ x: 1, y: 12 }, { x: 2, y: 12 }, { x: 3, y: 12 }] });
  assert.equal(tooFar.ok, false);
  const wall = validatePlan(round, 0, { ability: 'move', path: [{ x: 2, y: 12 }] });
  assert.equal(wall.ok, false);
});

test('two locked plans resolve together and increment the turn', () => {
  const city = createCity(7);
  const round = createRoundState(city, 0, 0);
  const runner = validatePlan(round, 0, { ability: 'move', path: [{ x: 1, y: 12 }, { x: 2, y: 12 }] });
  const hunter = validatePlan(round, 1, { ability: 'patrol', path: [{ x: 15, y: 0 }, { x: 14, y: 0 }] });
  assert.equal(runner.ok, true);
  assert.equal(hunter.ok, true);
  const result = resolveTurn(round, [runner.plan, hunter.plan]);
  assert.equal(result.ok, true);
  assert.equal(round.turn, 1);
  assert.deepEqual(round.runner, { x: 2, y: 12 });
  assert.deepEqual(round.hunter, { x: 14, y: 0 });
});

test('runner view includes its own position while hidden hunter view only gets last known position', () => {
  const city = createCity(19);
  const round = createRoundState(city, 0, 0);
  round.runner = { x: 2, y: 12 };
  round.hunter = { x: 16, y: 0 };
  round.runnerHiddenThisTurn = true;
  const runnerView = getPlayerView(round, 0);
  const hunterView = getPlayerView(round, 1);
  assert.deepEqual(runnerView.runner, { x: 2, y: 12 });
  assert.equal(hunterView.runner, null);
  assert.ok(hunterView.lastKnownRunner);
});

test('hunter scan reveals a runner outside normal sight range', () => {
  const city = createCity(21);
  const round = createRoundState(city, 0, 0);
  round.runner = { x: 12, y: 8 };
  round.hunter = { x: 8, y: 8 };
  round.turn = 1;
  round.scanReveal = true;
  const hunterView = getPlayerView(round, 1);
  assert.deepEqual(hunterView.runner, { x: 12, y: 8 });
});

test('runner earns the round by reaching extraction with both intel drops', () => {
  const city = createCity(9);
  const round = createRoundState(city, 0, 0);
  round.packages.forEach((p) => { p.collected = true; });
  round.runner = { x: 15, y: 12 };
  round.hunter = { x: 0, y: 0 };
  const runner = validatePlan(round, 0, { ability: 'move', path: [{ x: 16, y: 12 }] });
  const hunter = validatePlan(round, 1, { ability: 'patrol', path: [] });
  assert.equal(runner.ok, true);
  assert.equal(hunter.ok, true);
  resolveTurn(round, [runner.plan, hunter.plan]);
  assert.equal(round.phase, 'round-end');
  assert.equal(round.outcome.reason, 'escaped');
  assert.equal(round.outcome.winnerIndex, 0);
  assert.ok(round.scores[0] > 0);
});

test('scan action reveals runner at range four but ghost defeats the scan', () => {
  const city = createCity(31);
  const round = createRoundState(city, 0, 0);
  round.runner = { x: 12, y: 8 };
  round.hunter = { x: 8, y: 8 };
  const runner = validatePlan(round, 0, { ability: 'move', path: [] });
  const hunter = validatePlan(round, 1, { ability: 'scan', path: [] });
  assert.equal(runner.ok, true);
  assert.equal(hunter.ok, true);
  resolveTurn(round, [runner.plan, hunter.plan]);
  assert.deepEqual(getPlayerView(round, 1).runner, { x: 12, y: 8 });

  const ghostRound = createRoundState(city, 0, 0);
  ghostRound.runner = { x: 12, y: 8 };
  ghostRound.hunter = { x: 8, y: 8 };
  const ghost = validatePlan(ghostRound, 0, { ability: 'ghost', path: [] });
  const scan = validatePlan(ghostRound, 1, { ability: 'scan', path: [] });
  assert.equal(ghost.ok, true);
  assert.equal(scan.ok, true);
  resolveTurn(ghostRound, [ghost.plan, scan.plan]);
  assert.equal(getPlayerView(ghostRound, 1).runner, null);
  assert.equal(ghostRound.runnerCharges.ghost, 1);
});

test('roles swap in the second round while score carries over', async () => {
  const { createMatch, startRoundForMatch } = await import('../server/game.js');
  const match = createMatch(1234, 0);
  const first = startRoundForMatch(match, 0);
  assert.equal(first.runnerIndex, 0);
  match.scores = [18, 0];
  const second = startRoundForMatch(match, 1);
  assert.equal(second.runnerIndex, 1);
  assert.deepEqual(second.scores, [18, 0]);
});
