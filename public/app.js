import { ROLES, SPECIAL_ORDER, MIN_PLAYERS, MAX_PLAYERS } from './engine/roles.js';
import { STEP_LABEL, STYLES, lineText } from './engine/voice.js';
import * as audio from './audio.js';
import { cardFront, cardBack, roleThumb, roleTeam, preloadCards, cardImage, cardSrcset, miniOf, GHOST_IMAGE, NARRATOR_IMAGE, BACK_IMAGE, TEAM_COLORS } from './cards.js';
import { createRtc } from './rtc.js';
import { createFlipCard } from './flipcard.js';
import { ICON } from './icons.js';
import morphdom from './vendor/morphdom.mjs';

const $app = document.getElementById('app');
// colori "gioiello" per gli avatar: rubino, smeraldo, zaffiro, ambra, ametista, terra di Siena, ottanio…
const AV = ['#9B2D3A', '#2F7A5B', '#2E4F8F', '#B07D24', '#6B4A9A', '#A0522D', '#2C7C86', '#8E4A6E', '#5E7A2E', '#C06A2B', '#3D5BA8', '#7A3B2A'];

const st = {
  code: codeFromPath(), tv: isTvPath(), tvPair: isTvPairPath(), ws: null, v: null, offset: 0, conn: 'off', lastCue: null,
  revealed: false, sel: null, carcere: null, sheet: null, fatal: null, needName: false, canRejoin: false, pin: null,
  name: localStorage.getItem('lupus:name') || '', phaseKey: '', wake: null, backoff: 500, settingsOpen: false, tutorial: null,
  mtab: 'fase', qrBig: false,
};

// ---------- utilità ----------
function codeFromPath() {
  const m = location.pathname.match(/^\/([A-Za-z]{4})(\/tv)?\/?$/);
  return m ? m[1].toUpperCase() : null;
}
function isTvPath() { return /^\/[A-Za-z]{4}\/tv\/?$/.test(location.pathname); }
function isTvPairPath() { return /^\/tv\/?$/.test(location.pathname); }
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nowS = () => Date.now() + st.offset;
const P = (id) => st.v?.players.find((p) => p.id === id);
const nameOf = (id) => esc(P(id)?.name || '?');
const roomLink = () => `${location.origin}/${st.code}`;
function tokenFor(code) {
  const k = `lupus:token:${code}`;
  let t = localStorage.getItem(k);
  if (!t) {
    const b = crypto.getRandomValues(new Uint8Array(16));
    t = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(k, t);
  }
  return t;
}
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2800);
}
const haptic = (ms = 12) => { try { navigator.vibrate?.(ms); } catch { /* */ } };
function av(p, size = 46) {
  if (!p) return '';
  const initial = esc((p.name || '?').trim().charAt(0).toUpperCase());
  return `<span class="av" style="--av:${AV[p.avatar % AV.length]};width:${size}px;height:${size}px;font-size:${Math.round(size * 0.46)}px">${initial}</span>`;
}
function fmt(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
const isHuman = () => st.v?.settings?.master === 'umano';
const canControl = () => !!st.v && (st.v.isHost || (isHuman() && st.v.isMaster));

// ---------- chi fa la voce ----------
// Lo schermo condiviso se c'è; altrimenti il master in persona o l'host. In videochiamata tutti.
// Ognuno può cambiarlo per questa stanza dal menu Audio.
const amKey = () => `lupus:am:${st.code}`;
function amOverride() { try { const x = localStorage.getItem(amKey()); return x == null ? null : x === '1'; } catch { return null; } }
function isAudioMaster() {
  if (st.tv) return audio.prefs.masterTv ?? true;
  const o = amOverride();
  if (o != null) return o;
  const v = st.v;
  if (!v) return false;
  if (v.settings?.video) return true;
  if (v.tvCount) return false;
  if (isHuman()) return v.players.some((p) => p.isMaster) ? !!v.isMaster : v.players.find((p) => p.id === v.settings.masterPid) ? v.settings.masterPid === v.you : !!v.isHost;
  return !!v.isHost;
}
const voiceOn = () => !isHuman() || !!st.v?.settings?.masterVoice;

// ---------- videochiamata ----------
const rtcPending = new Map();
let rtcSeq = 0;
function rtcRequest(op, data = {}) {
  return new Promise((resolve) => {
    if (!st.ws || st.ws.readyState !== 1) return resolve({ error: 'Non connesso' });
    const id = ++rtcSeq;
    const timer = setTimeout(() => { rtcPending.delete(id); resolve({ error: 'Il server non risponde' }); }, 20000);
    rtcPending.set(id, (m) => { clearTimeout(timer); rtcPending.delete(id); resolve(m); });
    st.ws.send(JSON.stringify({ t: 'rtc', id, op, ...data }));
  });
}
let rtc = null;
function rtcUpdate(v) {
  if (st.tv) return;
  if (!rtc && v?.settings?.video && v.rtcReady) {
    rtc = createRtc({
      request: rtcRequest,
      toast,
      title: phaseTitle,
      info: (pid) => { const p = P(pid); return p ? { name: p.name, initial: (p.name || '?').trim().charAt(0).toUpperCase(), color: AV[p.avatar % AV.length] } : null; },
    });
  }
  rtc?.update(v);
}

// ---------- connessione ----------
function connect() {
  if (!st.code) return;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws/${st.code}`);
  st.ws = ws; st.conn = 'connecting';
  ws.onopen = () => {
    st.conn = 'on'; st.backoff = 500;
    if (st.tv) ws.send(JSON.stringify({ t: 'hello', tv: true }));
    else ws.send(JSON.stringify({ t: 'hello', token: tokenFor(st.code), name: st.name, pin: st.pin || undefined }));
  };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'state') { st.offset = m.serverNow - Date.now(); st.pin = null; st.canRejoin = false; onState(m.v); }
    else if (m.t === 'rtc') rtcPending.get(m.id)?.(m);
    else if (m.t === 'closed') roomClosed();
    else if (m.t === 'error') {
      if (m.fatal) {
        st.fatal = m.error; st.canRejoin = !!m.canRejoin; st.needName = !st.canRejoin && /nome/i.test(m.error);
        ws.onclose = null; ws.close(); render();
      } else toast(m.error);
    }
  };
  ws.onclose = () => {
    st.conn = 'off'; render();
    if (!st.fatal && !st.closedRoom) setTimeout(connect, (st.backoff = Math.min(st.backoff * 2, 8000)));
  };
}
setInterval(() => { if (st.ws?.readyState === 1) st.ws.send('{"t":"ping"}'); }, 25000);
const send = (a) => {
  if (st.ws?.readyState !== 1) { toast('Connessione in corso…'); return false; }
  st.ws.send(JSON.stringify({ t: 'act', a }));
  return true;
};

function onState(v) {
  st.v = v;
  const ph = v.phase;
  const key = `${ph.type}|${ph.step?.key || ''}|${ph.stage || ''}|${v.night}|${v.day}`;
  if (key !== st.phaseKey) {
    st.phaseKey = key; st.sel = null; st.carcere = null; st.decoySel = null; st.decoyDone = false;
    if (st.card && ph.type !== 'reveal') st.card.hide(true);
    if (st.sheet?.startsWith('player:') && ph.type !== 'lobby') st.sheet = null;
  }
  if (v.me?.role && st.preloaded !== v.me.role) { preloadCards([v.me.role]); st.preloaded = v.me.role; }

  // voce ed effetti: solo il dispositivo che fa la voce, solo i cue nuovi
  const maxSeq = v.cues.length ? v.cues[v.cues.length - 1].seq : 0;
  const am = isAudioMaster();
  if (st.lastCue == null) st.lastCue = maxSeq;
  else if (maxSeq > st.lastCue) {
    for (const c of v.cues) if (c.seq > st.lastCue && am) playCue(c);
    st.lastCue = maxSeq;
  }
  if (am) {
    if (ph.type === 'night') audio.setAmbience('night');
    else if (ph.type === 'lobby' || ph.type === 'closed') audio.setAmbience(null);
    else audio.setAmbience('day');
    if (voiceOn()) audio.preloadVoice(v.settings.voiceStyle);
  } else audio.setAmbience(null);

  // anti-sbirciata: di notte vibrano tutti i telefoni dei vivi a ogni turno (la vibrazione non tradisce chi agisce)
  const stepKey = ph.type === 'night' && ph.stage === 'act' ? `${v.night}|${ph.stepIndex}` : null;
  if (stepKey && stepKey !== st.lastVibStep && v.settings.antiPeek && v.me?.alive) haptic([90, 60, 90]);
  st.lastVibStep = stepKey;
  if (ph.type !== 'lobby') keepAwake();
  render();
  rtcUpdate(v);
}

function roomClosed() {
  st.closedRoom = true;
  if (st.ws) { st.ws.onclose = null; try { st.ws.close(); } catch { /* */ } }
  localStorage.removeItem(`lupus:token:${st.code}`);
  audio.stopVoice(); audio.setAmbience(null);
  rtc?.stop();
  st.sheet = null; st.v = null;
  render();
}

function playCue(c) {
  if (c.key === 'notte') audio.fx('chime');
  if (c.key === 'step:lupi:apri') audio.fx('howl');
  if (c.key.startsWith('alba')) audio.fx('bell');
  if (c.key === 'voto1' || c.key === 'voto2') audio.fx('drum');
  if (c.key === 'rogo') audio.fx('fire');
  if (c.key.startsWith('fine')) audio.fx('bell');
  if (voiceOn()) audio.say({ ...c, clockOffset: st.offset }, st.v?.settings?.voiceStyle || 'classico');
}

async function keepAwake() {
  if (st.wake || !('wakeLock' in navigator)) return;
  try {
    st.wake = await navigator.wakeLock.request('screen');
    st.wake.addEventListener('release', () => { st.wake = null; });
  } catch { /* */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && st.v && st.v.phase.type !== 'lobby') keepAwake(); });

// ---------- abbinamento TV (pagina /tv) ----------
function startPairing() {
  if (!st.tvPair) return;
  const code = String(1000 + Math.floor(Math.random() * 9000));
  st.pairCode = code; st.pairReady = false; render();
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws/tv/${code}`);
  st.pairWs = ws;
  let opened = false;
  ws.onopen = () => { opened = true; st.pairReady = true; render(); };
  ws.onmessage = (e) => {
    if (e.data === 'pong') return;
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.t === 'go' && /^[A-Z]{4}$/.test(m.room)) {
      ws.onclose = null; ws.close(); st.pairWs = null;
      history.pushState({}, '', `/${m.room}/tv`);
      st.tvPair = false; st.tv = true; st.code = m.room; st.v = null; st.fatal = null; st.lastCue = null;
      render(); connect();
    }
  };
  ws.onclose = () => { if (st.tvPair && st.pairWs === ws) setTimeout(startPairing, opened ? 1500 : 600); };
}
setInterval(() => { if (st.pairWs?.readyState === 1) st.pairWs.send('ping'); }, 25000);

// ---------- render ----------
// Il DOM viene aggiornato a differenze (morphdom): i pulsanti restano gli stessi tra un aggiornamento
// e l'altro, così un tocco non si perde mentre gli altri votano o si dichiarano pronti.
function paint(html) {
  morphdom($app, `<main id="app">${html}</main>`, {
    childrenOnly: true,
    getNodeKey: (n) => (n.nodeType === 1 ? n.getAttribute('data-key') || n.id || undefined : undefined),
    onBeforeElUpdated(from, to) {
      if (from.isEqualNode(to)) return false;
      if (from.tagName === 'DETAILS' && from.open) to.setAttribute('open', '');
      // quello che l'utente sta scrivendo non si tocca
      if (from.tagName === 'INPUT' && from.type !== 'checkbox') { to.value = from.value; to.setAttribute('value', from.value); }
      return true;
    },
    onBeforeElChildrenUpdated: (from) => !from.hasAttribute('data-keep'),
  });
}

function render() {
  const v = st.v;
  const nightUI = !!v && v.phase.type === 'night';
  const ph = v?.phase?.type || (st.code ? 'wait' : st.tvPair ? 'tvpair' : 'home');
  document.body.classList.toggle('night', nightUI);
  document.body.classList.toggle('tv', !!(st.tv || st.tvPair));
  document.body.classList.toggle('master', !!(v?.isMaster && v.phase.type !== 'lobby'));
  document.body.dataset.phase = ph;
  document.querySelector('meta[name=theme-color]').content = nightUI ? '#0B1630' : '#F1E3C4';
  if (st.tvPair) { paint(tvPairView()); return; }
  if (!st.code) { paint(homeView() + galleryView() + tutorialView()); mountGallery(); return; }
  if (st.tv && !st.closedRoom) { paint(tvView()); drawQr(); tickTimers(); return; }
  if (st.closedRoom) {
    paint(`<div class="big-center">${logoImg()}<h2>La stanza è stata chiusa</h2><p class="muted">L'host ha chiuso la stanza ${esc(st.code)}.</p>
      <button class="btn-primary btn-block" data-a="home">Torna all'inizio</button></div>`);
    return;
  }
  if (st.fatal || st.needName) { paint(joinView()); return; }
  if (!v) { paint(`<div class="big-center">${logoImg()}<p class="muted">Mi collego al villaggio…</p></div>`); return; }
  let body;
  if (v.isMaster && v.phase.type !== 'lobby' && v.phase.type !== 'end') body = masterConsole();
  else body = ({
    lobby: lobbyView, reveal: revealView, night: nightView, dawn: dawnView, discussion: discussionView,
    vote1: vote1View, defense: defenseView, vote2: vote2View, execution: executionView, end: endView,
  }[v.phase.type] || (() => ''))();
  if (v.paused) body = `<div class="is-paused" aria-hidden="true">${body}</div>`;
  paint(header() + `<div class="phase-body enter" data-key="ph:${esc(st.phaseKey)}:${v.isMaster ? st.mtab : ''}" data-ph="${v.phase.type}">${body}</div>`
    + cta() + dock() + sheet() + qrOverlay() + galleryView() + tutorialView());
  mountCard();
  mountGallery();
  drawQr();
  tickTimers();
}

function logoImg() {
  return `<img class="hero" src="${BACK_IMAGE}" srcset="${cardSrcset(BACK_IMAGE)}" sizes="150px" alt="" width="150" height="225">`;
}

// ventaglio di carte per la pagina iniziale
function heroFan() {
  const cards = ['/carte/mini/veggente.webp', '/carte/mini/lupo.webp', '/carte/mini/retro.webp', '/carte/mini/prostituta.webp', '/carte/mini/medium.webp'];
  return `<div class="fan" aria-hidden="true">${cards.map((src, i) => `<img src="${src}" alt="" style="--i:${i - 2}" decoding="async" width="240" height="360">`).join('')}</div>`;
}

function divider() {
  return '<div class="divider" aria-hidden="true"><svg viewBox="0 0 240 20"><path d="M4 10 H92 M148 10 H236" stroke="currentColor" stroke-width="1.2"/><path d="M92 10 q14 -12 28 0 q14 12 28 0" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="120" cy="10" r="3.2" fill="currentColor"/><circle cx="100" cy="10" r="1.6" fill="currentColor"/><circle cx="140" cy="10" r="1.6" fill="currentColor"/></svg></div>';
}

const PHASE_TITLE = {
  lobby: 'Il villaggio si riunisce', reveal: 'La tua carta', night: 'Notte', dawn: 'Alba', discussion: 'Il dibattito',
  vote1: 'Prima votazione', defense: 'I sospettati', vote2: 'Il rogo', execution: 'Il rogo', end: 'Fine della partita',
};

function phaseTitle(v) {
  const ph = v.phase;
  if (ph.type === 'night') return { title: `Notte ${v.night}`, sub: st.tv ? (ph.step ? `Si sveglia: ${ph.step.label}` : 'Il villaggio dorme') : '' };
  if (['discussion', 'vote1', 'defense', 'vote2', 'execution'].includes(ph.type)) return { title: PHASE_TITLE[ph.type], sub: `Giorno ${v.day}` };
  if (ph.type === 'dawn') return { title: 'Alba', sub: `Giorno ${v.day + 1}` };
  if (ph.type === 'reveal' && v.isMaster) return { title: 'Le carte', sub: '' };
  return { title: PHASE_TITLE[ph.type] || '', sub: '' };
}

function header() {
  const v = st.v; const ph = v.phase;
  const { title, sub } = phaseTitle(v);
  let timer = '';
  if (v.paused) timer = v.phase.pausedLeft != null ? `<span class="timer paused" title="In pausa">${fmt(v.phase.pausedLeft)}</span>` : `<span class="timer paused">${ICON.pause}</span>`;
  else if (ph.endsAt) timer = `<span class="timer" data-ends="${ph.endsAt}"></span>`;
  const dot = `<span class="status-dot ${st.conn === 'on' ? '' : 'off'}" title="${st.conn === 'on' ? 'Connesso' : 'Riconnessione…'}"></span>`;
  const me = v.me && !v.isMaster ? `${av(P(v.you), 30)}` : v.isMaster ? `<span class="role-pill">${ICON.mask} Master</span>` : '';
  return `<header class="top">
    <div class="top-row">${me}<span class="room"><span class="lbl">Stanza</span> <b>${esc(v.code)}</b> ${dot}</span>${sub ? `<span class="sub">${esc(sub)}</span>` : ''}${timer}</div>
    <div class="ribbon ${title.length > 16 ? 'long' : ''}"><span>${esc(title)}</span></div>
    ${hostStrip()}${audioLockBanner()}${v.paused ? pausedBanner() : ''}${v.hostAway && !v.isHost && v.you && !v.isMaster ? hostAwayBanner() : ''}
  </header>`;
}

function hostStrip() {
  const v = st.v; const t = v.phase.type;
  if (!canControl() || ['lobby', 'end'].includes(t)) return '';
  const b = [];
  b.push(v.paused ? `<button class="chipbtn on" data-a="resume">${ICON.play} Riprendi</button>` : `<button class="chipbtn" data-a="pause">${ICON.pause} Pausa</button>`);
  if (!v.paused && ['reveal', 'discussion', 'defense', 'vote1', 'vote2'].includes(t)) b.push(`<button class="chipbtn" data-a="extend">${ICON.plus} 1 min</button>`);
  if (!v.paused && !isHuman() && ['reveal', 'dawn', 'discussion', 'defense', 'execution'].includes(t)) b.push(`<button class="chipbtn" data-a="avanti">${ICON.next} Avanti</button>`);
  b.push(`<button class="chipbtn" data-a="sheet" data-s="game" aria-label="Altri comandi">${ICON.dots}</button>`);
  return `<div class="host-strip">${b.join('')}</div>`;
}

function audioLockBanner() {
  if (!isAudioMaster() || audio.isUnlocked() || st.v?.phase.type === 'lobby') return '';
  return `<button class="notice audio-lock" data-a="unlockAudio">${ICON.sound}<span><b>Tocca qui per attivare la voce</b><br><span class="muted">Questo telefono fa da narratore</span></span></button>`;
}

function pausedBanner() {
  return `<div class="notice pause"><b>Partita in pausa</b><span class="muted">Il tempo è fermo${canControl() ? '' : ': riprende quando l\'host lo decide'}.</span></div>`;
}

// compare solo se l'host resta scollegato per più di 30 secondi (un telefono che si blocca non conta)
function hostAwayBanner() {
  const since = st.v.hostOffSince ?? 0;
  return `<div class="notice" data-away-since="${since}" ${nowS() - since < 30000 ? 'hidden' : ''}><span>L'host si è scollegato.</span><button class="btn-small btn-ghost" data-a="claimhost">Diventa tu l'host</button></div>`;
}

function dockBtn(a, icon, label, extra = '') {
  return `<button class="dk" data-a="${a}" ${extra}>${icon}<span>${label}</span></button>`;
}

function dock() {
  const v = st.v;
  const lobby = v.phase.type === 'lobby';
  const inGame = !lobby && v.me;
  const btns = [];
  if (inGame) btns.push(dockBtn('sheet', ICON.card, 'Carta', 'data-s="card"'));
  if (inGame) btns.push(dockBtn('sheet', ICON.book, `Diario${v.me.notes.length ? ` <i class="badge">${v.me.notes.length}</i>` : ''}`, 'data-s="diary"'));
  if (lobby) btns.push(dockBtn('sheet', ICON.tv, v.tvCount ? 'TV ✓' : 'TV', 'data-s="tv"'));
  btns.push(dockBtn('sheet', isAudioMaster() ? ICON.sound : ICON.mute, isAudioMaster() ? 'Voce: qui' : 'Audio', 'data-s="audio"'));
  if (lobby || v.isMaster) btns.push(dockBtn('gallery', ICON.cards, 'Carte'));
  if (lobby) btns.push(dockBtn('tutorial', ICON.help, 'Regole'));
  if (!lobby && canControl()) btns.push(dockBtn('sheet', ICON.gear, 'Partita', 'data-s="game"'));
  return `<nav class="dock">${btns.join('')}</nav>`;
}

// azione principale della fase, sempre a portata di pollice sopra la barra in basso
function cta() {
  const v = st.v; const ph = v.phase; const t = ph.type;
  let inner = '';
  if (v.paused) return '';
  if (v.isMaster && t !== 'lobby' && t !== 'end') {
    inner = `<button class="btn-primary btn-block big" data-a="avanti">${ICON.next}<span>${esc(masterNext(v))}</span></button>`;
  } else if (t === 'lobby' && v.isHost) {
    const gamers = v.players.length - (isHuman() ? 1 : 0);
    const ok = gamers >= MIN_PLAYERS;
    inner = `<button class="btn-primary btn-block big" data-a="start" ${ok ? '' : 'disabled'}>${ICON.play}<span>${ok ? `Inizia la partita · ${gamers} giocatori` : `Servono almeno ${MIN_PLAYERS} giocatori`}</span></button>`;
  } else if (t === 'reveal' && v.me) {
    inner = ph.iAmReady ? `<div class="cta-note">${ICON.check} Fatto · ${ph.readyCount} su ${ph.total} pronti</div>`
      : `<button class="btn-primary btn-block big" data-a="ready">${ICON.check}<span>Ho visto la mia carta</span></button>`;
  } else if (t === 'night' && ph.action) {
    const a = ph.action;
    const done = a.mine && a.step !== 'lupi' && a.step !== 'amanti';
    if (!done && a.kind === 'target') {
      const sel = st.sel ?? a.mine?.target ?? null;
      const changing = a.step === 'lupi' && a.mine && !a.mine.pass && sel === a.mine.target;
      inner = changing ? `<div class="cta-note">${ICON.wolf} Hai scelto ${nameOf(sel)}: tocca un altro nome per cambiare</div>`
        : `<button class="btn-primary btn-block big" data-a="confirmTarget" ${sel ? '' : 'disabled'}>${ICON.check}<span>${sel ? `Conferma: ${nameOf(sel)}` : 'Tocca un nome'}</span></button>`;
    } else if (!done && a.kind === 'carcere' && (!a.prisoner || st.carcere === 'sostituisci')) {
      inner = `<button class="btn-primary btn-block big" data-a="confirmCarcere" data-op="${a.prisoner ? 'sostituisci' : 'imprigiona'}" ${st.sel ? '' : 'disabled'}>${ICON.check}<span>${st.sel ? `Conferma: ${nameOf(st.sel)}` : 'Tocca un nome'}</span></button>`;
    }
  } else if (t === 'discussion' && v.me?.alive) {
    inner = `<button class="${ph.iAmReady ? 'btn-mint' : 'btn-primary'} btn-block big" data-a="ready">${ICON.vote}<span>${ph.iAmReady ? `Pronto a votare ✓ · ${ph.readyCount}/${ph.aliveCount}` : 'Sono pronto a votare'}</span></button>`;
  } else if (t === 'defense' && ph.nominees.includes(v.you) && !ph.iAmReady) {
    inner = `<button class="btn-primary btn-block big" data-a="ready">${ICON.check}<span>Ho finito di parlare</span></button>`;
  } else if (t === 'end' && v.isHost) {
    inner = `<button class="btn-primary btn-block big" data-a="newgame">${ICON.play}<span>Nuova partita, stessi giocatori</span></button>`;
  }
  return inner ? `<div class="cta">${inner}</div>` : '';
}

// ---------- home / ingresso ----------
function homeView() {
  return `<div class="logo home-hero">${heroFan()}<h1>Lupus in Fabula</h1>${divider()}<div class="subtitle">Il villaggio di Tabula ti aspetta</div></div>
  <div class="panel stack">
    <div><label class="field" for="nm">Il tuo nome</label><input id="nm" type="text" maxlength="18" autocomplete="nickname" value="${esc(st.name)}" placeholder="Come ti chiamano gli amici"></div>
    <button class="btn-primary btn-block big" data-a="create">${ICON.crown}<span>Crea una stanza</span></button>
  </div>
  <div class="or"><span>oppure</span></div>
  <div class="panel stack">
    <div><label class="field" for="cd">Hai un codice?</label><input id="cd" class="code" type="text" maxlength="4" autocapitalize="characters" autocomplete="off" placeholder="ABCD"></div>
    <button class="btn-mint btn-block" data-a="enter">Entra nella stanza</button>
  </div>
  <div class="spacer"></div>
  <div class="tiles3">
    <button class="tile" data-a="tutorial">${ICON.help}<span>Come si gioca</span></button>
    <button class="tile" data-a="gallery">${ICON.cards}<span>Le carte</span></button>
    <button class="tile" data-a="tvMode">${ICON.tv}<span>Usa come TV</span></button>
  </div>
  <p class="muted center small" style="margin-top:16px">Da ${MIN_PLAYERS} a ${MAX_PLAYERS} giocatori (consigliati almeno 6), ognuno col proprio telefono. Nessuna registrazione.</p>`;
}

function joinView() {
  if (st.canRejoin) {
    return `<div class="logo">${logoImg()}<h2>Stanza ${esc(st.code)}</h2></div>
    <div class="panel stack">
      <p class="center error-text">${esc(st.fatal)}</p>
      <p class="center">Eri già al tavolo e hai cambiato telefono? Rientra con il tuo nome e il <b>PIN</b> che trovi sotto la tua carta.</p>
      <div><label class="field" for="nm">Il tuo nome</label><input id="nm" type="text" maxlength="18" value="${esc(st.name)}" placeholder="Il tuo nome"></div>
      <div><label class="field" for="pin">PIN</label><input id="pin" class="code" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="4" placeholder="0000" autocomplete="off"></div>
      <button class="btn-primary btn-block" data-a="rejoin">Rientra in partita</button>
      <button class="btn-ghost btn-block" data-a="home">Torna all'inizio</button>
    </div>`;
  }
  const fatalOnly = st.fatal && !st.needName;
  return `<div class="logo">${logoImg()}<h2>Stanza ${esc(st.code)}</h2><p class="muted">Ti hanno invitato a Lupus in Fabula</p></div>
  <div class="panel stack">
    ${st.fatal ? `<p class="center error-text">${esc(st.fatal)}</p>` : ''}
    ${fatalOnly ? '' : `<div><label class="field" for="nm">Il tuo nome</label><input id="nm" type="text" maxlength="18" value="${esc(st.name)}" placeholder="Come ti chiamano gli amici" autocomplete="nickname"></div>
    <button class="btn-primary btn-block big" data-a="join">${ICON.users}<span>Entra nel villaggio</span></button>`}
    <button class="btn-ghost btn-block" data-a="home">Torna all'inizio</button>
  </div>`;
}

// ---------- lobby ----------
function waText() {
  const me = P(st.v.you)?.name;
  return `🐺 ${me ? `${me} ti invita` : 'Sei invitato'} a giocare a Lupus in Fabula!\nEntra nel villaggio, stanza ${st.code}:\n${roomLink()}`;
}

function inviteCard() {
  const v = st.v;
  const wa = `https://wa.me/?text=${encodeURIComponent(waText())}`;
  return `<div class="panel invite">
    <div class="invite-top">
      <button class="qr-mini" data-a="qrBig" aria-label="Ingrandisci il codice QR"><div class="qr" id="qr" data-keep data-qr="${esc(roomLink())}"></div></button>
      <div class="invite-code"><div class="muted small">Codice stanza</div><div class="room-code">${esc(v.code)}</div><div class="muted small">Tocca il QR per ingrandirlo</div></div>
    </div>
    <div class="row2">
      <a class="btn btn-wa" href="${esc(wa)}" target="_blank" rel="noopener">${ICON.whatsapp}<span>WhatsApp</span></a>
      <button class="btn btn-ghost" data-a="share">${ICON.share}<span>Condividi</span></button>
    </div>
    <button class="btn btn-ghost btn-block tvbtn ${v.tvCount ? 'on' : ''}" data-a="sheet" data-s="tv">${ICON.tv}<span>${v.tvCount ? 'TV collegata ✓' : 'Collega la TV'}</span></button>
  </div>`;
}

function lobbyView() {
  const v = st.v; const s = v.settings;
  const masterId = isHuman() ? (P(s.masterPid) ? s.masterPid : v.players.find((p) => p.isHost)?.id) : null;
  const deck = Object.entries(v.deckPreview || {}).map(([r, n]) => `<span class="chip ${roleTeam(r)}">${n > 1 ? `${n}× ` : ''}${esc(ROLES[r].name)}</span>`).join('');
  let html = inviteCard() + '<div class="spacer"></div>';
  html += `<div class="panel"><h3>${ICON.users} Al tavolo (${v.players.length})</h3><div class="players">${v.players.map((p) => {
    const tag = p.id === masterId ? `<span class="tag master">${ICON.mask} master</span>` : p.isHost ? `<span class="tag">${ICON.crown} host</span>` : '';
    const btn = v.isHost && p.id !== v.you;
    return `<${btn ? `button data-a="sheet" data-s="player:${p.id}"` : 'div'} class="pl ${p.connected ? '' : 'off'}">${tag}${av(p)}<span class="nm">${esc(p.name)}${p.id === v.you ? ' (tu)' : ''}</span></${btn ? 'button' : 'div'}>`;
  }).join('')}</div>
    ${v.isHost && v.players.length > 1 ? '<p class="muted center small">Tocca un giocatore per farlo host, master o per espellerlo.</p>' : ''}
    ${v.pin ? `<p class="pin-line">Il tuo PIN: <b>${esc(v.pin)}</b> <span class="muted">· ti serve solo se cambi telefono</span></p>` : ''}</div>`;
  html += '<div class="spacer"></div>' + (v.isHost ? settingsPanel(s) : settingsSummaryCard(s));
  html += `<div class="spacer"></div><div class="panel"><h3>${ICON.cards} Il mazzo</h3><div class="deck">${deck || '<span class="muted">Servono giocatori</span>'}</div>
    <p class="muted small center">${s.mode === 'estesa' ? 'Le figure si aggiungono in automatico in base al numero di giocatori.' : s.mode === 'base' ? 'Solo carte base: lupi, veggente, prostituta, medium e contadini.' : 'Scegli tu lupi e figure speciali.'}</p></div>`;
  html += statsPanel();
  if (v.isHost) html += `<div class="spacer"></div>${closeRoomBlock()}`;
  else html += `<div class="spacer"></div><div class="panel center"><p>In attesa che l'host avvii la partita…</p><p class="muted small">Tieni il telefono a portata di mano${s.antiPeek ? ': di notte vibrerà a ogni turno' : ''}.</p></div>`;
  return html;
}

function seg(name, value, opts, action = 'set') {
  return `<div class="seg">${opts.map(([val, label]) => `<button class="${String(value) === String(val) ? 'on' : ''}" data-a="${action}" data-k="${name}" data-v="${val}">${label}</button>`).join('')}</div>`;
}

function settingsSummary(s) {
  const masterName = isHuman() ? (P(s.masterPid)?.name || st.v.players.find((p) => p.isHost)?.name || '') : '';
  return [{ base: 'Base', estesa: 'Estesa', personalizzata: 'Su misura' }[s.mode],
    isHuman() ? `master: ${masterName}` : 'master virtuale', s.votePublic ? 'voti palesi' : 'voti segreti',
    s.antiPeek ? 'notte anti-sbirciata' : '', s.video ? 'videochiamata' : '',
    `dibattito ${fmt(s.discussionSec * 1000)}`].filter(Boolean);
}

function settingsSummaryCard(s) {
  return `<div class="panel"><h3>${ICON.gear} La partita</h3><div class="deck">${settingsSummary(s).map((x) => `<span class="chip">${esc(x)}</span>`).join('')}</div></div>`;
}

function settingsPanel(s) {
  if (!st.settingsOpen) {
    return `<button class="panel acc" data-a="settingsToggle"><h3>${ICON.gear} Imposta la partita</h3><div class="deck">${settingsSummary(s).map((x) => `<span class="chip">${esc(x)}</span>`).join('')}</div><span class="acc-more">Modifica ▾</span></button>`;
  }
  const specials = [...new Set(SPECIAL_ORDER.flat())];
  const chosen = new Set(s.specials || []);
  let custom = '';
  if (s.mode === 'personalizzata') {
    custom = `<div class="toggle"><span>Lupi</span><div class="row"><button class="icon-btn" data-a="lupi" data-d="-1">−</button><b>${s.lupi ?? 'auto'}</b><button class="icon-btn" data-a="lupi" data-d="1">+</button></div></div>
    <div style="padding:8px 0"><div class="muted small" style="margin-bottom:6px">Figure speciali</div><div class="deck">${specials.map((k) => `<button class="chip ${chosen.has(k) ? roleTeam(k) : 'off'}" data-a="special" data-k="${k}">${esc(ROLES[k].name)}</button>`).join('')}</div>
    <p class="muted small">Giulietta e Romeo, Duca e Duchessa entrano solo in coppia. I posti rimasti sono Contadini.</p></div>`;
  }
  const opt = (k, vals) => `<select data-a="setsel" data-k="${k}">${vals.map(([v, l]) => `<option value="${v}" ${s[k] === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const styles = audio.recordedStyles();
  const masterPick = isHuman() ? `<div class="sub-set"><div class="muted small">Chi fa il master (non gioca)</div>
      <select data-a="setpid">${st.v.players.map((p) => `<option value="${p.id}" ${(P(s.masterPid) ? s.masterPid : st.v.players.find((x) => x.isHost)?.id) === p.id ? 'selected' : ''}>${esc(p.name)}${p.isHost ? ' (host)' : ''}</option>`).join('')}</select>
      <div class="muted small" style="margin-top:10px">Chi legge il copione</div>${seg('masterVoice', s.masterVoice, [['false', 'Il master, a voce'], ['true', 'La voce registrata']])}
      <p class="muted small">Il master vede ruoli e scelte notturne, legge il copione e manda avanti le fasi quando vuole.</p></div>` : '';
  return `<div class="panel"><button class="acc-head" data-a="settingsToggle"><h3>${ICON.gear} Imposta la partita</h3><span class="acc-more">Chiudi ▴</span></button>
    <div class="set"><div class="muted small">Modalità</div>${seg('mode', s.mode, [['base', 'Base'], ['estesa', 'Estesa'], ['personalizzata', 'Su misura']])}</div>
    ${custom}
    <div class="set"><div class="muted small">Master</div>${seg('master', s.master, [['virtuale', 'Voce registrata'], ['umano', 'Una persona']])}${masterPick}</div>
    ${!isHuman() || s.masterVoice ? `<div class="set"><div class="muted small">Voce del narratore</div>
      ${styles.length > 1 ? `<select data-a="setstr" data-k="voiceStyle">${styles.map((k) => `<option value="${k}" ${s.voiceStyle === k ? 'selected' : ''}>${esc(STYLES[k]?.label || k)} — ${esc(STYLES[k]?.desc || '')}</option>`).join('')}</select>`
        : `<p class="voice-name">${ICON.sound} Narratore di Tabula <span class="muted">· voce registrata</span></p>`}
      <button class="btn-ghost btn-small" data-a="testvoice">${ICON.play} Ascolta un assaggio</button></div>` : ''}
    <div class="set"><div class="muted small">I lupi vincono quando</div>${seg('winRule', s.winRule, [['tutti', 'Restano solo loro'], ['parita', 'Pareggiano i numeri']])}</div>
    <div class="set"><div class="muted small">Voti</div>${seg('votePublic', s.votePublic, [['true', 'Palesi'], ['false', 'Segreti']])}</div>
    <div class="set"><div class="muted small">Di notte toccano il telefono</div>${seg('antiPeek', s.antiPeek, [['false', 'Solo chi è di turno'], ['true', 'Tutti (anti-sbirciata)']])}
      <p class="muted small">${s.antiPeek ? 'A ogni turno vibrano tutti i telefoni e tutti toccano un nome: dal rumore non si capisce chi agisce.' : 'Chi è di turno apre gli occhi quando il master lo chiama; gli altri lasciano il telefono giù.'}</p></div>
    <div class="set"><div class="muted small">Videochiamata (per giocare a distanza)</div>${st.v.rtcReady ? seg('video', s.video, [['false', 'No'], ['true', 'Webcam e microfono']]) : '<p class="muted small">Da attivare sul server: serve l\'app Realtime di Cloudflare (vedi README).</p>'}
      ${s.video && st.v.rtcReady ? '<p class="muted small">Di giorno vi vedete e sentite tutti. Di notte telecamere e microfoni si spengono: si accendono solo i lupi durante il loro turno, e si vedono tra loro. Il master in persona di notte parla senza telecamera e guarda i lupi. Chi muore guarda in silenzio.</p>' : ''}</div>
    <div class="toggle"><span>Dibattito</span><div class="sel-w">${opt('discussionSec', [[60, '1 min'], [120, '2 min'], [180, '3 min'], [300, '5 min'], [600, '10 min']])}</div></div>
    <div class="toggle"><span>Turno notturno</span><div class="sel-w">${opt('nightActSec', [[30, '30 s'], [45, '45 s'], [60, '60 s'], [90, '90 s']])}</div></div>
    <div class="toggle"><span>Votazione</span><div class="sel-w">${opt('voteSec', [[45, '45 s'], [60, '60 s'], [90, '90 s'], [120, '2 min']])}</div></div>
    <div class="toggle"><span>Difesa</span><div class="sel-w">${opt('defenseSec', [[20, '20 s'], [30, '30 s'], [45, '45 s'], [60, '60 s']])}</div></div>
  </div>`;
}

async function drawQr() {
  const el = document.getElementById('qr');
  if (!el) return;
  const text = el.dataset.qr || roomLink();
  if (el.__qr === text) return;
  if (!drawQr.lib) {
    try { drawQr.lib = (await import('./vendor/qrcode.mjs')).default; } catch { el.classList.add('hidden'); return; }
  }
  const q = drawQr.lib(0, 'M');
  q.addData(text); q.make();
  el.innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  el.__qr = text;
  const big = document.getElementById('qr-big');
  if (big && big.__qr !== text) { big.innerHTML = el.innerHTML; big.__qr = text; }
}

function qrOverlay() {
  if (!st.qrBig || !st.v) return '';
  return `<div class="qr-overlay" data-a="qrClose" data-key="qr-ov"><div class="qr-card">
    <div class="qr" id="qr-big" data-keep></div>
    <div class="room-code">${esc(st.v.code)}</div>
    <p>Inquadra col telefono per entrare nella stanza</p>
    <button class="btn-ghost btn-block" data-a="qrClose">Chiudi</button></div></div>`;
}

function statsPanel() {
  const v = st.v;
  if (!v.stats?.length || !v.gamesPlayed) return '';
  const medal = ['🥇', '🥈', '🥉'];
  const rows = v.stats.map((r, i) => `<tr class="${r.id === v.you ? 'me' : ''}"><td>${r.wins > 0 && i < 3 ? medal[i] : i + 1}</td><td class="nm">${esc(r.name)}</td><td>${r.wins}</td><td>${r.games}</td><td>${r.wolf}</td></tr>`).join('');
  return `<div class="spacer"></div><div class="panel"><h3>Classifica della serata</h3>
    <p class="center muted small">${v.gamesPlayed} ${v.gamesPlayed === 1 ? 'partita giocata' : 'partite giocate'}</p>
    <table class="score"><thead><tr><th></th><th>Giocatore</th><th>Vittorie</th><th>Partite</th><th>Da lupo</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

// ---------- carta 3D ----------
// Un'unica carta che sopravvive agli aggiornamenti: lo slot viene riempito dopo ogni render.
function cardBlock() {
  if (!st.v.me) return '';
  return `<div class="fc-wrap" data-card-slot data-keep></div><p class="fc-hint muted" id="card-hint"></p>`;
}

function cardHint() {
  const me = st.v?.me;
  if (!me) return '';
  if (!st.revealed) return 'Trascina la carta col dito per girarla, o toccala';
  const extra = [];
  if (me.alive && me.allies?.length) extra.push(`Il tuo branco: <b>${me.allies.map(nameOf).join(', ')}</b>`);
  if (me.alive && me.partner) extra.push(`Conosci: <b>${nameOf(me.partner)}</b>`);
  if (me.alive && me.masons?.length) extra.push(`Gli altri massoni: <b>${me.masons.map(nameOf).join(', ')}</b>`);
  if (me.role !== me.origRole) extra.push(`Prima eri: ${esc(ROLES[me.origRole].name)}`);
  extra.push('Si richiude da sola tra qualche secondo');
  return extra.join('<br>');
}

function pinHint() {
  return st.v?.pin ? `<p class="pin-line center">PIN per rientrare da un altro telefono: <b>${esc(st.v.pin)}</b></p>` : '';
}

function mountCard() {
  const slots = $app.querySelectorAll('[data-card-slot]');
  const slot = slots[slots.length - 1]; // se il foglio "Carta" è aperto, la carta va lì
  const me = st.v?.me;
  if (!slot || !me) return;
  if (!st.card) {
    st.card = createFlipCard({
      back: cardBack(), front: cardFront(me.role),
      onChange: (up) => { st.revealed = up; const h = document.getElementById('card-hint'); if (h) h.innerHTML = cardHint(); },
    });
    st.cardRole = me.role;
  } else if (st.cardRole !== me.role) {
    st.card.setFront(cardFront(me.role)); st.cardRole = me.role;
  }
  if (st.card.el.parentNode !== slot) slot.appendChild(st.card.el);
  const h = document.getElementById('card-hint'); if (h) h.innerHTML = cardHint();
}

function revealView() {
  const ph = st.v.phase;
  return `${cardBlock()}<p class="center muted">${ph.readyCount} su ${ph.total} pronti</p>${pinHint()}`;
}

// ---------- notte ----------
const ASK = {
  lupi: 'Scegliete la vittima', veggente: 'Chi vuoi scrutare?', medium: 'Quale spirito interroghi?',
  prostituta: 'Chi proteggi stanotte?', guardia: 'Chi proteggi stanotte?', angelo: 'Chi custodisci?',
  copiatore: 'Chi vuoi copiare?', bastonato: 'Chi credi sia un lupo?', assassino: 'Chi colpisci?',
  cacciatore: 'A chi spari?', gufo: 'Chi gufi?', avvocato: 'Chi difendi domani?', censuratore: 'Chi zittisci domani?',
  zombie: 'Chi infetti?',
};

function moonSvg() {
  return `<svg class="moon" viewBox="0 0 100 100" aria-hidden="true"><defs><radialGradient id="mg" cx="35%" cy="40%" r="70%"><stop offset="0" stop-color="#FFF9E6"/><stop offset=".7" stop-color="#F3E3B6"/><stop offset="1" stop-color="#D6BB7E"/></radialGradient></defs>
    <path d="M58 16 A34 34 0 1 0 84 70 A30 30 0 1 1 58 16 Z" fill="url(#mg)"/><circle cx="38" cy="58" r="4" fill="#D6BB7E" opacity=".5"/><circle cx="30" cy="42" r="2.6" fill="#D6BB7E" opacity=".45"/>
    <path d="M80 22 l1.6 4 4 1.6 -4 1.6 -1.6 4 -1.6 -4 -4 -1.6 4 -1.6 Z" fill="#F6E2A8"/><circle cx="18" cy="20" r="1.6" fill="#F6E2A8"/><circle cx="88" cy="52" r="1.3" fill="#F6E2A8"/></svg>`;
}

function nightView() {
  const v = st.v; const ph = v.phase;
  const label = ph.step ? `Si sveglia: ${esc(ph.step.label)}` : 'Il villaggio si addormenta';
  if (ph.action) return `<p class="center muted step-label">${label}</p>` + actionView(ph.action);
  // anti-sbirciata: durante ogni turno anche chi non agisce tocca un nome, con una schermata identica
  if (ph.stage === 'act' && v.me?.alive && v.settings.antiPeek) return `<p class="center muted step-label">${label}</p>` + decoyView();
  const dead = v.me && !v.me.alive;
  // la risposta di stanotte (Veggente, Medium, Copiatore, Lupo bastonato) resta visibile
  const ans = !dead ? lastNoteTonight() : null;
  return `<div class="big-center">${dead ? ghostCard() : moonSvg()}
    ${ans ? `<div class="answer">${esc(ans)}</div>` : ''}
    <h2>${dead ? 'Sei uno spirito' : 'Occhi chiusi'}</h2>
    <p class="muted">${dead ? 'Resta in silenzio e non rivelare nulla.' : ans ? 'Memorizzala, poi chiudi gli occhi. La trovi anche nel Diario.' : v.settings.antiPeek ? 'Il telefono vibrerà quando sarà il tuo momento.' : 'Quando il master chiama il tuo personaggio, apri gli occhi: qui comparirà cosa fare.'}</p>
    <p class="muted step-label">${label}</p></div>`;
}

function ghostCard() {
  return `<img class="ghost" src="${GHOST_IMAGE}" srcset="${cardSrcset(GHOST_IMAGE)}" sizes="210px" alt="Fantasma" width="210" height="315">`;
}

function decoyView() {
  const v = st.v;
  if (st.decoyDone) return `<div class="panel stack center"><h3>Fatto</h3><p class="muted">Chiudi gli occhi quando il master te lo dice.</p></div>`;
  const ids = v.players.filter((p) => p.alive && !p.isMaster && p.id !== v.you).map((p) => p.id);
  return `<div class="panel stack"><h3 class="center">Tocca un nome a caso</h3>
    <p class="muted center small">Anche se non è il tuo turno: così nessuno capisce chi sta agendo.</p>
    ${targetGrid(ids, { selected: st.decoySel, action: 'decoyPick' })}
    <button class="btn-primary btn-block" data-a="decoyOk" ${st.decoySel ? '' : 'disabled'}>Conferma</button>
    <button class="btn-ghost btn-block" data-a="decoyOk">Nessuno stanotte</button></div>`;
}

function targetGrid(ids, { selected, counts, action = 'pick' } = {}) {
  return `<div class="players">${ids.map((id) => {
    const p = P(id); if (!p) return '';
    const c = counts?.[id];
    return `<button class="pl ${selected === id ? 'sel' : ''} ${p.alive ? '' : 'dead'}" data-a="${action}" data-id="${id}">${av(p)}<span class="nm">${esc(p.name)}</span>${c ? `<span class="votes">${c}</span>` : ''}</button>`;
  }).join('')}</div>`;
}

function lastNoteTonight() {
  const n = st.v.me?.notes || [];
  const last = n[n.length - 1];
  return last && last.night === st.v.night && !last.day ? last.text : null;
}

function actionView(a) {
  const v = st.v;
  const done = a.mine && a.step !== 'lupi' && a.step !== 'amanti';
  if (done) {
    const ans = ['veggente', 'medium', 'copiatore', 'bastonato'].includes(a.step) ? lastNoteTonight() : null;
    return `<div class="panel stack center">${ans ? `<div class="answer">${esc(ans)}</div>` : `<h3>${ICON.check} Fatto</h3>`}
      <p class="muted">Chiudi gli occhi quando il master te lo dice.</p></div>`;
  }
  if (a.kind === 'ack') {
    return `<div class="panel stack center"><h3>Vi riconoscete</h3><p class="big-names">${a.see.map(nameOf).join(', ')}</p>
      <button class="btn-primary btn-block big" data-a="night" data-c='{"ok":true}'>${ICON.check}<span>Ok, chiudo gli occhi</span></button></div>`;
  }
  if (a.kind === 'casa') {
    const mine = a.mine?.casa; const his = a.partnerChoice?.casa;
    const b = (k, l) => `<button class="${mine === k ? 'btn-primary' : 'btn-ghost'} btn-block" data-a="night" data-c='{"casa":"${k}"}'>${l}</button>`;
    return `<div class="panel stack"><h3>Dove dormite stanotte?</h3><p class="center">Sei con <b>${a.see.map(nameOf).join('')}</b>.</p>
      ${b('giulietta', 'A casa di Giulietta')}${b('romeo', 'A casa di Romeo')}
      <p class="muted center">${his ? `L'altro ha scelto: casa di ${his === 'romeo' ? 'Romeo' : 'Giulietta'}` : 'In attesa dell\'altro…'}</p></div>`;
  }
  if (a.kind === 'segreto') {
    return `<div class="panel stack"><h3>Domani i voti saranno…</h3>
      <button class="btn-primary btn-block" data-a="night" data-c='{"segreto":true}'>Segreti</button>
      <button class="btn-ghost btn-block" data-a="night" data-c='{"segreto":false}'>Palesi</button></div>`;
  }
  if (a.kind === 'carcere') {
    if (a.prisoner && st.carcere !== 'sostituisci') {
      return `<div class="panel stack"><h3>Il tuo prigioniero: ${nameOf(a.prisoner)}</h3>
        <button class="btn-rose btn-block" data-a="night" data-c='{"op":"uccidi"}'>Giustizialo</button>
        <button class="btn-mint btn-block" data-a="night" data-c='{"op":"libera"}'>Liberalo</button>
        <button class="btn-ghost btn-block" data-a="carcere" data-op="sostituisci">Sostituiscilo con un altro</button>
        <button class="btn-ghost btn-block" data-a="night" data-c='{"op":"nulla"}'>Tienilo in cella</button></div>`;
    }
    return `<div class="panel stack"><h3>${a.prisoner ? 'Chi metti in cella al suo posto?' : 'Chi imprigioni?'}</h3>
      ${targetGrid(a.targets, { selected: st.sel })}
      <button class="btn-ghost btn-block" data-a="night" data-c='{"op":"nulla"}'>Nessuno</button></div>`;
  }
  // bersaglio
  let counts = null; let packLine = '';
  if (a.step === 'lupi') {
    counts = {};
    for (const c of Object.values(a.packChoices)) if (c?.target) counts[c.target] = (counts[c.target] || 0) + 1;
    for (const k of Object.keys(counts)) counts[k] = '🐺'.repeat(counts[k]);
    const others = a.pack.filter((id) => id !== v.you);
    packLine = `<p class="muted center">${others.length ? `Il tuo branco: <b>${others.map(nameOf).join(', ')}</b>. Dovete scegliere la stessa vittima.` : 'Sei l\'unico lupo rimasto.'}</p>`;
  }
  const sel = st.sel ?? a.mine?.target ?? null;
  return `<div class="panel stack"><h3 class="center">${esc(ASK[a.step] || 'Scegli')}</h3>${packLine}
    ${a.targets.length ? targetGrid(a.targets, { selected: sel, counts }) : '<p class="center muted">Nessuno da scegliere.</p>'}
    <button class="btn-ghost btn-block" data-a="night" data-c='{"pass":true}'>Nessuno stanotte</button></div>`;
}

// ---------- giorno ----------
function sunSvg() {
  return `<svg class="sun" viewBox="0 0 160 100" aria-hidden="true"><defs><radialGradient id="sg" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#FFF3C8"/><stop offset=".6" stop-color="#FFC861"/><stop offset="1" stop-color="#F08A3C"/></radialGradient><clipPath id="hz"><rect x="0" y="0" width="160" height="72"/></clipPath></defs>
    <g clip-path="url(#hz)"><g class="sun-rise"><g class="sun-rays" stroke="#F2A93B" stroke-width="4" stroke-linecap="round">${Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return `<line x1="${(80 + Math.cos(a) * 34).toFixed(1)}" y1="${(72 + Math.sin(a) * 34).toFixed(1)}" x2="${(80 + Math.cos(a) * 46).toFixed(1)}" y2="${(72 + Math.sin(a) * 46).toFixed(1)}"/>`; }).join('')}</g><circle cx="80" cy="72" r="27" fill="url(#sg)"/></g></g>
    <path d="M6 72 H154" stroke="#B8862F" stroke-width="2"/><path d="M26 80 H134 M50 88 H110" stroke="#B8862F" stroke-width="1.4" opacity=".6"/></svg>`;
}

function dawnView() {
  const d = st.v.phase.died || [];
  return `<div class="big-center dawn">${sunSvg()}
    <h2>${d.length ? (d.length === 1 ? 'Stanotte è morto' : 'Stanotte sono morti') : 'Stanotte nessuno è morto'}</h2>
    ${d.length ? `<div class="players deaths">${d.map((id, i) => `<div class="pl dead" style="--d:${i}">${av(P(id))}<span class="nm">${nameOf(id)}</span>${(st.v.phase.unknown || []).includes(id) ? '<span class="votes">per cause ignote</span>' : ''}</div>`).join('')}</div>` : '<p class="muted">Il villaggio tira un sospiro di sollievo.</p>'}
    ${st.v.me && !st.v.me.alive && d.includes(st.v.you) ? '<p class="you-died"><b>Sei tu.</b> Da ora resti in silenzio: non puoi parlare né mostrare la carta.</p>' : ''}</div>`;
}

function aliveGrid(opts = {}) {
  const ps = st.v.players.filter((p) => !p.isMaster);
  return `<div class="players">${ps.map((p) => `<div class="pl ${p.alive ? '' : 'dead'} ${p.connected ? '' : 'off'}">${av(p)}<span class="nm">${esc(p.name)}</span>${opts.tag?.(p) || ''}</div>`).join('')}</div>`;
}

function discussionView() {
  const v = st.v; const ph = v.phase;
  const meAlive = v.me?.alive;
  return `<div class="panel stack">
    <p class="lead">Discutete: chi di voi nasconde il lupo? Si può dichiarare il proprio ruolo, ma non mostrare la carta.</p>
    ${ph.censured ? `<p class="muted center">${nameOf(ph.censured)} oggi è stato zittito: non potrà votare.</p>` : ''}
    ${aliveGrid()}
    ${!meAlive && v.me ? `${ghostCard()}<p class="center muted">Sei uno spirito: ascolta in silenzio.</p>` : ''}
    <p class="center muted small">${ph.readyCount} su ${ph.aliveCount} pronti · si vota quando sono pronti più della metà</p></div>`;
}

function voteBody(candidates, title) {
  const v = st.v; const ph = v.phase;
  const can = ph.eligible.includes(v.you);
  let why = '';
  if (!can) why = !v.me?.alive ? 'Sei uno spirito: non voti.' : ph.censured === v.you ? 'Sei stato censurato: oggi non voti.' : 'Sei tra i sospettati: non voti.';
  return `<div class="panel stack"><h3 class="center">${title}</h3>
    ${can ? `<p class="center muted small">Tocca un nome per votare: il voto parte subito.</p>${targetGrid(candidates, { selected: ph.myVote })}` : `<p class="center">${why}</p>`}
    ${can && ph.myVote ? `<p class="center voted">${ICON.check} Hai votato <b>${nameOf(ph.myVote)}</b>. Puoi cambiare finché non votano tutti.</p>` : ''}
    <p class="center muted">${ph.votedCount} su ${ph.eligible.length} hanno votato${ph.secret ? ' · voto segreto' : ''}</p></div>`;
}

function vote1View() {
  const v = st.v;
  const c = v.players.filter((p) => p.alive && !p.isMaster && p.id !== v.you).map((p) => p.id);
  return voteBody(c, 'Chi mandi al rogo?');
}

function tallyBlock(vt, ids, bare = false) {
  if (!vt) return '';
  const t = vt.tally || {};
  const max = Math.max(1, ...Object.values(t));
  const rows = (ids || Object.keys(t)).filter((id) => t[id] || ids).sort((a, b) => (t[b] || 0) - (t[a] || 0)).map((id) => {
    const who = !vt.secret && vt.votes ? Object.entries(vt.votes).filter(([, x]) => x === id).map(([k]) => nameOf(k)).join(', ') : '';
    return `<div class="tally-row"><b class="grow">${nameOf(id)}</b><span class="tally-n">${t[id] || 0}</span></div><div class="tally-bar"><i style="width:${Math.round(((t[id] || 0) / max) * 100)}%"></i></div>${who ? `<div class="muted small tally-who">da ${who}</div>` : ''}`;
  }).join('');
  const inner = `${rows || '<p class="muted center">Nessun voto</p>'}${vt.secret ? '<p class="muted small">Voto segreto: si vedono solo i totali.</p>' : ''}`;
  return bare ? `<div class="tally-bare"><div class="muted small">Voti</div>${inner}</div>` : `<div class="panel"><h3>Voti</h3>${inner}</div>`;
}

function defenseView() {
  const v = st.v; const ph = v.phase;
  const mine = ph.nominees.includes(v.you);
  return `<div class="panel center stack"><h3>Salgono al rogo</h3>
    <div class="players nominees">${ph.nominees.map((id) => `<div class="pl">${av(P(id), 60)}<span class="nm">${nameOf(id)}</span></div>`).join('')}</div>
    ${ph.owlNote ? `<p class="muted">Il gufo ha portato al rogo ${nameOf(ph.owlNote.in)} al posto di ${nameOf(ph.owlNote.out)}.</p>` : ''}
    ${mine ? (ph.iAmReady ? '<p class="muted">Fatto: aspetta l\'altro sospettato.</p>' : '<p><b>Hai pochi istanti per difenderti.</b></p>') : '<p class="muted">Ascolta la loro difesa.</p>'}
  </div><div class="spacer"></div>${tallyBlock(ph.vote1)}`;
}

function vote2View() {
  const ph = st.v.phase;
  return voteBody(ph.nominees, 'Chi brucia sul rogo?');
}

function executionView() {
  const ph = st.v.phase;
  const me = ph.eliminated === st.v.you;
  return `<div class="big-center">${fireSvg()}
    <h2>${nameOf(ph.eliminated)} brucia sul rogo</h2>
    ${ph.tie ? '<p class="muted">Parità: ha deciso la sorte.</p>' : ''}
    ${me ? '<p class="you-died"><b>Sei tu.</b> Da ora resti in silenzio.</p>' : '<p class="muted">La sua carta resta segreta fino alla fine.</p>'}</div>${tallyBlock(ph.vote2, ph.nominees)}`;
}

function fireSvg() {
  return `<svg class="fire" viewBox="0 0 120 120" aria-hidden="true">
    <g class="flame f1"><path d="M60 10 Q80 40 72 58 Q86 50 84 34 Q104 62 90 88 Q78 108 60 108 Q42 108 30 88 Q16 62 36 34 Q34 50 48 58 Q40 40 60 10 Z" fill="#D94A2C"/></g>
    <g class="flame f2"><path d="M60 38 Q74 58 68 72 Q78 66 78 56 Q88 76 80 92 Q72 104 60 104 Q48 104 40 92 Q32 76 42 56 Q42 66 52 72 Q46 58 60 38 Z" fill="#F2A541"/></g>
    <g class="flame f3"><path d="M60 62 Q70 76 66 88 Q64 98 60 98 Q56 98 54 88 Q50 76 60 62 Z" fill="#FFE7A0"/></g>
    <path d="M28 108 L92 116 M92 108 L28 116" stroke="#5A3A1E" stroke-width="7" stroke-linecap="round"/></svg>`;
}

// ---------- fine ----------
const WIN_TITLE = { villaggio: 'Vince il villaggio!', lupi: 'Vincono i lupi!', zombie: 'Vince lo Zombie!', pareggio: 'Parità', interrotta: 'Partita interrotta' };

function endView() {
  const v = st.v; const r = v.phase.result;
  const winners = new Set(r.winners || []);
  const meWin = winners.has(v.you);
  const ps = v.players.filter((p) => !p.isMaster);
  const solo = (r.winners || []).filter((id) => ['matto', 'scemo', 'demone', 'cieco'].includes(P(id)?.role));
  return `<div class="banner ${r.winner}"><h2>${WIN_TITLE[r.winner]}</h2>${v.me && r.winner !== 'interrotta' ? `<p>${meWin ? 'Hai vinto!' : 'Hai perso.'}</p>` : ''}${r.winner === 'interrotta' ? '<p>L\'host ha terminato la partita. Ecco chi era chi.</p>' : ''}
    ${solo.length ? `<p class="small">Vincono anche: ${solo.map((id) => `${nameOf(id)} (${esc(ROLES[P(id).role].name)})`).join(', ')}</p>` : ''}</div>
    <div class="spacer"></div>
    <div class="players reveal-all">${ps.map((p, i) => `<div class="pl ${p.alive ? '' : 'dead'} ${winners.has(p.id) ? 'win' : ''} team-${roleTeam(p.role)}" style="--d:${i}">
      ${roleThumb(p.role, 56)}<span class="nm"><b>${esc(p.name)}</b></span><span class="votes">${esc(ROLES[p.role].name)}${p.role !== p.origRole ? `<br>(era ${esc(ROLES[p.origRole].name)})` : ''}${p.retired ? '<br>(uscito)' : ''}</span></div>`).join('')}</div>
    ${statsPanel()}
    <div class="spacer"></div>
    <div class="panel"><h3>Cos'è successo</h3><div class="log">${(v.log || []).map((l) => `<div><span class="muted">${l.day ? `G${l.day}` : `N${l.night}`}</span> ${esc(l.text)}</div>`).join('')}</div></div>
    <div class="spacer"></div>
    ${v.isHost ? closeRoomBlock() : '<p class="center muted">L\'host può avviare una nuova partita.</p>'}`;
}

// ---------- console del master in persona ----------
const CAUSE = {
  lupi: 'sbranato dai lupi', prostituta_lupo: 'ha protetto un lupo (cause ignote)', guardia_lupo: 'ha protetto un lupo',
  angelo_lupo: 'ha indicato un lupo', angelo: 'è morto al posto di un altro', amanti: 'è morto con l\'amante',
  assassino: 'ucciso dall\'Assassino', cacciatore: 'colpito dal Cacciatore', carceriere: 'giustiziato in cella',
  solo_coi_lupi: 'rimasto solo coi lupi', rogo: 'bruciato al rogo', ritirato: 'ha lasciato la partita',
};

function masterNext(v) {
  const ph = v.phase;
  const steps = ph.masterSteps || [];
  switch (ph.type) {
    case 'reveal': return 'Cala la notte';
    case 'night': {
      if (ph.stage === 'act') return `Fai chiudere gli occhi: ${ph.step?.label || ''}`;
      const nx = steps[(ph.stepIndex ?? -1) + 1];
      return nx ? `Chiama: ${nx.label}` : 'Fai sorgere il sole';
    }
    case 'dawn': return ph.next === 'end' ? 'Fine della partita' : 'Apri il dibattito';
    case 'discussion': return 'Si vota';
    case 'vote1': return 'Chiudi la votazione';
    case 'defense': return 'Ballottaggio';
    case 'vote2': return 'Chiudi il ballottaggio';
    case 'execution': return ph.next === 'end' ? 'Fine della partita' : 'Cala la notte';
    default: return 'Avanti';
  }
}

function masterConsole() {
  const tab = st.mtab;
  const tabs = [['fase', ICON.eye, 'Fase'], ['ruoli', ICON.users, 'Ruoli'], ['notte', ICON.moon, 'Notte'], ['registro', ICON.scroll, 'Registro']];
  const bar = `<div class="tabs">${tabs.map(([k, ic, l]) => `<button class="${tab === k ? 'on' : ''}" data-a="mtab" data-k="${k}">${ic}<span>${l}</span></button>`).join('')}</div>`;
  const body = tab === 'ruoli' ? masterRoles() : tab === 'notte' ? masterPlan() : tab === 'registro' ? masterLog() : masterPhase();
  return bar + body;
}

function scriptCard() {
  const v = st.v; const cues = v.cues || [];
  if (!cues.length) return '';
  const last = cues[cues.length - 1];
  const lines = cues.filter((c) => c.at === last.at).map((c) => lineText(c.key, c.vars, c.variant, v.settings.voiceStyle)).filter(Boolean);
  if (!lines.length) return '';
  return `<div class="script"><div class="script-h">${ICON.scroll} ${v.settings.masterVoice ? 'Sta leggendo la voce registrata' : 'Leggi ad alta voce'}</div>${lines.map((t) => `<p>«${esc(t)}»</p>`).join('')}</div>`;
}

function personRow(id, extra = '') {
  const p = P(id);
  if (!p) return '';
  return `<div class="mrow ${p.alive ? '' : 'dead'}">${roleThumb(p.role, 38)}<div class="grow"><b>${esc(p.name)}</b> <span class="muted">${esc(ROLES[p.role]?.name || '')}</span>${extra ? `<div class="small">${extra}</div>` : ''}</div></div>`;
}

function choiceText(c, key) {
  if (!c) return `<span class="muted">${ICON.eye} sta scegliendo…</span>`;
  if (c.pass) return `${ICON.check} nessuno`;
  const role = (id) => (P(id)?.role ? ` <span class="muted">(${esc(ROLES[P(id).role].name)})</span>` : '');
  if (c.target) return `${ICON.check} ${{ uccidi: 'giustizia', libera: 'libera', imprigiona: 'imprigiona', sostituisci: 'mette in cella' }[c.op] || '→'} <b>${nameOf(c.target)}</b>${key === 'veggente' || key === 'medium' || key === 'copiatore' || key === 'bastonato' ? role(c.target) : ''}`;
  if (c.op) return `${ICON.check} ${{ nulla: 'non fa nulla', uccidi: 'giustizia il prigioniero', libera: 'libera il prigioniero' }[c.op] || c.op}`;
  if (c.casa) return `${ICON.check} dormono a casa di ${c.casa === 'romeo' ? 'Romeo' : 'Giulietta'}`;
  if (typeof c.segreto === 'boolean') return `${ICON.check} voti ${c.segreto ? 'segreti' : 'palesi'}`;
  return `${ICON.check} si sono riconosciuti`;
}

function readyList(ids, all) {
  const ready = new Set(ids || []);
  return `<div class="players compact">${all.map((p) => `<div class="pl ${ready.has(p.id) ? 'ok' : ''} ${p.connected ? '' : 'off'}">${av(p, 34)}<span class="nm">${esc(p.name)}</span><span class="votes">${ready.has(p.id) ? '✓ pronto' : '…'}</span></div>`).join('')}</div>`;
}

function masterPhase() {
  const v = st.v; const ph = v.phase;
  const gamers = v.players.filter((p) => !p.isMaster);
  const alive = gamers.filter((p) => p.alive);
  let info = '';
  switch (ph.type) {
    case 'reveal':
      info = `<p class="lead">Ognuno guarda la sua carta in segreto. Pronti: <b>${ph.readyCount}/${ph.total}</b></p>${readyList(ph.readyIds, alive)}
        ${ph.readyCount >= ph.total ? `<p class="ok-line">${ICON.check} Tutti pronti: puoi far calare la notte.</p>` : ''}`;
      break;
    case 'night': {
      const ms = ph.masterStep;
      if (ph.stage === 'intro' || !ms) info = `<p class="lead">${ICON.moon} Tutti chiudono gli occhi.</p>`;
      else if (ph.stage === 'act') {
        info = `<div class="step-now ${ms.real ? '' : 'fake'}"><div class="step-name">${esc(STEP_LABEL[ms.key] || ms.key)}</div>${ms.real
          ? ms.actors.map((id) => personRow(id, choiceText(ms.choices[id], ms.key))).join('')
          : '<p>Nessuno da svegliare (ruolo assente o morto): chiamalo comunque, aspetta qualche secondo e fai chiudere gli occhi. Così nessuno capisce chi manca.</p>'}</div>
          ${ms.done ? `<p class="ok-line">${ICON.check} Hanno scelto: puoi far chiudere gli occhi.</p>` : ''}`;
      } else info = `<p class="lead">${ICON.moon} ${esc(STEP_LABEL[ms.key] || '')}: occhi chiusi.</p>`;
      break;
    }
    case 'dawn': {
      const d = ph.died || [];
      info = d.length ? `<p class="lead">Annuncia i morti di stanotte:</p>${d.map((id) => personRow(id, esc(CAUSE[P(id)?.deathCause] || ''))).join('')}${(ph.unknown || []).length ? '<p class="muted">Chi ha protetto un lupo muore "per cause ignote": non dirne il motivo.</p>' : ''}`
        : '<p class="lead">Stanotte nessuno è morto.</p>';
      if (ph.next === 'end') info += '<p class="ok-line">La partita è finita: annuncia i vincitori.</p>';
      break;
    }
    case 'discussion':
      info = `<p class="lead">Il villaggio discute. Pronti a votare: <b>${ph.readyCount}/${ph.aliveCount}</b></p>${ph.censured ? `<p class="muted">${nameOf(ph.censured)} oggi è censurato: non vota.</p>` : ''}${readyList(ph.readyIds, alive)}`;
      break;
    case 'vote1': case 'vote2': {
      const votes = ph.masterVotes || {};
      const t = {};
      for (const x of Object.values(votes)) t[x] = (t[x] || 0) + 1;
      info = `<p class="lead">${ph.type === 'vote1' ? 'Prima votazione' : 'Ballottaggio'}: <b>${ph.votedCount}/${ph.eligible.length}</b> hanno votato${ph.secret ? ' (voto segreto per i giocatori)' : ''}</p>
        ${ph.nominees ? `<p>Sospettati: <b>${ph.nominees.map(nameOf).join(' e ')}</b></p>` : ''}
        ${tallyBlock({ tally: t, votes, secret: false }, ph.type === 'vote2' ? ph.nominees : null, true)}
        ${ph.eligible.filter((id) => !votes[id]).length ? `<p class="muted small">Mancano: ${ph.eligible.filter((id) => !votes[id]).map(nameOf).join(', ')}</p>` : ''}`;
      break;
    }
    case 'defense':
      info = `<p class="lead">Salgono al rogo: <b>${ph.nominees.map(nameOf).join(' e ')}</b>. Ognuno ha pochi istanti per difendersi.</p>
        ${ph.owlNote ? `<p class="muted">Il gufo ha portato al rogo ${nameOf(ph.owlNote.in)} al posto di ${nameOf(ph.owlNote.out)}.</p>` : ''}
        ${ph.nominees.map((id) => personRow(id, (ph.readyIds || []).includes(id) ? '✓ ha finito di parlare' : 'sta parlando…')).join('')}${tallyBlock(ph.vote1, null, true)}`;
      break;
    case 'execution':
      info = `<p class="lead">Al rogo:</p>${personRow(ph.eliminated, ph.tie ? 'parità: ha deciso la sorte' : '')}${tallyBlock(ph.vote2, ph.nominees, true)}
        ${ph.next === 'end' ? '<p class="ok-line">La partita è finita: annuncia i vincitori.</p>' : ''}`;
      break;
    default: break;
  }
  return `${scriptCard()}<div class="panel stack">${info}</div>`;
}

function masterRoles() {
  const v = st.v;
  const mi = v.masterInfo || {};
  const order = Object.keys(ROLES);
  const teamRank = { lupi: 0, solo: 1, villaggio: 2 };
  const ps = v.players.filter((p) => !p.isMaster).slice().sort((a, b) => (teamRank[roleTeam(a.role)] - teamRank[roleTeam(b.role)]) || (order.indexOf(a.role) - order.indexOf(b.role)) || a.name.localeCompare(b.name));
  const alive = ps.filter((p) => p.alive).length;
  return `<div class="panel"><h3>Chi è chi</h3><p class="muted center small">${alive} vivi su ${ps.length} · solo tu vedi i ruoli</p>
    ${ps.map((p) => {
      const chips = [];
      if (!p.alive) chips.push(`<span class="chip dead">${ICON.skull} ${esc(CAUSE[p.deathCause] || 'morto')}</span>`);
      if (p.alive && p.pack && p.role !== 'lupo') chips.push('<span class="chip lupi">nel branco</span>');
      if (mi.prisoner === p.id) chips.push('<span class="chip">in cella</span>');
      if ((mi.infected || []).includes(p.id)) chips.push('<span class="chip solo">infetto</span>');
      if (p.role !== p.origRole) chips.push(`<span class="chip">era ${esc(ROLES[p.origRole].name)}</span>`);
      return `<div class="mrow team-${roleTeam(p.role)} ${p.alive ? '' : 'dead'}">${roleThumb(p.role, 44)}<div class="grow"><b>${esc(p.name)}</b><div class="role-name">${esc(ROLES[p.role].name)}</div>${chips.length ? `<div>${chips.join(' ')}</div>` : ''}</div></div>`;
    }).join('')}</div>`;
}

function masterPlan() {
  const v = st.v; const ph = v.phase;
  if (ph.type !== 'night') {
    return `<div class="panel center"><h3>${ICON.moon} La notte</h3><p class="muted">Il programma della notte compare qui quando cala il buio: chi si sveglia, in che ordine e cosa sceglie.</p></div>`;
  }
  const steps = ph.masterSteps || [];
  return `<div class="panel"><h3>${ICON.moon} Notte ${v.night}</h3>${steps.map((x, i) => {
    const state = i < ph.stepIndex || (i === ph.stepIndex && ph.stage === 'gap') ? 'done' : i === ph.stepIndex ? 'now' : '';
    const who = x.real ? x.actors.map(nameOf).join(', ') : '<span class="muted">nessuno: chiamalo per finta</span>';
    return `<div class="plan ${state}"><span class="plan-dot">${state === 'done' ? ICON.check : state === 'now' ? ICON.eye : i + 1}</span><div class="grow"><b>${esc(x.label)}</b><div class="small">${who}</div></div></div>`;
  }).join('')}</div>`;
}

function masterLog() {
  const v = st.v;
  return `<div class="panel"><h3>Registro</h3><div class="log">${(v.log || []).slice().reverse().map((l) => `<div><span class="muted">${l.day ? `G${l.day}` : `N${l.night}`}</span> ${esc(l.text)}</div>`).join('') || '<p class="muted">Ancora niente.</p>'}</div></div>`;
}

// ---------- TV: abbinamento ----------
function tvPairView() {
  return `<div class="tv-center pair">${heroFan()}<h1>Lupus in Fabula</h1>
    <p class="tv-lead">Collega questa TV alla stanza</p>
    <div class="pair-code ${st.pairReady ? '' : 'wait'}">${st.pairReady ? esc(st.pairCode).split('').map((c) => `<span>${c}</span>`).join('') : '····'}</div>
    <p class="tv-steps">Sul telefono, nella stanza, tocca <b>${ICON.tv} Collega la TV</b> e scrivi queste 4 cifre.</p>
    <p class="muted">La TV entra da sola nella stanza: mostra il codice per entrare, le fasi, il timer e fa la voce del narratore.</p>
    ${audio.isUnlocked() ? `<p class="ok-line">${ICON.sound} Voce del narratore attiva su questa TV</p>` : `<button class="tv-audio on locked" data-a="unlockAudio" autofocus>${ICON.sound} Premi qui per attivare la voce della TV</button>`}</div>`;
}

// ---------- schermo condiviso (TV / PC) ----------
function tvView() {
  const v = st.v;
  if (st.fatal) return `<div class="tv-center">${heroFan()}<h1>Lupus in Fabula</h1><p>${esc(st.fatal)}</p></div>`;
  if (!v) return `<div class="tv-center">${heroFan()}<h1>Lupus in Fabula</h1><p class="muted">Mi collego alla stanza ${esc(st.code)}…</p></div>`;
  const ph = v.phase;
  const { title, sub } = phaseTitle(v);
  const ps = v.players.filter((p) => !p.isMaster);
  let timer = '';
  if (v.paused) timer = '<div class="tv-timer paused">In pausa</div>';
  else if (ph.endsAt) timer = `<div class="tv-timer" data-ends="${ph.endsAt}"></div>`;
  const on = isAudioMaster();
  const locked = on && !audio.isUnlocked();
  const audioBtn = `<button class="tv-audio ${on ? 'on' : ''} ${locked ? 'locked' : ''}" data-a="tvAudio" autofocus>${on ? (locked ? `${ICON.sound} Premi qui per attivare la voce` : `${ICON.sound} Voce del narratore: qui`) : `${ICON.mute} Voce spenta su questo schermo`}</button>`;
  let main = '';
  switch (ph.type) {
    case 'lobby': main = tvLobby(v); break;
    case 'reveal': main = `<div class="tv-msg"><p class="big">Ognuno guarda la sua carta, in segreto</p><p>${ph.readyCount} su ${ph.total} pronti</p></div>`; break;
    case 'night': main = `<div class="tv-msg">${moonSvg()}<p class="big">${ph.step ? `Si sveglia: ${esc(ph.step.label)}` : 'Tutti chiudono gli occhi'}</p><p class="muted">Occhi chiusi, nessuno sbirci lo schermo.</p></div>`; break;
    case 'dawn': main = tvDawn(v); break;
    case 'discussion': main = `<div class="tv-msg"><p class="big">Il villaggio discute</p><p>Chi nasconde il lupo? Si può dichiarare il proprio ruolo, ma non mostrare la carta.</p><p>${ph.readyCount} su ${ph.aliveCount} pronti a votare</p></div>`; break;
    case 'vote1': case 'vote2': main = `<div class="tv-msg"><p class="big">${ph.type === 'vote1' ? 'Chi mandate al rogo?' : 'Chi brucia sul rogo?'}</p>${ph.type === 'vote2' ? tvNominees(ph.nominees) : ''}<p>${ph.votedCount} su ${ph.eligible.length} hanno votato${ph.secret ? ' · voto segreto' : ''}</p></div>`; break;
    case 'defense': main = `<div class="tv-msg"><p class="big">Salgono al rogo</p>${tvNominees(ph.nominees)}${ph.owlNote ? `<p class="muted">Il gufo ha portato al rogo ${nameOf(ph.owlNote.in)} al posto di ${nameOf(ph.owlNote.out)}.</p>` : ''}<div class="tv-tally">${tallyBlock(ph.vote1)}</div></div>`; break;
    case 'execution': main = `<div class="tv-msg">${fireSvg()}<p class="big">${nameOf(ph.eliminated)} brucia sul rogo</p>${ph.tie ? '<p>Parità: ha deciso la sorte.</p>' : ''}<div class="tv-tally">${tallyBlock(ph.vote2, ph.nominees)}</div></div>`; break;
    case 'end': main = tvEnd(v); break;
    default: break;
  }
  const strip = !['lobby', 'end'].includes(ph.type)
    ? `<div class="tv-players">${ps.map((p) => `<div class="pl ${p.alive ? '' : 'dead'} ${p.connected ? '' : 'off'}">${av(p, 58)}<span class="nm">${esc(p.name)}</span></div>`).join('')}</div>` : '';
  return `<div class="tv-wrap">
    <div class="tv-head"><div class="ribbon"><span>${esc(title)}</span></div>${sub ? `<div class="tv-sub">${esc(sub)}</div>` : ''}${timer}</div>
    <div class="tv-main">${v.paused ? '<div class="notice pause"><b>Partita in pausa</b><span>Il tempo è fermo</span></div>' : ''}${main}</div>
    ${strip}
    <div class="tv-foot"><span>Stanza <b>${esc(v.code)}</b> · ${esc(location.host)}/${esc(v.code)}</span>${audioBtn}</div>
  </div>`;
}

function tvLobby(v) {
  return `<div class="tv-lobby">
    <div class="tv-join panel center"><div class="qr" id="qr" data-keep data-qr="${esc(roomLink())}"></div><div class="room-code">${esc(v.code)}</div><p>Inquadra il codice col telefono<br>o apri <b>${esc(location.host)}/${esc(v.code)}</b></p></div>
    <div class="tv-list"><h2>Al tavolo (${v.players.length})</h2><div class="players">${v.players.map((p) => `<div class="pl ${p.connected ? '' : 'off'}">${p.isHost ? '<span class="tag">host</span>' : ''}${av(p, 60)}<span class="nm">${esc(p.name)}</span></div>`).join('') || '<p class="muted">Ancora nessuno…</p>'}</div>${statsPanel()}</div>
  </div>`;
}

function tvNominees(ids) {
  return `<div class="tv-nominees">${ids.map((id) => `<div class="pl ${P(id)?.alive ? '' : 'dead'}">${av(P(id), 92)}<span class="nm">${nameOf(id)}</span></div>`).join('')}</div>`;
}

function tvDawn(v) {
  const d = v.phase.died || [];
  return `<div class="tv-msg">${sunSvg()}<p class="big">${d.length ? (d.length === 1 ? 'Stanotte è morto…' : 'Stanotte sono morti…') : 'Stanotte nessuno è morto'}</p>
    ${d.length ? `<div class="tv-nominees deaths">${d.map((id, i) => `<div class="pl dead" style="--d:${i}">${av(P(id), 92)}<span class="nm">${nameOf(id)}</span>${(v.phase.unknown || []).includes(id) ? '<span class="votes">per cause ignote</span>' : ''}</div>`).join('')}</div>` : '<p>Il villaggio tira un sospiro di sollievo.</p>'}</div>`;
}

function tvEnd(v) {
  const r = v.phase.result;
  const winners = new Set(r.winners || []);
  const ps = v.players.filter((p) => !p.isMaster);
  return `<div class="banner ${r.winner}"><h2>${WIN_TITLE[r.winner]}</h2></div>
    <div class="tv-cards reveal-all">${ps.map((p, i) => `<div class="tv-card ${winners.has(p.id) ? 'win' : ''} ${p.alive ? '' : 'dead'}" style="--d:${i}"><img src="${cardImage(p.role)}" srcset="${cardSrcset(cardImage(p.role))}" sizes="170px" alt="${esc(ROLES[p.role].name)}" decoding="async"><span class="nm">${esc(p.name)}</span></div>`).join('')}</div>
    ${statsPanel()}`;
}

// ---------- come si gioca ----------
const TUTORIAL = [
  { title: 'Lo scopo', art: () => `<div class="fan small">${['contadino', 'lupo', 'veggente'].map((k, i) => `<img src="/carte/mini/${k}.webp" alt="" style="--i:${i - 1}">`).join('')}</div>`,
    text: 'Nel villaggio di Tabula si nascondono dei lupi mannari. Di notte i lupi sbranano qualcuno, di giorno il villaggio vota chi mandare al rogo. Il villaggio vince se elimina tutti i lupi, i lupi se restano solo loro. Alcune figure giocano per conto proprio.' },
  { title: 'La tua carta', art: () => `<div class="fan small">${['/carte/mini/retro.webp', '/carte/mini/medium.webp'].map((src, i) => `<img src="${src}" alt="" style="--i:${i - 0.5}">`).join('')}</div>`,
    text: 'All\'inizio ognuno riceve una carta segreta: trascinala col dito per girarla, si richiude da sola. Non mostrarla a nessuno. Quello che scopri di notte resta nel Diario. Sotto la carta trovi il PIN per rientrare se cambi telefono.' },
  { title: 'La notte', art: () => moonSvg(),
    text: 'Tutti chiudono gli occhi. Il master chiama i personaggi uno alla volta: apre gli occhi solo chi viene chiamato, sceglie sul telefono e conferma. Con la notte anti-sbirciata vibrano tutti i telefoni e tutti toccano un nome, così nessuno capisce chi agisce.' },
  { title: 'Il giorno', art: () => sunSvg(),
    text: 'All\'alba si scopre chi è morto. Poi si discute: si può dichiarare il proprio ruolo, anche mentendo, ma non mostrare la carta. Si vota con un tocco sul nome: i due più votati salgono al rogo, si difendono e il ballottaggio decide chi brucia.' },
  { title: 'Il master', art: () => `<img class="tut-narr" src="/carte/mini/narratore.webp" alt="">`,
    text: 'Il narratore può essere la voce registrata (da un telefono o dalla TV) oppure una persona: in quel caso vede ruoli e scelte notturne, legge il copione e manda avanti le fasi dalla sua console. La TV si collega con 4 cifre: apri il sito sulla TV e tocca "Usa come TV".' },
];

function tutorialView() {
  if (st.tutorial == null) return '';
  const i = st.tutorial;
  const t = TUTORIAL[i];
  return `<div class="tutorial" role="dialog" aria-label="Come si gioca" data-key="tut"><div class="tut-card panel">
    <button class="tut-x" data-a="tutClose" aria-label="Chiudi">${ICON.close}</button>
    <div class="tut-art">${t.art()}</div>
    <h2 class="center">${t.title}</h2>${divider()}
    <p>${t.text}</p>
    <div class="tut-dots">${TUTORIAL.map((_, k) => `<span class="${k === i ? 'on' : ''}"></span>`).join('')}</div>
    <div class="row"><button class="btn-ghost grow" data-a="tutPrev" ${i === 0 ? 'disabled' : ''}>‹ Indietro</button>${i < TUTORIAL.length - 1 ? '<button class="btn-primary grow" data-a="tutNext">Avanti ›</button>' : '<button class="btn-primary grow" data-a="tutClose">Ho capito!</button>'}</div>
  </div></div>`;
}

// ---------- galleria delle carte ----------
const GALLERY_EXTRA = [
  { key: '_retro', name: 'Retro', img: BACK_IMAGE, desc: 'Il dorso di tutte le carte di Lupus in Fabula.' },
  { key: '_narratore', name: 'Narratore', img: NARRATOR_IMAGE, desc: 'Conduce il gioco e narra gli eventi. Nell\'app è la voce registrata, oppure una persona che fa da master.' },
  { key: '_fantasma', name: 'Fantasma', img: GHOST_IMAGE, desc: 'Chi viene eliminato diventa un fantasma: osserva in silenzio fino alla fine.' },
];
const TEAM_ORDER = ['villaggio', 'lupi', 'solo'];

function galleryView() {
  if (!st.gallery) return '';
  const sel = st.gallerySel;
  if (sel) {
    const extra = GALLERY_EXTRA.find((e) => e.key === sel);
    const name = extra ? extra.name : ROLES[sel].name;
    const desc = extra ? extra.desc : ROLES[sel].desc;
    const team = extra ? null : roleTeam(sel);
    return `<div class="gallery" data-key="gal:${esc(sel)}"><div class="gallery-in">
      <div class="row"><button class="btn-ghost btn-small" data-a="galleryBack">‹ Tutte le carte</button><span class="grow"></span><button class="btn-ghost btn-small" data-a="galleryClose">Chiudi</button></div>
      <div class="fc-wrap" data-gallery-slot data-keep style="margin-top:14px"></div>
      <h2 class="center" style="margin-top:22px">${esc(name)}</h2>
      ${team ? `<p class="center"><span class="chip ${team}">${TEAM_COLORS[team].label}</span></p>` : ''}
      <p class="center gal-desc">${esc(desc)}</p>
      <p class="center muted small">Trascina o tocca la carta per girarla</p>
    </div></div>`;
  }
  const byTeam = TEAM_ORDER.map((t) => {
    const keys = Object.keys(ROLES).filter((k) => roleTeam(k) === t);
    return `<h3 class="gal-h team-${t}">${TEAM_COLORS[t].label}</h3><div class="gal-grid">${keys.map((k) => galleryTile(k, ROLES[k].name, cardImage(k))).join('')}</div>`;
  }).join('');
  const extras = `<h3 class="gal-h">Il resto del mazzo</h3><div class="gal-grid">${GALLERY_EXTRA.map((e) => galleryTile(e.key, e.name, e.img)).join('')}</div>`;
  return `<div class="gallery" data-key="gal"><div class="gallery-in">
    <div class="row"><h2 class="grow" style="margin:0">Le carte</h2><button class="btn-ghost btn-small" data-a="galleryClose">Chiudi</button></div>
    <p class="muted">Tocca una carta per ammirarla e girarla.</p>${byTeam}${extras}</div></div>`;
}

function galleryTile(key, name, img) {
  return `<button class="gal-tile" data-a="galleryOpen" data-k="${key}"><img src="${miniOf(img)}" alt="" loading="lazy" decoding="async" width="240" height="360"><span>${esc(name)}</span></button>`;
}

function mountGallery() {
  const slot = $app.querySelector('[data-gallery-slot]');
  if (!slot || !st.galleryCard) return;
  if (st.galleryCard.el.parentNode !== slot) slot.appendChild(st.galleryCard.el);
}

// ---------- fogli ----------
function sheet() {
  if (!st.sheet) return '';
  const v = st.v;
  let inner = '';
  if (st.sheet === 'card') inner = `<h3>La tua carta</h3>${cardBlock()}${pinHint()}`;
  else if (st.sheet === 'diary') {
    const n = v.me?.notes || [];
    inner = `<h3>Diario</h3><p class="muted small center">Solo tu vedi queste note.</p>${n.length ? n.slice().reverse().map((x) => `<div class="note"><div class="when">${x.day ? `Giorno ${x.day}` : `Notte ${x.night}`}</div>${esc(x.text)}</div>`).join('') : '<p class="muted center">Ancora niente.</p>'}`;
  } else if (st.sheet === 'audio') {
    const p = audio.prefs;
    const sw = (k, on, label, sub) => `<div class="toggle"><div><div>${label}</div>${sub ? `<div class="muted small">${sub}</div>` : ''}</div><button class="sw ${on ? 'on' : ''}" data-a="pref" data-k="${k}" aria-label="${label}"></button></div>`;
    inner = `<h3>Audio</h3>
      ${sw('master', isAudioMaster(), 'Questo telefono fa la voce', v.tvCount ? 'C\'è una TV collegata: di solito la voce esce da lì.' : 'Voce, musica ed effetti escono solo da qui. Mettilo al centro del tavolo.')}
      ${sw('voice', p.voice, 'Voce del narratore', isHuman() && !v.settings.masterVoice ? 'Con il master in persona legge lui: qui restano musica ed effetti.' : 'Registrata, calda e bassa')}
      ${sw('ambient', p.ambient, 'Ambienti (notte e giorno)')}
      ${sw('fx', p.fx, 'Effetti speciali', 'Ululati, campana, tamburo, fuoco')}
      <div class="toggle"><span>Volume</span><input type="range" min="0" max="1" step="0.05" value="${p.volume}" data-a="vol" style="width:150px"></div>
      <button class="btn-mint btn-block" data-a="testvoice">${ICON.play} Prova la voce</button>`;
  } else if (st.sheet === 'tv') {
    inner = `<h3>${ICON.tv} Collega la TV</h3>
      <ol class="steps"><li>Sulla TV (o sul PC attaccato alla TV) apri il browser su <b>${esc(location.host)}/tv</b></li><li>Compariranno 4 cifre: scrivile qui sotto</li></ol>
      <input id="tvcode" class="code" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="4" placeholder="0000" autocomplete="off">
      <button class="btn-primary btn-block big" data-a="tvlink">${ICON.tv}<span>Collega</span></button>
      <p class="muted small center">${v.tvCount ? `${ICON.check} ${v.tvCount === 1 ? 'Una TV è già collegata' : `${v.tvCount} schermi collegati`}. ` : ''}Puoi anche aprire direttamente <b>${esc(location.host)}/${esc(v.code)}/tv</b>.</p>`;
  } else if (st.sheet === 'game') {
    const playing = !['lobby', 'end'].includes(v.phase.type);
    const t = v.phase.type;
    const quick = playing ? `<div class="row wrap" style="justify-content:center">
        ${v.paused ? `<button class="btn-mint btn-small" data-a="resume">${ICON.play} Riprendi</button>` : `<button class="btn-primary btn-small" data-a="pause">${ICON.pause} Pausa</button>`}
        ${!v.paused && ['reveal', 'discussion', 'defense', 'vote1', 'vote2'].includes(t) ? `<button class="btn-ghost btn-small" data-a="extend">${ICON.plus} 1 minuto</button>` : ''}
        ${!v.paused && !isHuman() && ['reveal', 'dawn', 'discussion', 'defense', 'execution'].includes(t) ? `<button class="btn-ghost btn-small" data-a="avanti">${ICON.next} Avanti</button>` : ''}
      </div><div class="spacer"></div>` : '';
    const gone = playing ? v.players.filter((p) => p.alive && !p.isMaster) : [];
    const retire = playing ? (st.confirm?.startsWith('retire:')
      ? `<p>Far uscire <b>${nameOf(st.confirm.slice(7))}</b>? Conta come morto e la sua carta resta segreta fino alla fine.</p><button class="btn-rose btn-block" data-a="retire" data-id="${st.confirm.slice(7)}">Sì, esce dalla partita</button><div class="spacer"></div><button class="btn-ghost btn-block" data-a="confirm" data-k="">Annulla</button>`
      : `<details class="retire"><summary>Qualcuno lascia il tavolo?</summary><p class="muted small">Toccalo per farlo uscire dalla partita: non blocca più turni e votazioni.</p><div class="players">${gone.map((p) => `<button class="pl ${p.connected ? '' : 'off'}" data-a="confirm" data-k="retire:${p.id}">${av(p)}<span class="nm">${esc(p.name)}</span>${p.connected ? '' : '<span class="votes">scollegato</span>'}</button>`).join('')}</div></details>`) + '<div class="spacer"></div>' : '';
    const tvBtn = `<button class="btn-ghost btn-block" data-a="sheet" data-s="tv">${ICON.tv} ${v.tvCount ? 'TV collegata ✓' : 'Collega la TV'}</button><div class="spacer"></div>`;
    inner = `<h3>Partita</h3>${quick}${retire}${tvBtn}
      ${v.isHost && playing ? (st.confirm === 'abort'
        ? `<p>Terminare la partita? Verranno rivelati tutti i ruoli e potrete ricominciare con gli stessi giocatori.</p><button class="btn-rose btn-block" data-a="abort">Sì, termina la partita</button><div class="spacer"></div><button class="btn-ghost btn-block" data-a="confirm" data-k="">Annulla</button>`
        : '<button class="btn-primary btn-block" data-a="confirm" data-k="abort">Termina la partita</button><p class="muted small">Rivela i ruoli e torna a fine partita, da lì si può ricominciare.</p>') : ''}
      ${v.isHost ? `<div class="spacer"></div>${closeRoomBlock()}` : ''}`;
  } else if (st.sheet.startsWith('player:')) {
    const id = st.sheet.slice(7);
    const p = P(id);
    if (!p) { st.sheet = null; return ''; }
    const isM = isHuman() && v.settings.masterPid === id;
    inner = `<div class="center">${av(p, 64)}<h3 style="margin-top:8px">${esc(p.name)}</h3></div>
      <button class="btn-ghost btn-block" data-a="makemaster" data-id="${id}">${ICON.mask} ${isM ? 'Non fa più il master' : 'Fa il master (racconta e non gioca)'}</button><div class="spacer"></div>
      <button class="btn-ghost btn-block" data-a="makehost" data-id="${id}">${ICON.crown} Rendi host</button><div class="spacer"></div>
      <button class="btn-rose btn-block" data-a="kick" data-id="${id}">${ICON.door} Espelli dalla stanza</button>`;
  }
  return `<div class="sheet-bg" data-a="closesheet" data-key="sheet:${esc(st.sheet)}"><div class="sheet" data-stop="1">${inner}<div class="spacer"></div><button class="btn-ghost btn-block" data-a="closesheet">Chiudi</button></div></div>`;
}

function closeRoomBlock() {
  return st.confirm === 'close'
    ? `<p>Chiudere la stanza? Tutti verranno disconnessi e la stanza sarà cancellata.</p><button class="btn-rose btn-block" data-a="close">Sì, chiudi la stanza</button><div class="spacer"></div><button class="btn-ghost btn-block" data-a="confirm" data-k="">Annulla</button>`
    : `<button class="btn-ghost btn-block" data-a="confirm" data-k="close">${ICON.door} Chiudi la stanza</button><p class="muted small center">Per smettere di giocare: tutti escono e i dati vengono cancellati.</p>`;
}

// ---------- eventi ----------
const handlers = {
  async create() {
    const nm = document.getElementById('nm').value.trim();
    if (!nm) return toast('Scrivi il tuo nome');
    st.name = nm; localStorage.setItem('lupus:name', nm);
    try {
      const r = await fetch('/api/new', { method: 'POST' });
      const { code } = await r.json();
      go(code);
    } catch { toast('Impossibile creare la stanza'); }
  },
  enter() {
    const nm = document.getElementById('nm').value.trim();
    const cd = document.getElementById('cd').value.trim().toUpperCase();
    if (!nm) return toast('Scrivi il tuo nome');
    if (!/^[A-Z]{4}$/.test(cd)) return toast('Il codice ha 4 lettere');
    st.name = nm; localStorage.setItem('lupus:name', nm);
    go(cd);
  },
  join() {
    const nm = document.getElementById('nm').value.trim();
    if (!nm) return toast('Scrivi il tuo nome');
    st.name = nm; localStorage.setItem('lupus:name', nm);
    st.fatal = null; st.needName = false; render(); connect();
  },
  home() {
    rtc?.stop(); st.tvPair = false; st.pairWs?.close();
    history.pushState({}, '', '/'); st.code = null; st.tv = false; st.fatal = null; st.needName = false; st.canRejoin = false; st.closedRoom = false; st.v = null; render();
  },
  tvMode() { history.pushState({}, '', '/tv'); st.tvPair = true; audio.unlock({ session: true }); startPairing(); },
  share() {
    const link = roomLink();
    if (navigator.share) navigator.share({ title: 'Lupus in Fabula', text: waText().replace(link, '').trim(), url: link }).catch(() => {});
    else navigator.clipboard?.writeText(link).then(() => toast('Link copiato'), () => toast(link));
  },
  qrBig() { st.qrBig = true; render(); const b = document.getElementById('qr-big'); const q = document.getElementById('qr'); if (b && q) { b.innerHTML = q.innerHTML; b.__qr = q.__qr; } },
  qrClose(d, el, e) { if (e.target.closest('.qr-card') && !e.target.closest('[data-a="qrClose"].btn-ghost')) return; st.qrBig = false; render(); },
  async tvlink() {
    const code = (document.getElementById('tvcode')?.value || '').trim();
    if (!/^\d{4}$/.test(code)) return toast('Scrivi le 4 cifre che vedi sulla TV');
    if (st.linking === code) return;
    st.linking = code; setTimeout(() => { if (st.linking === code) st.linking = null; }, 4000);
    try {
      const r = await fetch('/api/tvlink', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, room: st.code }) });
      const j = await r.json();
      if (!r.ok || j.error) return toast(j.error || 'Collegamento non riuscito');
      st.sheet = null; render(); toast('TV collegata: tra un attimo entra nella stanza'); haptic(20);
    } catch { toast('Collegamento non riuscito'); }
  },
  set(d) {
    let val = d.v;
    if (val === 'true') val = true; else if (val === 'false') val = false;
    send({ type: 'settings', settings: { [d.k]: val } });
  },
  lupi(d) {
    const s = st.v.settings;
    const cur = s.lupi ?? 2;
    send({ type: 'settings', settings: { lupi: Math.max(1, Math.min(10, cur + Number(d.d))) } });
  },
  special(d) {
    const cur = new Set(st.v.settings.specials || []);
    const pairs = { giulietta: 'romeo', romeo: 'giulietta', duca: 'duchessa', duchessa: 'duca' };
    const on = !cur.has(d.k);
    for (const k of [d.k, pairs[d.k]].filter(Boolean)) on ? cur.add(k) : cur.delete(k);
    send({ type: 'settings', settings: { specials: [...cur] } });
  },
  start() { audio.unlock({ session: isAudioMaster() }); haptic(20); send({ type: 'start' }); },
  ready() { haptic(); send({ type: 'ready' }); },
  pick(d) {
    const ph = st.v.phase;
    if (ph.type === 'vote1' || ph.type === 'vote2') { haptic(15); send({ type: 'vote', target: d.id }); return; }
    st.sel = d.id; haptic(8);
    // i lupi che hanno già scelto cambiano la vittima con un solo tocco
    if (ph.action?.step === 'lupi' && ph.action.mine && !ph.action.mine.pass) { send({ type: 'night', choice: { target: d.id } }); }
    render();
  },
  confirmTarget() {
    const t = st.sel || st.v.phase.action?.mine?.target;
    if (!t) return;
    haptic(20);
    send({ type: 'night', choice: { target: t } });
  },
  confirmCarcere(d) { if (st.sel) { haptic(20); send({ type: 'night', choice: { op: d.op, target: st.sel } }); } },
  carcere(d) { st.carcere = d.op; st.sel = null; render(); },
  night(d) { haptic(15); send({ type: 'night', choice: JSON.parse(d.c) }); },
  avanti() { haptic(15); send({ type: 'avanti' }); },
  decoyPick(d) { st.decoySel = d.id; render(); },
  decoyOk() { st.decoyDone = true; st.decoySel = null; render(); },
  gallery() { st.gallery = true; st.gallerySel = null; st.galleryCard = null; render(); window.scrollTo(0, 0); },
  galleryClose() { st.gallery = false; st.gallerySel = null; st.galleryCard = null; render(); },
  galleryBack() { st.gallerySel = null; st.galleryCard = null; render(); },
  galleryOpen(d) {
    const k = d.k;
    const extra = GALLERY_EXTRA.find((e) => e.key === k);
    const front = extra ? `<img class="fc-img" src="${extra.img}" srcset="${cardSrcset(extra.img)}" sizes="(min-width: 600px) 340px, 78vw" alt="" draggable="false">` : cardFront(k);
    const back = k === '_retro' ? `<img class="fc-img" src="${GHOST_IMAGE}" alt="" draggable="false">` : cardBack();
    st.gallerySel = k;
    st.galleryCard = createFlipCard({ front, back, autoHideMs: 0, startFaceUp: true });
    render();
  },
  confirm(d) { st.confirm = d.k || null; render(); },
  rejoin() {
    const nm = document.getElementById('nm').value.trim();
    const pin = document.getElementById('pin').value.trim();
    if (!nm) return toast('Scrivi il tuo nome');
    if (!/^\d{4}$/.test(pin)) return toast('Il PIN ha 4 cifre');
    st.name = nm; localStorage.setItem('lupus:name', nm);
    st.pin = pin; st.fatal = null; render(); connect();
  },
  pause() { send({ type: 'pause' }); },
  resume() { audio.unlock({ session: isAudioMaster() }); send({ type: 'resume' }); },
  extend() { send({ type: 'extend' }); },
  retire(d) { send({ type: 'retire', target: d.id }); st.confirm = null; render(); },
  claimhost() { send({ type: 'claimhost' }); },
  settingsToggle() { st.settingsOpen = !st.settingsOpen; render(); },
  tutorial() { st.tutorial = 0; render(); },
  tutNext() { st.tutorial = Math.min(TUTORIAL.length - 1, st.tutorial + 1); render(); },
  tutPrev() { st.tutorial = Math.max(0, st.tutorial - 1); render(); },
  tutClose() { st.tutorial = null; render(); },
  tvAudio(d, el) {
    const wasLocked = st.downWasLocked || !audio.isUnlocked() || el.classList.contains('locked');
    st.downWasLocked = false;
    if (isAudioMaster() && wasLocked) { audio.unlock({ session: true }); render(); return; }
    audio.setPref('masterTv', !isAudioMaster());
    audio.unlock({ session: isAudioMaster() });
    if (!isAudioMaster()) { audio.stopVoice(); audio.setAmbience(null); }
    render();
  },
  unlockAudio() { audio.unlock({ session: true }); render(); },
  abort() { st.confirm = null; st.sheet = null; send({ type: 'abort' }); },
  close() { st.confirm = null; send({ type: 'close' }); },
  newgame() { send({ type: 'newgame' }); },
  sheet(d) { st.sheet = d.s; st.confirm = null; st.card?.hide(true); render(); if (d.s === 'tv') setTimeout(() => document.getElementById('tvcode')?.focus(), 80); },
  closesheet(d, el, e) { if (e.target.closest('[data-stop]') && el.classList.contains('sheet-bg')) return; st.sheet = null; st.confirm = null; st.card?.hide(true); render(); },
  kick(d) { send({ type: 'kick', target: d.id }); st.sheet = null; render(); },
  makehost(d) { send({ type: 'host', target: d.id }); st.sheet = null; render(); },
  makemaster(d) {
    const s = st.v.settings;
    const off = isHuman() && s.masterPid === d.id;
    send({ type: 'settings', settings: off ? { masterPid: null } : { master: 'umano', masterPid: d.id } });
    st.sheet = null; render();
    if (!off) toast(`${P(d.id)?.name || ''} farà il master`);
  },
  mtab(d) { st.mtab = d.k; render(); window.scrollTo(0, 0); },
  pref(d) {
    const k = d.k;
    if (k === 'master') { const on = !isAudioMaster(); try { localStorage.setItem(amKey(), on ? '1' : '0'); } catch { /* */ } }
    else audio.setPref(k, !audio.prefs[k]);
    audio.unlock({ session: isAudioMaster() });
    if (k === 'master' && !isAudioMaster()) { audio.stopVoice(); audio.setAmbience(null); }
    if (k === 'master' && isAudioMaster() && st.v) onState(st.v); else render();
  },
  testvoice() { audio.unlock({ session: true }); audio.testVoice(st.v?.settings?.voiceStyle || 'classico'); },
};

$app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-a]');
  if (!el) return;
  const a = el.dataset.a;
  if (a === 'closesheet' && el.classList.contains('sheet-bg') && e.target.closest('[data-stop]')) return;
  if (['setsel', 'setstr', 'setpid', 'vol'].includes(a)) return;
  if (el.disabled) return;
  const h = handlers[a];
  if (h) h(el.dataset, el, e);
});
$app.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset?.a === 'setsel') send({ type: 'settings', settings: { [el.dataset.k]: Number(el.value) } });
  if (el.dataset?.a === 'setstr') send({ type: 'settings', settings: { [el.dataset.k]: el.value } });
  if (el.dataset?.a === 'setpid') send({ type: 'settings', settings: { masterPid: el.value || null } });
});
$app.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset?.a === 'vol') audio.setPref('volume', Number(el.value));
  if (el.id === 'tvcode' && /^\d{4}$/.test(el.value.trim())) handlers.tvlink();
});
$app.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'pin') { handlers.rejoin(); return; }
  if (e.target.id === 'tvcode') { handlers.tvlink(); return; }
  if (e.target.id === 'nm' || e.target.id === 'cd') {
    const btn = $app.querySelector('[data-a="rejoin"], [data-a="join"], [data-a="enter"], [data-a="create"]');
    if (e.target.id === 'cd') handlers.enter(); else if (btn) btn.click();
  }
});

// ogni tocco riattiva l'audio se il telefono l'ha sospeso (iOS lo fa dopo chiamate o blocco schermo)
document.addEventListener('pointerdown', () => {
  st.downWasLocked = !audio.isUnlocked(); // il clic che segue sblocca soltanto, non cambia impostazioni
  const am = isAudioMaster();
  if (!audio.isUnlocked() || am) audio.unlock({ session: am });
}, { passive: true });
audio.onAudioState(() => { if (st.v || st.tv) render(); });

// timer
function tickTimers() {
  for (const el of document.querySelectorAll('[data-ends]')) {
    const left = Number(el.dataset.ends) - nowS();
    const txt = fmt(left);
    if (el.textContent !== txt) el.textContent = txt;
    el.classList.toggle('low', left < 10000);
  }
  for (const el of document.querySelectorAll('[data-away-since]')) el.hidden = nowS() - Number(el.dataset.awaySince) < 30000;
}
setInterval(tickTimers, 250);

function go(code) {
  history.pushState({}, '', `/${code}`);
  st.code = code; st.v = null; st.fatal = null; st.lastCue = null; st.closedRoom = false;
  render(); connect();
}
window.addEventListener('popstate', () => {
  st.code = codeFromPath(); st.tv = isTvPath(); st.tvPair = isTvPairPath();
  if (!st.tvPair && st.pairWs) { st.pairWs.onclose = null; st.pairWs.close(); st.pairWs = null; }
  if (st.ws) { st.ws.onclose = null; st.ws.close(); }
  st.v = null; render();
  if (st.code) connect(); else if (st.tvPair) startPairing();
});

audio.loadVoiceManifest().then(() => { if (st.v) render(); });
// cache di carte, voce e font per i caricamenti successivi (vedi sw.js)
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
render();
if (st.tvPair) startPairing();
else if (st.code) {
  if (!st.tv && !st.name && !localStorage.getItem(`lupus:token:${st.code}`)) { st.needName = true; render(); } else connect();
}
