import Phaser from 'phaser';
import GameScene from './scenes/GameScene.js';

export function startGame() {
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game-root',
    backgroundColor: '#080d16',
    transparent: false,
    antialias: true,
    pixelArt: false,
    scale: {
      mode: Phaser.Scale.RESIZE,
      width: 1280,
      height: 800,
      autoCenter: Phaser.Scale.CENTER_BOTH
    },
    input: {
      activePointers: 3,
      smoothFactor: 0
    },
    render: {
      roundPixels: true,
      powerPreference: 'high-performance'
    },
    scene: [GameScene]
  });

  window.__getawayGame = game;
  window.addEventListener('beforeunload', () => game.destroy(true));
  return game;
}
