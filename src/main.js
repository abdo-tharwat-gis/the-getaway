import { paintHome } from './canvas-art.js';

const home = document.getElementById('home');
const gameRoot = document.getElementById('game-root');
const callsignEl = document.getElementById('callsign');
const chips = document.getElementById('chips');

let difficulty = localStorage.getItem('getaway-difficulty') || 'normal';
let callsign = localStorage.getItem('getaway-name') || `PLAYER-${Math.floor(10 + Math.random() * 89)}`;
callsignEl.textContent = callsign;

for (const chip of chips.querySelectorAll('.chip')) {
  chip.classList.toggle('on', chip.dataset.level === difficulty);
  chip.addEventListener('click', () => {
    difficulty = chip.dataset.level;
    localStorage.setItem('getaway-difficulty', difficulty);
    for (const other of chips.querySelectorAll('.chip')) other.classList.toggle('on', other === chip);
  });
}

let loading = false;
function boot(intent) {
  if (loading) return;
  loading = true;
  window.__intent = intent;
  home.classList.add('hidden');
  gameRoot.hidden = false;
  import('./game.js')
    .then((mod) => mod.startGame())
    .catch((error) => {
      loading = false;
      window.__showHome?.();
      console.error(error);
    });
}

window.__showHome = () => {
  home.classList.remove('hidden');
  gameRoot.hidden = true;
};

window.__callsign = () => localStorage.getItem('getaway-name') || callsign;
window.__difficulty = () => difficulty;

document.getElementById('btn-create').addEventListener('click', () => boot({ type: 'create' }));
document.getElementById('btn-solo').addEventListener('click', () => boot({ type: 'solo', difficulty }));
document.getElementById('btn-join').addEventListener('click', () => boot({ type: 'join' }));
document.getElementById('btn-name').addEventListener('click', () => boot({ type: 'name' }));
document.getElementById('btn-howto').addEventListener('click', () => boot({ type: 'howto' }));

let painted = '';
const paint = () => {
  const key = `${window.innerWidth}x${window.innerHeight}`;
  if (key === painted) return;
  painted = key;
  paintHome({
    background: document.getElementById('home-bg'),
    hero: document.getElementById('hero-art')
  }).catch(() => { painted = ''; });
};
paint();
window.addEventListener('resize', () => {
  clearTimeout(window.__paintTimer);
  window.__paintTimer = setTimeout(paint, 300);
});

// Warm the engine chunk in the background so the tap does not pay for the
// download. This only fetches the module; it never starts a game.
let warmEngine = null;
const warm = () => {
  if (warmEngine) return warmEngine;
  warmEngine = import('./game.js').catch(() => { warmEngine = null; });
  return warmEngine;
};
const scheduleWarm = () => {
  const run = () => { if (document.visibilityState !== 'hidden') warm(); };
  if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 1200 });
  else setTimeout(run, 600);
};

const invite = new URLSearchParams(window.location.search).get('room');
let saved = null;
try { saved = JSON.parse(sessionStorage.getItem('the-getaway-session-v1') || 'null'); } catch (_) { saved = null; }
// A reload mid-match goes straight back to the seat; a fresh invite link goes to the join screen.
if (saved?.code && saved?.token) boot({ type: 'rejoin' });
else if (invite) boot({ type: 'join' });
else if (false) scheduleWarm();
