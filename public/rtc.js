// Videochiamata integrata nel gioco (Cloudflare Realtime SFU).
// Ogni telefono apre UNA connessione WebRTC verso il SFU e pubblica quattro tracce:
//   da/dv = audio/video "di giorno" (le ricevono tutti),
//   na/nv = audio/video "di notte" (nomi segreti: le ricevono solo gli altri lupi, e il master in persona, durante il turno dei lupi).
// Il server della stanza fa da intermediario: conosce sessioni e nomi delle tracce, autorizza
// le richieste e non li rivela mai ai telefoni. Il gioco decide quando microfono e camera
// trasmettono (v.rtc.publishDay / publishNight): di notte le tracce del giorno tacciono.
//
// Tre modi di vedere le webcam, scelti da ciascuno e ricordati sul dispositivo:
//   barra     = medaglioni in fondo allo schermo, sopra i pulsanti del gioco
//   finestra  = finestra mobile: si sposta trascinando la testata e si ridimensiona dall'angolo
//   intero    = a tutto schermo, con fase e timer della partita in alto
// Nella finestra e a tutto schermo: tocca una webcam per metterla in primo piano,
// tienila premuta e trascinala per cambiarle posto; − e + cambiano le colonne.

import { speech, setCapture } from './audio.js';

const ICE = [{ urls: 'stun:stun.cloudflare.com:3478' }];
// video del giorno in simulcast: tre livelli dalla stessa fotocamera (piena, metà, un quarto).
// Ogni telefono riceve il livello adatto alla dimensione del riquadro: alta definizione per chi è
// in primo piano o a tutto schermo, leggero per i medaglioni della barra.
const SIMULCAST = [
  { rid: 'f', maxBitrate: 2500000, maxFramerate: 30 },
  { rid: 'h', scaleResolutionDownBy: 2, maxBitrate: 700000, maxFramerate: 30 },
  { rid: 'q', scaleResolutionDownBy: 4, maxBitrate: 180000, maxFramerate: 15 },
];
const SLOTS = ['da', 'dv', 'na', 'nv'];
const MAX_RETRY = 6;
const LONG_PRESS = 320;

const LS = (k, d) => { try { const v = localStorage.getItem(`lupus:rtc:${k}`); return v == null ? d : JSON.parse(v); } catch { return d; } };
const SS = (k, v) => { try { localStorage.setItem(`lupus:rtc:${k}`, JSON.stringify(v)); } catch { /* */ } };

export function createRtc({ request, toast, info, title }) {
  const savedMode = LS('mode', 'strip');
  const st = {
    phase: 'off',        // off | starting | live | error
    error: null,
    stream: null,
    tracks: {},          // slot -> MediaStreamTrack
    pc: null,
    mic: LS('mic', true) !== false,
    cam: LS('cam', true) !== false,
    mode: ['strip', 'win', 'max'].includes(savedMode) ? savedMode : 'strip',
    win: LS('win', null),          // { x, y, w, h } della finestra mobile
    cols: Number(LS('cols', 0)) || 0, // 0 = automatico
    showMe: LS('showMe', true) !== false,
    pin: null,                     // webcam in primo piano
    order: [],                     // ordine scelto (per stanza)
    peers: new Map(),    // pid -> { ver, nightVer, tile, retry }
    mids: new Map(),     // mid -> { pid, kind, media }
    queue: Promise.resolve(),
    v: null,
    meterCtx: null,
    meters: new Map(),
    meterTimer: null,
    retryTimer: null,
    phaseKey: '',
    curCols: 0,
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
    <div class="rtc-panel">
      <div class="rtc-head">
        <div class="rtc-titles"><span class="rtc-title">Videochiamata</span><span class="rtc-phase"></span></div>
        <div class="rtc-tools">
          <button data-rtc="cols-" title="Webcam più grandi" aria-label="Meno colonne">−</button>
          <button data-rtc="cols+" title="Webcam più piccole" aria-label="Più colonne">+</button>
          <button data-rtc="me" title="Mostra o nascondi la tua webcam" aria-label="La mia webcam">👤</button>
          <button data-rtc="max" title="A tutto schermo" aria-label="A tutto schermo">⛶</button>
          <button data-rtc="strip" title="Riduci in basso" aria-label="Riduci">▁</button>
        </div>
      </div>
      <div class="rtc-note"></div>
      <div class="rtc-tiles"></div>
      <div class="rtc-ctrl">
        <button data-rtc="mic" aria-label="Microfono"></button>
        <button data-rtc="cam" aria-label="Fotocamera"></button>
        <button class="rtc-open" data-rtc="win" aria-label="Apri la finestra delle webcam" title="Finestra mobile">⤢</button>
        <button class="rtc-back" data-rtc="strip">Torna al gioco</button>
      </div>
      <div class="rtc-resize" aria-hidden="true"></div>
    </div>`;
  const $panel = root.querySelector('.rtc-panel');
  const $head = root.querySelector('.rtc-head');
  const $tiles = root.querySelector('.rtc-tiles');
  const $note = root.querySelector('.rtc-note');
  const $phase = root.querySelector('.rtc-phase');
  const $join = root.querySelector('.rtc-join');
  const $joinNote = root.querySelector('.rtc-join-note');
  const btn = (k) => root.querySelector(`[data-rtc="${k}"]`);
  const finePointer = () => matchMedia('(pointer: fine)').matches;

  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-rtc]');
    if (!b) return;
    const k = b.dataset.rtc;
    if (k === 'start') start();
    else if (k === 'mic') { st.mic = !st.mic; SS('mic', st.mic); apply(); }
    else if (k === 'cam') { st.cam = !st.cam; SS('cam', st.cam); apply(); }
    else if (k === 'win') setMode('win');
    else if (k === 'max') setMode(st.mode === 'max' ? 'win' : 'max');
    else if (k === 'strip') setMode('strip');
    else if (k === 'me') { st.showMe = !st.showMe; SS('showMe', st.showMe); }
    else if (k === 'cols-' || k === 'cols+') {
      const cur = st.cols || st.curCols || 2;
      st.cols = Math.max(1, Math.min(6, cur + (k === 'cols+' ? 1 : -1)));
      SS('cols', st.cols);
    }
    paint();
  });
  speech.onChange = () => { apply(); paint(); };

  function setMode(m) {
    st.mode = m;
    SS('mode', m);
    if (m !== 'max' && document.fullscreenElement === $panel) document.exitFullscreen?.().catch(() => {});
    // sul computer "tutto schermo" usa anche lo schermo intero del browser
    if (m === 'max' && $panel.requestFullscreen && finePointer()) $panel.requestFullscreen().catch(() => {});
  }
  document.addEventListener('fullscreenchange', () => {
    // uscendo dallo schermo intero con Esc si torna alla finestra
    if (!document.fullscreenElement && st.mode === 'max' && finePointer()) { st.mode = 'win'; SS('mode', 'win'); paint(); }
  });

  // ---------- finestra mobile: si sposta dalla testata, si ridimensiona dall'angolo ----------
  function defaultWin() {
    const W = innerWidth, H = innerHeight;
    const small = W < 700;
    const w = small ? W - 16 : Math.min(480, W - 16);
    const h = small ? Math.round(H * 0.5) : Math.min(380, H - 140);
    return { x: Math.round((W - w) / 2), y: small ? 8 : 80, w, h };
  }
  function clampWin(r) {
    const W = innerWidth, H = innerHeight;
    const w = Math.max(240, Math.min(r.w, W - 8));
    const h = Math.max(260, Math.min(r.h, H - 8));
    // la testata resta sempre raggiungibile
    return { w, h, x: Math.max(80 - w, Math.min(r.x, W - 80)), y: Math.max(0, Math.min(r.y, H - 48)) };
  }
  function placeWin() {
    if (st.mode !== 'win' || st.phase !== 'live') { $panel.style.left = $panel.style.top = $panel.style.width = $panel.style.height = ''; return; }
    st.win = clampWin(st.win || defaultWin());
    Object.assign($panel.style, { left: `${st.win.x}px`, top: `${st.win.y}px`, width: `${st.win.w}px`, height: `${st.win.h}px` });
  }
  addEventListener('resize', () => { if (st.mode === 'win') placeWin(); });

  function dragger(handle, onMove, onEnd) {
    handle.addEventListener('pointerdown', (e) => {
      if (st.mode !== 'win' || e.target.closest('button')) return;
      e.preventDefault();
      handle.setPointerCapture?.(e.pointerId);
      const sx = e.clientX, sy = e.clientY, start = { ...st.win };
      const move = (ev) => { onMove(start, ev.clientX - sx, ev.clientY - sy); placeWin(); };
      const up = () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
        handle.removeEventListener('pointercancel', up);
        SS('win', st.win);
        onEnd?.();
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
      handle.addEventListener('pointercancel', up);
    });
  }
  dragger($head, (s, dx, dy) => { st.win = { ...s, x: s.x + dx, y: s.y + dy }; });
  dragger(root.querySelector('.rtc-resize'), (s, dx, dy) => { st.win = { ...s, w: s.w + dx, h: s.h + dy }; });

  // ---------- webcam: tocco = primo piano, pressione lunga + trascinamento = cambio di posto ----------
  const orderKey = () => `order:${st.v?.code || ''}`;
  function rank(pid) {
    const i = st.order.indexOf(pid);
    if (i >= 0) return i;
    const players = (st.v?.players || []).map((p) => p.id);
    return 1000 + (pid === st.v?.you ? -1 : players.indexOf(pid));
  }
  const fullOrder = () => [...st.peers.keys()].sort((a, b) => rank(a) - rank(b));
  let dragActive = false;
  // durante il trascinamento col dito la griglia non deve scorrere
  $tiles.addEventListener('touchmove', (ev) => { if (dragActive) ev.preventDefault(); }, { passive: false });

  $tiles.addEventListener('pointerdown', (e) => {
    const tile = e.target.closest('.rtc-tile');
    if (!tile || e.button > 0) return;
    const pid = tile.dataset.pid;
    const sx = e.clientX, sy = e.clientY;
    let dragging = false, moved = false;
    const startDrag = () => {
      if (st.mode === 'strip' || dragging) return;
      dragging = true;
      dragActive = true;
      tile.classList.add('dragging');
      try { tile.setPointerCapture(e.pointerId); } catch { /* */ }
      navigator.vibrate?.(10);
    };
    const timer = setTimeout(startDrag, LONG_PRESS);
    const move = (ev) => {
      const dx = ev.clientX - sx, dy = ev.clientY - sy;
      if (!dragging) {
        if (Math.hypot(dx, dy) > 8) {
          moved = true;
          clearTimeout(timer);
          if (ev.pointerType === 'mouse') startDrag(); // col mouse si trascina subito
        }
        if (!dragging) return;
      }
      ev.preventDefault();
      tile.style.transform = `translate(${dx}px, ${dy}px) scale(1.04)`;
      tile.style.pointerEvents = 'none';
      const under = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.rtc-tile');
      tile.style.pointerEvents = '';
      if (under && under !== tile && !under.classList.contains('pinned') && !tile.classList.contains('pinned')) {
        const ord = fullOrder();
        const a = ord.indexOf(pid), b = ord.indexOf(under.dataset.pid);
        if (a >= 0 && b >= 0) { ord.splice(b, 0, ord.splice(a, 1)[0]); st.order = ord; paint(); }
      }
    };
    const up = () => {
      clearTimeout(timer);
      dragActive = false;
      $tiles.removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      tile.classList.remove('dragging');
      tile.style.transform = '';
      if (dragging) { SS(orderKey(), st.order); paint(); return; }
      if (moved) return;
      // tocco semplice: primo piano (dalla barra apre la finestra con quella webcam in grande)
      if (st.mode === 'strip') { st.pin = pid; setMode('win'); }
      else st.pin = st.pin === pid ? null : pid;
      paint();
    };
    $tiles.addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  });
  // niente menu contestuale sulla pressione lunga
  $tiles.addEventListener('contextmenu', (e) => e.preventDefault());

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
      el.innerHTML = `<span class="rtc-ini"></span><video class="day" playsinline autoplay muted></video><video class="night" playsinline autoplay muted></video><span class="rtc-name"></span><span class="rtc-off" hidden>🔇</span><span class="rtc-pin" aria-hidden="true">★</span>`;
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
      track.onmute = () => paint();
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
    // iPhone: prima di aprire il microfono la sessione audio passa a "play-and-record"
    setCapture(true);
    try {
      const AUDIO = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
      // la fotocamera alla massima risoluzione che offre (fino al Full HD)
      const VIDEO = { facingMode: 'user', width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30, max: 30 } };
      const gum = async (c) => {
        try { return await navigator.mediaDevices.getUserMedia(c); } catch (e) {
          // se la sessione audio blocca ancora il microfono, si lascia scegliere al sistema e si riprova
          if (/audiosession/i.test(e?.message || '') && navigator.audioSession) { navigator.audioSession.type = 'auto'; return navigator.mediaDevices.getUserMedia(c); }
          throw e;
        }
      };
      let stream;
      try {
        stream = await gum({ audio: AUDIO, video: VIDEO });
      } catch (e) {
        if (e?.name === 'NotAllowedError') throw e;
        stream = await gum({ audio: AUDIO });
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
      const out = [];
      for (const slot of SLOTS) {
        const t = st.tracks[slot];
        if (!t) continue;
        const init = { direction: 'sendonly' };
        if (slot === 'dv') init.sendEncodings = SIMULCAST.map((e) => ({ ...e }));
        else if (t.kind === 'video') init.sendEncodings = [{ maxBitrate: 1500000, maxFramerate: 30, scaleResolutionDownBy: 1.5 }]; // notte: pochi compagni, 720p
        else init.sendEncodings = [{ maxBitrate: 48000 }];
        let tr;
        try { tr = pc.addTransceiver(t, init); } catch { delete init.sendEncodings; tr = pc.addTransceiver(t, init); }
        out.push({ slot, tr });
      }
      await pc.setLocalDescription(await pc.createOffer());
      const sdp = pc.localDescription.sdp;
      const simOk = (tr) => (tr.sender.getParameters?.().encodings || []).length > 1 && /a=simulcast:send/.test(sdp);
      const r = await request('publish', { sdp, tracks: out.map(({ slot, tr }) => ({ slot, mid: tr.mid, sim: slot === 'dv' && simOk(tr) })) });
      if (r.error) throw new Error(r.error);
      await pc.setRemoteDescription(r.answer);
      await connected(pc);
      st.phase = 'live';
      apply();
      sync();
      paint();
    } catch (e) {
      st.error = {
        NotAllowedError: 'Permesso negato per microfono o fotocamera: consentili nelle impostazioni del browser',
        NotFoundError: 'Nessun microfono o fotocamera trovati',
        NotReadableError: 'Microfono o fotocamera già in uso da un\'altra app',
      }[e?.name] || (/audiosession/i.test(e?.message || '') ? 'Il telefono non ha liberato il microfono: chiudi le altre app audio e riprova' : e?.message || 'Impossibile avviare la videochiamata');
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
    setCapture(false);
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
    if (document.fullscreenElement === $panel) document.exitFullscreen?.().catch(() => {});
    paint();
  }

  // ---------- ricezione delle tracce degli altri ----------
  async function pull(pid, kind, ver) {
    if (st.phase !== 'live' || !st.pc) return;
    const peer = tileFor(pid);
    const rid = desiredRid(pid);
    const r = await request('pull', { target: pid, kind, rid });
    const failed = r.error || (r.tracks || []).some((t) => t.error);
    if (r.error) { peer.retry++; return scheduleRetry(); }
    for (const t of r.tracks || []) if (!t.error) st.mids.set(t.mid, { pid, kind, media: t.media, sim: !!t.sim, rid });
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

  // ---------- qualità ricevuta in base alla dimensione del riquadro ----------
  // f = piena (fino a 1080p), h = metà, q = un quarto. Riquadri nascosti o app in secondo piano: q.
  function desiredRid(pid) {
    const t = st.peers.get(pid)?.tile;
    if (document.hidden || root.hidden || !t || t.el.hidden || st.mode === 'strip') return 'q';
    const px = t.el.clientHeight * (window.devicePixelRatio || 1);
    return px > 430 ? 'f' : px > 210 ? 'h' : 'q';
  }
  let layerTimer = null;
  function scheduleLayers() { clearTimeout(layerTimer); layerTimer = setTimeout(updateLayers, 350); }
  function updateLayers() {
    if (st.phase !== 'live') return;
    const layers = [];
    for (const [mid, m] of st.mids) {
      if (m.media !== 'video' || !m.sim) continue;
      const want = desiredRid(m.pid);
      if (want !== m.rid) { m.rid = want; layers.push({ mid, rid: want }); }
    }
    if (layers.length) enqueue(() => request('layer', { layers }));
  }
  document.addEventListener('visibilitychange', scheduleLayers);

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
    set(st.tracks.dv, st.cam && a.publishDay && a.dayVideo !== false);
    set(st.tracks.na, st.mic && a.publishNight);
    set(st.tracks.nv, st.cam && a.publishNight);
  }

  // ---------- impaginazione: le webcam riempiono la finestra o lo schermo ----------
  const GAP = 8;
  function bestCols(n, W, H) {
    // il numero di colonne che rende le webcam più grandi senza dover scorrere
    let best = 1, area = 0;
    for (let c = 1; c <= Math.min(Math.max(n, 1), 6); c++) {
      const r = Math.ceil(n / c);
      let tw = (W - (c - 1) * GAP) / c, th = tw * 0.75;
      const maxH = (H - (r - 1) * GAP) / r;
      if (th > maxH) { th = maxH; tw = th / 0.75; }
      if (tw * th > area + 1) { area = tw * th; best = c; }
    }
    return best;
  }
  function layout() {
    if (st.mode === 'strip' || st.phase !== 'live' || root.hidden) {
      $tiles.style.gridTemplateRows = $tiles.style.gridAutoRows = '';
      return;
    }
    const cs = getComputedStyle($tiles);
    const W = $tiles.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    let H = $tiles.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    if (W <= 0 || H <= 0) return;
    const shown = [...$tiles.children].filter((t) => !t.hidden);
    const pinned = shown.some((t) => t.classList.contains('pinned'));
    const n = shown.length - (pinned ? 1 : 0);
    if (pinned) {
      // il primo piano prende gran parte dello spazio, gli altri stanno sotto
      const ph = Math.round(Math.max(120, Math.min(W * 0.75, n ? H * 0.62 : H)));
      $tiles.style.gridTemplateRows = `${ph}px`;
      H -= ph + GAP;
    } else $tiles.style.gridTemplateRows = '';
    const cols = Math.min(st.cols || bestCols(n, W, Math.max(H, 80)), Math.max(n, 1));
    st.curCols = cols;
    const rows = Math.max(1, Math.ceil(n / cols));
    const tw = (W - (cols - 1) * GAP) / cols;
    let th = tw * 0.75;
    const fit = (H - (rows - 1) * GAP) / rows;
    if (fit > th) th = Math.min(fit, tw * 4 / 3); // allunga fino al formato verticale per riempire
    else if (!st.cols) th = Math.max(fit, tw * 0.56); // con le colonne automatiche si evita di scorrere
    $tiles.style.setProperty('--cols', cols);
    $tiles.style.gridAutoRows = `${Math.max(56, Math.floor(th))}px`;
  }
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { layout(); scheduleLayers(); }).observe($tiles);

  // ---------- disegno ----------
  function paint() {
    const v = st.v;
    const enabled = !!(v?.settings?.video && v.rtcReady && v.you && v.phase?.type !== 'closed');
    const a = v?.rtc || {};
    // di notte si vede solo il branco: i lupi tra loro (e il lupo solo, se il master lo guarda), il master li guarda
    const nightGroup = !!(a.publishNight || (a.watchNight && (a.nightPeers || []).length));
    const visible = enabled && (a.showDay !== false || nightGroup);
    const live = st.phase === 'live';
    const mode = live ? st.mode : 'strip';
    root.hidden = !visible;
    root.dataset.mode = mode;
    document.body.classList.toggle('rtc-on', visible);
    document.body.classList.toggle('rtc-strip', visible && mode === 'strip');
    if (!visible) return;
    $join.hidden = live;
    $panel.hidden = !live;
    if (!live) {
      btn('start').disabled = st.phase === 'starting';
      btn('start').textContent = st.phase === 'starting' ? 'Collegamento…' : '📷 Entra in videochiamata';
      $joinNote.textContent = st.phase === 'error' && st.error ? st.error : 'Webcam e microfono per giocare a distanza';
      return;
    }
    placeWin();
    btn('mic').textContent = st.mic ? '🎙️' : '🔇';
    btn('mic').classList.toggle('off', !st.mic);
    btn('cam').textContent = st.cam ? '📷' : '🚫';
    btn('cam').classList.toggle('off', !st.cam);
    btn('me').classList.toggle('off', !st.showMe);
    btn('max').textContent = st.mode === 'max' ? '❐' : '⛶';
    btn('max').title = st.mode === 'max' ? 'Finestra mobile' : 'A tutto schermo';

    // fase e timer della partita, per chi tiene le webcam grandi
    const t = title?.(v);
    const phaseKey = `${t?.title}|${v.paused}|${v.phase.endsAt}`;
    if (phaseKey !== st.phaseKey && (st.phaseKey = phaseKey)) $phase.textContent = '';
    if (t?.title && !$phase.firstChild) {
      $phase.append(t.title);
      if (v.paused) $phase.append(' · in pausa');
      else if (v.phase.endsAt) {
        const tm = document.createElement('span');
        tm.className = 'rtc-timer';
        tm.dataset.ends = v.phase.endsAt;
        $phase.append(' · ', tm);
      }
    }

    const type = v.phase.type;
    const open = type === 'lobby' || type === 'end';
    const shown = new Set();
    if (nightGroup) {
      // di notte si vede solo il branco, con le tracce segrete
      if (a.publishNight) shown.add(v.you);
      for (const pid of a.nightPeers) shown.add(pid);
      const watched = v.players.some((p) => p.isMaster);
      $note.textContent = a.watchNight ? 'Guardi i lupi: loro non vedono te'
        : a.nightPeers.length ? `Solo il branco vi vede e vi sente${watched ? ' (e il master vi guarda)' : ''}`
          : 'Il master ti guarda: scegli la vittima';
    } else {
      for (const p of v.players) if (open || p.alive || p.isMaster) shown.add(p.id);
      const me = v.players.find((p) => p.id === v.you);
      $note.textContent = !a.publishDay && me && !me.alive ? 'Sei uno spirito: guardi e ascolti in silenzio' : speech.active && st.mic ? 'Parla il master…' : '';
    }
    if (!st.showMe && mode !== 'strip' && !nightGroup) shown.delete(v.you);
    $note.hidden = !$note.textContent;
    if (st.pin && !shown.has(st.pin)) st.pin = null;
    const order = fullOrder();
    for (const [pid, peer] of st.peers) {
      if (!peer.tile) continue;
      const t2 = peer.tile;
      const show = shown.has(pid);
      t2.el.hidden = !show;
      if (!show) continue;
      const p = info(pid) || { name: '?', initial: '?', color: '#22385A' };
      const pinned = pid === st.pin && mode !== 'strip';
      t2.el.style.order = pinned ? -1 : order.indexOf(pid);
      t2.el.classList.toggle('pinned', pinned);
      t2.el.style.setProperty('--c', p.color);
      t2.el.querySelector('.rtc-name').textContent = pid === v.you ? 'Tu' : p.name;
      t2.el.querySelector('.rtc-ini').textContent = p.initial;
      const vid = nightGroup ? t2.nvideo : t2.dvideo;
      t2.dvideo.hidden = nightGroup;
      t2.nvideo.hidden = !nightGroup;
      const isMe = pid === v.you;
      const track = vid.srcObject?.getVideoTracks?.()[0];
      const camOn = isMe ? st.cam && (nightGroup ? a.publishNight : a.publishDay && a.dayVideo !== false) && !!st.tracks.dv : !!track && !track.muted && vid.readyState >= 2;
      t2.el.classList.toggle('novideo', !camOn);
      if (isMe) t2.el.querySelector('.rtc-off').hidden = st.mic && (nightGroup ? a.publishNight : a.publishDay);
    }
    layout();
    scheduleLayers();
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
      const roomChanged = st.v?.code !== v?.code;
      st.v = v;
      if (roomChanged) { st.order = LS(orderKey(), []); st.pin = null; }
      if (!v?.settings?.video || !v.rtcReady) { if (st.phase !== 'off') stop(); paint(); return; }
      apply();
      sync();
      paint();
    },
    get live() { return st.phase === 'live'; },
    stop,
  };
}
