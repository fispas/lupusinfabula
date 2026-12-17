import { ROLES, SPECIAL_ORDER, MIN_PLAYERS, MAX_PLAYERS } from './engine/roles.js';
import { STEP_LABEL, STYLES, STYLE_KEYS } from './engine/voice.js';
import * as audio from './audio.js';
import { cardFront, cardBack, roleThumb, roleTeam, preloadCards, cardImage, miniOf, PROVISIONAL, GHOST_IMAGE, NARRATOR_IMAGE, BACK_IMAGE, TEAM_COLORS } from './cards.js';
import { createFlipCard } from './flipcard.js';

const $app = document.getElementById('app');
const AV = ['#8E3B2E', '#4E6B3A', '#2B4262', '#B48537', '#5A4A78', '#7A5A3A', '#3F6E6A', '#9A5B6E', '#6B7A3A', '#A0703A', '#4A5A8E', '#8A4A32'];
const NIGHT_PHASES = new Set(['night']);

const st = {
  code: codeFromPath(), ws: null, v: null, offset: 0, conn: 'off', lastCue: null,
  revealed: false, sel: null, carcere: null, sheet: null, fatal: null, needName: false,
  name: localStorage.getItem('lupus:name') || '', phaseKey: '', wake: null, backoff: 500,
};

// ---------- utilità ----------
function codeFromPath() {
  const m = location.pathname.match(/^\/([A-Za-z]{4})\/?$/);
  return m ? m[1].toUpperCase() : null;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nowS = () => Date.now() + st.offset;
const P = (id) => st.v?.players.find((p) => p.id === id);
const nameOf = (id) => esc(P(id)?.name || '?');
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
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2600);
}
function av(p, size = 46) {
  const initial = esc((p.name || '?').trim().charAt(0).toUpperCase());
  return `<span class="av" style="background:${AV[p.avatar % AV.length]};width:${size}px;height:${size}px">${initial}</span>`;
}
function fmt(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
const isAudioMaster = () => (audio.prefs.master ?? !!st.v?.isHost);

// ---------- connessione ----------
function connect() {
  if (!st.code) return;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws/${st.code}`);
  st.ws = ws; st.conn = 'connecting';
  ws.onopen = () => {
    st.conn = 'on'; st.backoff = 500;
    ws.send(JSON.stringify({ t: 'hello', token: tokenFor(st.code), name: st.name }));
  };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'state') { st.offset = m.serverNow - Date.now(); onState(m.v); }
    else if (m.t === 'closed') roomClosed();
    else if (m.t === 'error') {
      if (m.fatal) {
        st.fatal = m.error; st.needName = /nome/i.test(m.error);
        ws.onclose = null; ws.close(); render();
      } else toast(m.error);
    }
  };
  ws.onclose = () => {
    st.conn = 'off'; render();
    if (!st.fatal) setTimeout(connect, (st.backoff = Math.min(st.backoff * 2, 8000)));
  };
}
setInterval(() => { if (st.ws?.readyState === 1) st.ws.send('{"t":"ping"}'); }, 25000);
const send = (a) => {
  if (st.ws?.readyState !== 1) { toast('Connessione in corso…'); return; }
  st.ws.send(JSON.stringify({ t: 'act', a }));
};

function onState(v) {
  const prevAction = st.v?.phase?.action;
  st.v = v;
  const ph = v.phase;
  const key = `${ph.type}|${ph.step?.key || ''}|${ph.stage || ''}|${v.night}|${v.day}`;
  if (key !== st.phaseKey) { st.phaseKey = key; st.sel = null; st.carcere = null; st.decoySel = null; st.decoyDone = false; if (st.card && ph.type !== 'reveal') st.card.hide(true); }
  if (v.me?.role && !st.preloaded) { preloadCards([v.me.role]); st.preloaded = true; }

  // voce ed effetti: solo il dispositivo "master", solo i cue nuovi
  const maxSeq = v.cues.length ? v.cues[v.cues.length - 1].seq : 0;
  if (st.lastCue == null) {
    st.lastCue = maxSeq;
  } else if (maxSeq > st.lastCue) {
    for (const c of v.cues) if (c.seq > st.lastCue && isAudioMaster()) playCue(c);
    st.lastCue = maxSeq;
  }
  if (isAudioMaster()) {
    if (NIGHT_PHASES.has(ph.type)) audio.setAmbience('night');
    else if (['lobby'].includes(ph.type)) audio.setAmbience(null);
    else audio.setAmbience('day');
  } else audio.setAmbience(null);

  // vibrazione quando tocca a te di notte (hai gli occhi chiusi!)
  // di notte vibrano tutti i telefoni dei vivi a ogni turno: la vibrazione non tradisce chi agisce
  const stepKey = ph.type === 'night' && ph.stage === 'act' ? `${v.night}|${ph.stepIndex}` : null;
  if (stepKey && stepKey !== st.lastVibStep && v.me?.alive && navigator.vibrate) navigator.vibrate([90, 60, 90]);
  st.lastVibStep = stepKey;
  void prevAction;
  if (ph.type !== 'lobby') keepAwake();
  render();
}

function roomClosed() {
  st.closedRoom = true;
  if (st.ws) { st.ws.onclose = null; try { st.ws.close(); } catch { /* */ } }
  localStorage.removeItem(`lupus:token:${st.code}`);
  audio.stopVoice(); audio.setAmbience(null);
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
  audio.say(c, st.v?.settings?.voiceStyle || 'classico');
}

async function keepAwake() {
  if (st.wake || !('wakeLock' in navigator)) return;
  try {
    st.wake = await navigator.wakeLock.request('screen');
    st.wake.addEventListener('release', () => { st.wake = null; });
  } catch { /* */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && st.v && st.v.phase.type !== 'lobby') keepAwake(); });

// ---------- render ----------
function render() {
  const v = st.v;
  const nightUI = !!v && NIGHT_PHASES.has(v.phase.type);
  document.body.classList.toggle('night', nightUI);
  document.querySelector('meta[name=theme-color]').content = nightUI ? '#15223A' : '#EADBB8';
  if (!st.code) { $app.innerHTML = homeView() + galleryView(); mountGallery(); return; }
  if (st.closedRoom) {
    $app.innerHTML = `<div class="logo">${logoSvg()}<h2>La stanza è stata chiusa</h2><p class="muted">L'host ha chiuso la stanza ${esc(st.code)}.</p></div>
      <button class="btn-primary btn-block" data-a="home">Torna all'inizio</button>`;
    return;
  }
  if (st.fatal || st.needName) { $app.innerHTML = joinView(); return; }
  if (!v) { $app.innerHTML = `<div class="big-center"><div class="logo">${logoSvg()}</div><p class="muted">Mi collego al villaggio…</p></div>`; return; }
  let body;
  if (v.isMaster && v.phase.type !== 'lobby') body = masterView();
  else body = ({
    lobby: lobbyView, reveal: revealView, night: nightView, dawn: dawnView, discussion: discussionView,
    vote1: vote1View, defense: defenseView, vote2: vote2View, execution: executionView, end: endView,
  }[v.phase.type] || (() => ''))();
  $app.innerHTML = header() + body + dock() + sheet() + galleryView();
  mountCard();
  mountGallery();
  if (v.phase.type === 'lobby') drawQr();
  tickTimers();
}

function logoSvg() {
  return `<img class="hero" src="/carte/retro.webp" alt="" width="150">`;
}

const PHASE_TITLE = {
  lobby: 'Il villaggio si riunisce', reveal: 'La tua carta', night: 'Notte', dawn: 'Alba', discussion: 'Il dibattito',
  vote1: 'Prima votazione', defense: 'I sospettati', vote2: 'Il rogo', execution: 'Il rogo', end: 'Fine della partita',
};

function header() {
  const v = st.v; const ph = v.phase;
  let title = PHASE_TITLE[ph.type] || '';
  if (ph.type === 'night') title = `Notte ${v.night}`;
  if (['discussion', 'vote1', 'defense', 'vote2', 'execution'].includes(ph.type)) title = `Giorno ${v.day} · ${PHASE_TITLE[ph.type]}`;
  const timer = ph.endsAt ? `<span class="timer" data-ends="${ph.endsAt}"></span>` : '';
  const dot = `<span class="status-dot ${st.conn === 'on' ? '' : 'off'}" title="${st.conn === 'on' ? 'Connesso' : 'Riconnessione…'}"></span>`;
  return `<div class="top"><div class="title"><div class="phase-title">${esc(title)}</div><div class="muted" style="font-size:14px">Stanza ${esc(v.code)} ${dot}</div></div>${timer}</div>`;
}

function dock() {
  const v = st.v;
  const inGame = v.phase.type !== 'lobby' && v.me;
  const btns = [];
  if (inGame) btns.push(`<button class="btn-ghost" data-a="sheet" data-s="card">La mia carta</button>`);
  if (inGame) btns.push(`<button class="btn-ghost" data-a="sheet" data-s="diary">Diario${v.me.notes.length ? ` · ${v.me.notes.length}` : ''}</button>`);
  btns.push(`<button class="btn-ghost" data-a="sheet" data-s="audio">${isAudioMaster() ? 'Voce: qui' : 'Audio'}</button>`);
  if (v.phase.type === 'lobby' || v.isMaster) btns.push(`<button class="btn-ghost" data-a="gallery">Carte</button>`);
  if (v.isHost && v.phase.type !== 'lobby') btns.push(`<button class="btn-ghost" data-a="sheet" data-s="game">Partita</button>`);
  return `<nav class="dock">${btns.join('')}</nav>`;
}

// ---------- home / ingresso ----------
function homeView() {
  return `<div class="logo">${logoSvg()}<h1 style="margin-top:18px">Lupus in Fabula</h1><span class="ornament">✦ ☾ ✦</span><div class="subtitle">Il villaggio di Tabula ti aspetta</div></div>
  <div class="panel stack">
    <div><label class="field" for="nm">Il tuo nome</label><input id="nm" type="text" maxlength="18" autocomplete="nickname" value="${esc(st.name)}" placeholder="Fispa"></div>
    <button class="btn-primary btn-block" data-a="create">Crea una stanza</button>
  </div>
  <div class="spacer"></div>
  <div class="panel stack">
    <div><label class="field" for="cd">Hai un codice?</label><input id="cd" class="code" type="text" maxlength="4" autocapitalize="characters" placeholder="ABCD"></div>
    <button class="btn-mint btn-block" data-a="enter">Entra</button>
  </div>
  <div class="spacer"></div>
  <button class="btn-ghost btn-block" data-a="gallery">Ammira le carte</button>
  <p class="muted center" style="margin-top:18px;font-size:14px">Da ${MIN_PLAYERS} a ${MAX_PLAYERS} giocatori, ognuno col proprio telefono. Nessuna registrazione.</p>`;
}

function joinView() {
  const fatalOnly = st.fatal && !st.needName;
  return `<div class="logo">${logoSvg()}<h2>Stanza ${esc(st.code)}</h2></div>
  <div class="panel stack">
    ${st.fatal ? `<p class="center" style="color:var(--danger)">${esc(st.fatal)}</p>` : ''}
    ${fatalOnly ? '' : `<div><label class="field" for="nm">Il tuo nome</label><input id="nm" type="text" maxlength="18" value="${esc(st.name)}" placeholder="Il tuo nome"></div>
    <button class="btn-primary btn-block" data-a="join">Entra nel villaggio</button>`}
    <button class="btn-ghost btn-block" data-a="home">Torna all'inizio</button>
  </div>`;
}

// ---------- lobby ----------
function lobbyView() {
  const v = st.v; const s = v.settings;
  const gamers = v.players.length - (s.master === 'umano' ? 1 : 0);
  const link = `${location.origin}/${v.code}`;
  const deck = Object.entries(v.deckPreview || {}).map(([r, n]) => `<span class="chip ${roleTeam(r)}">${n > 1 ? `${n}× ` : ''}${esc(ROLES[r].name)}</span>`).join('');
  let html = v.isHost ? settingsPanel(s) + '<div class="spacer"></div>' : '';
  html += `<div class="panel center stack">
    <div class="muted">Codice stanza</div>
    <div class="room-code">${esc(v.code)}</div>
    <div class="qr" id="qr"></div>
    <div class="row" style="justify-content:center"><button class="btn-mint btn-small" data-a="share" data-link="${esc(link)}">Condividi il link</button></div>
  </div><div class="spacer"></div>
  <div class="panel"><h3>Al tavolo (${v.players.length})</h3><div class="players">${v.players.map((p) => `
    <${v.isHost && p.id !== v.you ? `button data-a="kickask" data-id="${p.id}"` : 'div'} class="pl ${p.connected ? '' : 'off'}">
      ${p.isHost ? '<span class="tag">host</span>' : ''}${av(p)}<span class="nm">${esc(p.name)}${p.id === v.you ? ' (tu)' : ''}</span>
    </${v.isHost && p.id !== v.you ? 'button' : 'div'}>`).join('')}</div></div>
  <div class="spacer"></div>
  <div class="panel"><h3>Il mazzo</h3><div class="deck">${deck || '<span class="muted">Servono giocatori</span>'}</div>
    <p class="muted" style="font-size:14px">${s.mode === 'estesa' ? 'Le figure si aggiungono in automatico in base al numero di giocatori.' : s.mode === 'base' ? 'Solo carte base: lupi, veggente, prostituta, medium e contadini.' : 'Scegli tu lupi e figure speciali.'}</p></div>
  <div class="spacer"></div>`;
  if (v.isHost) html += `
    <button class="btn-primary btn-block" data-a="start" ${gamers < MIN_PLAYERS ? 'disabled' : ''}>${gamers < MIN_PLAYERS ? `Servono almeno ${MIN_PLAYERS} giocatori (${gamers})` : `Inizia la partita · ${gamers} giocatori`}</button>
    <p class="muted center" style="font-size:14px">Tocca un giocatore per espellerlo o renderlo host.</p>
    <div class="spacer"></div>${closeRoomBlock()}`;
  else html += `<div class="panel center"><p>In attesa che l'host avvii la partita…</p><p class="muted" style="font-size:14px">Tieni il telefono a portata di mano: di notte vibrerà quando tocca a te.</p></div>`;
  return html;
}

function seg(name, value, opts) {
  return `<div class="seg">${opts.map(([val, label]) => `<button class="${String(value) === String(val) ? 'on' : ''}" data-a="set" data-k="${name}" data-v="${val}">${label}</button>`).join('')}</div>`;
}

function settingsPanel(s) {
  const specials = [...new Set(SPECIAL_ORDER.flat())];
  const chosen = new Set(s.specials || []);
  let custom = '';
  if (s.mode === 'personalizzata') {
    custom = `<div class="toggle"><span>Lupi</span><div class="row"><button class="icon-btn" data-a="lupi" data-d="-1">−</button><b>${s.lupi ?? 'auto'}</b><button class="icon-btn" data-a="lupi" data-d="1">+</button></div></div>
    <div style="padding:8px 0"><div class="muted" style="font-size:14px;margin-bottom:6px">Figure speciali</div><div class="deck">${specials.map((k) => `<button class="chip ${chosen.has(k) ? roleTeam(k) : ''}" style="min-height:0;${chosen.has(k) ? '' : 'opacity:.55'}" data-a="special" data-k="${k}">${esc(ROLES[k].name)}</button>`).join('')}</div>
    <p class="muted" style="font-size:13px">Giulietta e Romeo, Duca e Duchessa entrano solo in coppia. I posti rimasti sono Contadini.</p></div>`;
  }
  const opt = (k, vals) => `<select data-a="setsel" data-k="${k}">${vals.map(([v, l]) => `<option value="${v}" ${s[k] === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  return `<div class="panel"><h3>Imposta la partita</h3>
    <div class="toggle" style="display:block"><div class="muted" style="font-size:14px;margin-bottom:6px">Modalità</div>${seg('mode', s.mode, [['base', 'Base'], ['estesa', 'Estesa'], ['personalizzata', 'Su misura']])}</div>
    ${custom}
    <div class="toggle" style="display:block"><div class="muted" style="font-size:14px;margin-bottom:6px">Master</div>${seg('master', s.master, [['virtuale', 'Virtuale (voce)'], ['umano', 'Lo faccio io']])}</div>
    <div class="toggle" style="display:block"><div class="muted" style="font-size:14px;margin-bottom:6px">Voce del master</div>
      <select data-a="setstr" data-k="voiceStyle">${STYLE_KEYS.map((k) => `<option value="${k}" ${s.voiceStyle === k ? 'selected' : ''}>${STYLES[k].label} — ${STYLES[k].desc}</option>`).join('')}</select>
      <button class="btn-ghost btn-small" style="margin-top:8px" data-a="testvoice">Ascolta un assaggio</button></div>
    <div class="toggle" style="display:block"><div class="muted" style="font-size:14px;margin-bottom:6px">I lupi vincono quando</div>${seg('winRule', s.winRule, [['tutti', 'Restano solo loro'], ['parita', 'Pareggiano i numeri']])}</div>
    <div class="toggle" style="display:block"><div class="muted" style="font-size:14px;margin-bottom:6px">Voti</div>${seg('votePublic', s.votePublic, [['true', 'Palesi'], ['false', 'Segreti']])}</div>
    <div class="toggle"><span>Dibattito</span><div style="width:140px">${opt('discussionSec', [[60, '1 min'], [120, '2 min'], [180, '3 min'], [300, '5 min'], [600, '10 min']])}</div></div>
    <div class="toggle"><span>Turno notturno</span><div style="width:140px">${opt('nightActSec', [[30, '30 s'], [45, '45 s'], [60, '60 s'], [90, '90 s']])}</div></div>
    <div class="toggle"><span>Votazione</span><div style="width:140px">${opt('voteSec', [[45, '45 s'], [60, '60 s'], [90, '90 s'], [120, '2 min']])}</div></div>
    <div class="toggle"><span>Difesa</span><div style="width:140px">${opt('defenseSec', [[20, '20 s'], [30, '30 s'], [45, '45 s'], [60, '60 s']])}</div></div>
  </div>`;
}

async function drawQr() {
  const el = document.getElementById('qr');
  if (!el) return;
  if (!drawQr.lib) {
    try { drawQr.lib = (await import('./vendor/qrcode.mjs')).default; } catch { el.classList.add('hidden'); return; }
  }
  const q = drawQr.lib(0, 'M');
  q.addData(`${location.origin}/${st.v.code}`); q.make();
  const target = document.getElementById('qr');
  if (target) target.innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
}

// ---------- carta 3D ----------
// Un'unica carta che sopravvive ai re-render: lo slot nell'HTML viene riempito dopo ogni render.
function cardBlock() {
  if (!st.v.me) return '';
  return `<div class="fc-wrap" data-card-slot></div><p class="fc-hint muted" id="card-hint"></p>`;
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

function mountCard() {
  const slot = $app.querySelector('[data-card-slot]');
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
  slot.appendChild(st.card.el);
  const h = document.getElementById('card-hint'); if (h) h.innerHTML = cardHint();
}

function revealView() {
  const ph = st.v.phase;
  return `${cardBlock()}
    <button class="btn-primary btn-block" data-a="ready" ${ph.iAmReady ? 'disabled' : ''}>${ph.iAmReady ? 'Fatto, aspettiamo gli altri' : 'Ho visto la mia carta'}</button>
    <p class="center muted">${ph.readyCount} su ${ph.total} pronti</p>`;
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
  return `<svg class="moon" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="34" fill="#F1E2BC"/><circle cx="64" cy="40" r="30" fill="#15223A"/><circle cx="22" cy="20" r="1.8" fill="#FFF4D6"/><circle cx="84" cy="74" r="1.4" fill="#E9E0FB"/></svg>`;
}

function nightView() {
  const v = st.v; const ph = v.phase;
  const label = ph.step ? `Si sveglia: ${esc(ph.step.label)}` : 'Il villaggio si addormenta';
  if (ph.action) return `<p class="center muted">${label}</p>` + actionView(ph.action);
  // anti-sbirciata: durante ogni turno anche chi non agisce tocca un nome, con una schermata identica
  if (ph.stage === 'act' && v.me?.alive) return `<p class="center muted">${label}</p>` + decoyView();
  const dead = v.me && !v.me.alive;
  // la risposta di stanotte (Veggente, Medium, Copiatore, Lupo bastonato) resta visibile
  const ans = !dead ? lastNoteTonight() : null;
  return `<div class="big-center">${dead ? ghostCard() : moonSvg()}
    ${ans ? `<div class="answer" style="margin-bottom:14px">${esc(ans)}</div>` : ''}
    <h2>${dead ? 'Sei uno spirito' : 'Occhi chiusi'}</h2>
    <p class="muted">${dead ? 'Resta in silenzio e non rivelare nulla.' : ans ? 'Memorizzala, poi chiudi gli occhi. La trovi anche nel Diario.' : 'Il telefono vibrerà quando sarà il tuo momento.'}</p>
    <p class="muted" style="margin-top:20px">${label}</p></div>`;
}

function ghostCard() {
  return `<img src="${GHOST_IMAGE}" alt="Fantasma" style="width:min(52vw,210px);border-radius:12px;box-shadow:0 10px 24px rgba(0,0,0,.4);margin:6px auto 12px;display:block">`;
}

function decoyView() {
  const v = st.v;
  if (st.decoyDone) {
    return `<div class="panel stack center"><h3>Fatto</h3><p class="muted">Chiudi gli occhi quando il master te lo dice.</p></div>`;
  }
  const ids = v.players.filter((p) => p.alive && !p.isMaster && p.id !== v.you).map((p) => p.id);
  return `<div class="panel stack"><h3 class="center">Tocca un nome a caso</h3>
    <p class="muted center" style="font-size:15px">Anche se non è il tuo turno: così nessuno capisce chi sta agendo.</p>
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
  return last && last.night === st.v.night ? last.text : null;
}

function actionView(a) {
  const v = st.v;
  const done = a.mine && a.step !== 'lupi' && a.step !== 'amanti';
  if (done) {
    const ans = ['veggente', 'medium', 'copiatore', 'bastonato'].includes(a.step) ? lastNoteTonight() : null;
    return `<div class="panel stack center">${ans ? `<div class="answer">${esc(ans)}</div>` : '<h3>Fatto</h3>'}
      <p class="muted">Chiudi gli occhi quando il master te lo dice.</p></div>`;
  }
  if (a.kind === 'ack') {
    return `<div class="panel stack center"><h3>Vi riconoscete</h3><p>${a.see.map(nameOf).join(', ')}</p>
      <button class="btn-primary btn-block" data-a="night" data-c='{"ok":true}'>Ok</button></div>`;
  }
  if (a.kind === 'casa') {
    const mine = a.mine?.casa; const his = a.partnerChoice?.casa;
    const b = (k, l) => `<button class="${mine === k ? 'btn-primary' : 'btn-ghost'} btn-block" data-a="night" data-c='{"casa":"${k}"}'>${l}</button>`;
    return `<div class="panel stack"><h3>Dove dormite stanotte?</h3><p>Sei con <b>${a.see.map(nameOf).join('')}</b>.</p>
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
    const op = a.prisoner ? 'sostituisci' : 'imprigiona';
    return `<div class="panel stack"><h3>${a.prisoner ? 'Chi metti in cella al suo posto?' : 'Chi imprigioni?'}</h3>
      ${targetGrid(a.targets, { selected: st.sel })}
      <button class="btn-primary btn-block" data-a="confirmCarcere" data-op="${op}" ${st.sel ? '' : 'disabled'}>Conferma</button>
      <button class="btn-ghost btn-block" data-a="night" data-c='{"op":"nulla"}'>Nessuno</button></div>`;
  }
  // bersaglio
  let counts = null; let packLine = '';
  if (a.step === 'lupi') {
    counts = {};
    for (const [id, c] of Object.entries(a.packChoices)) if (c?.target) counts[c.target] = (counts[c.target] || 0) + 1;
    for (const k of Object.keys(counts)) counts[k] = '🐺'.repeat(counts[k]);
    const others = a.pack.filter((id) => id !== v.you);
    packLine = `<p class="muted center">${others.length ? `Il tuo branco: <b>${others.map(nameOf).join(', ')}</b>. Dovete scegliere la stessa vittima.` : 'Sei l\'unico lupo rimasto.'}</p>`;
  }
  const sel = st.sel ?? a.mine?.target ?? null;
  return `<div class="panel stack"><h3 class="center">${esc(ASK[a.step] || 'Scegli')}</h3>${packLine}
    ${a.targets.length ? targetGrid(a.targets, { selected: sel, counts }) : '<p class="center muted">Nessuno da scegliere.</p>'}
    <button class="btn-primary btn-block" data-a="confirmTarget" ${sel ? '' : 'disabled'}>${a.step === 'lupi' && a.mine ? 'Cambia scelta' : 'Conferma'}</button>
    <button class="btn-ghost btn-block" data-a="night" data-c='{"pass":true}'>Nessuno stanotte</button></div>`;
}

// ---------- giorno ----------
function dawnView() {
  const d = st.v.phase.died || [];
  return `<div class="big-center"><svg class="moon" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="62" r="26" fill="#FFD68A"/><path d="M10 62 H90" stroke="#E8B4A0" stroke-width="3"/><path d="M50 20 v10 M24 32 l6 6 M76 32 l-6 6" stroke="#FFD68A" stroke-width="4" stroke-linecap="round"/></svg>
    <h2>${d.length ? (d.length === 1 ? 'Stanotte è morto' : 'Stanotte sono morti') : 'Stanotte nessuno è morto'}</h2>
    ${d.length ? `<div class="players" style="max-width:360px;margin:14px auto">${d.map((id) => `<div class="pl dead">${av(P(id))}<span class="nm">${nameOf(id)}</span>${(st.v.phase.unknown || []).includes(id) ? '<span class="votes">per cause ignote</span>' : ''}</div>`).join('')}</div>` : '<p class="muted">Il villaggio tira un sospiro di sollievo.</p>'}
    ${st.v.me && !st.v.me.alive && d.includes(st.v.you) ? '<p><b>Sei tu.</b> Da ora resti in silenzio: non puoi parlare né mostrare la carta.</p>' : ''}</div>`;
}

function aliveGrid(opts = {}) {
  const ps = st.v.players.filter((p) => !p.isMaster);
  return `<div class="players">${ps.map((p) => `<div class="pl ${p.alive ? '' : 'dead'} ${p.connected ? '' : 'off'}">${av(p)}<span class="nm">${esc(p.name)}</span>${opts.tag?.(p) || ''}</div>`).join('')}</div>`;
}

function discussionView() {
  const v = st.v; const ph = v.phase;
  const meAlive = v.me?.alive;
  return `<div class="panel stack">
    <p>Discutete: chi di voi nasconde il lupo? Si può dichiarare il proprio ruolo, ma non mostrare la carta.</p>
    ${ph.censured ? `<p class="muted">${nameOf(ph.censured)} oggi è stato zittito: non potrà votare.</p>` : ''}
    ${aliveGrid()}
    ${!meAlive && v.me ? ghostCard() : ''}
    ${meAlive ? `<button class="${ph.iAmReady ? 'btn-mint' : 'btn-primary'} btn-block" data-a="ready">${ph.iAmReady ? 'Pronto a votare ✓' : 'Sono pronto a votare'}</button>` : '<p class="center muted">Sei uno spirito: ascolta in silenzio.</p>'}
    <p class="center muted">${ph.readyCount} su ${ph.aliveCount} pronti · si vota quando sono pronti più della metà</p></div>`;
}

function voteBody(candidates, title) {
  const v = st.v; const ph = v.phase;
  const can = ph.eligible.includes(v.you);
  let why = '';
  if (!can) why = !v.me?.alive ? 'Sei uno spirito: non voti.' : ph.censured === v.you ? 'Sei stato censurato: oggi non voti.' : 'Sei tra i sospettati: non voti.';
  return `<div class="panel stack"><h3 class="center">${title}</h3>
    ${can ? targetGrid(candidates, { selected: ph.myVote }) : `<p class="center">${why}</p>`}
    ${can && ph.myVote ? `<p class="center">Hai votato <b>${nameOf(ph.myVote)}</b>. Puoi cambiare finché non votano tutti.</p>` : ''}
    <p class="center muted">${ph.votedCount} su ${ph.eligible.length} hanno votato${ph.secret ? ' · voto segreto' : ''}</p></div>`;
}

function vote1View() {
  const v = st.v;
  const c = v.players.filter((p) => p.alive && !p.isMaster && p.id !== v.you).map((p) => p.id);
  return voteBody(c, 'Chi mandi al rogo?');
}

function tallyBlock(vt, ids) {
  if (!vt) return '';
  const t = vt.tally || {};
  const rows = (ids || Object.keys(t)).filter((id) => t[id] || ids).sort((a, b) => (t[b] || 0) - (t[a] || 0)).map((id) => {
    const who = !vt.secret && vt.votes ? Object.entries(vt.votes).filter(([, x]) => x === id).map(([k]) => nameOf(k)).join(', ') : '';
    return `<div class="row" style="padding:6px 0;border-bottom:1px dashed var(--line)"><b class="grow">${nameOf(id)}</b><span>${t[id] || 0} ${(t[id] || 0) === 1 ? 'voto' : 'voti'}</span></div>${who ? `<div class="muted" style="font-size:13px;margin:-2px 0 6px">da ${who}</div>` : ''}`;
  }).join('');
  return `<div class="panel"><h3>Voti</h3>${rows || '<p class="muted">Nessun voto</p>'}${vt.secret ? '<p class="muted" style="font-size:13px">Voto segreto: si vedono solo i totali.</p>' : ''}</div>`;
}

function defenseView() {
  const v = st.v; const ph = v.phase;
  const mine = ph.nominees.includes(v.you);
  return `<div class="panel center stack"><h3>Salgono al rogo</h3>
    <div class="players" style="max-width:300px;margin:0 auto">${ph.nominees.map((id) => `<div class="pl">${av(P(id), 56)}<span class="nm">${nameOf(id)}</span></div>`).join('')}</div>
    ${ph.owlNote ? `<p class="muted">Il gufo ha portato al rogo ${nameOf(ph.owlNote.in)} al posto di ${nameOf(ph.owlNote.out)}.</p>` : ''}
    ${mine ? `<p>Hai pochi istanti per difenderti.</p><button class="btn-primary btn-block" data-a="ready" ${ph.iAmReady ? 'disabled' : ''}>${ph.iAmReady ? 'Fatto' : 'Ho finito di parlare'}</button>` : '<p class="muted">Ascolta la loro difesa.</p>'}
  </div><div class="spacer"></div>${tallyBlock(ph.vote1)}`;
}

function vote2View() {
  const ph = st.v.phase;
  return voteBody(ph.nominees, 'Chi brucia sul rogo?');
}

function executionView() {
  const ph = st.v.phase;
  const me = ph.eliminated === st.v.you;
  return `<div class="big-center"><svg class="moon" viewBox="0 0 100 100" aria-hidden="true"><path d="M50 14 Q66 36 60 50 Q72 44 70 30 Q86 52 74 74 Q64 90 50 90 Q36 90 26 74 Q14 52 30 30 Q28 44 40 50 Q34 36 50 14 Z" fill="#FFB997"/><path d="M50 50 Q60 62 56 74 Q54 84 50 84 Q46 84 44 74 Q40 62 50 50 Z" fill="#FCEBA8"/></svg>
    <h2>${nameOf(ph.eliminated)} brucia sul rogo</h2>
    ${ph.tie ? '<p class="muted">Parità: ha deciso la sorte.</p>' : ''}
    ${me ? '<p><b>Sei tu.</b> Da ora resti in silenzio.</p>' : '<p class="muted">La sua carta resta segreta fino alla fine.</p>'}</div>${tallyBlock(ph.vote2, ph.nominees)}`;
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
    ${solo.length ? `<p style="font-size:15px">Vincono anche: ${solo.map((id) => `${nameOf(id)} (${esc(ROLES[P(id).role].name)})`).join(', ')}</p>` : ''}</div>
    <div class="spacer"></div>
    <div class="players">${ps.map((p) => `<div class="pl ${p.alive ? '' : 'dead'} ${winners.has(p.id) ? 'win' : ''}">
      ${roleThumb(p.role, 46)}<span class="nm"><b>${esc(p.name)}</b></span><span class="votes">${esc(ROLES[p.role].name)}${p.role !== p.origRole ? `<br>(era ${esc(ROLES[p.origRole].name)})` : ''}</span></div>`).join('')}</div>
    <div class="spacer"></div>
    <div class="panel"><h3>Cos'è successo</h3><div class="log">${(v.log || []).map((l) => `<div><span class="muted">${l.day ? `G${l.day}` : `N${l.night}`}</span> ${esc(l.text)}</div>`).join('')}</div></div>
    <div class="spacer"></div>
    ${v.isHost ? `<button class="btn-primary btn-block" data-a="newgame">Nuova partita con gli stessi giocatori</button><div class="spacer"></div>${closeRoomBlock()}` : '<p class="center muted">L\'host può avviare una nuova partita.</p>'}`;
}

// ---------- master umano ----------
function masterView() {
  const v = st.v; const ph = v.phase;
  const ps = v.players.filter((p) => !p.isMaster);
  let now = '';
  if (ph.type === 'night') {
    const ms = ph.masterStep;
    now = ph.stage === 'intro' ? '<p>Di\' a tutti di chiudere gli occhi.</p>'
      : ms ? `<p><b>${esc(STEP_LABEL[ms.key])}</b> · ${ph.stage === 'act' ? (ms.real ? 'svegli, stanno scegliendo' : 'nessuno attivo: fai una pausa credibile') : 'chiedi di richiudere gli occhi'}</p>
        ${ms.actors.map((id) => `<p>${nameOf(id)}: ${choiceText(ms.choices[id])}</p>`).join('')}` : '';
  } else if (ph.type === 'vote1' || ph.type === 'vote2') {
    now = `<p>${ph.votedCount} su ${ph.eligible.length} hanno votato</p>${Object.entries(ph.masterVotes || {}).map(([a, b]) => `<div class="muted" style="font-size:14px">${nameOf(a)} → ${nameOf(b)}</div>`).join('')}`;
  } else if (ph.type === 'defense') now = `<p>Sospettati: ${ph.nominees.map(nameOf).join(' e ')}</p>`;
  else if (ph.type === 'dawn') now = `<p>Morti stanotte: ${(ph.died || []).map(nameOf).join(', ') || 'nessuno'}</p>`;
  else if (ph.type === 'execution') now = `<p>Al rogo: ${nameOf(ph.eliminated)}</p>`;
  else if (ph.type === 'end') return endView();
  const mi = v.masterInfo || {};
  return `<div class="panel stack"><div class="row"><img src="${NARRATOR_IMAGE}" alt="" style="width:72px;border-radius:6px;box-shadow:0 4px 10px rgba(0,0,0,.3)"><h3 class="grow" style="text-align:left">Sei il narratore</h3></div>${now}
    ${ph.type !== 'end' ? '<button class="btn-primary btn-block" data-a="avanti">Avanti</button>' : ''}</div>
    <div class="spacer"></div>
    <div class="players">${ps.map((p) => `<div class="pl ${p.alive ? '' : 'dead'}">${roleThumb(p.role, 40)}<span class="nm"><b>${esc(p.name)}</b></span><span class="votes">${esc(ROLES[p.role].name)}${mi.prisoner === p.id ? ' · in cella' : ''}${(mi.infected || []).includes(p.id) ? ' · infetto' : ''}</span></div>`).join('')}</div>
    <div class="spacer"></div>
    <div class="panel"><h3>Registro</h3><div class="log">${(v.log || []).slice().reverse().map((l) => `<div><span class="muted">${l.day ? `G${l.day}` : `N${l.night}`}</span> ${esc(l.text)}</div>`).join('')}</div></div>`;
}

function choiceText(c) {
  if (!c) return '<span class="muted">sta scegliendo…</span>';
  if (c.pass) return 'nessuno';
  if (c.target) return `→ ${nameOf(c.target)}${c.op ? ` (${c.op})` : ''}`;
  if (c.op) return c.op;
  if (c.casa) return `casa di ${c.casa}`;
  if (typeof c.segreto === 'boolean') return c.segreto ? 'voti segreti' : 'voti palesi';
  return 'ok';
}

// ---------- galleria delle carte ----------
const GALLERY_EXTRA = [
  { key: '_retro', name: 'Retro', img: BACK_IMAGE, desc: 'Il dorso di tutte le carte di Lupus in Fabula.' },
  { key: '_narratore', name: 'Narratore', img: NARRATOR_IMAGE, desc: 'Conduce il gioco e narra gli eventi. Nell\'app è il master virtuale, oppure chi sceglie "Lo faccio io".' },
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
    const missing = !extra && PROVISIONAL.has(sel);
    return `<div class="gallery"><div class="gallery-in">
      <div class="row"><button class="btn-ghost btn-small" data-a="galleryBack">‹ Tutte le carte</button><span class="grow"></span><button class="btn-ghost btn-small" data-a="galleryClose">Chiudi</button></div>
      <div class="fc-wrap" data-gallery-slot style="margin-top:14px"></div>
      <h2 class="center" style="margin-top:22px">${esc(name)}</h2>
      ${team ? `<p class="center"><span class="chip ${team}">${TEAM_COLORS[team].label}</span>${missing ? ' <span class="chip">illustrazione provvisoria</span>' : ''}</p>` : ''}
      <p class="center" style="max-width:420px;margin:8px auto">${esc(desc)}</p>
      <p class="center muted" style="font-size:14px">Trascina o tocca la carta per girarla</p>
    </div></div>`;
  }
  const byTeam = TEAM_ORDER.map((t) => {
    const keys = Object.keys(ROLES).filter((k) => roleTeam(k) === t);
    return `<h3 style="margin:18px 0 8px">${TEAM_COLORS[t].label}</h3><div class="gal-grid">${keys.map((k) => galleryTile(k, ROLES[k].name, cardImage(k))).join('')}</div>`;
  }).join('');
  const extras = `<h3 style="margin:18px 0 8px">Il resto del mazzo</h3><div class="gal-grid">${GALLERY_EXTRA.map((e) => galleryTile(e.key, e.name, e.img)).join('')}</div>`;
  return `<div class="gallery"><div class="gallery-in">
    <div class="row"><h2 class="grow" style="margin:0">Le carte</h2><button class="btn-ghost btn-small" data-a="galleryClose">Chiudi</button></div>
    <p class="muted">Tocca una carta per ammirarla e girarla.</p>${byTeam}${extras}</div></div>`;
}

function galleryTile(key, name, img) {
  const face = img ? `<img src="${miniOf(img)}" alt="" loading="lazy" decoding="async" width="240" height="360">` : `<div class="gal-fallback">${roleThumb(key, 56)}</div>`;
  return `<button class="gal-tile" data-a="galleryOpen" data-k="${key}">${face}<span>${esc(name)}</span></button>`;
}

function mountGallery() {
  const slot = $app.querySelector('[data-gallery-slot]');
  if (!slot || !st.galleryCard) return;
  slot.appendChild(st.galleryCard.el);
}

// ---------- fogli ----------
function sheet() {
  if (!st.sheet) return '';
  const v = st.v;
  let inner = '';
  if (st.sheet === 'card') inner = `<h3>La tua carta</h3>${cardBlock()}`;
  else if (st.sheet === 'diary') {
    const n = v.me?.notes || [];
    inner = `<h3>Diario</h3><p class="muted" style="font-size:14px">Solo tu vedi queste note.</p>${n.length ? n.slice().reverse().map((x) => `<div class="note"><div class="when">${x.day ? `Giorno ${x.day}` : `Notte ${x.night}`}</div>${esc(x.text)}</div>`).join('') : '<p class="muted">Ancora niente.</p>'}`;
  } else if (st.sheet === 'audio') {
    const p = audio.prefs;
    const sw = (k, on, label, sub) => `<div class="toggle"><div><div>${label}</div>${sub ? `<div class="muted" style="font-size:13px">${sub}</div>` : ''}</div><button class="sw ${on ? 'on' : ''}" data-a="pref" data-k="${k}" aria-label="${label}"></button></div>`;
    inner = `<h3>Audio</h3>
      ${sw('master', isAudioMaster(), 'Questo telefono fa da master', 'Voce, musica ed effetti escono solo da qui. Mettilo al centro del tavolo.')}
      ${sw('voice', p.voice, 'Voce del master')}
      ${sw('ambient', p.ambient, 'Ambienti (notte e giorno)')}
      ${sw('fx', p.fx, 'Effetti speciali', 'Ululati, campana, tamburo, fuoco')}
      <div class="toggle" style="display:block"><div class="muted" style="font-size:14px;margin-bottom:6px">Voce</div>${seg('voiceMode', p.voiceMode, [['browser', 'Del telefono'], ['mp3', 'Registrata']]).replaceAll('data-a="set"', 'data-a="vmode"')}
        <p class="muted" style="font-size:13px">"Registrata" usa i file mp3 in /voice/ se presenti, altrimenti torna alla voce del telefono.</p></div>
      <div class="toggle"><span>Volume</span><input type="range" min="0" max="1" step="0.05" value="${p.volume}" data-a="vol" style="width:150px"></div>
      <button class="btn-mint btn-block" data-a="testvoice">Prova la voce</button>`;
  } else if (st.sheet === 'rules') {
    const keys = Object.keys(ROLES);
    inner = `<h3>I personaggi</h3>${keys.map((k) => `<div class="row" style="align-items:flex-start;padding:8px 0;border-bottom:1px dashed var(--line)">${roleThumb(k, 44)}<div><b>${esc(ROLES[k].name)}</b> <span class="chip ${roleTeam(k)}">${{ villaggio: 'Villaggio', lupi: 'Lupi', solo: 'Solitario' }[roleTeam(k)]}</span><div style="font-size:14px">${esc(ROLES[k].desc)}</div></div></div>`).join('')}`;
  } else if (st.sheet === 'game') {
    const playing = !['lobby', 'end'].includes(v.phase.type);
    inner = `<h3>Partita</h3>
      ${playing ? (st.confirm === 'abort'
        ? `<p>Terminare la partita? Verranno rivelati tutti i ruoli e potrete ricominciare con gli stessi giocatori.</p><button class="btn-rose btn-block" data-a="abort">Sì, termina la partita</button><div class="spacer"></div><button class="btn-ghost btn-block" data-a="confirm" data-k="">Annulla</button>`
        : '<button class="btn-primary btn-block" data-a="confirm" data-k="abort">Termina la partita</button><p class="muted" style="font-size:14px">Rivela i ruoli e torna a fine partita, da lì si può ricominciare.</p>') : ''}
      <div class="spacer"></div>${closeRoomBlock()}`;
  } else if (st.sheet.startsWith('kick:')) {
    const id = st.sheet.slice(5);
    inner = `<h3>${nameOf(id)}</h3><button class="btn-rose btn-block" data-a="kick" data-id="${id}">Espelli dalla stanza</button><div class="spacer"></div><button class="btn-ghost btn-block" data-a="makehost" data-id="${id}">Rendi host</button>`;
  }
  return `<div class="sheet-bg" data-a="closesheet"><div class="sheet" data-stop="1">${inner}<div class="spacer"></div><button class="btn-ghost btn-block" data-a="closesheet">Chiudi</button></div></div>`;
}

function closeRoomBlock() {
  return st.confirm === 'close'
    ? `<p>Chiudere la stanza? Tutti verranno disconnessi e la stanza sarà cancellata.</p><button class="btn-rose btn-block" data-a="close">Sì, chiudi la stanza</button><div class="spacer"></div><button class="btn-ghost btn-block" data-a="confirm" data-k="">Annulla</button>`
    : '<button class="btn-ghost btn-block" data-a="confirm" data-k="close">Chiudi la stanza</button><p class="muted" style="font-size:14px">Per smettere di giocare: tutti escono e i dati vengono cancellati.</p>';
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
  home() { history.pushState({}, '', '/'); st.code = null; st.fatal = null; st.needName = false; st.closedRoom = false; st.v = null; render(); },
  share(d) {
    const link = d.link;
    if (navigator.share) navigator.share({ title: 'Lupus in Fabula', text: 'Vieni a giocare a Lupus!', url: link }).catch(() => {});
    else navigator.clipboard?.writeText(link).then(() => toast('Link copiato'));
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
  start() { audio.unlock(); send({ type: 'start' }); },
  ready() { send({ type: 'ready' }); },
  pick(d) {
    const ph = st.v.phase;
    if (ph.type === 'vote1' || ph.type === 'vote2') { send({ type: 'vote', target: d.id }); return; }
    st.sel = d.id; render();
  },
  confirmTarget() {
    if (!st.sel && !st.v.phase.action?.mine?.target) return;
    send({ type: 'night', choice: { target: st.sel || st.v.phase.action.mine.target } });
  },
  confirmCarcere(d) { if (st.sel) send({ type: 'night', choice: { op: d.op, target: st.sel } }); },
  carcere(d) { st.carcere = d.op; st.sel = null; render(); },
  night(d) { send({ type: 'night', choice: JSON.parse(d.c) }); },
  avanti() { send({ type: 'avanti' }); },
  decoyPick(d) { st.decoySel = d.id; render(); },
  decoyOk() { st.decoyDone = true; st.decoySel = null; render(); },
  gallery() { st.gallery = true; st.gallerySel = null; st.galleryCard = null; render(); window.scrollTo(0, 0); },
  galleryClose() { st.gallery = false; st.gallerySel = null; st.galleryCard = null; render(); },
  galleryBack() { st.gallerySel = null; st.galleryCard = null; render(); },
  galleryOpen(d) {
    const k = d.k;
    const extra = GALLERY_EXTRA.find((e) => e.key === k);
    const front = extra ? `<img class="fc-img" src="${extra.img}" alt="" draggable="false">` : cardFront(k);
    const back = k === '_retro' ? `<img class="fc-img" src="${GHOST_IMAGE}" alt="" draggable="false">` : cardBack();
    st.gallerySel = k;
    st.galleryCard = createFlipCard({ front, back, autoHideMs: 0, startFaceUp: true });
    render();
  },
  confirm(d) { st.confirm = d.k || null; render(); },
  abort() { st.confirm = null; st.sheet = null; send({ type: 'abort' }); },
  close() { st.confirm = null; send({ type: 'close' }); },
  newgame() { send({ type: 'newgame' }); },
  sheet(d) { st.sheet = d.s; st.confirm = null; st.card?.hide(true); render(); },
  closesheet(d, el, e) { if (e.target.closest('[data-stop]') && el.classList.contains('sheet-bg')) return; st.sheet = null; st.card?.hide(true); render(); },
  kickask(d) { st.sheet = `kick:${d.id}`; render(); },
  kick(d) { send({ type: 'kick', target: d.id }); st.sheet = null; render(); },
  makehost(d) { send({ type: 'host', target: d.id }); st.sheet = null; render(); },
  pref(d) {
    const k = d.k;
    if (k === 'master') audio.setPref('master', !isAudioMaster());
    else audio.setPref(k, !audio.prefs[k]);
    audio.unlock();
    if (k === 'master' && !isAudioMaster()) { audio.stopVoice(); audio.setAmbience(null); }
    render();
  },
  vmode(d) { audio.setPref('voiceMode', d.v); render(); },
  testvoice() { audio.unlock(); audio.stopVoice(); audio.testVoice(st.v?.settings?.voiceStyle || 'classico'); },
};

$app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-a]');
  if (!el) return;
  const a = el.dataset.a;
  if (a === 'closesheet' && el.classList.contains('sheet-bg') && e.target.closest('[data-stop]')) return;
  if (['setsel', 'setstr', 'vol'].includes(a)) return;
  if (el.disabled) return;
  const h = handlers[a];
  if (h) h(el.dataset, el, e);
});
$app.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset?.a === 'setsel') send({ type: 'settings', settings: { [el.dataset.k]: Number(el.value) } });
  if (el.dataset?.a === 'setstr') send({ type: 'settings', settings: { [el.dataset.k]: el.value } });
});
$app.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset?.a === 'vol') audio.setPref('volume', Number(el.value));
});
$app.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  if (e.target.id === 'nm' || e.target.id === 'cd') {
    const btn = $app.querySelector('[data-a="join"], [data-a="enter"], [data-a="create"]');
    if (e.target.id === 'cd') handlers.enter(); else if (btn) btn.click();
  }
});


// primo tocco: sblocca l'audio (iOS lo richiede)
document.addEventListener('pointerdown', () => audio.unlock(), { once: true });

// timer
function tickTimers() {
  for (const el of document.querySelectorAll('[data-ends]')) {
    const left = Number(el.dataset.ends) - nowS();
    el.textContent = fmt(left);
    el.classList.toggle('low', left < 10000);
  }
}
setInterval(tickTimers, 250);

function go(code) {
  history.pushState({}, '', `/${code}`);
  st.code = code; st.v = null; st.fatal = null; st.lastCue = null;
  render(); connect();
}
window.addEventListener('popstate', () => { st.code = codeFromPath(); if (st.ws) { st.ws.onclose = null; st.ws.close(); } st.v = null; render(); if (st.code) connect(); });

audio.detectVoiceMode().then(() => { if (st.sheet === 'audio') render(); });
render();
if (st.code) {
  if (!st.name && !localStorage.getItem(`lupus:token:${st.code}`)) { st.needName = true; render(); } else connect();
}
