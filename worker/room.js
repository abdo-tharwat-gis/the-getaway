import {
  createMatch, startRoundForMatch, validatePlan, resolveTurn, getPlayerView
} from '../server/game.js';
import { chooseBotPlan } from '../server/bot.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomBytes(n) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return a;
}

function randomInt(max) {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] % max;
}

function randomToken(bytes = 18) {
  let out = '';
  const a = randomBytes(bytes);
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  for (let i = 0; i < a.length; i += 1) out += chars[a[i] % 64];
  return out;
}

const cleanName = (value) => String(value || 'PLAYER').replace(/[^\p{L}\p{N}_ -]/gu, '').trim().slice(0, 16) || 'PLAYER';
const cleanCode = (value) => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

/**
 * One Durable Object holds the whole game server: rooms, seats, turns.
 * Same rules and same messages as the Node build; only the transport changed.
 */
export class GameServer {
  constructor(state) {
    this.state = state;
    this.rooms = new Map();
    this.sockets = new Map();
    this.meta = new Map();
    this.seq = 0;
    this.lastSweep = 0;
  }

  async fetch(request) {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('websocket upgrade required', { status: 426 });
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const socketId = `s${(this.seq += 1)}`;
    server.accept();
    this.sockets.set(socketId, server);
    this.meta.set(socketId, { roomCode: null, playerToken: null });
    server.addEventListener('message', (event) => {
      this.onMessage(socketId, event.data);
    });
    const drop = () => {
      if (!this.sockets.has(socketId)) return;
      this.sockets.delete(socketId);
      this.leaveSocket(socketId);
      this.meta.delete(socketId);
    };
    server.addEventListener('close', drop);
    server.addEventListener('error', drop);
    return new Response(null, { status: 101, webSocket: client });
  }

  // ---- transport helpers -------------------------------------------------

  send(socketId, event, payload, ackId) {
    const ws = this.sockets.get(socketId);
    if (!ws) return;
    try {
      if (ackId !== undefined) ws.send(JSON.stringify({ a: ackId, d: payload }));
      else ws.send(JSON.stringify({ e: event, d: payload }));
    } catch (_) {
      this.sockets.delete(socketId);
    }
  }

  onMessage(socketId, raw) {
    let msg;
    try { msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)); }
    catch { return; }
    if (!msg || typeof msg.e !== 'string') return;
    const ackId = msg.i;
    const ack = ackId === undefined ? () => {} : (payload) => this.send(socketId, null, payload, ackId);
    const handler = this.handlers[msg.e];
    if (!handler) return ack({ ok: false, error: 'UNKNOWN_EVENT' });
    try { handler.call(this, socketId, msg.d || {}, ack); }
    catch (error) {
      ack({ ok: false, error: 'SERVER_ERROR' });
    }
    this.sweep();
  }

  sweep() {
    const now = Date.now();
    if (now - this.lastSweep < 60000) return;
    this.lastSweep = now;
    for (const [code, room] of this.rooms) {
      const humans = room.players.filter((player) => player && !player.isBot);
      const stale = humans.every((player) => !player.socketId && now - (player.disconnectedAt || room.createdAt) > 30 * 60 * 1000);
      if (now - room.createdAt > 6 * 60 * 60 * 1000 || stale) this.rooms.delete(code);
    }
  }

  // ---- room helpers ------------------------------------------------------

  makeCode() {
    let code;
    do {
      code = Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
    } while (this.rooms.has(code));
    return code;
  }

  roomForSocket(socketId) {
    const { roomCode, playerToken } = this.meta.get(socketId) || {};
    const room = this.rooms.get(roomCode);
    if (!room || !playerToken) return null;
    const index = room.players.findIndex((player) => player?.token === playerToken);
    if (index < 0) return null;
    return { room, index, player: room.players[index] };
  }

  safeLobby(room) {
    return {
      code: room.code,
      phase: room.phase,
      players: room.players.map((player, index) => (player ? {
        index,
        name: player.name,
        online: Boolean(player.socketId),
        ready: Boolean(player.ready)
      } : null)),
      roundNumber: room.match?.roundIndex === 1 ? 2 : 1
    };
  }

  emitRoom(room, event, payload) {
    for (const player of room.players) {
      if (player?.socketId && !player.isBot) this.send(player.socketId, event, payload);
    }
  }

  emitPlayerViews(room) {
    if (!room.match?.round) return;
    room.players.forEach((player, index) => {
      if (!player?.socketId || player.isBot) return;
      this.send(player.socketId, 'game:view', getPlayerView(room.match.round, index, room.match.scores));
    });
  }

  emitLobby(room) {
    this.emitRoom(room, 'room:update', this.safeLobby(room));
  }

  beginMatch(room) {
    room.match = createMatch(randomInt(0x7ffffffe) + 1, 0);
    room.roundEndPrepared = false;
    startRoundForMatch(room.match, 0);
    room.phase = 'playing';
    room.players.forEach((player) => { if (player) player.ready = Boolean(player.isBot); });
    this.emitRoom(room, 'match:started', { code: room.code });
    this.emitPlayerViews(room);
  }

  beginSecondRound(room) {
    startRoundForMatch(room.match, 1);
    room.phase = 'playing';
    room.players.forEach((player) => { if (player) player.ready = Boolean(player.isBot); });
    this.emitRoom(room, 'round:started', { roundNumber: 2 });
    this.emitPlayerViews(room);
  }

  endMatch(room) {
    const scores = [...room.match.scores];
    const winner = scores[0] === scores[1] ? null : (scores[0] > scores[1] ? 0 : 1);
    room.phase = 'match-end';
    this.emitRoom(room, 'match:ended', {
      winner,
      scores,
      players: room.players.map((player) => player?.name || 'PLAYER')
    });
  }

  onBothReady(room) {
    if (room.players.some((player) => !player?.isBot && (!player?.socketId || !player.ready))) return;
    if (room.phase === 'lobby') this.beginMatch(room);
    else if (room.phase === 'round-end') this.beginSecondRound(room);
  }

  leaveSocket(socketId) {
    const info = this.roomForSocket(socketId);
    if (!info) return;
    const { room, player } = info;
    player.socketId = null;
    player.disconnectedAt = Date.now();
    this.emitLobby(room);
  }

  // ---- events ------------------------------------------------------------

  get handlers() {
    return GameServer.prototype.events || (GameServer.prototype.events = {
      'room:solo'(socketId, payload, ack) {
        const name = cleanName(payload.name);
        const difficulty = ['easy', 'normal', 'hard'].includes(payload.difficulty) ? payload.difficulty : 'normal';
        const code = this.makeCode();
        const token = randomToken();
        const room = {
          code,
          createdAt: Date.now(),
          phase: 'lobby',
          players: [
            { name, token, socketId, ready: false, disconnectedAt: null },
            { name: 'THE CITY', token: randomToken(), socketId: null, ready: true, disconnectedAt: null, isBot: true }
          ],
          match: null,
          roundEndPrepared: false,
          solo: true,
          difficulty
        };
        this.rooms.set(code, room);
        this.meta.set(socketId, { roomCode: code, playerToken: token });
        ack({ ok: true, code, token, playerIndex: 0, name, solo: true, difficulty });
        this.beginMatch(room);
      },

      'room:create'(socketId, payload, ack) {
        const name = cleanName(payload.name);
        const code = this.makeCode();
        const token = randomToken();
        const room = {
          code,
          createdAt: Date.now(),
          phase: 'lobby',
          players: [
            { name, token, socketId, ready: false, disconnectedAt: null },
            null
          ],
          match: null,
          roundEndPrepared: false
        };
        this.rooms.set(code, room);
        this.meta.set(socketId, { roomCode: code, playerToken: token });
        ack({ ok: true, code, token, playerIndex: 0, name });
        this.emitLobby(room);
      },

      'room:join'(socketId, payload, ack) {
        const code = cleanCode(payload.code);
        const room = this.rooms.get(code);
        if (!room) return ack({ ok: false, error: 'ROOM_NOT_FOUND' });
        if (room.phase !== 'lobby') return ack({ ok: false, error: 'GAME_ALREADY_STARTED' });
        if (room.players[1]) return ack({ ok: false, error: 'ROOM_FULL' });
        const name = cleanName(payload.name);
        const token = randomToken();
        room.players[1] = { name, token, socketId, ready: false, disconnectedAt: null };
        this.meta.set(socketId, { roomCode: code, playerToken: token });
        ack({ ok: true, code, token, playerIndex: 1, name });
        this.emitLobby(room);
      },

      'room:rejoin'(socketId, payload, ack) {
        const code = cleanCode(payload.code);
        const token = String(payload.token || '').slice(0, 100);
        const room = this.rooms.get(code);
        if (!room || !token) return ack({ ok: false, error: 'REJOIN_NOT_FOUND' });
        const index = room.players.findIndex((player) => player?.token === token);
        if (index < 0) return ack({ ok: false, error: 'REJOIN_NOT_FOUND' });
        const player = room.players[index];
        if (player.socketId && player.socketId !== socketId) {
          const old = this.sockets.get(player.socketId);
          try { old?.close(4000, 'replaced'); } catch (_) { /* ignore */ }
          this.sockets.delete(player.socketId);
        }
        player.socketId = socketId;
        player.disconnectedAt = null;
        this.meta.set(socketId, { roomCode: code, playerToken: token });
        ack({ ok: true, code, token, playerIndex: index, name: player.name, phase: room.phase });
        this.emitLobby(room);
        if (room.match?.round && ['playing', 'round-end'].includes(room.phase)) {
          this.send(socketId, 'game:view', getPlayerView(room.match.round, index, room.match.scores));
        }
        if (room.phase === 'match-end') {
          const scores = [...room.match.scores];
          this.send(socketId, 'match:ended', {
            winner: scores[0] === scores[1] ? null : (scores[0] > scores[1] ? 0 : 1),
            scores,
            players: room.players.map((p) => p?.name || 'PLAYER')
          });
        } else {
          this.onBothReady(room);
        }
      },

      'player:ready'(socketId, _payload, ack) {
        const info = this.roomForSocket(socketId);
        if (!info) return ack({ ok: false, error: 'NOT_IN_ROOM' });
        const { room, player } = info;
        if (!['lobby', 'round-end'].includes(room.phase)) return ack({ ok: false, error: 'NOT_WAITING' });
        player.ready = true;
        for (const other of room.players) if (other?.isBot) other.ready = true;
        ack({ ok: true });
        this.emitLobby(room);
        this.onBothReady(room);
      },

      'turn:submit'(socketId, payload, ack) {
        const info = this.roomForSocket(socketId);
        if (!info) return ack({ ok: false, error: 'NOT_IN_ROOM' });
        const { room, index } = info;
        if (room.phase !== 'playing' || !room.match?.round) return ack({ ok: false, error: 'ROUND_NOT_ACTIVE' });
        const checked = validatePlan(room.match.round, index, payload.plan);
        if (!checked.ok) return ack({ ok: false, error: checked.reason });
        room.match.round.pending[index] = checked.plan;
        ack({ ok: true });
        this.emitPlayerViews(room);
        const botIndex = room.players.findIndex((player) => player?.isBot);
        if (botIndex >= 0 && !room.match.round.pending[botIndex]) {
          const botPlan = chooseBotPlan(room.match.round, botIndex, room.difficulty || 'normal');
          const botChecked = validatePlan(room.match.round, botIndex, botPlan);
          room.match.round.pending[botIndex] = botChecked.ok
            ? botChecked.plan
            : { ability: botIndex === room.match.round.runnerIndex ? 'move' : 'patrol', path: [] };
          this.emitPlayerViews(room);
        }
        if (room.match.round.pending.every(Boolean)) {
          const result = resolveTurn(room.match.round, room.match.round.pending);
          if (!result.ok) {
            room.match.round.pending = [null, null];
            this.emitPlayerViews(room);
            return;
          }
          if (room.match.round.phase === 'round-end') {
            room.match.scores = [...room.match.round.scores];
            if (room.match.roundIndex === 1) room.phase = 'match-end';
            else room.phase = 'round-end';
          }
          this.emitPlayerViews(room);
          if (room.phase === 'round-end') this.emitLobby(room);
          if (room.phase === 'match-end') this.endMatch(room);
        }
      },

      'match:rematch'(socketId, _payload, ack) {
        const info = this.roomForSocket(socketId);
        if (!info) return ack({ ok: false, error: 'NOT_IN_ROOM' });
        const { room, player } = info;
        if (room.phase !== 'match-end') return ack({ ok: false, error: 'MATCH_NOT_FINISHED' });
        player.ready = true;
        for (const other of room.players) if (other?.isBot) other.ready = true;
        ack({ ok: true });
        this.emitLobby(room);
        if (room.players.every((p) => p?.socketId && p.ready)) {
          room.match = null;
          if (room.solo) {
            this.beginMatch(room);
          } else {
            room.phase = 'lobby';
            room.players.forEach((p) => { p.ready = false; });
            this.emitRoom(room, 'room:rematch-ready', {});
            this.emitLobby(room);
          }
        }
      },

      'room:leave'(socketId, _payload, ack) {
        const info = this.roomForSocket(socketId);
        if (!info) return ack({ ok: true });
        const { room } = info;
        this.rooms.delete(room.code);
        this.meta.set(socketId, { roomCode: null, playerToken: null });
        ack({ ok: true });
        this.emitRoom(room, 'room:notice', { message: 'Your opponent left. This private room has been closed.' });
      }
    });
  }
}
