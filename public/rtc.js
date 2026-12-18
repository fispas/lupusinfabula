// Videochiamata integrata nel gioco (Cloudflare Realtime SFU).
// Ogni telefono apre UNA connessione WebRTC verso il SFU e pubblica quattro tracce:
//   da/dv = audio/video "di giorno" (le ricevono tutti),
//   na/nv = audio/video "di notte" (nomi segreti: le riceve solo chi agisce nello stesso turno).
// Il server della stanza fa da intermediario: conosce sessioni e nomi delle tracce, autorizza
// le richieste e non li rivela mai ai telefoni. Il gioco decide quando microfono e camera
// trasmettono (v.rtc.publishDay / publishNight): di notte le tracce del giorno tacciono.

import { speech } from './audio.js';

const ICE = [{ urls: 'stun:stun.cloudflare.com:3478' }];
const SLOTS = ['da', 'dv', 'na', 'nv'];
const MAX_RETRY = 6;

const LS = (k, d) => { try { const v = localStorage.getItem(`lupus:rtc:${k}`); return v == null ? d : v === '1'; } catch { return d; } };
const SS = (k, v) => { try { localStorage.setItem(`lupus:rtc:${k}`, v ? '1' : '0'); } catch { /* */ } };

export function createRtc({ request, toast, info }) {
  const st = {
    phase: 'off',        // off | starting | live | error
    error: null,
    stream: null,
    tracks: {},          // slot -> MediaStreamTrack
    pc: null,
    mic: LS('mic', true),
    cam: LS('cam', true),
    big: false,
    peers: new Map(),    // pid -> { ver, nightVer, tile, retry }
    mids: new Map(),     // mid -> { pid, kind, media }
    queue: Promise.resolve(),
    v: null,
    meterCtx: null,
    meters: new Map(),   // pid -> { an, buf }
    meterTimer: null,
    retryTimer: null,
  };

  // ---------- struttura fissa (fuori dal resto dell'app, così i video non si interrompono) ----------
  let root = document.getElementById('rtc');
  if (!root) {
    root = document.createElement('section');
    root.id = 'rtc';
    root.hidden = true;
    document.body.insertBefore(root, document.getElementById('toast'));
  }
  root.innerHTML = `
    <div class="rtc-join"><button class="btn-mint" data-rtc="start">📷 Entra in videochiamata</button><span class="rtc-join-note"></span></div>
    <div class="rtc-strip">
      <div class="rtc-note"></div>
      <div class="rtc-tiles"></div>
      <div class="rtc-ctrl">
        <button data-rtc="mic" aria-label="Microfono"></button>
        <button data-rtc="cam" aria-label="Fotocamera"></button>
        <button data-rtc="big" aria-label="Ingrandisci"></button>
      </div>
    </div>`;
  const $tiles = root.querySelector('.rtc-tiles');
  const $note = root.querySelector('.rtc-note');
  const $join = root.querySelector('.rtc-join');
  const $joinNote = root.querySelector('.rtc-join-note');
  const $strip = root.querySelector('.rtc-strip');
  const btn = (k) => root.querySelector(`[data-rtc="${k}"]`);

  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-rtc]');
    if (!b) return;
    const k = b.dataset.rtc;
    if (k === 'start') start();
    else if (k === 'mic') { st.mic = !st.mic; SS('mic', st.mic); apply(); paint(); }
    else if (k === 'cam') { st.cam = !st.cam; SS('cam', st.cam); apply(); paint(); }
    else if (k === 'big') { st.big = !st.big; paint(); }
  });
  speech.onChange = () => { apply(); paint(); };

  // ---------- coda: le operazioni sulla stessa sessione vanno una alla volta ----------
  const enqueue = (fn) => (st.queue = st.queue.then(fn).catch((e) => console.warn('rtc', e)));

  // ---------- riquadri ----------
  function tileFor(pid) {
    let peer = st.peers.get(pid);
    if (!peer) {
      peer = { ver: 0, nightVer: 0, retry: 0, tile: null };
      st.peers.set(pid, peer);
    }
    if (!peer.tile) {
      const el = document.createElement('div');
      el.className = 'rtc-tile novideo';
      el.dataset.pid = pid;
      el.innerHTML = `<span class="rtc-ini"></span><video class="day" playsinline autoplay muted></video><video class="night" playsinline autoplay muted></video><span class="rtc-name"></span><span class="rtc-off" hidden>🔇</span>`;
      const da = document.createElement('audio'); da.autoplay = true;
      const na = document.createElement('audio'); na.autoplay = true;
      el.append(da, na);
      peer.tile = { el, dvideo: el.querySelector('video.day'), nvideo: el.querySelector('video.night'), daudio: da, naudio: na };
      $tiles.append(el);
    }
    return peer;
  }

  function attach(m, track) {
    const peer = tileFor(m.pid);
    const t = peer.tile;
    const el = m.media === 'audio' ? (m.kind === 'night' ? t.naudio : t.daudio) : (m.kind === 'night' ? t.nvideo : t.dvideo);
    el.srcObject = new MediaStream([track]);
    el.play?.().catch(() => {});
    if (m.media === 'video') {
      // la miniatura mostra l'iniziale finché non arriva un fotogramma vero
      track.onunmute = () => paint();
      el.onloadeddata = () => paint();
    } else meter(`${m.pid}|${m.kind}`, track);
  }

  // ---------- chi sta parlando ----------
  function meter(key, track) {
    try {
      st.meterCtx = st.meterCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (st.meterCtx.state === 'suspended') st.meterCtx.resume().catch(() => {});
      const src = st.meterCtx.createMediaStreamSource(new MediaStream([track]));
      const an = st.meterCtx.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      st.meters.set(key, { an, buf: new Uint8Array(an.fftSize) });
      if (!st.meterTimer) st.meterTimer = setInterval(levels, 250);
    } catch { /* niente indicatore, pazienza */ }
  }
  function levels() {
    const talking = new Set();
    for (const [key, m] of st.meters) {
      m.an.getByteTimeDomainData(m.buf);
      let sum = 0;
      for (let i = 0; i < m.buf.length; i += 4) { const x = (m.buf[i] - 128) / 128; sum += x * x; }
      if (Math.sqrt(sum / (m.buf.length / 4)) > 0.045) talking.add(key.split('|')[0]);
    }
    for (const [pid, peer] of st.peers) peer.tile?.el.classList.toggle('talk', talking.has(pid));
  }

  // ---------- avvio: fotocamera, microfono e pubblicazione ----------
  async function start() {
    if (st.phase === 'starting' || st.phase === 'live') return;
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
      toast('Questo browser non supporta la videochiamata');
      return;
    }
    st.phase = 'starting'; st.error = null; paint();
    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15, max: 20 } },
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        toast('Fotocamera non disponibile: entri solo con il microfono');
      }
      st.stream = stream;
      const a = stream.getAudioTracks()[0] || null;
      const vt = stream.getVideoTracks()[0] || null;
      st.tracks = { da: a, dv: vt, na: a ? a.clone() : null, nv: vt ? vt.clone() : null };
      const me = tileFor(st.v?.you);
      me.tile.el.classList.add('me');
      if (vt) { me.tile.dvideo.srcObject = new MediaStream([vt]); me.tile.dvideo.play?.().catch(() => {}); }
      if (a) meter(`${st.v?.you}|day`, a);

      const pc = new RTCPeerConnection({ iceServers: ICE, bundlePolicy: 'max-bundle' });
      st.pc = pc;
      pc.ontrack = (e) => { const m = st.mids.get(e.transceiver?.mid); if (m) attach(m, e.track); };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') { st.error = 'Connessione video persa'; stop(true); }
      };
      const many = (st.v?.players?.length || 0) > 12;
      const out = [];
      for (const slot of SLOTS) {
        const t = st.tracks[slot];
        if (!t) continue;
        const init = { direction: 'sendonly' };
        // con tanti giocatori si risparmia banda: video più leggero
        if (t.kind === 'video') init.sendEncodings = [{ maxBitrate: many ? 90000 : 200000, maxFramerate: many ? 10 : 15, scaleResolutionDownBy: many ? 1.5 : 1 }];
        const tr = pc.addTransceiver(t, init);
        out.push({ slot, tr });
      }
      await pc.setLocalDescription(await pc.createOffer());
      const r = await request('publish', { sdp: pc.localDescription.sdp, tracks: out.map(({ slot, tr }) => ({ slot, mid: tr.mid })) });
      if (r.error) throw new Error(r.error);
      await pc.setRemoteDescription(r.answer);
      await connected(pc);
      st.phase = 'live';
      apply();
      sync();
      paint();
    } catch (e) {
      st.error = e?.name === 'NotAllowedError' ? 'Permesso negato per microfono o fotocamera' : (e?.message || 'Impossibile avviare la videochiamata');
      toast(st.error);
      stop(true);
    }
  }

  function connected(pc) {
    const ok = () => pc.connectionState === 'connected' || ['connected', 'completed'].includes(pc.iceConnectionState);
    return new Promise((resolve, reject) => {
      if (ok()) return resolve();
      const t = setTimeout(() => reject(new Error('Il server video non risponde')), 15000);
      const check = () => {
        if (ok()) { clearTimeout(t); resolve(); }
        else if (pc.connectionState === 'failed' || pc.iceConnectionState === 'failed') { clearTimeout(t); reject(new Error('Connessione video non riuscita')); }
      };
      pc.addEventListener('connectionstatechange', check);
      pc.addEventListener('iceconnectionstatechange', check);
    });
  }

  function stop(keepError = false) {
    try { st.pc?.close(); } catch { /* */ }
    st.pc = null;
    for (const t of Object.values(st.tracks)) t?.stop();
    st.stream?.getTracks().forEach((t) => t.stop());
    st.tracks = {}; st.stream = null;
    for (const peer of st.peers.values()) peer.tile?.el.remove();
    st.peers.clear(); st.mids.clear();
    st.meters.clear();
    clearInterval(st.meterTimer); st.meterTimer = null;
    clearTimeout(st.retryTimer);
    st.queue = Promise.resolve();
    st.phase = keepError && st.error ? 'error' : 'off';
    paint();
  }

  // ---------- ricezione delle tracce degli altri ----------
  async function pull(pid, kind, ver) {
    if (st.phase !== 'live' || !st.pc) return;
    const peer = tileFor(pid);
    const r = await request('pull', { target: pid, kind });
    const failed = r.error || (r.tracks || []).some((t) => t.error);
    if (r.error) { peer.retry++; return scheduleRetry(); }
    for (const t of r.tracks || []) if (!t.error) st.mids.set(t.mid, { pid, kind, media: t.media });
    if (r.renegotiate && r.offer) {
      await st.pc.setRemoteDescription(r.offer);
      const ans = await st.pc.createAnswer();
      await st.pc.setLocalDescription(ans);
      const r2 = await request('renegotiate', { sdp: ans.sdp });
      if (r2.error) throw new Error(r2.error);
    }
    // tracce già arrivate prima che sapessimo di chi erano
    for (const tr of st.pc.getTransceivers()) {
      const m = st.mids.get(tr.mid);
      if (m && m.pid === pid && m.kind === kind && tr.receiver?.track) attach(m, tr.receiver.track);
    }
    if (failed) { peer.retry++; return scheduleRetry(); } // l'altro sta ancora entrando: si riprova
    peer.retry = 0;
    if (kind === 'day') peer.ver = r.ver ?? ver; else peer.nightVer = r.ver ?? ver;
  }

  function scheduleRetry() {
    clearTimeout(st.retryTimer);
    st.retryTimer = setTimeout(sync, 3000);
  }

  // chiede le tracce che mancano (nuovi arrivati, chi è rientrato, compagni di turno di notte)
  function sync() {
    const v = st.v;
    if (st.phase !== 'live' || !v?.rtcPeers) return;
    for (const [pid, ver] of Object.entries(v.rtcPeers)) {
      if (pid === v.you) continue;
      const peer = tileFor(pid);
      if (peer.ver !== ver && peer.retry < MAX_RETRY && !peer.pendingDay) {
        peer.pendingDay = true;
        enqueue(() => pull(pid, 'day', ver)).finally(() => { peer.pendingDay = false; });
      }
    }
    for (const pid of v.rtc?.nightPeers || []) {
      const ver = v.rtcPeers[pid];
      const peer = tileFor(pid);
      if (ver && peer.nightVer !== ver && peer.retry < MAX_RETRY && !peer.pendingNight) {
        peer.pendingNight = true;
        enqueue(() => pull(pid, 'night', ver)).finally(() => { peer.pendingNight = false; });
      }
    }
    // chi è uscito dalla stanza sparisce
    for (const [pid, peer] of st.peers) {
      if (pid !== v.you && !(pid in v.rtcPeers) && peer.tile) { peer.tile.el.remove(); peer.tile = null; st.peers.delete(pid); }
    }
  }

  // ---------- il gioco decide chi trasmette ----------
  function apply() {
    const a = st.v?.rtc || {};
    const set = (t, on) => { if (t) t.enabled = !!on; };
    set(st.tracks.da, st.mic && a.publishDay && !speech.active);
    set(st.tracks.dv, st.cam && a.publishDay);
    set(st.tracks.na, st.mic && a.publishNight);
    set(st.tracks.nv, st.cam && a.publishNight);
  }

  // ---------- disegno ----------
  function paint() {
    const v = st.v;
    const enabled = !!(v?.settings?.video && v.rtcReady && v.you && v.phase?.type !== 'closed');
    const a = v?.rtc || {};
    const nightGroup = a.publishNight && (a.nightPeers || []).length > 0;
    const visible = enabled && (a.showDay !== false || nightGroup);
    root.hidden = !visible;
    document.body.classList.toggle('rtc-on', visible);
    if (!visible) return;
    const live = st.phase === 'live';
    $join.hidden = live;
    $strip.hidden = !live;
    root.classList.toggle('big', st.big);
    if (!live) {
      btn('start').disabled = st.phase === 'starting';
      btn('start').textContent = st.phase === 'starting' ? 'Collegamento…' : '📷 Entra in videochiamata';
      $joinNote.textContent = st.phase === 'error' && st.error ? st.error : 'Webcam e microfono per giocare a distanza';
      return;
    }
    btn('mic').textContent = st.mic ? '🎙️' : '🔇';
    btn('mic').classList.toggle('off', !st.mic);
    btn('cam').textContent = st.cam ? '📷' : '🚫';
    btn('cam').classList.toggle('off', !st.cam);
    btn('big').textContent = st.big ? '⤡' : '⤢';

    const type = v.phase.type;
    const open = type === 'lobby' || type === 'end';
    const shown = new Set();
    if (nightGroup) {
      // di notte si vedono solo i compagni di turno, con le tracce segrete
      shown.add(v.you);
      for (const pid of a.nightPeers) shown.add(pid);
      $note.textContent = `Vi vedete e vi sentite solo tra voi${v.phase.step?.label ? ` (${v.phase.step.label})` : ''}`;
    } else {
      for (const p of v.players) if (open || p.alive || p.isMaster) shown.add(p.id);
      const me = v.players.find((p) => p.id === v.you);
      $note.textContent = !a.publishDay && me && !me.alive ? 'Sei uno spirito: guardi e ascolti in silenzio' : speech.active && st.mic ? 'Parla il master…' : '';
    }
    $note.hidden = !$note.textContent;
    const order = v.players.map((p) => p.id);
    for (const [pid, peer] of st.peers) {
      if (!peer.tile) continue;
      const t = peer.tile;
      const show = shown.has(pid);
      t.el.hidden = !show;
      if (!show) continue;
      const p = info(pid) || { name: '?', initial: '?', color: '#22385A' };
      t.el.style.order = pid === v.you ? -1 : order.indexOf(pid);
      t.el.style.setProperty('--c', p.color);
      t.el.querySelector('.rtc-name').textContent = pid === v.you ? 'Tu' : p.name;
      t.el.querySelector('.rtc-ini').textContent = p.initial;
      const vid = nightGroup ? t.nvideo : t.dvideo;
      t.dvideo.hidden = nightGroup;
      t.nvideo.hidden = !nightGroup;
      const isMe = pid === v.you;
      const camOn = isMe ? st.cam && (nightGroup ? a.publishNight : a.publishDay) && !!st.tracks.dv : !!vid.srcObject && vid.readyState >= 2;
      t.el.classList.toggle('novideo', !camOn);
      if (isMe) t.el.querySelector('.rtc-off').hidden = st.mic && (nightGroup ? a.publishNight : a.publishDay);
    }
    // il proprio riquadro mostra la traccia giusta anche di notte
    const mine = st.peers.get(v.you)?.tile;
    if (mine && st.tracks.dv) {
      const want = nightGroup ? st.tracks.nv : st.tracks.dv;
      const el = nightGroup ? mine.nvideo : mine.dvideo;
      if (el.srcObject?.getVideoTracks()[0] !== want) { el.srcObject = new MediaStream([want]); el.play?.().catch(() => {}); }
    }
  }

  return {
    update(v) {
      st.v = v;
      if (!v?.settings?.video || !v.rtcReady) { if (st.phase !== 'off') stop(); paint(); return; }
      apply();
      sync();
      paint();
    },
    get live() { return st.phase === 'live'; },
    stop,
  };
}
