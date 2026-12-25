import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { Server } from 'socket.io';
import {
  createMatch, startRoundForMatch, validatePlan, resolveTurn, getPlayerView
} from './game.js';
import { chooseBotPlan } from './bot.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const app = express();
const httpServer = http.createServer(app);
const io = new Server(httpServer, {
  cors: { origin: true, credentials: true },
  pingInterval: 25000,
  pingTimeout: 20000,
  maxHttpBufferSize: 1e5
});

app.disable('x-powered-by');
app.get('/health', (_req, res) => res.json({ ok: true, game: 'the-getaway', rooms: rooms.size }));
app.use(express.static(path.join(rootDir, 'dist'), { maxAge: '1h', etag: true }));
app.get('*', (_req, res) => res.sendFile(path.join(rootDir, 'dist', 'index.html')));

const rooms = new Map();
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randomToken = (bytes = 18) => crypto.randomBytes(bytes).toString('base64url');
const cleanName = (value) => String(value || 'PLAYER').replace(/[^\p{L}\p{N}_ -]/gu, '').trim().slice(0, 16) || 'PLAYER';
const cleanCode = (value) => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

function makeCode() {
  let code;
  do {
    code = Array.from({ length: 5 }, () => alphabet[crypto.randomInt(0, alphabet.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function findPlayer(room, socketId) {
  return room.players.findIndex((player) => player?.socketId === socketId);
}

function roomForSocket(socket) {
  const { roomCode, playerToken } = socket.data;
  const room = rooms.get(roomCode);
  if (!room || !playerToken) return null;
  const index = room.players.findIndex((player) => player?.token === playerToken);
  if (index < 0) return null;
  return { room, index, player: room.players[index] };
}

function safeLobby(room) {
  return {
    code: room.code,
    phase: room.phase,
    players: room.players.map((player, index) => player ? {
      index,
      name: player.name,
      online: Boolean(player.socketId),
      ready: Boolean(player.ready)
    } : null),
    roundNumber: room.match?.roundIndex === 1 ? 2 : 1
  };
}

function emitRoom(room, event, payload) {
  for (const player of room.players) {
    if (player?.socketId && !player.isBot) io.to(player.socketId).emit(event, payload);
  }
}

function emitPlayerViews(room) {
  if (!room.match?.round) return;
  room.players.forEach((player, index) => {
    if (!player?.socketId || player.isBot) return;
    const view = getPlayerView(room.match.round, index, room.match.scores);
    io.to(player.socketId).emit('game:view', view);
  });
}

function emitLobby(room) {
  emitRoom(room, 'room:update', safeLobby(room));
}

function beginMatch(room) {
  const seed = crypto.randomInt(1, 0x7fffffff);
  room.match = createMatch(seed, 0);
  room.roundEndPrepared = false;
  startRoundForMatch(room.match, 0);
  room.phase = 'playing';
  room.players.forEach((player) => { if (player) player.ready = Boolean(player.isBot); });
  emitRoom(room, 'match:started', { code: room.code });
  emitPlayerViews(room);
}

function beginSecondRound(room) {
  startRoundForMatch(room.match, 1);
  room.phase = 'playing';
  room.players.forEach((player) => { if (player) player.ready = Boolean(player.isBot); });
  emitRoom(room, 'round:started', { roundNumber: 2 });
  emitPlayerViews(room);
}

function endMatch(room) {
  const scores = [...room.match.scores];
  const winner = scores[0] === scores[1] ? null : (scores[0] > scores[1] ? 0 : 1);
  room.phase = 'match-end';
  emitRoom(room, 'match:ended', {
    winner,
    scores,
    players: room.players.map((player) => player?.name || 'PLAYER')
  });
}

function onBothReady(room) {
  if (room.players.some((player) => !player?.isBot && (!player?.socketId || !player.ready))) return;
  if (room.phase === 'lobby') beginMatch(room);
  else if (room.phase === 'round-end') beginSecondRound(room);
}

function leaveSocket(socket) {
  const info = roomForSocket(socket);
  if (!info) return;
  const { room, player } = info;
  player.socketId = null;
  player.disconnectedAt = Date.now();
  emitLobby(room);
}

io.on('connection', (socket) => {
  socket.on('room:solo', (payload = {}, ack = () => {}) => {
    const name = cleanName(payload.name);
    const difficulty = ['easy', 'normal', 'hard'].includes(payload.difficulty) ? payload.difficulty : 'normal';
    const code = makeCode();
    const token = randomToken();
    const room = {
      code,
      createdAt: Date.now(),
      phase: 'lobby',
      players: [
        { name, token, socketId: socket.id, ready: false, disconnectedAt: null },
        { name: 'THE CITY', token: randomToken(), socketId: null, ready: true, disconnectedAt: null, isBot: true }
      ],
      match: null,
      roundEndPrepared: false,
      solo: true,
      difficulty
    };
    rooms.set(code, room);
    socket.data.roomCode = code;
    socket.data.playerToken = token;
    socket.join(code);
    ack({ ok: true, code, token, playerIndex: 0, name, solo: true, difficulty });
    beginMatch(room);
  });

  socket.on('room:create', (payload = {}, ack = () => {}) => {
    const name = cleanName(payload.name);
    const code = makeCode();
    const token = randomToken();
    const room = {
      code,
      createdAt: Date.now(),
      phase: 'lobby',
      players: [
        { name, token, socketId: socket.id, ready: false, disconnectedAt: null },
        null
      ],
      match: null,
      roundEndPrepared: false
    };
    rooms.set(code, room);
    socket.data.roomCode = code;
    socket.data.playerToken = token;
    socket.join(code);
    ack({ ok: true, code, token, playerIndex: 0, name });
    emitLobby(room);
  });

  socket.on('room:join', (payload = {}, ack = () => {}) => {
    const code = cleanCode(payload.code);
    const room = rooms.get(code);
    if (!room) return ack({ ok: false, error: 'ROOM_NOT_FOUND' });
    if (room.phase !== 'lobby') return ack({ ok: false, error: 'GAME_ALREADY_STARTED' });
    if (room.players[1]) return ack({ ok: false, error: 'ROOM_FULL' });
    const name = cleanName(payload.name);
    const token = randomToken();
    room.players[1] = { name, token, socketId: socket.id, ready: false, disconnectedAt: null };
    socket.data.roomCode = code;
    socket.data.playerToken = token;
    socket.join(code);
    ack({ ok: true, code, token, playerIndex: 1, name });
    emitLobby(room);
  });

  socket.on('room:rejoin', (payload = {}, ack = () => {}) => {
    const code = cleanCode(payload.code);
    const token = String(payload.token || '').slice(0, 100);
    const room = rooms.get(code);
    if (!room || !token) return ack({ ok: false, error: 'REJOIN_NOT_FOUND' });
    const index = room.players.findIndex((player) => player?.token === token);
    if (index < 0) return ack({ ok: false, error: 'REJOIN_NOT_FOUND' });
    const player = room.players[index];
    if (player.socketId && player.socketId !== socket.id) {
      const oldSocket = io.sockets.sockets.get(player.socketId);
      oldSocket?.disconnect(true);
    }
    player.socketId = socket.id;
    player.disconnectedAt = null;
    socket.data.roomCode = code;
    socket.data.playerToken = token;
    socket.join(code);
    ack({ ok: true, code, token, playerIndex: index, name: player.name, phase: room.phase });
    emitLobby(room);
    if (room.match?.round && ['playing', 'round-end'].includes(room.phase)) {
      socket.emit('game:view', getPlayerView(room.match.round, index, room.match.scores));
    }
    if (room.phase === 'match-end') {
      const scores = [...room.match.scores];
      socket.emit('match:ended', { winner: scores[0] === scores[1] ? null : (scores[0] > scores[1] ? 0 : 1), scores, players: room.players.map((p) => p?.name || 'PLAYER') });
    } else {
      onBothReady(room);
    }
  });

  socket.on('player:ready', (_payload, ack = () => {}) => {
    const info = roomForSocket(socket);
    if (!info) return ack({ ok: false, error: 'NOT_IN_ROOM' });
    const { room, player } = info;
    if (!['lobby', 'round-end'].includes(room.phase)) return ack({ ok: false, error: 'NOT_WAITING' });
    player.ready = true;
    for (const other of room.players) if (other?.isBot) other.ready = true;
    ack({ ok: true });
    emitLobby(room);
    onBothReady(room);
  });

  socket.on('turn:submit', (payload = {}, ack = () => {}) => {
    const info = roomForSocket(socket);
    if (!info) return ack({ ok: false, error: 'NOT_IN_ROOM' });
    const { room, index } = info;
    if (room.phase !== 'playing' || !room.match?.round) return ack({ ok: false, error: 'ROUND_NOT_ACTIVE' });
    const checked = validatePlan(room.match.round, index, payload.plan);
    if (!checked.ok) return ack({ ok: false, error: checked.reason });
    room.match.round.pending[index] = checked.plan;
    ack({ ok: true });
    emitPlayerViews(room);
    const botIndex = room.players.findIndex((player) => player?.isBot);
    if (botIndex >= 0 && !room.match.round.pending[botIndex]) {
      const botPlan = chooseBotPlan(room.match.round, botIndex, room.difficulty || 'normal');
      const botChecked = validatePlan(room.match.round, botIndex, botPlan);
      room.match.round.pending[botIndex] = botChecked.ok
        ? botChecked.plan
        : { ability: botIndex === room.match.round.runnerIndex ? 'move' : 'patrol', path: [] };
      emitPlayerViews(room);
    }
    if (room.match.round.pending.every(Boolean)) {
      const result = resolveTurn(room.match.round, room.match.round.pending);
      if (!result.ok) {
        room.match.round.pending = [null, null];
        emitPlayerViews(room);
        return;
      }
      if (room.match.round.phase === 'round-end') {
        room.match.scores = [...room.match.round.scores];
        if (room.match.roundIndex === 1) room.phase = 'match-end';
        else room.phase = 'round-end';
      }
      emitPlayerViews(room);
      if (room.phase === 'round-end') emitLobby(room);
      if (room.phase === 'match-end') endMatch(room);
    }
  });

  socket.on('match:rematch', (_payload, ack = () => {}) => {
    const info = roomForSocket(socket);
    if (!info) return ack({ ok: false, error: 'NOT_IN_ROOM' });
    const { room, player } = info;
    if (room.phase !== 'match-end') return ack({ ok: false, error: 'MATCH_NOT_FINISHED' });
    player.ready = true;
    for (const other of room.players) if (other?.isBot) other.ready = true;
    ack({ ok: true });
    emitLobby(room);
    if (room.players.every((p) => p?.socketId && p.ready)) {
      room.match = null;
      if (room.solo) {
        beginMatch(room);
      } else {
        room.phase = 'lobby';
        room.players.forEach((p) => { p.ready = false; });
        emitRoom(room, 'room:rematch-ready', {});
        emitLobby(room);
      }
    }
  });


  socket.on('room:leave', (_payload, ack = () => {}) => {
    const info = roomForSocket(socket);
    if (!info) return ack({ ok: true });
    const { room } = info;
    rooms.delete(room.code);
    socket.leave(room.code);
    delete socket.data.roomCode;
    delete socket.data.playerToken;
    ack({ ok: true });
    emitRoom(room, 'room:notice', { message: 'Your opponent left. This private room has been closed.' });
  });

  socket.on('disconnect', () => leaveSocket(socket));
});

setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const humans = room.players.filter((player) => player && !player.isBot);
    if (now - room.createdAt > 6 * 60 * 60 * 1000 || humans.every((player) => !player.socketId && now - (player.disconnectedAt || room.createdAt) > 30 * 60 * 1000)) {
      rooms.delete(code);
    }
  }
}, 10 * 60 * 1000).unref();

const port = Number(process.env.PORT || 3000);
httpServer.listen(port, '0.0.0.0', () => {
  console.log(`THE GETAWAY server listening on ${port}`);
});
