/**
 * Minimal realtime transport: one WebSocket to the game server.
 * Replaces the socket.io client with the same small surface the scene uses:
 * .on(event, cb), .emit(event, payload, ack), .connected.
 */
let shared = null;

export function io(url) {
  if (shared) return shared;
  const target = url || `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}/api/ws`;
  const handlers = new Map();
  let ws = null;
  let ackId = 0;
  const acks = new Map();
  let closedByUs = false;
  let retry = 0;

  const api = {
    connected: false,
    on(event, cb) {
      if (!handlers.has(event)) handlers.set(event, []);
      handlers.get(event).push(cb);
      return api;
    },
    emit(event, payload, ack) {
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        if (typeof ack === 'function') ack({ ok: false, error: 'OFFLINE' });
        return;
      }
      const frame = { e: event, d: payload };
      if (typeof ack === 'function') {
        ackId += 1;
        frame.i = ackId;
        acks.set(ackId, ack);
        setTimeout(() => {
          const pending = acks.get(ackId);
          if (pending) {
            acks.delete(ackId);
            pending({ ok: false, error: 'TIMEOUT' });
          }
        }, 12000);
      }
      ws.send(JSON.stringify(frame));
    },
    close() {
      closedByUs = true;
      try { ws?.close(); } catch (_) { /* ignore */ }
    }
  };

  const fire = (event, payload) => {
    const list = handlers.get(event);
    if (!list) return;
    for (const cb of list) {
      try { cb(payload); } catch (error) { console.error(error); }
    }
  };

  const connect = () => {
    ws = new WebSocket(target);
    ws.onopen = () => {
      retry = 0;
      api.connected = true;
      fire('connect');
    };
    ws.onmessage = (event) => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      if (msg.a !== undefined) {
        const cb = acks.get(msg.a);
        if (cb) {
          acks.delete(msg.a);
          cb(msg.d);
        }
        return;
      }
      if (msg.e) fire(msg.e, msg.d);
    };
    ws.onclose = () => {
      api.connected = false;
      fire('disconnect');
      if (closedByUs) return;
      retry = Math.min(retry + 1, 6);
      setTimeout(connect, Math.min(400 * retry, 4000));
    };
    ws.onerror = () => {
      if (!api.connected) fire('connect_error');
    };
  };

  connect();
  shared = api;
  return api;
}
