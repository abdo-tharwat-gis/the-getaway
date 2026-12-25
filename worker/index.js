export { GameServer } from './room.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') {
        return new Response('websocket upgrade required', { status: 426 });
      }
      const id = env.GAME.idFromName('the-city');
      return env.GAME.get(id).fetch(request);
    }
    if (url.pathname === '/api/health') {
      return Response.json({ ok: true, game: 'the-getaway', host: 'workers' });
    }
    return env.ASSETS.fetch(request);
  }
};
