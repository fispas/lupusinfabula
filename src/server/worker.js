// Worker + Durable Object: una stanza = un Durable Object, WebSocket con hibernation,
// timer di gioco con gli alarm. Lo stato autorevole vive solo qui: ai telefoni arriva
// esclusivamente la vista sanificata del singolo giocatore.

import { DurableObject } from 'cloudflare:workers';
import { createGame, join, act, tick, nextDeadline, viewFor, setConnected } from '../../public/engine/game.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // niente I e O
const IDLE_TTL = 48 * 3600 * 1000;

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

function randomCode() {
  const b = new Uint8Array(4);
  crypto.getRandomValues(b);
  return [...b].map((x) => CODE_CHARS[x % CODE_CHARS.length]).join('');
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/api/new' && req.method === 'POST') {
      return json({ code: randomCode() });
    }
    const m = url.pathname.match(/^\/ws\/([A-Z]{4})$/);
    if (m) {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket richiesto', { status: 426 });
      const stub = env.ROOMS.get(env.ROOMS.idFromName(m[1]));
      return stub.fetch(req);
    }
    return env.ASSETS.fetch(req);
  },
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.s = null;
    ctx.blockConcurrencyWhile(async () => {
      this.s = (await ctx.storage.get('s')) || null;
    });
  }

  async fetch(req) {
    const code = new URL(req.url).pathname.split('/').pop();
    if (!this.s) {
      const seed = crypto.getRandomValues(new Uint32Array(1))[0];
      this.s = createGame({ code, seed, now: Date.now() });
      await this.save();
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ pid: null });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 4000) return;
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    const now = Date.now();
    if (m.t === 'ping') { ws.send(JSON.stringify({ t: 'pong', serverNow: now })); return; }
    const att = ws.deserializeAttachment() || {};
    tick(this.s, now);

    if (m.t === 'hello' && m.tv) {
      // schermo condiviso (TV/PC): vede solo ciò che è pubblico, non gioca
      if (this.s.closed) { ws.send(JSON.stringify({ t: 'error', error: 'La stanza è stata chiusa', fatal: true })); return; }
      ws.serializeAttachment({ pid: null, tv: true });
    } else if (m.t === 'hello') {
      const r = join(this.s, { token: m.token, name: m.name, pin: m.pin }, now);
      if (r.error) { ws.send(JSON.stringify({ t: 'error', error: r.error, fatal: true, canRejoin: !!r.canRejoin })); return; }
      ws.serializeAttachment({ pid: r.pid });
      if (r.rebound) {
        // rientro da un altro telefono: il vecchio dispositivo viene scollegato
        const msg = JSON.stringify({ t: 'error', error: 'Sei rientrato da un altro telefono', fatal: true });
        for (const w of this.ctx.getWebSockets()) {
          if (w === ws || (w.deserializeAttachment() || {}).pid !== r.pid) continue;
          try { w.serializeAttachment({ pid: null }); w.send(msg); w.close(4001, 'Rientrato altrove'); } catch { /* */ }
        }
      }
    } else if (m.t === 'act') {
      if (!att.pid) return;
      const r = act(this.s, att.pid, m.a, now);
      if (r.error) {
        // azione rifiutata: si risponde solo a chi l'ha mandata, nessuna ritrasmissione
        ws.send(JSON.stringify({ t: 'error', error: r.error, rid: m.rid ?? null }));
        return;
      }
    } else return;

    this.s.lastActivity = now;
    await this.commit();
  }

  async webSocketClose(ws) {
    const att = ws.deserializeAttachment() || {};
    if (att.tv && this.s && !this.s.closed) {
      // lo schermo condiviso se ne va: i telefoni tornano a decidere chi fa la voce
      ws.serializeAttachment({ pid: null });
      await this.commit();
      return;
    }
    if (!att.pid || !this.s) return;
    const still = this.ctx.getWebSockets().some((w) => w !== ws && (w.deserializeAttachment() || {}).pid === att.pid);
    if (!still) {
      setConnected(this.s, att.pid, false, Date.now());
      await this.commit();
    }
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }

  async alarm() {
    if (!this.s) return;
    const now = Date.now();
    tick(this.s, now);
    const d = nextDeadline(this.s);
    if (d == null && now - (this.s.lastActivity || this.s.created) > IDLE_TTL && this.ctx.getWebSockets().length === 0) {
      await this.ctx.storage.deleteAll();
      this.s = null;
      return;
    }
    await this.commit();
  }

  // stanza chiusa dall'host: avviso, chiusura delle connessioni e cancellazione dei dati
  async closeRoom() {
    const msg = JSON.stringify({ t: 'closed' });
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(msg); ws.close(1000, 'Stanza chiusa'); } catch { /* già chiuso */ }
    }
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.s = null;
  }

  async save() {
    await this.ctx.storage.put('s', this.s);
  }

  async commit() {
    if (this.s?.closed) return this.closeRoom();
    await this.save();
    const d = nextDeadline(this.s);
    await this.ctx.storage.setAlarm(d ?? Date.now() + IDLE_TTL);
    const now = Date.now();
    const sockets = this.ctx.getWebSockets();
    const tvCount = sockets.filter((w) => (w.deserializeAttachment() || {}).tv).length;
    let tvView = null;
    for (const ws of sockets) {
      const { pid, tv } = ws.deserializeAttachment() || {};
      if (!pid && !tv) continue;
      try {
        if (tv) {
          if (!tvView) { const v = viewFor(this.s, null); v.tvCount = tvCount; tvView = JSON.stringify({ t: 'state', serverNow: now, v }); }
          ws.send(tvView);
        } else {
          const v = viewFor(this.s, pid);
          v.tvCount = tvCount; // se c'è uno schermo condiviso, la voce esce da lì
          ws.send(JSON.stringify({ t: 'state', serverNow: now, v }));
        }
      } catch { /* socket chiuso */ }
    }
  }
}
