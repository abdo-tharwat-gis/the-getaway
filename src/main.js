import Phaser from 'phaser';
import GameScene from './scenes/GameScene.js';
import './style.css';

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

// Debug handle for automated play-testing and support.
window.__getawayGame = game;

const dropSplash = () => {
  const boot = document.getElementById('boot');
  if (!boot) return;
  boot.classList.add('gone');
  setTimeout(() => boot.remove(), 320);
};
game.events.once('ready', () => {
  const scene = game.scene.getScene('GameScene');
  if (scene?.events) scene.events.once('postupdate', dropSplash);
  setTimeout(dropSplash, 1200);
});
setTimeout(dropSplash, 4000);

window.addEventListener('beforeunload', () => game.destroy(true));
