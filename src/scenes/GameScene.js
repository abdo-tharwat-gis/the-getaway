import { io } from '../net.js';
import * as art from './art.js';

const COLORS = {
  bg: 0x080d16,
  panel: 0x101a29,
  panel2: 0x142236,
  line: 0x26374b,
  text: '#edf4fb',
  muted: '#91a4ba',
  cyan: 0x48d7e8,
  cyanText: '#78e5ee',
  amber: 0xf2b64c,
  amberText: '#f2b64c',
  red: 0xff6b72,
  green: 0x72d8a0,
  road: 0x182536,
  road2: 0x1d2c3e,
  building: 0x243348,
  building2: 0x2d4056
};

const SESSION_KEY = 'the-getaway-session-v1';
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

function shade(color, amount) {
  const c = Math.max(0, Math.min(0xffffff, color));
  const r = (c >> 16) & 0xff;
  const g = (c >> 8) & 0xff;
  const b = c & 0xff;
  const mix = (v) => Math.round(amount >= 0 ? v + (255 - v) * amount : v * (1 + amount));
  return (mix(r) << 16) | (mix(g) << 8) | mix(b);
}

function formatError(code) {
  const messages = {
    ROOM_NOT_FOUND: 'That room code does not exist.',
    GAME_ALREADY_STARTED: 'This chase has already started.',
    ROOM_FULL: 'This room already has two players.',
    REJOIN_NOT_FOUND: 'Your old session could not be restored.',
    NOT_IN_ROOM: 'You are no longer connected to a room.',
    ROUND_NOT_ACTIVE: 'This round is not active.',
    NOT_WAITING: 'The room is not waiting for readiness.',
    MATCH_NOT_FINISHED: 'The match is still running.'
  };
  return messages[code] || code || 'Something went wrong. Please try again.';
}

export default class GameScene extends Phaser.Scene {
  constructor() {
    super('GameScene');
    this.mode = 'menu';
    this.socket = null;
    this.room = null;
    this.gameView = null;
    this.matchResult = null;
    this.name = localStorage.getItem('getaway-name') || `PLAYER-${Math.floor(10 + Math.random() * 89)}`;
    this.playerIndex = null;
    this.lastRole = null;
    this.joinCode = '';
    this.inputMode = null;
    this.selectedAbility = 'move';
    this.selectedPath = [];
    this.statusMessage = '';
    this.locked = false;
    this.lastBoardLayout = null;
    this.shareUrl = '';
    this.textOverlay = null;
    this.textField = null;
    this.difficulty = (typeof window !== 'undefined' && window.__difficulty?.()) || 'normal';
    this.tokenPositions = { runner: null, hunter: null };
  }

  preload() {
    // The painted city plate: one 4x4-tile unit (a block plus the roads that
    // bound it) generated as art, loaded by Phaser like any other texture.
    const pieceKeys = ['road_ns','road_ew','road_ne','road_nw','road_se','road_sw','road_tnes','road_tnew','road_tnsw','road_tsew','road_cross','road_dead',
      'cross_n','cross_s','cross_e','cross_w','block_1x1','block_2x1','block_1x2','block_2x2',
      'prop_car','prop_bin','prop_barrier','prop_plant','prop_barrel','prop_trafficlight','prop_streetlight','prop_billboard'];
    for (const key of pieceKeys) this.load.image(key, `/assets/pieces/${key}.webp`);
    this.load.image('asphaltTex', '/assets/asphalt-tex.jpg');
    this.load.image('roofTex', '/assets/roof-tex.jpg');
    this.load.image('runnerSprite', '/assets/runner.png');
    this.load.image('hunterSprite', '/assets/hunter.png');
  }

  create() {
    this.cameras.main.setBackgroundColor(COLORS.bg);
    // Board detail textures load after the first paint, so they never delay the
    // board appearing; the scene re-renders once they are in.
    this.socket = io(this.getServerUrl());
    this.socket.on('connect', () => this.handleConnected());
    this.socket.on('connect_error', () => {
      if (!this.room) {
        this.statusMessage = 'Cannot reach the game server. Check your connection.';
        this.render();
      }
    });
    this.socket.on('disconnect', () => {
      this.statusMessage = 'Connection lost. Reconnecting…';
      this.render();
    });
    this.socket.on('room:update', (room) => {
      this.room = room;
      if (this.mode !== 'playing' && this.mode !== 'roundEnd' && this.mode !== 'matchEnd') this.mode = 'lobby';
      this.render();
    });
    this.socket.on('match:started', () => {
      this.mode = 'playing';
      this.statusMessage = 'Both players are in. The chase begins.';
      this.selectedPath = [];
      this.render();
    });
    this.socket.on('round:started', () => {
      this.mode = 'playing';
      this.selectedPath = [];
      this.selectedAbility = 'move';
      this.locked = false;
      this.statusMessage = 'Roles have switched. New route, new chase.';
      this.render();
    });
    this.socket.on('game:view', (view) => {
      const previousTurn = this.gameView?.turn;
      this.gameView = view;
      this.playerIndex = view.ownIndex;
      if (this.lastRole !== view.role) {
        this.selectedAbility = view.role === 'runner' ? 'move' : 'patrol';
        this.lastRole = view.role;
        this.statusMessage = '';
      }
      const exhausted = (this.selectedAbility === 'sprint' && view.ownCharges.sprint < 1)
        || (this.selectedAbility === 'ghost' && view.ownCharges.ghost < 1)
        || (this.selectedAbility === 'boost' && view.ownCharges.boost < 1)
        || (this.selectedAbility === 'scan' && view.ownCharges.scan < 1);
      if (exhausted) this.selectedAbility = view.role === 'runner' ? 'move' : 'patrol';
      this.locked = Boolean(view.ownLocked);
      if (view.phase === 'round-end') this.mode = 'roundEnd';
      else this.mode = 'playing';
      if (!this.locked) {
        this.selectedPath = [];
        if (previousTurn !== undefined && view.turn !== previousTurn) this.statusMessage = '';
      }
      this.render();
      const turnChanged = previousTurn !== undefined && view.turn !== previousTurn;
      if (turnChanged && view.scanReveal && this.lastBoardLayout && view.hunter) {
        const m = this.lastBoardLayout;
        art.pulse(this, m.x + view.hunter.x * m.tile + m.tile / 2, m.y + view.hunter.y * m.tile + m.tile / 2, COLORS.cyan, m.tile * 5.5);
      }
      if (view.phase === 'round-end' && view.outcome) {
        if (view.outcome.reason === 'captured') {
          this.cameras.main.shake(220, 0.006);
          art.flash(this, this.scale.width, this.scale.height, COLORS.red, 0.22);
        } else if (view.outcome.reason === 'escaped') {
          art.flash(this, this.scale.width, this.scale.height, COLORS.green, 0.16);
        }
      }
    });
    this.socket.on('match:ended', (result) => {
      this.matchResult = result;
      this.mode = 'matchEnd';
      this.render();
    });
    this.socket.on('room:notice', (notice) => {
      this.clearSession();
      this.room = null;
      this.gameView = null;
      this.playerIndex = null;
      window.history.replaceState({}, '', window.location.pathname);
      this.mode = 'menu';
      this.statusMessage = notice?.message || 'Your opponent left the room.';
      this.render();
    });
    this.socket.on('room:rematch-ready', () => {
      this.matchResult = null;
      this.gameView = null;
      this.room = { ...this.room, phase: 'lobby', players: this.room?.players || [] };
      this.mode = 'lobby';
      this.render();
    });
    this.textOverlay = document.getElementById('text-overlay');
    this.textField = document.getElementById('text-overlay-input');
    this.textField?.addEventListener('input', () => {
      const value = this.textField.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (this.mode === 'joining') this.joinCode = value.slice(0, 6);
      else if (this.inputMode === 'name') this.name = value.slice(0, 16);
    });
    this.textField?.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      if (this.mode === 'joining') this.joinRoom();
      else if (this.inputMode === 'name') this.saveName();
    });
    this.scale.on('resize', () => this.render());

    const params = new URLSearchParams(window.location.search);
    const inviteCode = params.get('room');
    const saved = this.readSession();
    if (inviteCode && !saved) {
      this.joinCode = inviteCode.toUpperCase().slice(0, 6);
      this.mode = 'joining';
    }
    this.render();
  }

  getServerUrl() {
    if (import.meta.env.DEV) return import.meta.env.VITE_SERVER_URL || `${window.location.protocol}//${window.location.hostname}:3000`;
    return undefined;
  }

  readSession() {
    try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); }
    catch { return null; }
  }

  saveSession(session) {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  }

  clearSession() {
    sessionStorage.removeItem(SESSION_KEY);
    this.room = null;
    this.gameView = null;
    this.matchResult = null;
    this.playerIndex = null;
    this.lastRole = null;
    this.selectedAbility = 'move';
    this.selectedPath = [];
    this.locked = false;
  }

  handleConnected() {
    this.runIntent();
    const saved = this.readSession();
    if (saved?.code && saved?.token) {
      this.socket.emit('room:rejoin', saved, (result) => {
        if (result?.ok) {
          this.playerIndex = result.playerIndex;
          this.room = { code: result.code, phase: result.phase, players: [] };
          this.mode = result.phase === 'match-end' ? 'lobby' : 'lobby';
          this.statusMessage = 'Session restored.';
          this.render();
        } else {
          this.clearSession();
          this.mode = 'menu';
          this.statusMessage = 'Your previous room expired. Create or join a new one.';
          this.render();
        }
      });
    }
  }

  runIntent() {
    const intent = window.__intent;
    window.__intent = null;
    if (!intent || this.room) return;
    if (intent.type === 'create') this.createRoom();
    else if (intent.type === 'solo') {
      this.difficulty = intent.difficulty || this.difficulty;
      this.startSolo();
    } else if (intent.type === 'join') { this.mode = 'joining'; this.render(); }
    else if (intent.type === 'name') { this.inputMode = 'name'; this.name = ''; this.render(); }
    else if (intent.type === 'howto') { this.mode = 'howTo'; this.render(); }
  }

  handleKey(event) {
    if (this.mode !== 'joining' && this.inputMode !== 'name') return;
    if (event.key === 'Enter') {
      if (this.mode === 'joining') this.joinRoom();
      else this.saveName();
    } else if (event.key === 'Backspace') {
      if (this.mode === 'joining') this.joinCode = this.joinCode.slice(0, -1);
      else this.name = this.name.slice(0, -1);
      this.render();
    } else if (/^[a-z0-9]$/i.test(event.key)) {
      if (this.mode === 'joining' && this.joinCode.length < 6) this.joinCode += event.key.toUpperCase();
      else if (this.inputMode === 'name' && this.name.length < 16) this.name += event.key.toUpperCase();
      this.render();
    }
  }

  saveName() {
    this.name = this.name.trim().replace(/[^A-Z0-9_ -]/gi, '').slice(0, 16) || 'PLAYER';
    localStorage.setItem('getaway-name', this.name);
    this.inputMode = null;
    this.render();
  }

  createRoom() {
    if (!this.socket?.connected) {
      this.statusMessage = 'Still connecting to the game server…';
      this.render();
      return;
    }
    this.socket.emit('room:create', { name: this.name }, (result) => {
      if (!result?.ok) return this.showError(formatError(result?.error));
      this.playerIndex = result.playerIndex;
      this.saveSession({ code: result.code, token: result.token, name: this.name, playerIndex: result.playerIndex });
      this.room = { code: result.code, phase: 'lobby', players: [{ index: 0, name: this.name, online: true, ready: false }, null] };
      this.shareUrl = `${window.location.origin}${window.location.pathname}?room=${result.code}`;
      this.mode = 'lobby';
      this.statusMessage = 'Room created. Send the invite link to your opponent.';
      this.render();
    });
  }

  startSolo() {
    if (!this.socket?.connected) {
      this.statusMessage = 'Still connecting to the game server…';
      this.render();
      return;
    }
    this.socket.emit('room:solo', { name: this.name, difficulty: this.difficulty }, (result) => {
      if (!result?.ok) return this.showError(formatError(result?.error));
      this.playerIndex = result.playerIndex;
      this.saveSession({ code: result.code, token: result.token, name: this.name, playerIndex: result.playerIndex });
      this.room = {
        code: result.code,
        phase: 'playing',
        players: [
          { index: 0, name: this.name, online: true, ready: false },
          { index: 1, name: 'THE CITY', online: true, ready: false }
        ]
      };
      this.mode = 'playing';
      this.statusMessage = '';
      this.render();
    });
  }

  joinRoom() {
    const code = this.joinCode.trim().toUpperCase();
    if (code.length < 5) {
      this.statusMessage = 'Enter the 5-character room code.';
      this.render();
      return;
    }
    if (!this.socket?.connected) {
      this.statusMessage = 'Still connecting to the game server…';
      this.render();
      return;
    }
    this.socket.emit('room:join', { code, name: this.name }, (result) => {
      if (!result?.ok) {
        this.statusMessage = formatError(result?.error);
        this.render();
        return;
      }
      this.playerIndex = result.playerIndex;
      this.saveSession({ code: result.code, token: result.token, name: this.name, playerIndex: result.playerIndex });
      this.room = { code: result.code, phase: 'lobby', players: [] };
      this.shareUrl = `${window.location.origin}${window.location.pathname}?room=${result.code}`;
      this.mode = 'lobby';
      this.statusMessage = 'Joined. Both players must ready up.';
      this.render();
    });
  }

  showError(message) {
    this.statusMessage = message;
    this.mode = 'menu';
    this.render();
  }

  emitReady() {
    this.socket.emit('player:ready', {}, (result) => {
      if (!result?.ok) {
        this.statusMessage = formatError(result?.error);
        this.render();
      } else {
        this.statusMessage = 'Ready. Waiting for the other player…';
      }
    });
  }

  copyInvite() {
    const url = this.shareUrl || `${window.location.origin}${window.location.pathname}?room=${this.room?.code || ''}`;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).then(() => {
        this.statusMessage = 'Invite link copied.';
        this.render();
      }).catch(() => this.showCopyFallback(url));
    } else this.showCopyFallback(url);
  }

  showCopyFallback(url) {
    this.statusMessage = `Copy this invite: ${url}`;
    this.render();
  }

  leaveRoom() {
    this.socket.emit('room:leave', {}, () => {
      this.clearSession();
      this.mode = 'menu';
      this.statusMessage = '';
      window.history.replaceState({}, '', window.location.pathname);
      this.render();
    });
  }

  rematch() {
    this.socket.emit('match:rematch', {}, (result) => {
      if (!result?.ok) {
        this.statusMessage = formatError(result?.error);
        this.render();
      } else {
        this.statusMessage = 'Rematch vote recorded. Waiting for your opponent…';
        this.render();
      }
    });
  }

  readyNextRound() {
    this.socket.emit('player:ready', {}, (result) => {
      if (!result?.ok) {
        this.statusMessage = formatError(result?.error);
        this.render();
      } else {
        this.statusMessage = 'Ready for the role switch. Waiting for your opponent…';
        this.render();
      }
    });
  }

  addLabel(x, y, value, size = 16, color = COLORS.text, align = 'center', weight = 'normal') {
    return this.add.text(x, y, String(value), {
      fontFamily: 'Inter, Arial, sans-serif',
      fontSize: `${size}px`,
      color,
      fontStyle: weight,
      align,
      resolution: 2,
      wordWrap: { width: Math.max(100, this.scale.width - 36) },
      lineSpacing: 3
    }).setOrigin(align === 'left' ? 0 : align === 'right' ? 1 : 0.5);
  }

  addButton(x, y, w, h, label, callback, options = {}) {
    const fill = options.fill ?? COLORS.panel2;
    const stroke = options.stroke ?? COLORS.line;
    const disabled = Boolean(options.disabled);
    const radius = options.radius ?? 10;
    const topFill = options.topFill ?? shade(fill, 0.16);
    const container = this.add.container(x, y);

    const g = this.add.graphics();
    g.fillStyle(0x000000, 0.4);
    g.fillRoundedRect(-w / 2, -h / 2 + 3, w, h, radius);
    g.fillGradientStyle(topFill, topFill, fill, fill, disabled ? 0.6 : 1);
    g.fillRoundedRect(-w / 2, -h / 2, w, h, radius);
    g.lineStyle(1, stroke, disabled ? 0.4 : 0.95);
    g.strokeRoundedRect(-w / 2, -h / 2, w, h, radius);
    g.fillStyle(0xffffff, disabled ? 0.02 : 0.07);
    g.fillRoundedRect(-w / 2 + 2, -h / 2 + 1.5, w - 4, 1.6, 1);
    container.add(g);

    const glow = this.add.rectangle(0, 0, w - 2, h - 2, 0xffffff, 0).setOrigin(0.5);
    container.add(glow);

    const txt = this.add.text(0, 0, label, {
      fontFamily: 'Inter, Arial, sans-serif',
      fontSize: `${options.fontSize || 14}px`,
      color: disabled ? '#6f8195' : (options.textColor || COLORS.text),
      fontStyle: options.bold === false ? 'normal' : 'bold',
      align: 'center',
      resolution: 2,
      wordWrap: { width: w - 16 }
    }).setOrigin(0.5);
    if (options.letterSpacing) txt.setLetterSpacing(options.letterSpacing);
    container.add(txt);

    container.setSize(w, h);
    if (!disabled) {
      container.setInteractive(new Phaser.Geom.Rectangle(-w / 2, -h / 2, w, h), Phaser.Geom.Rectangle.Contains);
      const rest = () => {
        glow.setFillStyle(0xffffff, 0);
        container.setScale(1);
      };
      container.on('pointerover', () => glow.setFillStyle(0xffffff, 0.05));
      container.on('pointerout', rest);
      container.on('pointerup', rest);
      container.on('pointerdown', () => {
        // Press state in the same frame the finger lands, before anything else runs.
        glow.setFillStyle(0xffffff, 0.16);
        container.setScale(0.985);
        callback();
      });
    }
    return container;
  }

  addPanel(x, y, w, h, fill = COLORS.panel) {
    const g = this.add.graphics();
    // Soft shadow.
    g.fillStyle(0x000000, 0.28);
    g.fillRoundedRect(x - w / 2, y - h / 2 + 6, w, h, 14);
    g.fillStyle(0x000000, 0.22);
    g.fillRoundedRect(x - w / 2 + 2, y - h / 2 + 10, w - 4, h, 14);
    // Surface.
    g.fillGradientStyle(shade(fill, 0.1), shade(fill, 0.1), shade(fill, -0.35), shade(fill, -0.35), 1);
    g.fillRoundedRect(x - w / 2, y - h / 2, w, h, 14);
    // Edge and top highlight.
    g.lineStyle(1, 0x38414d, 0.95);
    g.strokeRoundedRect(x - w / 2, y - h / 2, w, h, 14);
    g.fillStyle(0xffffff, 0.06);
    g.fillRoundedRect(x - w / 2 + 3, y - h / 2 + 1.5, w - 6, 1.6, 1);
    return g;
  }

  drawBackdrop() {
    const w = this.scale.width;
    const h = this.scale.height;
    art.nightScene(this, w, h, { horizon: Math.round(h * (this.mode === 'playing' ? 0.46 : 0.66)), seed: 7 });
    this.addLabel(18, h - 20, 'THE GETAWAY  /  NETWORK BUILD 1.0', 10, '#53677e', 'left');
  }

  render() {
    if (!this.children) return;
    if (this.mode === 'menu' && !window.__intent) {
      this.children.removeAll(true);
      window.__showHome?.();
      return;
    }
    this.children.removeAll(true);
    this.drawBackdrop();
    const w = this.scale.width;
    const h = this.scale.height;
    if (this.mode === 'menu') this.renderMenu(w, h);
    else if (this.mode === 'joining') this.renderJoin(w, h);
    else if (this.mode === 'howTo') this.renderHowTo(w, h);
    else if (this.mode === 'lobby') this.renderLobby(w, h);
    else if (this.mode === 'playing') this.renderGame(w, h);
    else if (this.mode === 'roundEnd') this.renderRoundEnd(w, h);
    else if (this.mode === 'matchEnd') this.renderMatchEnd(w, h);
    this.syncTextOverlay();
  }

  syncTextOverlay() {
    if (!this.textOverlay || !this.textField) return;
    const isJoin = this.mode === 'joining';
    const isName = this.inputMode === 'name' && this.mode === 'menu';
    const visible = isJoin || isName;
    this.textOverlay.hidden = !visible;
    this.textOverlay.classList.toggle('name-entry', isName);
    this.textField.maxLength = isJoin ? 5 : 16;
    this.textField.placeholder = isJoin ? 'ROOM CODE' : 'CALLSIGN';
    const value = isJoin ? this.joinCode : this.name;
    if (this.textField.value !== value) this.textField.value = value;
  }

  renderMenu(w, h) {
    const centerY = h * 0.43;
    const bw = Math.min(330, w - 44);

    // Hero plate with the wordmark on it.
    const heroTop = 64;
    const heroH = centerY - 120;
    art.heroPlate(this, 16, heroTop, w - 32, heroH, 11);
    const kicker = this.addLabel(w / 2, heroTop + heroH * 0.34, 'A TWO-PLAYER CITY PURSUIT', 9, '#e8c07a', 'center', 'bold');
    kicker.setLetterSpacing(2.6);
    this.addLabel(w / 2, heroTop + heroH * 0.58, 'THE GETAWAY', clamp(w * 0.085, 34, 62), COLORS.text, 'center', 'bold');
    const rule = this.add.graphics();
    rule.fillStyle(0xf2b64c, 0.9);
    rule.fillRect(w / 2 - 26, heroTop + heroH * 0.76, 52, 2);
    this.addButton(w - 72, 28, 128, 32, 'HOW TO PLAY', () => { this.mode = 'howTo'; this.render(); }, { fill: 0x14161a, stroke: 0x3a3f46, fontSize: 10, radius: 8 });
    this.addLabel(w / 2, centerY - 64, 'OUTTHINK THE PURSUIT.', clamp(w * 0.022, 12, 16), '#c8b28c', 'center', 'bold');
    this.addLabel(w / 2, centerY - 34, 'One runner. One hunter. One city that never gives you the same chase twice.', 11, '#8f9aa6');

    // Soft scrim so the control stack sits on a calm surface above the city.
    const scrim = this.add.graphics();
    scrim.fillGradientStyle(0x02060b, 0x02060b, 0x02060b, 0x02060b, 0, 0, 0.86, 0.86);
    scrim.fillRect(0, centerY - 104, w, h - (centerY - 104));

    // Primary action.
    this.addButton(w / 2, centerY + 36, bw, 50, 'CREATE PRIVATE ROOM', () => this.createRoom(), {
      fill: 0xf2b64c, topFill: 0xffd27a, stroke: 0xffe0a3, textColor: '#1a1206', fontSize: 15, radius: 12
    });

    // Computer block: its own surface, with the difficulty row inside it.
    const blockTop = centerY + 74;
    const blockH = 104;
    this.addPanel(w / 2, blockTop + blockH / 2, bw, blockH, 0x181d24);
    const accent = this.add.graphics();
    accent.fillStyle(0xf2b64c, 0.9);
    accent.fillRoundedRect(w / 2 - bw / 2 + 10, blockTop + 8, 2, 18, 1);
    this.addLabel(w / 2 - bw / 2 + 20, blockTop + 17, 'SINGLE PLAYER', 9, '#e8c07a', 'left', 'bold').setLetterSpacing(1.8);
    this.addButton(w / 2, blockTop + 48, bw - 24, 40, 'PLAY THE COMPUTER', () => this.startSolo(), {
      fill: 0x1c1a14, topFill: 0x272218, stroke: 0xf2b64c, textColor: '#ffd79a', fontSize: 14, radius: 9
    });
    const chipGap = 8;
    const chipW = (bw - 24 - chipGap * 2) / 3;
    ['easy', 'normal', 'hard'].forEach((level, index) => {
      const cx = w / 2 - (bw - 24) / 2 + chipW / 2 + index * (chipW + chipGap);
      const selected = this.difficulty === level;
      this.addButton(cx, blockTop + 82, chipW, 24, level.toUpperCase(), () => {
        this.difficulty = level;
        this.render();
      }, {
        fill: selected ? 0xf2b64c : 0x101215,
        topFill: selected ? 0xffd27a : 0x171a1f,
        stroke: selected ? 0xffe0a3 : 0x2f343b,
        textColor: selected ? '#1a1206' : '#8f9aa6',
        fontSize: 9,
        radius: 7,
        bold: selected
      });
    });

    // Secondary actions.
    this.addButton(w / 2, centerY + 210, bw, 42, 'JOIN WITH ROOM CODE', () => { this.joinCode = ''; this.mode = 'joining'; this.statusMessage = ''; this.render(); }, { fill: 0x14161a, topFill: 0x1b1e23, stroke: 0x3a3f46, fontSize: 13, radius: 10 });
    this.addButton(w / 2, centerY + 254, bw, 32, `CALLSIGN  ·  ${this.name}`, () => { this.inputMode = 'name'; this.name = ''; this.render(); }, { fill: 0x0e1013, topFill: 0x141619, stroke: 0x2c3036, textColor: '#7d8794', fontSize: 10, bold: false, radius: 8 });
    if (this.inputMode === 'name') {
      this.addLabel(w / 2, centerY + 298, 'TYPE YOUR CALLSIGN, THEN PRESS ENTER', 9, '#e8c07a');
      this.addPanel(w / 2, centerY + 332, Math.min(300, w - 60), 44, 0x14161a);
    }
    if (this.statusMessage) this.addLabel(w / 2, h - 58, this.statusMessage, 11, COLORS.amberText);
    const foot = this.addLabel(w / 2, h - 40, 'SOLO VS THE CITY  ·  OR A PRIVATE MATCH FOR TWO', 9, '#6c7683');
    foot.setLetterSpacing(1.2);
  }

  renderHowTo(w, h) {
    const panelW = Math.min(620, w - 34);
    const top = Math.max(34, h * 0.09);
    this.addLabel(w / 2, top, 'FIELD MANUAL', 11, COLORS.cyanText, 'center', 'bold');
    this.addLabel(w / 2, top + 37, 'HOW TO PLAY', clamp(w * 0.065, 27, 40), COLORS.text, 'center', 'bold');

    const sections = [
      {
        title: 'RUNNER  /  ESCAPE',
        body: 'Collect both gold Intel drops (◆), then reach the green extraction point (E). The Hunter catches you by getting within one tile or crossing your route.'
      },
      {
        title: 'HUNTER  /  INTERCEPT',
        body: 'Track the Runner and close the distance. You normally spot them within 2 tiles. SCAN searches up to 4 tiles around your destination.'
      },
      {
        title: 'MOVES & SPECIAL ABILITIES',
        body: 'Runner: MOVE 2 steps; SPRINT 3 steps (2 charges, leaves a trail); GHOST 1 step (2 charges, blocks scans this turn). Hunter: PATROL 2; BOOST 3 (2 charges); SCAN 1 (2 charges).'
      },
      {
        title: 'HOW A TURN WORKS',
        body: 'Choose an ability, tap a street tile to plot the shortest route, then LOCK IN. Both moves stay hidden until both players lock. You can lock your position to stay still. The match has 2 rounds and swaps roles; highest total score wins.'
      }
    ];
    const compact = h < 650;
    const sectionH = compact ? 86 : 105;
    const gap = compact ? 8 : 11;
    const startY = top + 98;
    sections.forEach((section, index) => {
      const y = startY + index * (sectionH + gap);
      this.addPanel(w / 2, y + sectionH / 2, panelW, sectionH, 0x101b2a);
      this.addLabel(w / 2 - panelW / 2 + 14, y + 17, section.title, 10, index === 0 ? COLORS.cyanText : COLORS.amberText, 'left', 'bold');
      const body = this.add.text(w / 2 - panelW / 2 + 14, y + 36, section.body, {
        fontFamily: 'Inter, Arial, sans-serif', fontSize: compact ? '10px' : '12px',
        color: '#b5c4d4', align: 'left', wordWrap: { width: panelW - 28 },
        lineSpacing: 3, resolution: 2
      }).setOrigin(0, 0);
    });
    this.addButton(w / 2, h - 34, Math.min(300, w - 44), 42, 'BACK TO MENU', () => { this.mode = 'menu'; this.render(); }, { fill: 0x123b4a, stroke: COLORS.cyan, textColor: '#9cf3f7' });
  }

  renderJoin(w, h) {
    const cy = h * 0.43;
    this.addLabel(w / 2, cy - 115, 'JOIN A PRIVATE CHASE', 11, COLORS.cyanText, 'center', 'bold');
    this.addLabel(w / 2, cy - 62, 'ENTER ROOM CODE', 32, COLORS.text, 'center', 'bold');
    this.addLabel(w / 2, cy - 18, 'Ask the room host for their 5-character code.', 13, COLORS.muted);
    this.addPanel(w / 2, cy + 58, Math.min(340, w - 42), 74, 0x101d2c);
    this.addLabel(w / 2, cy + 58, '', 31, COLORS.cyanText, 'center', 'bold');
    const bw = Math.min(300, w - 50);
    this.addButton(w / 2, cy + 145, bw, 52, 'JOIN ROOM', () => this.joinRoom(), { fill: 0x123b4a, stroke: COLORS.cyan, textColor: '#9cf3f7' });
    this.addButton(w / 2, cy + 207, bw, 44, 'BACK', () => { this.mode = 'menu'; this.statusMessage = ''; this.render(); }, { fill: 0x142236 });
    this.addLabel(w / 2, cy + 265, 'TAP THE FIELD TO TYPE · ENTER OR JOIN ROOM', 9, '#71849a');
    if (this.statusMessage) this.addLabel(w / 2, h - 58, this.statusMessage, 12, COLORS.amberText);
  }

  renderLobby(w, h) {
    const cy = h * 0.42;
    this.addLabel(w / 2, cy - 150, 'PRIVATE MATCH', 11, COLORS.cyanText, 'center', 'bold');
    this.addLabel(w / 2, cy - 100, 'THE LOBBY', 36, COLORS.text, 'center', 'bold');
    this.addLabel(w / 2, cy - 53, `ROOM  ${this.room?.code || '-----'}`, 19, COLORS.amberText, 'center', 'bold');
    this.addPanel(w / 2, cy + 48, Math.min(430, w - 40), 156, 0x101b2a);
    const players = this.room?.players || [];
    for (let i = 0; i < 2; i += 1) {
      const p = players[i];
      const y = cy + 14 + i * 66;
      this.addLabel(w / 2 - 170, y, `P${i + 1}`, 12, i === 0 ? COLORS.cyanText : COLORS.amberText, 'left', 'bold');
      this.addLabel(w / 2 - 125, y, p?.name || 'WAITING FOR PLAYER…', 15, p ? COLORS.text : COLORS.muted, 'left', 'bold');
      const status = p ? (p.online ? (p.ready ? 'READY' : 'ONLINE') : 'OFFLINE') : 'OPEN SLOT';
      this.addLabel(w / 2 + 167, y, status, 10, p?.ready ? COLORS.green : COLORS.muted, 'right', 'bold');
    }
    const bw = Math.min(350, w - 44);
    const sideW = (bw - 8) / 2;
    this.addButton(w / 2 - sideW / 2 - 4, cy + 172, sideW, 48, 'COPY INVITE', () => this.copyInvite(), { fill: 0x16263a, stroke: 0x35506c, fontSize: 12 });
    this.addButton(w / 2 + sideW / 2 + 4, cy + 172, sideW, 48, 'CANCEL ROOM', () => this.leaveRoom(), { fill: 0x0f1722, stroke: 0x2b3b4d, textColor: COLORS.muted, fontSize: 11, bold: false });
    const bothPresent = Boolean(players[0] && players[1]);
    const me = players[this.playerIndex ?? 0];
    const ready = Boolean(me?.ready);
    this.addButton(w / 2, cy + 233, bw, 52, ready ? 'WAITING FOR OPPONENT…' : 'I’M READY', () => this.emitReady(), { fill: 0xf2b64c, topFill: 0xffd27a, stroke: 0xffe0a3, textColor: '#1a1206', radius: 12, disabled: !bothPresent || ready });
    this.addLabel(w / 2, cy + 288, bothPresent ? 'Runner: collect both gold Intel drops, then reach E. Hunter: close to within one tile.' : 'Send the invite. Both players ready up to start the chase.', 11, COLORS.muted);
    if (this.statusMessage) this.addLabel(w / 2, h - 52, this.statusMessage, 11, COLORS.amberText);
  }

  getBoardMetrics(w, h) {
    const city = this.gameView.city;
    const v = this.gameView;
    const view = { x: 12, y: 74, w: w - 24, h: Math.max(220, h - 74 - 214) };
    // Phone: a close camera on a few blocks instead of the whole map. The grid
    // stays the grid; the plate simply gets bigger than the screen and follows.
    const tile = Math.floor(clamp(Math.min(view.w / 9, view.h / 7), 28, 56));
    const boardW = tile * city.width;
    const boardH = tile * city.height;
    const me = v.role === 'runner' ? v.runner : v.hunter;
    const focus = me || { x: (city.width - 1) / 2, y: (city.height - 1) / 2 };
    if (boardW <= view.w && boardH <= view.h) {
      return { tile, x: view.x + (view.w - boardW) / 2, y: view.y + (view.h - boardH) / 2, boardW, boardH, view };
    }
    // The window stays still and only pans when the piece comes within two
    // tiles of an edge, so a step reads as the piece moving, not as the city
    // sliding under a pinned character.
    const winTilesX = view.w / tile;
    const winTilesY = view.h / tile;
    const maxCamX = Math.max(0, city.width - winTilesX);
    const maxCamY = Math.max(0, city.height - winTilesY);
    if (!this.camPos) {
      this.camPos = {
        x: clamp(focus.x + 0.5 - winTilesX / 2, 0, maxCamX),
        y: clamp(focus.y + 0.5 - winTilesY / 2, 0, maxCamY)
      };
    }
    const margin = 2;
    let cx = this.camPos.x;
    let cy = this.camPos.y;
    if (focus.x < cx + margin) cx = focus.x - margin;
    if (focus.x > cx + winTilesX - margin) cx = focus.x - winTilesX + margin;
    if (focus.y < cy + margin) cy = focus.y - margin;
    if (focus.y > cy + winTilesY - margin) cy = focus.y - winTilesY + margin;
    this.camPos = { x: clamp(cx, 0, maxCamX), y: clamp(cy, 0, maxCamY) };
    const x = view.x - this.camPos.x * tile;
    const y = view.y - this.camPos.y * tile;
    return { tile, x, y, boardW, boardH, view };
  }

  renderGame(w, h) {
    const v = this.gameView;
    if (!v) return this.renderLobby(w, h);
    const roleRunner = v.role === 'runner';
    const roleColor = roleRunner ? COLORS.cyanText : '#ffac84';
    this.addLabel(18, 18, 'THE GETAWAY', 12, COLORS.cyanText, 'left', 'bold');
    this.addLabel(w - 18, 18, `ROUND ${v.roundNumber} / 2`, 11, COLORS.muted, 'right', 'bold');
    this.addLabel(w / 2, 18, roleRunner ? 'YOU ARE THE RUNNER' : 'YOU ARE THE HUNTER', 12, roleColor, 'center', 'bold');
    this.addLabel(w / 2, 48, `TURN ${v.turn} / ${v.maxTurns}     ·     ${roleRunner ? `${v.packages.filter((p) => p.collected).length}/2 INTEL SECURED` : 'TRACK THE RUNNER'}`, 11, COLORS.muted);
    const opponent = this.room?.players?.[1 - v.ownIndex];
    if (opponent && !opponent.online) this.addLabel(w / 2, 76, 'OPPONENT OFFLINE · WAITING FOR RECONNECTION', 10, COLORS.amberText, 'center', 'bold');

    const m = this.getBoardMetrics(w, h);
    this.lastBoardLayout = m;
    const boardStart = this.children.list.length;
    this.drawCity(m, v);
    this.drawBoardMarkers(m, v);
    this.drawRoute(m, v);
    const boardEnd = this.children.list.length;
    if (m.view) {
      const shape = this.make.graphics({ add: false });
      shape.fillStyle(0xffffff, 1);
      shape.fillRect(m.view.x, m.view.y, m.view.w, m.view.h);
      const mask = shape.createGeometryMask();
      for (let i = boardStart; i < boardEnd; i += 1) this.children.list[i].setMask(mask);
      const frame = this.add.graphics();
      frame.lineStyle(1, 0x33586d, 0.9);
      frame.strokeRoundedRect(m.view.x - 2, m.view.y - 2, m.view.w + 4, m.view.h + 4, 10);
    }

    if (m.view) {
      const hud = this.add.graphics();
      hud.fillGradientStyle(0x04090f, 0x04090f, 0x02060b, 0x02060b, 0.86, 0.86, 0.96, 0.96);
      const hudTop = Math.min(m.view.y + m.view.h, m.y + m.boardH) + 2;
      hud.fillRect(0, hudTop, w, h - hudTop);
    }
    const infoY = m.view ? m.view.y + m.view.h + 14 : m.y + m.boardH + 20;
    const known = roleRunner ? `HUNTER AT  ${v.hunter.x + 1},${v.hunter.y + 1}` : (v.runner ? `RUNNER SPOTTED  ${v.runner.x + 1},${v.runner.y + 1}` : (v.lastKnownRunner ? `LAST PING  ${v.lastKnownRunner.x + 1},${v.lastKnownRunner.y + 1}  ·  ${v.lastSeenAge} TURN(S) AGO` : 'NO SIGNAL'));
    this.addLabel(w / 2, infoY, known, 11, roleRunner ? '#ffac84' : (v.runner ? COLORS.cyanText : COLORS.amberText), 'center', 'bold');
    this.addLabel(w / 2, infoY + 19, this.statusMessage || v.lastEvent, 9, '#9bacc0');

    const abilityY = h - 132;
    this.drawAbilityButtons(w, abilityY, v);
    const lockLabel = this.locked ? 'MOVE LOCKED  ·  WAITING FOR OPPONENT' : (this.selectedPath.length ? `LOCK IN ${this.selectedPath.length} STEP${this.selectedPath.length === 1 ? '' : 'S'}` : 'LOCK IN POSITION');
    this.addButton(w / 2, h - 51, Math.min(440, w - 30), 52, lockLabel, () => this.submitMove(), {
      fill: this.locked ? 0x172331 : 0x123b4a,
      stroke: this.locked ? 0x334558 : COLORS.cyan,
      textColor: this.locked ? '#71849a' : '#a0f2f4',
      disabled: this.locked,
      fontSize: 13
    });
  }

  drawCity(m, view) {
    const { tile, x, y, boardW, boardH } = m;
    const view_ = m.view || { x, y, w: boardW, h: boardH };
    const grid = view.city.grid;
    const seed = view.city.seed || 3;
    const h1 = (a, b, s = 0) => {
      let v = (a * 374761393 + b * 668265263 + (seed + s) * 1013904223) | 0;
      v = (v ^ (v >> 13)) * 1274126177;
      return ((v ^ (v >> 16)) >>> 0) / 4294967295;
    };
    if (this.textures.exists('road_cross') && this.textures.exists('block_2x2')) {
      return this.drawPieceCity(m, view_);
    }
    const textured = this.textures.exists('asphaltTex') && this.textures.exists('roofTex');
    if (!textured) {
      art.drawBoard(this, m, view);
      return this.drawCityLight(m, view_, view);
    }

    const firstGx = Math.max(0, Math.floor((view_.x - x) / tile) - 1);
    const lastGx = Math.min(view.city.width - 1, Math.ceil((view_.x + view_.w - x) / tile));
    const firstGy = Math.max(0, Math.floor((view_.y - y) / tile) - 1);
    const lastGy = Math.min(view.city.height - 1, Math.ceil((view_.y + view_.h - y) / tile));
    const isRoad = (gx, gy) => Boolean(grid[gy] && grid[gy][gx] === 1);

    // One asphalt sheet under the whole board: streets, alleys and the
    // pavement around each block all come from it, so it is a single draw.
    const base = this.add.tileSprite(x, y, boardW, boardH, 'asphaltTex').setOrigin(0, 0);
    base.setTileScale(1.5, 1.5);

    for (let gy = firstGy; gy <= lastGy; gy += 1) {
      for (let gx = firstGx; gx <= lastGx; gx += 1) {
        const px = x + gx * tile;
        const py = y + gy * tile;
        if (isRoad(gx, gy)) {
          // The asphalt sheet already covers streets and alleys.
        } else {
          // Cells of the same city block join into one building: the pavement
          // only shows on the sides that face a street.
          const pad = tile * 0.1;
          const l = isRoad(gx - 1, gy) ? pad : 0;
          const r = isRoad(gx + 1, gy) ? pad : 0;
          const t = isRoad(gx, gy - 1) ? pad : 0;
          const b = isRoad(gx, gy + 1) ? pad : 0;
          const roofKey = this.textures.exists('roofTex') ? 'roofTex' : 'asphaltTex';
          const img = this.add.tileSprite(px + l, py + t, tile - l - r + 0.6, tile - t - b + 0.6, roofKey).setOrigin(0, 0);
          img.setTileScale(1.2, 1.2);
          img.setTilePosition(Math.floor(h1(gx, gy, 6) * 300), Math.floor(h1(gx, gy, 7) * 300));
          img.setTint(h1(gx, gy, 8) > 0.5 ? 0x8fa3b0 : 0x7d919e);
        }
      }
    }

    // Structure on top of the material: kerbs, paint, crossings, roofs and light.
    const g = this.add.graphics();
    for (let gy = firstGy; gy <= lastGy; gy += 1) {
      for (let gx = firstGx; gx <= lastGx; gx += 1) {
        const px = x + gx * tile;
        const py = y + gy * tile;
        if (isRoad(gx, gy)) {
          const up = gy > 0 && !isRoad(gx, gy - 1);
          const down = gy < view.city.height - 1 && !isRoad(gx, gy + 1);
          const left = gx > 0 && !isRoad(gx - 1, gy);
          const right = gx < view.city.width - 1 && !isRoad(gx + 1, gy);
          const kerb = Math.max(1.5, tile * 0.09);
          g.fillStyle(0x2b3d4c, 0.95);
          if (up) g.fillRect(px, py, tile, kerb);
          if (down) g.fillRect(px, py + tile - kerb, tile, kerb);
          if (left) g.fillRect(px, py, kerb, tile);
          if (right) g.fillRect(px + tile - kerb, py, kerb, tile);
          // Bright kerb lip catches the street light.
          g.fillStyle(0x6f93a8, 0.5);
          if (up) g.fillRect(px, py, tile, Math.max(1, kerb * 0.3));
          if (down) g.fillRect(px, py + tile - kerb, tile, Math.max(1, kerb * 0.3));
          if (left) g.fillRect(px, py, Math.max(1, kerb * 0.3), tile);
          if (right) g.fillRect(px + tile - kerb, py, Math.max(1, kerb * 0.3), tile);
          // Lane paint on the avenues.
          if (gy % 4 === 0 && gx % 4 !== 0 && !up && !down) {
            g.fillStyle(0xdce8f2, 0.5);
            g.fillRect(px + tile * 0.1, py + tile * 0.47, tile * 0.38, Math.max(1.4, tile * 0.055));
            g.fillRect(px + tile * 0.58, py + tile * 0.47, tile * 0.38, Math.max(1.4, tile * 0.055));
          }
          if (gx % 4 === 0 && gy % 4 !== 0 && !left && !right) {
            g.fillStyle(0xdce8f2, 0.5);
            g.fillRect(px + tile * 0.47, py + tile * 0.1, Math.max(1.4, tile * 0.055), tile * 0.38);
            g.fillRect(px + tile * 0.47, py + tile * 0.58, Math.max(1.4, tile * 0.055), tile * 0.38);
          }
          // Edge line where an avenue meets a block.
          if ((gx % 4 === 0) !== (gy % 4 === 0)) {
            g.fillStyle(0xe8f2f8, 0.32);
            if (gx % 4 === 0 && !left) g.fillRect(px + tile * 0.2, py + tile * 0.05, Math.max(1.2, tile * 0.04), tile * 0.9);
            if (gx % 4 === 0 && !right) g.fillRect(px + tile * 0.76, py + tile * 0.05, Math.max(1.2, tile * 0.04), tile * 0.9);
            if (gy % 4 === 0 && !up) g.fillRect(px + tile * 0.05, py + tile * 0.2, tile * 0.9, Math.max(1.2, tile * 0.04));
            if (gy % 4 === 0 && !down) g.fillRect(px + tile * 0.05, py + tile * 0.76, tile * 0.9, Math.max(1.2, tile * 0.04));
          }
        } else {
          const pad = tile * 0.1;
          const l2 = isRoad(gx - 1, gy) ? pad : 0;
          const r2 = isRoad(gx + 1, gy) ? pad : 0;
          const t2 = isRoad(gx, gy - 1) ? pad : 0;
          const b2 = isRoad(gx, gy + 1) ? pad : 0;
          const bx = px + l2;
          const by = py + t2;
          const bw = tile - l2 - r2;
          const bh = tile - t2 - b2;
          // A wall shadow on the street side, then a lit roof edge, only on the
          // edges that face a street.
          g.fillStyle(0x02060b, 0.5);
          if (l2) g.fillRect(bx - 1, by + 1, 2, bh);
          if (t2) g.fillRect(bx + 1, by - 1, bw, 2);
          if (r2) g.fillRect(bx + bw - 1, by + 1, 2, bh);
          if (b2) g.fillRect(bx + 1, by + bh - 1, bw, 2);
          g.fillStyle(0x9dc4d6, 0.42);
          if (l2) g.fillRect(bx, by, Math.max(1.2, tile * 0.03), bh);
          if (t2) g.fillRect(bx, by, bw, Math.max(1.2, tile * 0.03));
          if (r2) g.fillRect(bx + bw - Math.max(1.2, tile * 0.03), by, Math.max(1.2, tile * 0.03), bh);
          if (b2) g.fillRect(bx, by + bh - Math.max(1.2, tile * 0.03), bw, Math.max(1.2, tile * 0.03));
          // Rooftop kit: vents, a stairwell now and then, a water tank.
          const kit = h1(gx, gy, 13);
          if (kit > 0.55) {
            const kx = bx + bw * (0.18 + h1(gx, gy, 14) * 0.5);
            const ky = by + bh * (0.18 + h1(gx, gy, 15) * 0.5);
            const kw = tile * (0.16 + h1(gx, gy, 16) * 0.14);
            g.fillStyle(0x1b2833, 0.95);
            g.fillRect(kx, ky, kw, kw * 0.8);
            g.fillStyle(0x5f7d8e, 0.5);
            g.fillRect(kx, ky, kw, Math.max(1, tile * 0.02));
            g.fillStyle(0x0a1218, 0.8);
            g.fillRect(kx + kw * 0.15, ky + kw * 0.2, kw * 0.7, kw * 0.55);
          }
          if (kit > 0.82) {
            const tx = bx + bw * (0.3 + h1(gx, gy, 17) * 0.4);
            const ty = by + bh * (0.3 + h1(gx, gy, 18) * 0.4);
            g.fillStyle(0x2a3d4b, 1);
            g.fillCircle(tx, ty, Math.max(2, tile * 0.1));
            g.fillStyle(0x7f9dad, 0.45);
            g.fillCircle(tx - tile * 0.02, ty - tile * 0.02, Math.max(1, tile * 0.05));
          }
          // A lit window or two, so the block is not dead.
          const wins = 2;
          for (let i = 0; i < wins; i += 1) {
            const n = h1(gx * 7 + i, gy * 5 + i, 9);
            if (n < 0.5) continue;
            g.fillStyle(n > 0.75 ? 0xf2b64c : 0x6fd6e6, 0.3 + n * 0.35);
            g.fillRect(bx + 3 + h1(gx + i, gy, 10) * Math.max(1, bw - 8),
              by + 3 + h1(gx, gy + i, 11) * Math.max(1, bh - 8),
              Math.max(1.4, tile * 0.07), Math.max(1.4, tile * 0.08));
          }
        }
      }
    }
    this.drawCityLight(m, view_);
    this.drawProps(m, view_);
    if (this.trail && this.trail.length) {
      const t = this.add.graphics();
      this.trail.forEach((p, i) => {
        const a = 0.05 + (i / this.trail.length) * 0.16;
        t.fillStyle(0x48d7e8, a);
        t.fillCircle(x + p.x * tile + tile / 2, y + p.y * tile + tile / 2, tile * 0.16);
      });
    }
  }

  drawPieceCity(m, view_) {
    const { tile, x, y } = m;
    const view = this.gameView;
    const grid = view.city.grid;
    const seed = view.city.seed || 3;
    const hn = (a, b, s = 0) => {
      let v = (a * 2654435761 + b * 40503 + (seed + s) * 2246822519) | 0;
      v = (v ^ (v >> 15)) * 668265263;
      return ((v ^ (v >> 13)) >>> 0) / 4294967295;
    };
    const isRoad = (gx, gy) => Boolean(grid[gy] && grid[gy][gx] === 1);
    const firstGx = Math.max(0, Math.floor((view_.x - x) / tile) - 1);
    const lastGx = Math.min(view.city.width - 1, Math.ceil((view_.x + view_.w - x) / tile));
    const firstGy = Math.max(0, Math.floor((view_.y - y) / tile) - 1);
    const lastGy = Math.min(view.city.height - 1, Math.ceil((view_.y + view_.h - y) / tile));

    // Roads: the piece is chosen from the four neighbours, so streets connect.
    for (let gy = firstGy; gy <= lastGy; gy += 1) {
      for (let gx = firstGx; gx <= lastGx; gx += 1) {
        if (!isRoad(gx, gy)) continue;
        const n = isRoad(gx, gy - 1);
        const e = isRoad(gx + 1, gy);
        const so = isRoad(gx, gy + 1);
        const w = isRoad(gx - 1, gy);
        const count = [n, e, so, w].filter(Boolean).length;
        let kind;
        if (count >= 4) kind = 'cross';
        else if (count === 3) kind = n && e && so ? 'tnes' : n && e && w ? 'tnew' : n && so && w ? 'tnsw' : 'tsew';
        else if (count === 2) kind = n && so ? 'ns' : e && w ? 'ew' : n && e ? 'ne' : n && w ? 'nw' : so && e ? 'se' : 'sw';
        else if (count === 1) kind = 'dead';
        else kind = 'dead';
        const img = this.add.image(x + gx * tile + tile / 2, y + gy * tile + tile / 2, `road_${kind}`);
        img.setDisplaySize(tile + 0.6, tile + 0.6);
      }
    }

    // Blocks: one piece per maximal rectangle of building cells.
    for (let gy = firstGy; gy <= lastGy; gy += 1) {
      for (let gx = firstGx; gx <= lastGx; gx += 1) {
        if (isRoad(gx, gy)) continue;
        const startX = gx === 0 || isRoad(gx - 1, gy);
        const startY = gy === 0 || isRoad(gx, gy - 1);
        if (!startX || !startY) continue;
        let wCells = 1;
        while (gx + wCells < view.city.width && !isRoad(gx + wCells, gy)) wCells += 1;
        let hCells = 1;
        let canGrow = true;
        while (canGrow && gy + hCells < view.city.height) {
          for (let i = 0; i < wCells; i += 1) if (isRoad(gx + i, gy + hCells)) { canGrow = false; break; }
          if (canGrow) hCells += 1;
        }
        const key = wCells >= 2 && hCells >= 2 ? 'block_2x2' : wCells >= 2 ? 'block_2x1' : hCells >= 2 ? 'block_1x2' : 'block_1x1';
        const img = this.add.image(x + gx * tile + (wCells * tile) / 2, y + gy * tile + (hCells * tile) / 2, key);
        img.setDisplaySize(wCells * tile, hCells * tile);
      }
    }

    // Crosswalks on the approaches to each junction.
    for (let gy = firstGy; gy <= lastGy; gy += 1) {
      for (let gx = firstGx; gx <= lastGx; gx += 1) {
        if (!isRoad(gx, gy)) continue;
        if (gx % 4 !== 0 && gy % 4 !== 0) continue;
        if (gx % 4 === 0 && gy % 4 === 0) continue;
        const vertical = gx % 4 === 0;
        const key = vertical ? 'cross_n' : 'cross_w';
        const img = this.add.image(x + gx * tile + tile / 2, y + gy * tile + tile / 2, key);
        img.setDisplaySize(tile, tile);
        img.setAlpha(0.9);
      }
    }

    // Props: cars on the street edge, clutter on the pavement.
    for (let gy = firstGy; gy <= lastGy; gy += 1) {
      for (let gx = firstGx; gx <= lastGx; gx += 1) {
        const n1 = hn(gx, gy, 1);
        if (isRoad(gx, gy)) {
          const kerbSide = !isRoad(gx - 1, gy) || !isRoad(gx + 1, gy) || !isRoad(gx, gy - 1) || !isRoad(gx, gy + 1);
          if (kerbSide && n1 > 0.72) {
            const car = this.add.image(x + gx * tile + tile * 0.5, y + gy * tile + tile * (0.28 + hn(gx, gy, 2) * 0.4), 'prop_car');
            car.setDisplaySize(tile * 0.62, tile * 0.34);
            car.setAngle(isRoad(gx, gy - 1) || isRoad(gx, gy + 1) ? 90 : 0);
          }
          if (n1 > 0.55 && n1 < 0.6 && !(gx % 4 === 0 && gy % 4 === 0)) {
            const lamp = this.add.image(x + gx * tile + tile * 0.18, y + gy * tile + tile * 0.5, 'prop_streetlight');
            lamp.setDisplaySize(tile * 0.3, tile * 0.3);
          }
        } else {
          if (n1 > 0.6 && n1 < 0.68) {
            const names = ['prop_bin', 'prop_barrier', 'prop_plant', 'prop_barrel'];
            const key = names[Math.floor(hn(gx, gy, 3) * names.length) % names.length];
            const p2 = this.add.image(x + gx * tile + tile * (0.25 + hn(gx, gy, 4) * 0.5), y + gy * tile + tile * (0.25 + hn(gx, gy, 5) * 0.5), key);
            p2.setDisplaySize(tile * 0.34, tile * 0.34);
          }
          if (n1 > 0.78 && n1 < 0.82) {
            const bill = this.add.image(x + gx * tile + tile * 0.5, y + gy * tile + tile * 0.2, 'prop_billboard');
            bill.setDisplaySize(tile * 0.6, tile * 0.34);
          }
        }
        if (isRoad(gx, gy) && gx % 4 === 0 && gy % 4 === 0) {
          const tl = this.add.image(x + gx * tile + tile * 0.12, y + gy * tile + tile * 0.12, 'prop_trafficlight');
          tl.setDisplaySize(tile * 0.26, tile * 0.26);
        }
      }
    }

    this.drawCityLight(m, view_);
    if (this.trail && this.trail.length) {
      const t = this.add.graphics();
      this.trail.forEach((p, i) => {
        const a = 0.05 + (i / this.trail.length) * 0.16;
        t.fillStyle(0x48d7e8, a);
        t.fillCircle(x + p.x * tile + tile / 2, y + p.y * tile + tile / 2, tile * 0.16);
      });
    }
  }

  drawProps(m, view_) {
    const { tile, x, y } = m;
    const view = this.gameView;
    const grid = view.city.grid;
    const seed = view.city.seed || 3;
    const hn = (a, b, s = 0) => {
      let v = (a * 2654435761 + b * 40503 + (seed + s) * 2246822519) | 0;
      v = (v ^ (v >> 15)) * 668265263;
      return ((v ^ (v >> 13)) >>> 0) / 4294967295;
    };
    const isRoad = (gx, gy) => Boolean(grid[gy] && grid[gy][gx] === 1);
    const g = this.add.graphics();
    const firstGx = Math.max(0, Math.floor((view_.x - x) / tile) - 1);
    const lastGx = Math.min(view.city.width - 1, Math.ceil((view_.x + view_.w - x) / tile));
    const firstGy = Math.max(0, Math.floor((view_.y - y) / tile) - 1);
    const lastGy = Math.min(view.city.height - 1, Math.ceil((view_.y + view_.h - y) / tile));

    for (let gy = firstGy; gy <= lastGy; gy += 1) {
      for (let gx = firstGx; gx <= lastGx; gx += 1) {
        const px = x + gx * tile;
        const py = y + gy * tile;
        const n = hn(gx, gy, 1);

        // Traffic lights on the corner of every junction.
        if (isRoad(gx, gy) && gx % 4 === 0 && gy % 4 === 0) {
          const lx = px + tile * 0.06;
          const ly = py + tile * 0.06;
          g.fillStyle(0x0a1119, 1);
          g.fillRect(lx, ly, Math.max(2, tile * 0.06), Math.max(3, tile * 0.16));
          g.fillStyle(0xff5566, 0.95);
          g.fillCircle(lx + tile * 0.03, ly + tile * 0.05, Math.max(1, tile * 0.03));
          g.fillStyle(0x72d8a0, 0.5);
          g.fillCircle(lx + tile * 0.03, ly + tile * 0.11, Math.max(1, tile * 0.025));
        }

        // Streetlight with its own pool of light, on the pavement side of a street.
        if (isRoad(gx, gy) && !(gx % 4 === 0 && gy % 4 === 0) && n > 0.55 && n < 0.72) {
          const onLeft = isRoad(gx - 1, gy);
          const sx = onLeft ? px + tile * 0.12 : px + tile * 0.82;
          const sy = py + tile * 0.5;
          const warm = hn(gx, gy, 2) > 0.5;
          const hue = warm ? 0xf2b64c : 0xbfe8f2;
          for (let k = 3; k >= 1; k -= 1) {
            g.fillStyle(hue, 0.028);
            g.fillCircle(sx, sy, tile * 0.2 * k);
          }
          g.fillStyle(0x0a1119, 1);
          g.fillRect(sx - Math.max(0.8, tile * 0.02), sy - tile * 0.1, Math.max(1.6, tile * 0.04), tile * 0.2);
          g.fillStyle(hue, 0.85);
          g.fillCircle(sx, sy, Math.max(1, tile * 0.035));
        }

        // Neon sign on a building edge, facing the street.
        if (!isRoad(gx, gy) && n > 0.78) {
          const hues = [0x48d7e8, 0xd848c8, 0xff5566, 0xf2b64c];
          const hue = hues[Math.floor(hn(gx, gy, 3) * hues.length) % hues.length];
          const vertical = isRoad(gx - 1, gy) || isRoad(gx + 1, gy);
          const sx = isRoad(gx - 1, gy) ? px + tile * 0.1 : px + tile * 0.74;
          const sy = py + tile * (0.3 + hn(gx, gy, 4) * 0.3);
          for (let k = 3; k >= 1; k -= 1) {
            g.fillStyle(hue, 0.05);
            g.fillCircle(sx + tile * 0.06, sy + tile * 0.08, tile * 0.13 * k);
          }
          g.fillStyle(hue, 0.95);
          if (vertical) g.fillRect(sx, sy, Math.max(1.6, tile * 0.05), tile * 0.3);
          else g.fillRect(sx, sy, tile * 0.3, Math.max(1.6, tile * 0.05));
          g.fillStyle(0xffffff, 0.6);
          if (vertical) g.fillRect(sx, sy, Math.max(1, tile * 0.02), tile * 0.3);
          else g.fillRect(sx, sy, tile * 0.3, Math.max(1, tile * 0.02));
        }

        // Pavement clutter: bin, barrier, plant, barrel.
        if (!isRoad(gx, gy) && n > 0.3 && n < 0.46) {
          const kind = Math.floor(hn(gx, gy, 5) * 4);
          const cx2 = px + tile * (0.2 + hn(gx, gy, 6) * 0.5);
          const cy2 = py + tile * (0.2 + hn(gx, gy, 7) * 0.5);
          const r = tile * 0.09;
          g.fillStyle(0x000000, 0.45);
          g.fillEllipse(cx2 + 1.5, cy2 + 2, r * 2.4, r * 1.2);
          if (kind === 0) {           // bin
            g.fillStyle(0x25333d, 1); g.fillRect(cx2 - r, cy2 - r, r * 2, r * 2);
            g.fillStyle(0x5d7f92, 0.6); g.fillRect(cx2 - r, cy2 - r, r * 2, r * 0.4);
          } else if (kind === 1) {    // barrier
            g.fillStyle(0xc85a2a, 0.9); g.fillRect(cx2 - r * 1.6, cy2 - r * 0.4, r * 3.2, r * 0.8);
            g.fillStyle(0xe8eef2, 0.7); g.fillRect(cx2 - r * 0.4, cy2 - r * 0.4, r * 0.8, r * 0.8);
          } else if (kind === 2) {    // plant
            g.fillStyle(0x1d3a2c, 1); g.fillCircle(cx2, cy2, r * 1.1);
            g.fillStyle(0x2f5a42, 0.8); g.fillCircle(cx2 - r * 0.3, cy2 - r * 0.3, r * 0.6);
          } else {                    // burning barrel
            g.fillStyle(0x1b222a, 1); g.fillCircle(cx2, cy2, r * 0.9);
            for (let k = 3; k >= 1; k -= 1) { g.fillStyle(0xff7a3c, 0.10); g.fillCircle(cx2, cy2, r * 0.9 * k); }
            g.fillStyle(0xffb066, 0.9); g.fillCircle(cx2, cy2, r * 0.35);
          }
        }
      }
    }
    return g;
  }

  drawCityLight(m, view_) {
    const { tile, x, y } = m;
    const view = this.gameView;
    const grid = view.city.grid;
    const seed = view.city.seed || 3;
    const h1 = (a, b, s = 0) => {
      let v = (a * 374761393 + b * 668265263 + (seed + s) * 1013904223) | 0;
      v = (v ^ (v >> 13)) * 1274126177;
      return ((v ^ (v >> 16)) >>> 0) / 4294967295;
    };
    const g = this.add.graphics();
    const hues = [0x48d7e8, 0xd848c8, 0xf2b64c, 0xff5566];
    const firstGx = Math.max(0, Math.floor((view_.x - x) / tile) - 1);
    const lastGx = Math.min(view.city.width - 1, Math.ceil((view_.x + view_.w - x) / tile));
    const firstGy = Math.max(0, Math.floor((view_.y - y) / tile) - 1);
    const lastGy = Math.min(view.city.height - 1, Math.ceil((view_.y + view_.h - y) / tile));
    const isRoad = (gx, gy) => Boolean(grid[gy] && grid[gy][gx] === 1);

    for (let gy = firstGy; gy <= lastGy; gy += 1) {
      for (let gx = firstGx; gx <= lastGx; gx += 1) {
        if (!isRoad(gx, gy)) continue;
        const px = x + gx * tile + tile / 2;
        const py = y + gy * tile + tile / 2;
        const n = h1(gx, gy, 12);
        if (gx % 4 === 0 && gy % 4 === 0) {
          const hue = hues[Math.floor(n * hues.length) % hues.length];
          for (let k = 4; k >= 1; k -= 1) {
            g.fillStyle(hue, 0.035 + 0.014 * (4 - k));
            g.fillCircle(px, py, tile * 0.24 * k);
          }
          // Zebra on the four approaches.
          g.fillStyle(0xe6f0f8, 0.55);
          for (let b = 0; b < 4; b += 1) {
            const off = tile * (0.16 + b * 0.2);
            g.fillRect(px - tile * 0.34, py - tile * 0.5 + off * 0.02, tile * 0.68, Math.max(1.4, tile * 0.06));
          }
          g.fillStyle(0xeaf7ff, 0.35);
          g.fillCircle(px, py, Math.max(1, tile * 0.05));
        } else if (n > 0.68 && (gx % 4 === 0) !== (gy % 4 === 0)) {
          // A parked car, lights on.
          const along = tile * 0.5;
          const across = tile * 0.24;
          const cx3 = x + gx * tile + tile * 0.25;
          const cy3 = y + gy * tile + tile * 0.3;
          g.fillStyle(0x05090f, 0.92);
          g.fillRoundedRect(cx3, cy3, along, across, Math.max(1, across * 0.3));
          g.fillStyle(0x8fb6c8, 0.2);
          g.fillRect(cx3 + across * 0.2, cy3 + across * 0.15, along * 0.5, across * 0.32);
          g.fillStyle(0xff6b72, 0.55);
          g.fillRect(cx3 + along - 2, cy3 + across * 0.2, 2, across * 0.55);
          g.fillStyle(0xffe6b0, 0.45);
          g.fillRect(cx3, cy3 + across * 0.2, 2, across * 0.55);
        } else if (n > 0.62) {
          const hue = hues[Math.floor(n * hues.length) % hues.length];
          for (let k = 3; k >= 1; k -= 1) {
            g.fillStyle(hue, 0.020);
            g.fillCircle(px, py, tile * 0.26 * k);
          }
        }
      }
    }

    // Depth at the edge of the camera window.
    const steps = 5;
    for (let i = 0; i < steps; i += 1) {
      const a = 0.10 - i * 0.018;
      const band = 6 + i * 7;
      g.fillStyle(0x01050a, Math.max(0, a));
      g.fillRect(view_.x, view_.y + i * 7, view_.w, band);
      g.fillRect(view_.x, view_.y + view_.h - 6 - i * 7, view_.w, band);
      g.fillRect(view_.x + i * 7, view_.y, band, view_.h);
      g.fillRect(view_.x + view_.w - 6 - i * 7, view_.y, band, view_.h);
    }
    return g;
  }

  computeReachable(v, maxSteps) {
    const grid = v.city.grid;
    const start = v.role === 'runner' ? v.runner : v.hunter;
    const out = new Map();
    if (!start) return out;
    const key = (p) => `${p.x},${p.y}`;
    out.set(key(start), 0);
    let frontier = [{ ...start }];
    for (let step = 1; step <= maxSteps; step += 1) {
      const next = [];
      for (const cell of frontier) {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cell.x + dx;
          const ny = cell.y + dy;
          if (nx < 0 || ny < 0 || nx >= v.city.width || ny >= v.city.height) continue;
          if (grid[ny][nx] !== 1) continue;
          const k = `${nx},${ny}`;
          if (out.has(k)) continue;
          out.set(k, step);
          next.push({ x: nx, y: ny });
        }
      }
      frontier = next;
    }
    return out;
  }

  drawBoardMarkers(m, v) {
    const { tile, x, y } = m;
    const center = (p) => ({ x: x + p.x * tile + tile / 2, y: y + p.y * tile + tile / 2 });
    const g = this.add.graphics();

    // Every tile this action can reach, lit before he touches anything.
    if (!this.locked) {
      const reach = this.computeReachable(v, this.getMaxSteps());
      const tint = v.role === 'runner' ? COLORS.cyan : COLORS.amber;
      const maxSteps = Math.max(1, this.getMaxSteps());
      for (const [key, dist] of reach) {
        if (dist === 0) continue;
        const [gx, gy] = key.split(',').map(Number);
        const px = x + gx * tile;
        const py = y + gy * tile;
        const fade = 1 - (dist - 1) / maxSteps;
        g.fillStyle(0x02070c, 0.32);
        g.fillRoundedRect(px + tile * 0.1, py + tile * 0.1, tile * 0.8, tile * 0.8, tile * 0.18);
        g.fillStyle(tint, 0.12 + 0.14 * fade);
        g.fillRoundedRect(px + tile * 0.13, py + tile * 0.13, tile * 0.74, tile * 0.74, tile * 0.17);
        g.lineStyle(Math.max(1, tile * 0.045), tint, 0.4 + 0.35 * fade);
        g.strokeRoundedRect(px + tile * 0.13, py + tile * 0.13, tile * 0.74, tile * 0.74, tile * 0.17);
        g.fillStyle(tint, 0.3 + 0.3 * fade);
        g.fillCircle(px + tile / 2, py + tile / 2, Math.max(1.2, tile * 0.05));
      }
    }

    // Extraction point.
    const exit = center(v.exit);
    for (let k = 3; k >= 1; k -= 1) {
      g.fillStyle(COLORS.green, 0.03);
      g.fillCircle(exit.x, exit.y, tile * 0.3 * k);
    }
    g.fillStyle(0x0f3329, 0.95);
    g.fillCircle(exit.x, exit.y, tile * 0.32);
    g.lineStyle(2, COLORS.green, 0.95);
    g.strokeCircle(exit.x, exit.y, tile * 0.3);
    g.fillStyle(0x9ef0c2, 0.9);
    g.fillTriangle(exit.x, exit.y - tile * 0.16, exit.x - tile * 0.11, exit.y + tile * 0.1, exit.x + tile * 0.11, exit.y + tile * 0.1);

    // Intel drops.
    v.packages.forEach((p) => {
      if (p.collected) return;
      const c = center(p);
      for (let k = 3; k >= 1; k -= 1) {
        g.fillStyle(COLORS.amber, 0.03);
        g.fillCircle(c.x, c.y, tile * 0.26 * k);
      }
      g.fillStyle(0x2c2110, 0.95);
      g.fillCircle(c.x, c.y, tile * 0.3);
      g.lineStyle(2, COLORS.amber, 0.95);
      g.strokeCircle(c.x, c.y, tile * 0.27);
      g.fillStyle(0xffd98a, 0.95);
      const r = tile * 0.12;
      g.fillTriangle(c.x, c.y - r, c.x + r, c.y, c.x, c.y + r);
      g.fillTriangle(c.x, c.y - r, c.x - r, c.y, c.x, c.y + r);
    });

    // Last known position of a hidden runner.
    if (v.role === 'hunter' && !v.runner && v.lastKnownRunner) {
      const c = center(v.lastKnownRunner);
      g.lineStyle(2, COLORS.amber, 0.5);
      g.strokeCircle(c.x, c.y, tile * 0.36);
      g.lineStyle(1, COLORS.amber, 0.25);
      g.strokeCircle(c.x, c.y, tile * 0.46);
    }

    const placeToken = (role, cell, own) => {
      if (!cell) return null;
      const cx = x + cell.x * tile + tile / 2;
      const cy = y + cell.y * tile + tile / 2;
      const spriteKey = role === 'runner' ? 'runnerSprite' : 'hunterSprite';
      let token;
      if (this.textures.exists(spriteKey)) {
        // The painted figure, with the ground shadow and the player's own ring
        // drawn under it so the piece still reads at a glance.
        const glow = this.add.graphics();
        const tint = role === 'runner' ? COLORS.cyan : COLORS.amber;
        glow.fillStyle(0x000000, 0.5);
        glow.fillEllipse(cx, cy + tile * 0.34, tile * 0.72, tile * 0.26);
        for (let i = 3; i >= 1; i -= 1) {
          glow.fillStyle(tint, own ? 0.05 : 0.028);
          glow.fillCircle(cx, cy + tile * 0.16, tile * 0.22 * i);
        }
        if (own) {
          glow.lineStyle(Math.max(1, tile * 0.035), tint, 0.5);
          glow.strokeCircle(cx, cy, tile * 0.5);
        }
        token = this.add.image(cx, cy, spriteKey);
        token.setDisplaySize(tile * 1.15, tile * 1.15);
        if (role === 'runner' && v.runnerHiddenThisTurn) token.setAlpha(0.45);
      } else {
        token = art.drawToken(this, cx, cy, tile, role, {
          own,
          ghosted: role === 'runner' && Boolean(v.runnerHiddenThisTurn)
        });
      }
      const prev = this.tokenPositions[role];
      if (prev && (prev.x !== cell.x || prev.y !== cell.y)) {
        const walked = this.pendingWalk && this.pendingWalk.length ? this.pendingWalk : [prev, cell];
        const pts = walked.map((p) => ({ x: x + p.x * tile + tile / 2, y: y + p.y * tile + tile / 2 }));
        token.setPosition(pts[0].x, pts[0].y);
        const step = 240;
        pts.slice(1).forEach((pt, i) => {
          this.tweens.add({
            targets: token, x: pt.x, y: pt.y,
            duration: step, delay: i * step, ease: 'Sine.easeInOut'
          });
        });
        this.walkUntil = this.time.now + step * Math.max(1, pts.length - 1);
        this.pendingWalk = null;
      }
      this.tokenPositions[role] = { x: cell.x, y: cell.y };
      return token;
    };

    const isRunner = v.role === 'runner';
    placeToken('hunter', v.hunter, !isRunner);
    placeToken('runner', v.runner, isRunner);

    // Interactive hit targets are drawn after all map art.
    for (let gy = 0; gy < v.city.height; gy += 1) {
      for (let gx = 0; gx < v.city.width; gx += 1) {
        if (v.city.grid[gy][gx] !== 1) continue;
        const hx = x + gx * tile + tile / 2;
        const hy = y + gy * tile + tile / 2;
        // A tile the player cannot see is not tappable.
        if (m.view && (hx < m.view.x - tile * 0.5 || hx > m.view.x + m.view.w + tile * 0.5 || hy < m.view.y - tile * 0.5 || hy > m.view.y + m.view.h + tile * 0.5)) continue;
        const hit = this.add.rectangle(hx, hy, tile, tile, 0xffffff, 0.001);
        hit.setInteractive();
        hit.on('pointerdown', () => this.chooseDestination({ x: gx, y: gy }));
      }
    }
  }

  drawRoute(m, v) {
    if (!this.selectedPath.length || this.locked) return;
    const { tile, x, y } = m;
    const start = v.role === 'runner' ? v.runner : v.hunter;
    if (!start) return;
    const pts = [start, ...this.selectedPath];
    const g = this.add.graphics();
    g.lineStyle(3, v.role === 'runner' ? COLORS.cyan : COLORS.amber, 0.8);
    for (let i = 1; i < pts.length; i += 1) {
      const a = pts[i - 1]; const b = pts[i];
      g.lineBetween(x + a.x * tile + tile / 2, y + a.y * tile + tile / 2, x + b.x * tile + tile / 2, y + b.y * tile + tile / 2);
    }
    this.selectedPath.forEach((p, index) => {
      const cx = x + p.x * tile + tile / 2;
      const cy = y + p.y * tile + tile / 2;
      g.fillStyle(v.role === 'runner' ? COLORS.cyan : COLORS.amber, 0.9).fillCircle(cx, cy, tile * 0.12);
      this.addLabel(cx, cy - tile * 0.31, String(index + 1), Math.max(8, tile * 0.25), '#ffffff', 'center', 'bold');
    });
  }

  drawAbilityButtons(w, y, v) {
    const isRunner = v.role === 'runner';
    const abilities = isRunner ? [
      { id: 'move', label: 'MOVE  ·  2', sub: 'quiet route', charge: null },
      { id: 'sprint', label: `SPRINT  ·  3  ×${v.ownCharges.sprint}`, sub: 'leaves a trail', charge: v.ownCharges.sprint },
      { id: 'ghost', label: `GHOST  ·  1  ×${v.ownCharges.ghost}`, sub: 'blocks scans', charge: v.ownCharges.ghost }
    ] : [
      { id: 'patrol', label: 'PATROL  ·  2', sub: 'standard move', charge: null },
      { id: 'boost', label: `BOOST  ·  3  ×${v.ownCharges.boost}`, sub: 'fast pursuit', charge: v.ownCharges.boost },
      { id: 'scan', label: `SCAN  ·  1  ×${v.ownCharges.scan}`, sub: 'reveal radius 4', charge: v.ownCharges.scan }
    ];
    const gap = 8;
    const bw = (w - 30 - gap * 2) / 3;
    abilities.forEach((ability, index) => {
      const x = 15 + bw / 2 + index * (bw + gap);
      const selected = this.selectedAbility === ability.id;
      const disabled = this.locked || ability.charge === 0;
      this.addButton(x, y, bw, 52, `${ability.label}\n${ability.sub}`, () => {
        this.selectedAbility = ability.id;
        this.selectedPath = [];
        this.statusMessage = ability.id === 'scan' ? 'Move to a tile. The scan searches a radius of 4 around your final position.' : 'Choose a reachable street tile to plot your route.';
        this.render();
      }, {
        fill: selected ? (isRunner ? 0x10404a : 0x48351d) : 0x1a2836,
        stroke: selected ? (isRunner ? COLORS.cyan : COLORS.amber) : COLORS.line,
        textColor: disabled ? '#66788c' : (selected ? '#ffffff' : '#b8c7d8'),
        disabled,
        fontSize: clamp(w * 0.028, 9, 12),
        bold: selected
      });
    });
  }

  getMaxSteps() {
    const v = this.gameView;
    const ability = this.selectedAbility;
    if (ability === 'sprint' || ability === 'boost') return 3;
    if (ability === 'ghost' || ability === 'scan') return 1;
    return 2;
  }

  chooseDestination(destination) {
    const v = this.gameView;
    if (!v || this.locked) return;
    const start = v.role === 'runner' ? v.runner : v.hunter;
    if (!start) return;
    const path = this.findPath(v.city.grid, start, destination);
    if (!path) {
      this.statusMessage = 'That block is closed. Choose another street.';
      this.render();
      return;
    }
    const maxSteps = this.getMaxSteps();
    if (path.length > maxSteps) {
      this.statusMessage = `That route needs ${path.length} steps. This action allows ${maxSteps}.`;
      this.render();
      return;
    }
    this.selectedPath = path;
    this.statusMessage = path.length ? `Route plotted · ${path.length} step${path.length === 1 ? '' : 's'}. Lock it when ready.` : 'Holding position. Lock in to resolve this turn.';
    this.render();
  }

  findPath(grid, start, destination) {
    const h = grid.length;
    const w = grid[0].length;
    if (start.x === destination.x && start.y === destination.y) return [];
    const key = (p) => `${p.x},${p.y}`;
    const queue = [{ ...start }];
    const visited = new Map([[key(start), null]]);
    const dirs = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }];
    while (queue.length) {
      const current = queue.shift();
      if (current.x === destination.x && current.y === destination.y) break;
      for (const d of dirs) {
        const next = { x: current.x + d.x, y: current.y + d.y };
        if (next.x < 0 || next.x >= w || next.y < 0 || next.y >= h || grid[next.y][next.x] !== 1 || visited.has(key(next))) continue;
        visited.set(key(next), current);
        queue.push(next);
      }
    }
    if (!visited.has(key(destination))) return null;
    const path = [];
    let cursor = { ...destination };
    while (key(cursor) !== key(start)) {
      path.push(cursor);
      cursor = visited.get(key(cursor));
    }
    return path.reverse();
  }

  submitMove() {
    if (this.locked || !this.gameView) return;
    const plan = { ability: this.selectedAbility, path: this.selectedPath };
    if (this.selectedPath.length) {
      const start = this.gameView.role === 'runner' ? this.gameView.runner : this.gameView.hunter;
      this.pendingWalk = start ? [start, ...this.selectedPath] : null;
      this.trail = [...(this.trail || []), ...this.selectedPath].slice(-10);
    }
    this.socket.emit('turn:submit', { plan }, (result) => {
      if (!result?.ok) {
        this.statusMessage = result?.error || 'Move rejected. Choose another route.';
        this.render();
        return;
      }
      this.locked = true;
      this.statusMessage = 'Move locked. The city resolves when both players commit.';
      this.render();
    });
  }

  renderRoundEnd(w, h) {
    const v = this.gameView;
    if (!v) return this.renderLobby(w, h);
    const won = v.outcome?.winnerIndex === v.ownIndex;
    this.addLabel(w / 2, h * 0.3, `ROUND ${v.roundNumber} COMPLETE`, 11, COLORS.cyanText, 'center', 'bold');
    this.addLabel(w / 2, h * 0.3 + 56, won ? 'CHASE WON' : 'CHASE LOST', clamp(w * 0.07, 30, 48), won ? '#8ce8b1' : '#ff9297', 'center', 'bold');
    this.addPanel(w / 2, h * 0.58, Math.min(430, w - 42), 158, 0x101b2a);
    this.addLabel(w / 2, h * 0.58 - 52, v.outcome?.reason === 'escaped' ? 'The runner reached extraction.' : (v.outcome?.reason === 'timeout' ? 'The district was locked down.' : 'The hunter made the capture.'), 14, COLORS.text);
    this.addLabel(w / 2, h * 0.58 - 12, `INTEL  ${v.outcome?.packagesCollected || 0}/2     ·     TURNS  ${v.outcome?.turns || v.turn}`, 12, COLORS.muted);
    this.addLabel(w / 2, h * 0.58 + 27, `SCORE  ${v.scores[0]}  —  ${v.scores[1]}`, 20, COLORS.amberText, 'center', 'bold');
    if (v.roundNumber === 1) {
      this.addButton(w / 2, h * 0.79, Math.min(350, w - 42), 54, 'READY FOR ROLE SWITCH', () => this.readyNextRound(), { fill: 0xf2b64c, topFill: 0xffd27a, stroke: 0xffe0a3, textColor: '#1a1206', radius: 12 });
      this.addLabel(w / 2, h * 0.85, 'Round 2 swaps runner and hunter. Same city, reversed route.', 11, COLORS.muted);
    } else {
      this.addLabel(w / 2, h * 0.79, 'Final results are being prepared…', 12, COLORS.muted);
    }
    if (this.statusMessage) this.addLabel(w / 2, h - 52, this.statusMessage, 11, COLORS.amberText);
  }

  renderMatchEnd(w, h) {
    const result = this.matchResult || { winner: null, scores: [0, 0], players: ['PLAYER 1', 'PLAYER 2'] };
    const winnerName = result.winner === null ? null : result.players[result.winner];
    const myIndex = this.playerIndex ?? this.readSession()?.playerIndex ?? 0;
    const won = result.winner === null || result.winner === myIndex;
    this.addLabel(w / 2, h * 0.25, 'THE CITY HAS SPOKEN', 11, COLORS.cyanText, 'center', 'bold');
    this.addLabel(w / 2, h * 0.25 + 58, result.winner === null ? 'DRAW' : `${winnerName} WINS`, clamp(w * 0.07, 29, 48), won ? '#8ce8b1' : '#ff9297', 'center', 'bold');
    this.addPanel(w / 2, h * 0.54, Math.min(430, w - 42), 150, 0x101b2a);
    this.addLabel(w / 2, h * 0.54 - 42, `${result.players[0]}     VS     ${result.players[1]}`, 12, COLORS.muted);
    this.addLabel(w / 2, h * 0.54 + 5, `${result.scores[0]}  —  ${result.scores[1]}`, 32, COLORS.amberText, 'center', 'bold');
    this.addButton(w / 2, h * 0.74, Math.min(350, w - 42), 54, 'PLAY AGAIN', () => this.rematch(), { fill: 0xf2b64c, topFill: 0xffd27a, stroke: 0xffe0a3, textColor: '#1a1206', radius: 12 });
    this.addButton(w / 2, h * 0.82, Math.min(350, w - 42), 44, 'LEAVE MATCH', () => this.leaveRoom(), { fill: 0x14161a, topFill: 0x1b1e23, stroke: 0x3a3f46 });
    if (this.statusMessage) this.addLabel(w / 2, h - 52, this.statusMessage, 11, COLORS.amberText);
  }
}
