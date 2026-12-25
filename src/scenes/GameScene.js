import { Scene, Geom } from '../mini.js';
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

export default class GameScene extends Scene {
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
    this.roundLog = [];
    this.logRoundIndex = null;
    this.lastLoggedEvent = '';
  }

  create() {
    this.cameras.main.setBackgroundColor(COLORS.bg);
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
      if (view.roundIndex !== this.logRoundIndex) { this.roundLog = []; this.logRoundIndex = view.roundIndex; }
      const logged = (view.lastEvent || '').replace(/Turn \d+\/\d+\.?/g, '').trim();
      if (logged && logged !== this.lastLoggedEvent) {
        this.roundLog.unshift({ turn: view.turn, text: view.lastEvent });
        this.roundLog = this.roundLog.slice(0, 6);
        this.lastLoggedEvent = logged;
      }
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
    if (this.socket?.connected) this.handleConnected();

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
    if (this.room) return;
    this.runIntent();
    if (this.room) return;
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
          window.__showHome?.();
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
      window.__showHome?.();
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
      container.setInteractive(new Geom.Rectangle(-w / 2, -h / 2, w, h), Geom.Rectangle.Contains);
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
    // The home screen is only ever shown by an explicit exit, never as a side
    // effect of a render, so a render can never hide a live board.
    if (this.mode !== 'menu') window.__showGame?.();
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

  isWide(w, h) {
    return w >= 900 && w / h >= 1.25;
  }

  getBoardMetrics(w, h) {
    const city = this.gameView.city;
    if (this.isWide(w, h)) {
      // Desktop: the plate keeps its proportions on the left at full height,
      // and the panel and actions get their own rail on the right.
      const tile = Math.floor(clamp(Math.min((h - 150) / city.height, (w * 0.6) / city.width), 15, 52));
      const boardW = tile * city.width;
      const boardH = tile * city.height;
      const x = 28;
      const y = Math.round((h - boardH) / 2 + 12);
      return { tile, x, y, boardW, boardH };
    }
    const tile = Math.floor(clamp(Math.min((w - 30) / city.width, (h * 0.83 - 275) / city.height, 38), 15, 38));
    const boardW = tile * city.width;
    const boardH = tile * city.height;
    const x = (w - boardW) / 2;
    const y = clamp(h * 0.17, 112, 164);
    return { tile, x, y, boardW, boardH };
  }

  renderGame(w, h) {
    const v = this.gameView;
    if (!v) return this.renderLobby(w, h);
    const roleRunner = v.role === 'runner';
    const roleColor = roleRunner ? COLORS.cyanText : '#ffac84';
    this.addLabel(18, 18, 'THE GETAWAY', 12, COLORS.cyanText, 'left', 'bold');
    this.addLabel(w - 18, 18, `ROUND ${v.roundNumber} / 2`, 11, COLORS.muted, 'right', 'bold');
    this.addLabel(w / 2, 18, roleRunner ? 'YOU ARE THE RUNNER' : 'YOU ARE THE HUNTER', 12, roleColor, 'center', 'bold');
    this.addLabel(w / 2, 48, `TURN ${v.turn} / ${v.maxTurns}  ·  ${roleRunner ? `${v.packages.filter((p) => p.collected).length}/2 INTEL` : 'TRACK THE RUNNER'}  ·  ${v.opponentLocked ? 'RIVAL COMMITTED' : 'RIVAL PLANNING'}`, 10, v.opponentLocked ? COLORS.amberText : COLORS.muted);
    if (!this.isWide(w, h)) this.drawPlayerStatus(w, h, v, roleRunner);

    const m = this.getBoardMetrics(w, h);
    this.lastBoardLayout = m;
    this.reachable = this.computeReachable(v, this.getMaxSteps());
    this.drawCity(m, v);
    this.drawBoardMarkers(m, v);
    this.drawRoute(m, v);

    const lockLabel = this.locked ? 'MOVE LOCKED  ·  WAITING FOR OPPONENT' : (this.selectedPath.length ? `LOCK IN ${this.selectedPath.length} STEP${this.selectedPath.length === 1 ? '' : 'S'}` : 'LOCK IN POSITION');
    const lockButton = (cx, cy, bw) => this.addButton(cx, cy, bw, 52, lockLabel, () => this.submitMove(), {
      fill: this.locked ? 0x172331 : 0x123b4a,
      stroke: this.locked ? 0x334558 : COLORS.cyan,
      textColor: this.locked ? '#71849a' : '#a0f2f4',
      disabled: this.locked,
      fontSize: 13
    });

    if (this.isWide(w, h)) {
      this.drawPlayerStatus(w, h, v, roleRunner);
      const railX = m.x + m.boardW + 34;
      const railW = Math.min(430, w - railX - 28);
      const railTop = m.y;
      const panelH = Math.min(360, Math.max(280, m.boardH - 3 * 58 - 66 - 30));
      const rect = { x: railX, y: railTop, w: railW, h: panelH };
      this.drawSituation(w, m, v, panelH, roleRunner, rect);
      const abilityTop = railTop + panelH + 26;
      this.drawAbilityButtons(w, abilityTop, v, { x0: railX, width: railW, vertical: true });
      lockButton(railX + railW / 2, abilityTop + 3 * 58 + 34, railW);
      return;
    }

    const situationTop = m.y + m.boardH + 12;
    const panelH = Math.min(296, Math.max(240, h - 132 - 24 - situationTop));
    this.drawSituation(w, m, v, panelH, roleRunner);

    const abilityY = situationTop + panelH + 34;
    this.drawAbilityButtons(w, abilityY, v);
    lockButton(w / 2, abilityY + 66, Math.min(440, w - 30));
  }

  drawPlayerStatus(w, h, v, roleRunner) {
    const wide = this.isWide(w, h);
    const me = roleRunner ? 'RUNNER' : 'HUNTER';
    const rival = roleRunner ? 'HUNTER' : 'RUNNER';
    const myCharges = roleRunner
      ? `SPRINT ×${v.ownCharges.sprint}  ·  GHOST ×${v.ownCharges.ghost}`
      : `BOOST ×${v.ownCharges.boost}  ·  SCAN ×${v.ownCharges.scan}`;
    const intel = `${v.packages.filter((p) => p.collected).length}/2 INTEL`;
    const opponent = this.room?.players?.[1 - v.ownIndex];
    const rivalOffline = Boolean(opponent && !opponent.online);
    const rivalState = rivalOffline ? 'OFFLINE · WAITING' : (v.opponentLocked ? 'MOVE COMMITTED' : 'STILL PLANNING');
    const pills = [
      { label: `YOU  ·  ${me}`, sub: `${intel}  ·  ${myCharges}`, color: roleRunner ? COLORS.cyanText : '#ffac84', dot: roleRunner ? COLORS.cyan : COLORS.amber },
      { label: `RIVAL  ·  ${rival}`, sub: rivalState, color: roleRunner ? '#ffac84' : COLORS.cyanText, dot: roleRunner ? COLORS.amber : COLORS.cyan }
    ];
    if (!wide) {
      // Phone: two status indicators side by side under the round line.
      const gapP = 8;
      const pwP = (w - 32 - gapP) / 2;
      const cyP = 82;
      pills.forEach((pill, index) => {
        const cxP = 16 + pwP / 2 + index * (pwP + gapP);
        this.addPanel(cxP, cyP, pwP, 42, 0x0d1620);
        const dotP = this.add.graphics();
        dotP.fillStyle(pill.dot, 1);
        dotP.fillCircle(cxP - pwP / 2 + 11, cyP - 7, 3);
        this.addLabel(cxP - pwP / 2 + 20, cyP - 7, pill.label, 9, pill.color, 'left', 'bold');
        this.addLabel(cxP - pwP / 2 + 11, cyP + 10, pill.sub, 8, rivalOffline && index === 1 ? COLORS.amberText : '#8fa3b6', 'left');
      });
      return;
    }
    const pw = 244;
    const gap = 10;
    const startX = w - 28 - (pw * 2 + gap);
    pills.forEach((pill, index) => {
      const cx = startX + pw / 2 + index * (pw + gap);
      const cy = 60;
      this.addPanel(cx, cy, pw, 46, 0x0d1620);
      const dot = this.add.graphics();
      dot.fillStyle(pill.dot, 1);
      dot.fillCircle(cx - pw / 2 + 14, cy, 3.4);
      this.addLabel(cx - pw / 2 + 24, cy - 8, pill.label, 10, pill.color, 'left', 'bold');
      this.addLabel(cx - pw / 2 + 24, cy + 10, pill.sub, 9, '#8fa3b6', 'left');
    });
    this.addLabel(w - 28, 96, v.opponentLocked ? 'RIVAL HAS COMMITTED · YOUR MOVE STAYS HIDDEN UNTIL BOTH LOCK' : 'RIVAL IS STILL PLANNING · BOTH MOVES RESOLVE TOGETHER', 9, '#6f8296', 'right');
  }

  drawSituation(w, m, v, panelH, roleRunner, rect) {
    const top = rect ? rect.y : m.y + m.boardH + 12;
    const pw = rect ? rect.w : Math.min(460, w - 24);
    const cx = rect ? rect.x + pw / 2 : w / 2;
    this.addPanel(cx, top + panelH / 2, pw, panelH, 0x0b141d);

    const left = cx - pw / 2 + 14;
    const right = cx + pw / 2 - 14;
    const rule = (y) => {
      const g = this.add.graphics();
      g.fillStyle(0x2a3a4a, 0.85);
      g.fillRect(left, y, pw - 28, 1);
    };

    this.addLabel(left, top + 15, `SITUATION  ·  TURN ${v.turn} / ${v.maxTurns}`, 9, COLORS.muted, 'left', 'bold').setLetterSpacing(1.6);
    this.addLabel(right, top + 15, `SCORE  ${v.scores[0]} — ${v.scores[1]}`, 9, COLORS.muted, 'right', 'bold');

    const eventText = this.statusMessage || this.describeTurn(v);
    const eventLabel = this.addLabel(left, top + 38, eventText, 12, roleRunner ? '#bfe9ee' : '#ffd0b4', 'left', 'bold');
    if (eventLabel?.setWordWrapWidth) eventLabel.setWordWrapWidth(pw - 28);

    const known = roleRunner
      ? `HUNTER AT  ${v.hunter.x + 1},${v.hunter.y + 1}`
      : (v.runner
        ? `RUNNER SPOTTED  ${v.runner.x + 1},${v.runner.y + 1}`
        : (v.lastKnownRunner ? `LAST PING  ${v.lastKnownRunner.x + 1},${v.lastKnownRunner.y + 1}  ·  ${v.lastSeenAge} TURN(S) AGO` : 'NO SIGNAL YET'));
    this.addLabel(left, top + 70, known, 11, roleRunner ? '#ffac84' : (v.runner ? COLORS.cyanText : COLORS.amberText), 'left', 'bold');

    rule(top + 92);
    this.addLabel(left, top + 104, 'ROUND LOG', 8, '#6f8296', 'left', 'bold').setLetterSpacing(1.6);
    const entries = this.roundLog.slice(0, 3);
    if (!entries.length) this.addLabel(left, top + 124, 'The chase has just begun.', 10, '#7e8fa2', 'left');
    entries.forEach((entry, index) => {
      const age = ['#9fb4c8', '#8aa0b4', '#78909f'][index] || '#78909f';
      const y = top + 124 + index * 20;
      this.addLabel(left, y, `T${entry.turn}`, 9, '#5d7286', 'left');
      const row = this.addLabel(left + 32, y, entry.text, 10, age, 'left');
      if (row?.setWordWrapWidth) row.setWordWrapWidth(pw - 62);
    });

    rule(top + 190);
    const drops = v.packages.filter((p) => !p.collected).map((p) => `${p.x + 1},${p.y + 1}`).join('  ·  ');
    this.addLabel(left, top + 202, 'OBJECTIVES', 8, '#6f8296', 'left', 'bold').setLetterSpacing(1.6);
    this.addLabel(left, top + 220, `◆  INTEL   ${drops || 'ALL SECURED'}`, 10, COLORS.amberText, 'left');
    this.addLabel(left, top + 240, `E  EXTRACTION   ${v.exit.x + 1},${v.exit.y + 1}`, 10, '#8ce8b1', 'left');

    rule(top + 262);
    const items = [
      { text: '◆  INTEL', color: COLORS.amberText },
      { text: 'E  EXTRACTION', color: '#8ce8b1' },
      { text: '●  YOU', color: roleRunner ? COLORS.cyanText : '#ffac84' },
      { text: '●  RIVAL', color: roleRunner ? '#ffac84' : COLORS.cyanText }
    ];
    items.forEach((item, index) => {
      this.addLabel(left + 6 + index * ((pw - 40) / 4) + ((pw - 40) / 8), top + 278, item.text, 8, item.color, 'center', 'bold');
    });
  }

  drawCity(m, view) {
    art.drawBoard(this, m, view);
  }

  drawBoardMarkers(m, v) {
    const { tile, x, y } = m;
    const center = (p) => ({ x: x + p.x * tile + tile / 2, y: y + p.y * tile + tile / 2 });
    const g = this.add.graphics();

    // Every tile this action can actually reach, lit before he touches anything.
    if (!this.locked) {
      const reach = this.reachable || new Map();
      const tint = v.role === 'runner' ? COLORS.cyan : COLORS.amber;
      for (const [key, dist] of reach) {
        if (dist === 0) continue;
        const [gx, gy] = key.split(',').map(Number);
        const px = x + gx * tile;
        const py = y + gy * tile;
        const fade = 1 - (dist - 1) / Math.max(1, this.getMaxSteps());
        g.fillStyle(0x02070c, 0.3);
        g.fillRoundedRect(px + tile * 0.1, py + tile * 0.1, tile * 0.8, tile * 0.8, tile * 0.18);
        g.fillStyle(tint, 0.14 + 0.16 * fade);
        g.fillRoundedRect(px + tile * 0.13, py + tile * 0.13, tile * 0.74, tile * 0.74, tile * 0.17);
        g.lineStyle(Math.max(1, tile * 0.055), tint, 0.45 + 0.35 * fade);
        g.strokeRoundedRect(px + tile * 0.13, py + tile * 0.13, tile * 0.74, tile * 0.74, tile * 0.17);
        g.fillStyle(tint, 0.35 + 0.35 * fade);
        g.fillCircle(px + tile / 2, py + tile / 2, Math.max(1.1, tile * 0.06));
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

    const facingFrom = (from, to) => {
      if (!from || !to) return 'down';
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'right' : dx < 0 ? 'left' : 'down';
      return dy > 0 ? 'down' : 'up';
    };
    const placeToken = (role, cell, own, route) => {
      if (!cell) return null;
      const cx = x + cell.x * tile + tile / 2;
      const cy = y + cell.y * tile + tile / 2;
      const prev = this.tokenPositions[role];
      const ahead = route && route.length ? route[route.length - 1] : null;
      const facing = facingFrom(prev, ahead || cell);
      const token = art.drawToken(this, cx, cy, tile, role, {
        own,
        ghosted: role === 'runner' && Boolean(v.runnerHiddenThisTurn),
        facing
      });
      if (prev && (prev.x !== cell.x || prev.y !== cell.y)) {
        const points = [{ x: x + prev.x * tile + tile / 2, y: y + prev.y * tile + tile / 2 }];
        if (route && route.length) {
          for (const step of route) points.push({ x: x + step.x * tile + tile / 2, y: y + step.y * tile + tile / 2 });
        } else {
          points.push({ x: cx, y: cy });
        }
        const steps = Math.max(1, points.length - 1);
        token.setPosition(points[0].x, points[0].y);
        this.tweens.add({
          targets: token,
          path: points,
          duration: Math.min(900, 165 * steps),
          ease: 'Sine.easeInOut'
        });
        // A visible step: the body lifts once per tile walked.
        if (token.body) {
          this.tweens.add({
            targets: token.body,
            y: { from: 0, to: -Math.max(1.2, tile * 0.07) },
            duration: Math.max(70, 165 / 2),
            yoyo: true,
            repeat: Math.max(1, steps * 2 - 1),
            ease: 'Sine.easeInOut'
          });
        }
      }
      this.tokenPositions[role] = { x: cell.x, y: cell.y };
      return token;
    };

    const isRunner = v.role === 'runner';
    // A plotted route walks your own figure to the tile you tapped, before you lock in.
    const route = (!this.locked && this.selectedPath.length) ? this.selectedPath : null;
    const destination = route ? route[route.length - 1] : null;
    placeToken('hunter', !isRunner && destination ? destination : v.hunter, !isRunner, !isRunner ? route : null);
    placeToken('runner', isRunner && destination ? destination : v.runner, isRunner, isRunner ? route : null);

    // Interactive hit targets are drawn after all map art.
    for (let gy = 0; gy < v.city.height; gy += 1) {
      for (let gx = 0; gx < v.city.width; gx += 1) {
        if (v.city.grid[gy][gx] !== 1) continue;
        const hit = this.add.rectangle(x + gx * tile + tile / 2, y + gy * tile + tile / 2, tile, tile, 0xffffff, 0.001);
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

  drawAbilityButtons(w, y, v, opts = {}) {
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
    const bw = opts.vertical ? opts.width : (w - 30 - gap * 2) / 3;
    abilities.forEach((ability, index) => {
      const x = opts.vertical ? opts.x0 + bw / 2 : 15 + bw / 2 + index * (bw + gap);
      const by = opts.vertical ? y + index * 58 : y;
      const selected = this.selectedAbility === ability.id;
      const disabled = this.locked || ability.charge === 0;
      this.addButton(x, by, bw, 52, `${ability.label}\n${ability.sub}`, () => {
        this.selectedAbility = ability.id;
        this.selectedPath = [];
        this.statusMessage = '';
        this.render();
      }, {
        fill: selected ? (isRunner ? 0x10404a : 0x48351d) : 0x1a2836,
        stroke: selected ? (isRunner ? COLORS.cyan : COLORS.amber) : COLORS.line,
        textColor: disabled ? '#66788c' : (selected ? '#ffffff' : '#b8c7d8'),
        disabled,
        fontSize: clamp((opts.vertical ? opts.width : w) * 0.028, 9, 12),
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
        for (const d of [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }]) {
          const nx = cell.x + d.x;
          const ny = cell.y + d.y;
          if (nx < 0 || ny < 0 || ny >= grid.length || nx >= grid[0].length) continue;
          if (grid[ny][nx] !== 1) continue;
          const k = `${nx},${ny}`;
          if (out.has(k)) continue;
          out.set(k, step);
          next.push({ x: nx, y: ny });
        }
      }
      frontier = next;
      if (!frontier.length) break;
    }
    return out;
  }

  actionName(v) {
    const a = this.selectedAbility;
    const names = { move: 'MOVE', sprint: 'SPRINT', ghost: 'GHOST', patrol: 'PATROL', boost: 'BOOST', scan: 'SCAN' };
    return names[a] || a.toUpperCase();
  }

  describeTurn(v) {
    const name = this.actionName(v);
    const steps = this.getMaxSteps();
    const charge = v.ownCharges || {};
    const left = { sprint: charge.sprint, ghost: charge.ghost, boost: charge.boost, scan: charge.scan }[this.selectedAbility];
    const chargeText = typeof left === 'number' ? ` · ${left} left` : '';
    if (this.locked) return `${name} locked in · waiting for your rival`;
    if (this.selectedPath.length) {
      const n = this.selectedPath.length;
      const what = this.selectedAbility === 'scan'
        ? 'LOCK IN to sweep a radius of 4'
        : `LOCK IN to move ${n} step${n === 1 ? '' : 's'}`;
      return `${name}${chargeText} · ${n}/${steps} step${steps === 1 ? '' : 's'} · ${what}`;
    }
    const how = this.selectedAbility === 'scan'
      ? 'tap one lit tile, then lock in to sweep radius 4'
      : `tap a lit tile to plot up to ${steps} step${steps === 1 ? '' : 's'}`;
    return `${name}${chargeText} · ${steps} step${steps === 1 ? '' : 's'} · ${how}`;
  }

  chooseDestination(destination) {
    const v = this.gameView;
    if (!v || this.locked) return;
    const start = v.role === 'runner' ? v.runner : v.hunter;
    if (!start) return;
    const maxSteps = this.getMaxSteps();
    const name = this.actionName(v);
    if (v.city.grid[destination.y]?.[destination.x] !== 1) {
      this.statusMessage = 'That is a building, not a street. Tap a lit tile.';
      this.render();
      return;
    }
    if (destination.x === start.x && destination.y === start.y) {
      this.selectedPath = [];
      this.statusMessage = `${name} · staying put · LOCK IN to hold this turn`;
      this.render();
      return;
    }
    const path = this.findPath(v.city.grid, start, destination);
    if (!path) {
      this.statusMessage = 'No street route to that tile. Tap a lit tile.';
      this.render();
      return;
    }
    if (path.length > maxSteps) {
      this.statusMessage = `${path.length} steps is too far for ${name} (${maxSteps}). Tap one of the lit tiles.`;
      this.render();
      return;
    }
    this.selectedPath = path;
    this.statusMessage = '';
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
