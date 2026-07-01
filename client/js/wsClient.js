'use strict';

class WSClient {
  constructor() {
    this._ws = null;
    this._handlers = new Map();
    this._backoff = 1000;
    this._maxBackoff = 30000;
    this._reconnecting = false;
    this._intentionalClose = false;
    this._connectCallbacks = [];
    this._disconnectCallbacks = [];
  }

  connect(url) {
    this._url = url;
    this._intentionalClose = false;
    if (this._ws && this._ws.readyState !== WebSocket.CLOSED && this._ws.readyState !== WebSocket.CLOSING) {
      return; // already connecting or connected
    }
    this._open();
  }

  _open() {
    this._ws = new WebSocket(this._url);

    this._ws.addEventListener('open', () => {
      this._backoff = 1000;
      this._reconnecting = false;
      for (const cb of this._connectCallbacks) cb();
    });

    this._ws.addEventListener('message', (event) => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      if (!msg || typeof msg.type !== 'string') return;
      const handlers = this._handlers.get(msg.type);
      if (handlers) {
        for (const h of handlers) {
          try { h(msg.payload); } catch (e) { console.error('Handler error', msg.type, e); }
        }
      }
    });

    this._ws.addEventListener('close', () => {
      if (this._intentionalClose) return;
      this._scheduleReconnect();
      for (const cb of this._disconnectCallbacks) cb();
    });

    this._ws.addEventListener('error', () => {
      // close event will follow
    });
  }

  _scheduleReconnect() {
    if (this._reconnecting) return;
    this._reconnecting = true;
    setTimeout(() => {
      this._reconnecting = false;
      if (!this._intentionalClose) this._open();
    }, this._backoff);
    this._backoff = Math.min(this._backoff * 2, this._maxBackoff);
  }

  send(type, payload) {
    if (this._ws && this._ws.readyState === WebSocket.OPEN) {
      this._ws.send(JSON.stringify({ type, payload: payload || {} }));
    }
  }

  on(type, handler) {
    if (!this._handlers.has(type)) this._handlers.set(type, []);
    this._handlers.get(type).push(handler);
  }

  off(type, handler) {
    const handlers = this._handlers.get(type);
    if (!handlers) return;
    const idx = handlers.indexOf(handler);
    if (idx !== -1) handlers.splice(idx, 1);
  }

  onConnect(cb) { this._connectCallbacks.push(cb); }
  onDisconnect(cb) { this._disconnectCallbacks.push(cb); }

  close() {
    this._intentionalClose = true;
    if (this._ws) this._ws.close();
  }

  get connected() {
    return this._ws && this._ws.readyState === WebSocket.OPEN;
  }
}

const ws = new WSClient();
