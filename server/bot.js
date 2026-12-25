import { getPlayerView } from './game.js';

// Step limits per ability, mirroring validatePlan in game.js.
const MAX_STEPS = { move: 2, sprint: 3, ghost: 1, patrol: 2, boost: 3, scan: 1 };

const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const same = (a, b) => a.x === b.x && a.y === b.y;

function neighbors(grid, p) {
  const out = [];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = p.x + dx;
    const y = p.y + dy;
    if (grid[y] && grid[y][x] === 1) out.push({ x, y });
  }
  return out;
}

// Shortest path over walkable tiles, start excluded, goal included.
function bfsPath(grid, start, goal) {
  const h = grid.length;
  const w = grid[0].length;
  const key = (x, y) => y * w + x;
  const prev = new Map([[key(start.x, start.y), null]]);
  const queue = [{ x: start.x, y: start.y }];
  while (queue.length) {
    const cur = queue.shift();
    if (same(cur, goal)) break;
    for (const next of neighbors(grid, cur)) {
      const k = key(next.x, next.y);
      if (prev.has(k)) continue;
      prev.set(k, cur);
      queue.push(next);
    }
  }
  if (!prev.has(key(goal.x, goal.y))) return null;
  const path = [];
  let cursor = { x: goal.x, y: goal.y };
  while (cursor && !same(cursor, start)) {
    path.push(cursor);
    cursor = prev.get(key(cursor.x, cursor.y));
  }
  if (cursor === null && path.length === 0) return [];
  return path.reverse();
}

function trimmed(grid, start, goal, limit) {
  const path = bfsPath(grid, start, goal);
  if (!path) return null;
  return path.slice(0, limit);
}

function nearestPackage(view, from) {
  const open = view.packages.filter((p) => !p.collected);
  if (!open.length) return null;
  let best = null;
  for (const p of open) {
    const path = bfsPath(view.city.grid, from, p);
    if (!path) continue;
    if (!best || path.length < best.len) best = { p, len: path.length };
  }
  return best ? best.p : null;
}

function wander(grid, from) {
  const options = neighbors(grid, from);
  if (!options.length) return [];
  const pick = options[Math.floor(Math.random() * options.length)];
  return [pick];
}

/**
 * Pick a legal plan for the bot seat.
 * The bot only sees what a human in that seat would see (getPlayerView), so the
 * hunter works from the last known ping and its own scan, never the true position.
 */
export function chooseBotPlan(round, botIndex, difficulty = 'normal') {
  const view = getPlayerView(round, botIndex, round.scores);
  const isRunner = view.role === 'runner';
  const me = isRunner ? view.runner : view.hunter;
  const grid = view.city.grid;
  const easy = difficulty === 'easy';
  const hard = difficulty === 'hard';

  if (!me) return { ability: isRunner ? 'move' : 'patrol', path: [] };

  // Easy opponents hesitate: sometimes a plain wander step instead of a plan.
  if (easy && Math.random() < 0.3) {
    return { ability: isRunner ? 'move' : 'patrol', path: wander(grid, me) };
  }

  if (isRunner) {
    const target = nearestPackage(view, me) || view.exit;
    const hunter = view.hunter;
    const hunterDist = hunter ? manhattan(hunter, me) : 99;
    let ability = 'move';
    if (!easy && hunterDist <= 2 && view.ownCharges.ghost > 0) ability = 'ghost';
    else if (!easy && hunterDist <= 5 && view.ownCharges.sprint > 0) ability = 'sprint';
    else if (hard && view.ownCharges.sprint > 0) ability = 'sprint';
    const path = trimmed(grid, me, target, MAX_STEPS[ability]);
    return { ability, path: path || wander(grid, me) };
  }

  const visible = view.runner;
  const ping = view.lastKnownRunner;
  const age = visible ? 0 : (view.lastSeenAge ?? 99);
  const runnerHasAllIntel = view.packages.every((p) => p.collected);

  // Where the chase is heading: the visible runner, a fresh trail, or the objective
  // the runner still has to reach (the remaining intel, then the extraction point).
  const anchor = visible || ping || view.hunter;
  let objective = view.exit;
  if (!runnerHasAllIntel) {
    let best = null;
    for (const pack of view.packages) {
      if (pack.collected) continue;
      const len = (bfsPath(grid, anchor, pack) || []).length;
      if (!best || len < best.len) best = { pack, len };
    }
    if (best) objective = best.pack;
  }

  let target;
  if (visible) target = visible;
  else if (age <= 1) target = ping || objective;
  else target = objective;

  let ability = 'patrol';
  if (visible) {
    const dist = manhattan(view.hunter, visible);
    if (!easy && dist > 2 && view.ownCharges.boost > 0) ability = 'boost';
    else if (hard && dist > 6 && view.ownCharges.scan > 0) ability = 'scan';
  } else if (!easy) {
    if (age >= 2 && view.ownCharges.scan > 0 && (hard || age >= 3)) ability = 'scan';
    else if (view.ownCharges.boost > 0 && (hard || age >= 2)) ability = 'boost';
  }

  let path = trimmed(grid, view.hunter, target, MAX_STEPS[ability]);
  // A scan with no route still fires from where the hunter stands.
  if (!path) path = ability === 'scan' ? [] : wander(grid, view.hunter);
  return { ability, path };
}
