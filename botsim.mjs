import { createMatch, startRoundForMatch, validatePlan, resolveTurn, getPlayerView } from './server/game.js';
import { chooseBotPlan } from './server/bot.js';

function playMatch(diffA, diffB, seed) {
  const match = createMatch(seed, 0);
  startRoundForMatch(match, 0);
  const results = [];
  for (let round = 0; round < 2; round += 1) {
    let guard = 0;
    while (match.round.phase === 'playing' && guard < 40) {
      guard += 1;
      const plans = [];
      for (const idx of [0, 1]) {
        const plan = chooseBotPlan(match.round, idx, idx === 0 ? diffA : diffB);
        const checked = validatePlan(match.round, idx, plan);
        if (!checked.ok) throw new Error(`illegal plan idx${idx} ${JSON.stringify(plan)} -> ${checked.reason}`);
        plans[idx] = checked.plan;
      }
      const res = resolveTurn(match.round, plans);
      if (!res.ok) throw new Error('resolve failed ' + res.reason);
    }
    if (match.round.phase !== 'round-end') throw new Error('round did not finish');
    results.push({ reason: match.round.outcome.reason, turns: match.round.turn, winner: match.round.outcome.winnerIndex });
    if (round === 0) {
      match.scores = [...match.round.scores];
      startRoundForMatch(match, 1);
    }
  }
  return { results, scores: match.round.scores };
}

for (const [a, b] of [['normal','easy'], ['hard','normal'], ['easy','hard'], ['normal','normal'], ['hard','easy']]) {
  const tally = { captured: 0, escaped: 0, timeout: 0, turns: [] };
  for (let i = 0; i < 25; i += 1) {
    const { results } = playMatch(a, b, 1000 + i * 37);
    for (const r of results) { tally[r.reason] = (tally[r.reason] || 0) + 1; tally.turns.push(r.turns); }
  }
  const avg = (tally.turns.reduce((s, n) => s + n, 0) / tally.turns.length).toFixed(1);
  console.log(`A=${a} B=${b}: captured=${tally.captured} escaped=${tally.escaped} timeout=${tally.timeout} avgTurns=${avg}`);
}
