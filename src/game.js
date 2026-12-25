import { Game } from './mini.js';
import GameScene from './scenes/GameScene.js';

export function startGame() {
  const game = new Game({
    parent: 'game-root',
    backgroundColor: '#080d16',
    scene: [GameScene]
  });

  window.__getawayGame = game;
  window.addEventListener('beforeunload', () => game.destroy(true));
  return game;
}
