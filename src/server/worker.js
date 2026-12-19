// Worker + Durable Object: una stanza = un Durable Object, WebSocket con hibernation,
// timer di gioco con gli alarm. Lo stato autorevole vive solo qui: ai telefoni arriva
// esclusivamente la vista sanificata del singolo giocatore.

import { DurableObject } from 'cloudflare:workers';
import { createGame, join, act, tick, nextDeadline, viewFor, setConnected, rtcAccess } from '../../public/engine/game.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // niente I e O
const IDLE_TTL = 48 * 3600 * 1000;

const RTC_API = 'https://rtc.live.cloudflare.com/v1/apps';
const RTC_SLOTS = ['da', 'dv', 'na', 'nv']; // giorno audio/video, notte audio/video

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
    // abbinamento della TV: la TV mostra 4 cifre, il telefono le scrive e la TV entra nella stanza
    const tv = url.pathname.match(/^\/ws\/tv\/(\d{4})$/);
    if (tv) {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket richiesto', { status: 426 });
      return env.TVLINK.get(env.TVLINK.idFromName(tv[1])).fetch(req);
    }
    if (url.pathname === '/api/tvlink' && req.method === 'POST') {
      let b = {};
      try { b = await req.json(); } catch { /* */ }
      const code = String(b.code || '').trim();
      const room = String(b.room || '').trim().toUpperCase();
      if (!/^\d{4}$/.test(code)) return json({ error: 'Il codice della TV ha 4 cifre' }, 400);
      if (!/^[A-Z]{4}$/.test(room)) return json({ error: 'Stanza non valida' }, 400);
      const r = await env.TVLINK.get(env.TVLINK.idFromName(code)).fetch('https://tv/link', { method: 'POST', body: JSON.stringify({ room }) });
      return json(await r.json(), r.status);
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
    // le descrizioni SDP della videochiamata sono lunghe; gli altri messaggi restano piccoli
    if (typeof raw !== 'string' || raw.length > 200000) return;
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (m.t !== 'rtc' && raw.length > 4000) return;
    const now = Date.now();
    if (m.t === 'ping') { ws.send(JSON.stringify({ t: 'pong', serverNow: now })); return; }
    const att = ws.deserializeAttachment() || {};
    if (m.t === 'rtc') { await this.rtcOp(ws, att, m); return; }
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

  // ---------- videochiamata (Cloudflare Realtime SFU) ----------
  // Il token dell'app resta qui: i telefoni chiedono al server di pubblicare e ricevere tracce,
  // e il server decide chi può vedere chi (le tracce notturne solo a chi agisce nello stesso turno).
  async rtcOp(ws, att, m) {
    const reply = (o) => { try { ws.send(JSON.stringify({ t: 'rtc', id: m.id, ...o })); } catch { /* */ } };
    const appId = this.env.REALTIME_APP_ID;
    const token = this.env.REALTIME_APP_TOKEN;
    if (!appId || !token) return reply({ error: 'Videochiamata non configurata sul server' });
    if (!this.s || this.s.closed || !att.pid) return reply({ error: 'Non sei in partita' });
    if (!this.s.settings.video) return reply({ error: 'La videochiamata è spenta' });
    const pid = att.pid;
    const api = async (method, path, body) => {
      const r = await fetch(`${RTC_API}/${appId}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.errorCode) throw new Error(j.errorDescription || j.errorCode || `HTTP ${r.status}`);
      return j;
    };
    const rand = () => [...crypto.getRandomValues(new Uint8Array(9))].map((b) => b.toString(16).padStart(2, '0')).join('');
    try {
      switch (m.op) {
        case 'publish': {
          const tracks = (Array.isArray(m.tracks) ? m.tracks : []).filter((t) => RTC_SLOTS.includes(t.slot) && typeof t.mid === 'string').slice(0, 4);
          if (!tracks.length || typeof m.sdp !== 'string') return reply({ error: 'Richiesta non valida' });
          const ses = await api('POST', '/sessions/new');
          const names = {};
          for (const t of tracks) names[t.slot] = `${t.slot}-${rand()}`; // nomi casuali: non si indovinano
          const r = await api('POST', `/sessions/${ses.sessionId}/tracks/new`, {
            sessionDescription: { type: 'offer', sdp: m.sdp },
            tracks: tracks.map((t) => ({ location: 'local', mid: t.mid, trackName: names[t.slot] })),
          });
          this.s.rtcs = this.s.rtcs || {};
          const ver = (this.s.rtcs[pid]?.ver || 0) + 1;
          // video in simulcast (tre livelli f/h/q): chi guarda sceglie quello adatto alla dimensione
          const sim = tracks.filter((t) => t.sim === true && t.slot.endsWith('v')).map((t) => t.slot);
          this.s.rtcs[pid] = { sid: ses.sessionId, names, ver, sim };
          reply({ ok: true, answer: r.sessionDescription });
          await this.commit(); // gli altri vedono il nuovo arrivato e chiedono le sue tracce
          return;
        }
        case 'pull': {
          const me = this.s.rtcs?.[pid];
          const tg = this.s.rtcs?.[m.target];
          if (!me || !tg || m.target === pid) return reply({ error: 'Sessione non trovata' });
          const night = m.kind === 'night';
          if (night && !rtcAccess(this.s, pid).nightPeers.includes(m.target)) return reply({ error: 'Non consentito' });
          const slots = (night ? ['na', 'nv'] : ['da', 'dv']).filter((sl) => tg.names[sl]);
          if (!slots.length) return reply({ ok: true, ver: tg.ver, tracks: [] });
          const rid = ['f', 'h', 'q'].includes(m.rid) ? m.rid : 'h';
          const r = await api('POST', `/sessions/${me.sid}/tracks/new`, {
            tracks: slots.map((sl) => ({
              location: 'remote', sessionId: tg.sid, trackName: tg.names[sl],
              ...((tg.sim || []).includes(sl) ? { simulcast: { preferredRid: rid, priorityOrdering: 'asciibetical', ridNotAvailable: 'asciibetical' } } : {}),
            })),
          });
          const slotOf = Object.fromEntries(slots.map((sl) => [tg.names[sl], sl]));
          return reply({
            ok: true, ver: tg.ver,
            renegotiate: !!r.requiresImmediateRenegotiation,
            offer: r.sessionDescription || null,
            // al telefono arrivano solo mid e tipo, mai i nomi delle tracce o le sessioni degli altri
            tracks: (r.tracks || []).map((t) => ({ mid: t.mid, media: (slotOf[t.trackName] || '').endsWith('a') ? 'audio' : 'video', sim: (tg.sim || []).includes(slotOf[t.trackName]), error: t.errorCode || null })),
          });
        }
        case 'layer': {
          // cambia la qualità ricevuta di un video (la propria sessione, il proprio mid)
          const me = this.s.rtcs?.[pid];
          const items = (Array.isArray(m.layers) ? m.layers : []).filter((x) => typeof x?.mid === 'string' && ['f', 'h', 'q'].includes(x.rid)).slice(0, 40);
          if (!me || !items.length) return reply({ ok: true });
          await api('PUT', `/sessions/${me.sid}/tracks/update`, { tracks: items.map((x) => ({ mid: x.mid, simulcast: { preferredRid: x.rid } })) });
          return reply({ ok: true });
        }
        case 'renegotiate': {
          const me = this.s.rtcs?.[pid];
          if (!me || typeof m.sdp !== 'string') return reply({ error: 'Sessione non trovata' });
          await api('PUT', `/sessions/${me.sid}/renegotiate`, { sessionDescription: { type: 'answer', sdp: m.sdp } });
          return reply({ ok: true });
        }
        case 'close': {
          const me = this.s.rtcs?.[pid];
          const mids = (Array.isArray(m.mids) ? m.mids : []).filter((x) => typeof x === 'string').slice(0, 40);
          if (!me || !mids.length) return reply({ ok: true });
          await api('PUT', `/sessions/${me.sid}/tracks/close`, { tracks: mids.map((mid) => ({ mid })), force: true });
          return reply({ ok: true });
        }
        default:
          return reply({ error: 'Operazione sconosciuta' });
      }
    } catch (e) {
      return reply({ error: `Videochiamata: ${String(e?.message || e).slice(0, 160)}` });
    }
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
    const rtcReady = !!(this.env.REALTIME_APP_ID && this.env.REALTIME_APP_TOKEN);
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
          v.rtcReady = rtcReady;
          ws.send(JSON.stringify({ t: 'state', serverNow: now, v }));
        }
      } catch { /* socket chiuso */ }
    }
  }
}

// ---------- abbinamento della TV ----------
// Un oggetto per codice di 4 cifre: tiene la connessione della TV in attesa e, quando un telefono
// manda il codice, le dice in quale stanza entrare.
export class TvLink extends DurableObject {
  async fetch(req) {
    if (req.headers.get('Upgrade') === 'websocket') {
      // una sola TV per codice: se è occupato la TV ne sceglie un altro
      if (this.ctx.getWebSockets().length) return new Response('Codice in uso', { status: 409 });
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      await this.ctx.storage.setAlarm(Date.now() + 45 * 60 * 1000);
      return new Response(null, { status: 101, webSocket: client });
    }
    if (req.method === 'POST') {
      let room = '';
      try { room = String((await req.json()).room || ''); } catch { /* */ }
      const tvs = this.ctx.getWebSockets();
      if (!tvs.length) return json({ error: 'Nessuna TV con questo codice: controlla le 4 cifre sullo schermo' }, 404);
      const msg = JSON.stringify({ t: 'go', room });
      for (const ws of tvs) { try { ws.send(msg); } catch { /* */ } }
      return json({ ok: true });
    }
    return new Response('Non trovato', { status: 404 });
  }

  async webSocketMessage(ws, msg) {
    if (msg === 'ping') { try { ws.send('pong'); } catch { /* */ } }
  }

  async webSocketClose(ws) { try { ws.close(1000, 'chiuso'); } catch { /* */ } }

  async alarm() {
    // un codice dura 45 minuti: poi la TV si ricollega con un codice nuovo
    for (const ws of this.ctx.getWebSockets()) { try { ws.close(4000, 'Codice scaduto'); } catch { /* */ } }
  }
}
