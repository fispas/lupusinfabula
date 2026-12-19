// Motore di Lupus in Fabula. Puro, deterministico (rng con seme nello stato), serializzabile in JSON.
// API: createGame, join, setConnected, act, tick, nextDeadline, viewFor

import { ROLES, composeDeck, deckSummary, MIN_PLAYERS, MAX_PLAYERS } from './roles.js';
import { STEP_LABEL, STYLE_KEYS } from './voice.js';

export const DEFAULT_SETTINGS = {
  mode: 'estesa',          // 'base' | 'estesa' | 'personalizzata'
  lupi: null,              // solo personalizzata
  specials: null,          // solo personalizzata: array di chiavi
  master: 'virtuale',      // 'virtuale' | 'umano' (una persona fa il master e non gioca)
  masterPid: null,         // master umano: chi lo fa (null = l'host)
  masterVoice: false,      // master umano: la voce registrata legge comunque il copione
  winRule: 'tutti',        // 'tutti' (regolamento) | 'parita'
  votePublic: true,        // voti palesi (lo Scrutatore può renderli segreti)
  voiceStyle: 'classico',  // stile del master: classico | blackhumor | irriverente | horror
  antiPeek: false,         // notte anti-sbirciata: a ogni turno tutti toccano un nome (e i telefoni vibrano)
  video: false,            // videochiamata integrata (per giocare a distanza)
  revealSec: 60,
  nightActSec: 60,
  discussionSec: 180,
  voteSec: 90,
  defenseSec: 45,
};

const T = { intro: 7, gap: 4, fakeMin: 5, fakeMax: 10, dawn: 11, sospetti: 6, execution: 9 };
const MAX_DAYS = 40;

// ---------- rng ----------
function rnd(s) {
  let t = (s.rng = (s.rng + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const rint = (s, a, b) => a + Math.floor(rnd(s) * (b - a + 1));
function shuffle(s, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd(s) * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- helpers ----------
const P = (s, id) => s.players.find((p) => p.id === id);
const gamers = (s) => s.players.filter((p) => !p.isMaster);
const alive = (s) => gamers(s).filter((p) => p.alive);
const aliveRole = (s, r) => alive(s).filter((p) => p.role === r);
const isMasterUmano = (s) => s.settings.master === 'umano';
// con il master in persona i passaggi narrativi aspettano il suo "Avanti" (niente timer automatici)
const narrative = (s, sec) => (isMasterUmano(s) ? null : s.now + sec * 1000);
// chi può governare il ritmo della partita: l'host e, col master in persona, il master
const canControl = (s, p) => s.hostId === p.id || (isMasterUmano(s) && p.isMaster);
const names = (list) => {
  const n = list.map((p) => p.name);
  return n.length <= 1 ? n.join('') : `${n.slice(0, -1).join(', ')} e ${n[n.length - 1]}`;
};
function note(p, text, g) {
  p.notes.push({ night: g ? g.night : 0, day: g ? g.day : 0, text });
}
function cue(s, key, vars = {}) {
  s.cueSeq += 1;
  s.cues.push({ seq: s.cueSeq, key, vars, variant: rint(s, 0, 2), at: s.now });
  if (s.cues.length > 40) s.cues.shift();
}
function log(s, text, secret = true) {
  s.log.push({ night: s.game?.night || 0, day: s.game?.day || 0, text, secret });
}

// ---------- creazione / lobby ----------
export function createGame({ code, seed = 1, now = 0 }) {
  return {
    v: 1, code, rng: seed >>> 0, now, created: now,
    settings: { ...DEFAULT_SETTINGS },
    players: [], nextId: 1, hostId: null,
    phase: { type: 'lobby' },
    game: null, cues: [], cueSeq: 0, log: [],
  };
}

const AVATARS = 12;

// PIN di rientro: 4 cifre ricavate dal token (segreto del dispositivo), senza toccare il generatore casuale
function pinFor(token) {
  let h = 2166136261;
  for (let i = 0; i < token.length; i++) { h ^= token.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return String(h % 10000).padStart(4, '0');
}
const PIN_TRIES = 6;
const PIN_LOCK_MS = 10 * 60 * 1000;

export function join(s, { token, name, pin }, now = s.now) {
  s.now = now;
  if (!token || typeof token !== 'string' || token.length < 8) return { error: 'Token non valido' };
  if (s.closed) return { error: 'La stanza è stata chiusa' };
  const existing = s.players.find((p) => p.token === token);
  if (existing) {
    if (name && s.phase.type === 'lobby') existing.name = cleanName(name) || existing.name;
    existing.connected = true;
    return { ok: true, pid: existing.id };
  }
  // rientro da un altro telefono: nome + PIN
  if (pin != null && pin !== '') {
    const nm = cleanName(name).toLowerCase();
    const q = s.players.find((p) => p.name.toLowerCase() === nm);
    if (!q) return { error: 'Nessun giocatore con questo nome', canRejoin: true };
    if ((q.pinLockUntil || 0) > now) return { error: 'Troppi tentativi: riprova tra qualche minuto', canRejoin: true };
    if (String(pin).trim() !== q.pin) {
      q.pinFails = (q.pinFails || 0) + 1;
      if (q.pinFails >= PIN_TRIES) { q.pinLockUntil = now + PIN_LOCK_MS; q.pinFails = 0; }
      return { error: 'PIN sbagliato', canRejoin: true };
    }
    q.pinFails = 0;
    q.token = token;
    q.pin = pinFor(token);
    q.connected = true;
    q.offSince = null;
    return { ok: true, pid: q.id, rebound: true };
  }
  if (s.phase.type !== 'lobby') return { error: 'La partita è già iniziata', canRejoin: true };
  const nm = cleanName(name);
  if (!nm) return { error: 'Scegli un nome' };
  if (s.players.some((p) => p.name.toLowerCase() === nm.toLowerCase())) return { error: 'Nome già usato' };
  const maxSeats = MAX_PLAYERS + (isMasterUmano(s) ? 1 : 0);
  if (s.players.length >= maxSeats) return { error: 'Stanza piena' };
  const p = newPlayer(s, token, nm);
  s.players.push(p);
  if (!s.hostId) s.hostId = p.id;
  return { ok: true, pid: p.id };
}

function newPlayer(s, token, name) {
  const used = new Set(s.players.map((p) => p.avatar));
  let avatar = 0;
  for (let i = 0; i < AVATARS; i++) if (!used.has(i)) { avatar = i; break; }
  return {
    id: `p${s.nextId++}`, token, pin: pinFor(token), name, avatar, connected: true, isMaster: false,
    alive: true, role: null, origRole: null, pack: false, everPack: false,
    joinPending: false, notes: [], hits: 0,
    deathCause: null, deathNight: null, deathDay: null,
  };
}

function cleanName(n) {
  return String(n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 18);
}

export function setConnected(s, pid, on, now = s.now) {
  const p = P(s, pid);
  if (!p) return;
  p.connected = on;
  p.offSince = on ? null : now;
}

const HOST_GRACE_MS = 30000;

// ---------- azioni ----------
export function act(s, pid, a, now = s.now) {
  s.now = now;
  const p = P(s, pid);
  if (!p) return { error: 'Giocatore sconosciuto' };
  if (!a || typeof a.type !== 'string') return { error: 'Azione non valida' };
  const ph = s.phase;
  const isHost = s.hostId === pid;

  switch (a.type) {
    case 'settings': {
      if (!isHost || ph.type !== 'lobby') return { error: 'Solo l\'host, in lobby' };
      applySettings(s, a.settings || {});
      return { ok: true };
    }
    case 'kick': {
      if (!isHost || ph.type !== 'lobby') return { error: 'Solo l\'host, in lobby' };
      if (a.target === pid) return { error: 'Non puoi espellerti' };
      s.players = s.players.filter((x) => x.id !== a.target);
      if (s.settings.masterPid === a.target) s.settings.masterPid = null;
      return { ok: true };
    }
    case 'leave': {
      if (ph.type !== 'lobby') return { error: 'Partita in corso' };
      s.players = s.players.filter((x) => x.id !== pid);
      if (s.hostId === pid) s.hostId = s.players[0]?.id || null;
      if (s.settings.masterPid === pid) s.settings.masterPid = null;
      return { ok: true };
    }
    case 'host': {
      // passa l'host a un altro (solo l'host)
      if (!isHost || !P(s, a.target)) return { error: 'Non consentito' };
      s.hostId = a.target;
      return { ok: true };
    }
    case 'start': {
      if (!isHost || ph.type !== 'lobby') return { error: 'Solo l\'host può iniziare' };
      return start(s);
    }
    case 'newgame': {
      if (!isHost || ph.type !== 'end') return { error: 'Solo l\'host, a fine partita' };
      toLobby(s);
      return { ok: true };
    }
    case 'abort': {
      // l'host interrompe la partita: si rivelano i ruoli e si può ricominciare
      if (!isHost) return { error: 'Solo l\'host può terminare la partita' };
      if (['lobby', 'end', 'closed'].includes(ph.type)) return { error: 'Nessuna partita in corso' };
      log(s, 'La partita è stata interrotta dall\'host', false);
      endGame(s, { winner: 'interrotta' });
      return { ok: true };
    }
    case 'close': {
      // l'host chiude la stanza: tutti fuori, dati cancellati dal server
      if (!isHost) return { error: 'Solo l\'host può chiudere la stanza' };
      s.paused = null;
      s.phase = { type: 'closed' };
      s.closed = true;
      return { ok: true };
    }
    case 'claimhost': {
      // l'host è sparito: un altro giocatore prende il comando
      if (isHost) return { error: 'Sei già l\'host' };
      const h = P(s, s.hostId);
      if (h && h.connected) return { error: 'L\'host è collegato' };
      if (h && s.now - (h.offSince ?? 0) < HOST_GRACE_MS) return { error: 'Aspetta qualche secondo: l\'host potrebbe rientrare' };
      s.hostId = pid;
      return { ok: true };
    }
    case 'pause': {
      if (!canControl(s, p)) return { error: 'Solo l\'host o il master possono mettere in pausa' };
      if (['lobby', 'end', 'closed'].includes(ph.type)) return { error: 'Nessuna partita in corso' };
      if (s.paused) return { error: 'La partita è già in pausa' };
      s.paused = { at: s.now, left: ph.endsAt != null ? Math.max(0, ph.endsAt - s.now) : null };
      ph.endsAt = null;
      return { ok: true };
    }
    case 'resume': {
      if (!canControl(s, p)) return { error: 'Solo l\'host o il master' };
      if (!s.paused) return { error: 'La partita non è in pausa' };
      const left = s.paused.left;
      s.paused = null;
      if (left != null) { ph.endsAt = s.now + Math.max(left, 3000); tick(s, s.now); }
      return { ok: true };
    }
    case 'extend': {
      // un minuto in più per dibattito, difesa, votazioni o per guardare la carta
      if (!canControl(s, p)) return { error: 'Solo l\'host o il master' };
      if (!['reveal', 'discussion', 'defense', 'vote1', 'vote2'].includes(ph.type)) return { error: 'Non ora' };
      const cap = 15 * 60 * 1000;
      if (s.paused) { if (s.paused.left != null) s.paused.left = Math.min(cap, s.paused.left + 60000); }
      else if (ph.endsAt != null) ph.endsAt = Math.min(s.now + cap, ph.endsAt + 60000);
      else ph.endsAt = s.now + 60000; // fase senza timer (master in persona): parte un minuto
      return { ok: true };
    }
    case 'retire': {
      // un giocatore se ne va: l'host (o il master) lo toglie dal gioco (conta come morto)
      if (!canControl(s, p)) return { error: 'Solo l\'host o il master' };
      if (['lobby', 'end', 'closed'].includes(ph.type)) return { error: 'Non ora' };
      const t = P(s, a.target);
      if (!t || t.isMaster || !t.alive) return { error: 'Giocatore non valido' };
      retirePlayer(s, t);
      return { ok: true };
    }
    case 'ready':
      if (s.paused) return { error: 'Partita in pausa' };
      return actReady(s, p);
    case 'night':
      if (s.paused) return { error: 'Partita in pausa' };
      return actNight(s, p, a.choice);
    case 'vote':
      if (s.paused) return { error: 'Partita in pausa' };
      return actVote(s, p, a.target);
    case 'avanti': {
      // master umano: sempre. Master virtuale: l'host può saltare le attese di giorno
      if (s.paused) return { error: 'Partita in pausa' };
      if (['lobby', 'end', 'closed'].includes(ph.type)) return { error: 'Niente da saltare' };
      const human = isMasterUmano(s) && p.isMaster && s.game;
      const hostSkip = !isMasterUmano(s) && isHost && ['reveal', 'dawn', 'discussion', 'defense', 'execution'].includes(ph.type);
      if (!human && !hostSkip) return { error: 'Non consentito' };
      ph.endsAt = s.now;
      tick(s, s.now);
      return { ok: true };
    }
    default:
      return { error: 'Azione sconosciuta' };
  }
}

function applySettings(s, inc) {
  const st = s.settings;
  if (['base', 'estesa', 'personalizzata'].includes(inc.mode)) st.mode = inc.mode;
  if (['virtuale', 'umano'].includes(inc.master)) st.master = inc.master;
  if (inc.masterPid === null || (typeof inc.masterPid === 'string' && P(s, inc.masterPid))) st.masterPid = inc.masterPid;
  if (typeof inc.masterVoice === 'boolean') st.masterVoice = inc.masterVoice;
  if (['tutti', 'parita'].includes(inc.winRule)) st.winRule = inc.winRule;
  if (typeof inc.votePublic === 'boolean') st.votePublic = inc.votePublic;
  if (typeof inc.antiPeek === 'boolean') st.antiPeek = inc.antiPeek;
  if (typeof inc.video === 'boolean') st.video = inc.video;
  if (STYLE_KEYS.includes(inc.voiceStyle)) st.voiceStyle = inc.voiceStyle;
  if (inc.lupi === null || (Number.isInteger(inc.lupi) && inc.lupi >= 1 && inc.lupi <= 10)) st.lupi = inc.lupi;
  if (inc.specials === null || Array.isArray(inc.specials)) st.specials = inc.specials ? inc.specials.filter((k) => ROLES[k]).slice(0, 40) : null;
  const clamp = (v, a, b) => (Number.isFinite(v) ? Math.max(a, Math.min(b, Math.round(v))) : undefined);
  for (const [k, a, b] of [['revealSec', 15, 300], ['nightActSec', 15, 120], ['discussionSec', 30, 900], ['voteSec', 20, 300], ['defenseSec', 10, 180]]) {
    const v = clamp(inc[k], a, b);
    if (v !== undefined) st[k] = v;
  }
}

export function previewDeck(s) {
  const n = gamers(s).length - (isMasterUmano(s) ? 1 : 0);
  if (n < 1) return [];
  return composeDeck(n, { mode: s.settings.mode, lupi: s.settings.lupi, specials: s.settings.specials });
}

function start(s) {
  // master in persona: chi è stato scelto (o l'host) racconta e non gioca
  const masterId = P(s, s.settings.masterPid) ? s.settings.masterPid : s.hostId;
  for (const p of s.players) p.isMaster = isMasterUmano(s) && p.id === masterId;
  const ps = gamers(s);
  if (ps.length < MIN_PLAYERS) return { error: `Servono almeno ${MIN_PLAYERS} giocatori` };
  if (ps.length > MAX_PLAYERS) return { error: `Massimo ${MAX_PLAYERS} giocatori` };
  const deck = shuffle(s, composeDeck(ps.length, { mode: s.settings.mode, lupi: s.settings.lupi, specials: s.settings.specials }));
  ps.forEach((p, i) => {
    Object.assign(p, {
      alive: true, retired: false, role: deck[i], origRole: deck[i], pack: !!ROLES[deck[i]].pack, joinPending: false,
      notes: [], hits: 0, deathCause: null, deathNight: null, deathDay: null,
    });
    p.everPack = p.pack;
  });
  s.log = [];
  s.game = {
    night: 0, day: 0, deck: deckSummary(deck), deckRoles: [...new Set(deck)],
    prisoner: null, houses: 'giulietta', infected: [], soloWins: [],
    today: null, result: null, nightData: null, demonWin: null,
  };
  for (const p of ps) log(s, `${p.name}: ${ROLES[p.role].name}`);
  s.phase = { type: 'reveal', endsAt: narrative(s, s.settings.revealSec), ready: {} };
  cue(s, 'benvenuto');
  return { ok: true };
}

function toLobby(s) {
  for (const p of s.players) {
    Object.assign(p, { isMaster: false, alive: true, retired: false, role: null, origRole: null, pack: false, everPack: false, notes: [], joinPending: false });
  }
  s.game = null;
  s.paused = null;
  s.phase = { type: 'lobby' };
  s.log = [];
}

// ---------- pronto ----------
function actReady(s, p) {
  const ph = s.phase;
  if (ph.type === 'reveal') {
    if (p.isMaster) return { error: 'Il master non gioca' };
    ph.ready[p.id] = true;
    if (alive(s).every((x) => ph.ready[x.id]) && !isMasterUmano(s)) ph.endsAt = s.now;
  } else if (ph.type === 'discussion') {
    if (!p.alive || p.isMaster) return { error: 'Non puoi' };
    ph.ready[p.id] = !ph.ready[p.id];
    const n = alive(s).filter((x) => ph.ready[x.id]).length;
    if (n > alive(s).length / 2) ph.endsAt = s.now;
  } else if (ph.type === 'defense') {
    if (!ph.nominees.includes(p.id)) return { error: 'Solo i sospettati' };
    ph.ready[p.id] = true;
    if (ph.nominees.every((id) => ph.ready[id] || !P(s, id).alive)) ph.endsAt = s.now;
  } else return { error: 'Non ora' };
  tick(s, s.now);
  return { ok: true };
}

// ---------- notte ----------
// Ordine del regolamento: Lupi, Veggente, Medium, Prostituta; prima dei lupi chi ha priorità
// (Copiatore/Mitomane, Lupo bastonato), poi le altre carte speciali. Tutto si risolve all'alba.
const STEP_ORDER = [
  'duchi', 'massoni', 'amanti', 'copiatore', 'bastonato', 'carceriere',
  'lupi', 'veggente', 'medium', 'prostituta', 'guardia', 'angelo', 'assassino', 'cacciatore',
  'gufo', 'avvocato', 'censuratore', 'zombie', 'scrutatore',
];

function stepEnabled(s, key) {
  const g = s.game;
  const has = (r) => g.deckRoles.includes(r);
  switch (key) {
    case 'duchi': return g.night === 1 && has('duca') && has('duchessa');
    case 'massoni': return g.night === 1 && has('massone');
    case 'amanti': return has('giulietta') && has('romeo');
    case 'carceriere': return g.night >= 2 && has('carceriere');
    case 'medium': return has('medium') && gamers(s).some((p) => !p.alive);
    case 'scrutatore': return has('scrutatore') && g.night >= 2 && g.night % 2 === 0;
    case 'lupi': return true;
    default: return has(key);
  }
}

function stepActors(s, key) {
  switch (key) {
    case 'duchi': return alive(s).filter((p) => p.role === 'duca' || p.role === 'duchessa');
    case 'massoni': return aliveRole(s, 'massone');
    case 'amanti': {
      const l = alive(s).filter((p) => p.role === 'giulietta' || p.role === 'romeo');
      return l.length === 2 ? l : [];
    }
    case 'copiatore': return aliveRole(s, 'copiatore');
    case 'bastonato': return aliveRole(s, 'bastonato').filter((p) => !p.pack);
    case 'lupi': return alive(s).filter((p) => p.pack);
    default: return aliveRole(s, key);
  }
}

function startNight(s) {
  const g = s.game;
  g.night += 1;
  // il criceto attaccato entra nel branco
  for (const p of alive(s)) if (p.joinPending) { p.pack = true; p.everPack = true; p.joinPending = false; note(p, 'Da stanotte ti svegli con il branco.', g); }
  g.nightData = {
    wolfTarget: null, protections: {}, kills: [], jailKill: null, deadAtStart: gamers(s).filter((p) => !p.alive).map((p) => p.id),
    choices: {}, voided: [],
  };
  const keys = STEP_ORDER.filter((k) => stepEnabled(s, k));
  s.phase = { type: 'night', steps: keys.map((key) => ({ key, actors: [], real: false, choices: {} })), idx: -1, stage: 'intro', endsAt: narrative(s, T.intro) };
  cue(s, 'notte');
}

function beginStep(s) {
  const ph = s.phase;
  const st = ph.steps[ph.idx];
  const actors = stepActors(s, st.key);
  st.actors = actors.map((p) => p.id);
  st.real = actors.length > 0;
  ph.stage = 'act';
  if (st.real) ph.endsAt = s.now + s.settings.nightActSec * 1000;
  else { const fake = rint(s, T.fakeMin, T.fakeMax); ph.endsAt = narrative(s, fake); }
  cue(s, `step:${st.key}:apri`);
}

function endStep(s) {
  const ph = s.phase;
  const st = ph.steps[ph.idx];
  finalizeStep(s, st);
  ph.stage = 'gap';
  ph.endsAt = narrative(s, T.gap);
  cue(s, `step:${st.key}:chiudi`);
}

function isJailed(s, id) { return s.game.prisoner === id; }

function stepTargets(s, p, key) {
  const others = alive(s).filter((x) => x.id !== p.id).map((x) => x.id);
  switch (key) {
    case 'lupi': return alive(s).filter((x) => !x.pack).map((x) => x.id);
    case 'prostituta': return alive(s).map((x) => x.id);
    case 'medium': return gamers(s).filter((x) => !x.alive).map((x) => x.id);
    case 'zombie': return others.filter((id) => !s.game.infected.includes(id));
    case 'duchi': case 'massoni': case 'amanti': case 'scrutatore': return [];
    default: return others;
  }
}

function actNight(s, p, choice) {
  const ph = s.phase;
  if (ph.type !== 'night' || ph.stage !== 'act') return { error: 'Non è il tuo momento' };
  const st = ph.steps[ph.idx];
  if (!st.actors.includes(p.id) || !p.alive) return { error: 'Non è il tuo momento' };
  if (st.choices[p.id] && st.key !== 'lupi' && st.key !== 'amanti') return { error: 'Hai già scelto' };
  const c = choice || {};
  const g = s.game;
  const jailed = isJailed(s, p.id);
  const targets = stepTargets(s, p, st.key);

  if (c.pass) {
    st.choices[p.id] = { pass: true };
  } else if (st.key === 'duchi' || st.key === 'massoni') {
    st.choices[p.id] = { ok: true };
  } else if (st.key === 'amanti') {
    if (!['giulietta', 'romeo'].includes(c.casa)) return { error: 'Scegli una casa' };
    st.choices[p.id] = { casa: c.casa };
  } else if (st.key === 'scrutatore') {
    if (typeof c.segreto !== 'boolean') return { error: 'Scegli' };
    st.choices[p.id] = { segreto: c.segreto };
  } else if (st.key === 'carceriere') {
    const op = c.op;
    if (op === 'nulla') st.choices[p.id] = { op };
    else if (op === 'imprigiona' || op === 'sostituisci') {
      if (op === 'imprigiona' && g.prisoner) return { error: 'Hai già un prigioniero' };
      if (op === 'sostituisci' && !g.prisoner) return { error: 'Nessun prigioniero' };
      if (!targets.includes(c.target) || c.target === g.prisoner) return { error: 'Bersaglio non valido' };
      st.choices[p.id] = { op, target: c.target };
      g.prisoner = c.target;
      log(s, `Carceriere ${p.name} imprigiona ${P(s, c.target).name}`);
    } else if (op === 'uccidi' || op === 'libera') {
      if (!g.prisoner) return { error: 'Nessun prigioniero' };
      st.choices[p.id] = { op, target: g.prisoner };
      if (op === 'uccidi') { g.nightData.jailKill = g.prisoner; log(s, `Carceriere ${p.name} giustizia ${P(s, g.prisoner).name}`); }
      else { log(s, `Carceriere ${p.name} libera ${P(s, g.prisoner).name}`); g.prisoner = null; }
    } else return { error: 'Scegli un\'azione' };
  } else {
    if (!targets.includes(c.target)) return { error: 'Bersaglio non valido' };
    st.choices[p.id] = { target: c.target };
    immediateEffect(s, p, st.key, P(s, c.target), jailed);
  }

  // passo concluso?
  const done = st.key === 'lupi'
    ? st.actors.every((id) => st.choices[id]) && agreed(st)
    : st.actors.every((id) => st.choices[id]);
  // col master in persona il passo si chiude quando lo decide lui ("chiudete gli occhi")
  if (done && !isMasterUmano(s)) { ph.endsAt = s.now; tick(s, s.now); }
  return { ok: true };
}

function stepDone(st) {
  if (!st.real) return false;
  return st.key === 'lupi' ? st.actors.every((id) => st.choices[id]) && agreed(st) : st.actors.every((id) => st.choices[id]);
}

// i lupi chiudono quando hanno scelto tutti la stessa vittima (o tutti passano)
function agreed(st) {
  const picks = st.actors.map((id) => st.choices[id]);
  const t = picks.map((c) => (c.pass ? 'pass' : c.target));
  return t.every((x) => x === t[0]);
}

function immediateEffect(s, p, key, t, jailed) {
  const g = s.game;
  const wolf = (x) => !!x.pack;
  switch (key) {
    case 'veggente':
      if (jailed) note(p, 'Stanotte la tua visione è offuscata dalla nebbia.', g);
      else note(p, `${t.name} ${wolf(t) ? 'È UN LUPO.' : 'non è un lupo.'}`, g);
      log(s, `Veggente ${p.name} guarda ${t.name}${jailed ? ' (in cella)' : ''}`);
      break;
    case 'medium':
      if (jailed) note(p, 'Stanotte gli spiriti tacciono.', g);
      else note(p, `${t.name} ${t.everPack ? 'ERA UN LUPO.' : 'non era un lupo.'}${t.deathCause === 'prostituta_lupo' ? ' È morta per aver protetto un lupo.' : ''}`, g);
      log(s, `Medium ${p.name} interroga ${t.name}`);
      break;
    case 'copiatore':
      if (jailed) { note(p, 'Stanotte non riesci a copiare nessuno.', g); break; }
      if (wolf(t)) {
        p.role = 'lupo'; p.pack = true; p.everPack = true;
        note(p, `${t.name} è un lupo: ora sei un Lupo mannaro e fai parte del branco.`, g);
        log(s, `Copiatore ${p.name} copia il Lupo ${t.name}`);
      } else if (t.role === 'veggente') {
        p.role = 'veggente';
        note(p, `${t.name} è il Veggente: ora sei un Veggente anche tu.`, g);
        log(s, `Copiatore ${p.name} copia il Veggente ${t.name}`);
      } else {
        note(p, `${t.name} non è né un lupo né il Veggente.`, g);
        log(s, `Copiatore ${p.name} prova ${t.name}: nulla`);
      }
      break;
    case 'bastonato':
      if (jailed) { note(p, 'Stanotte nulla accade.', g); break; }
      if (wolf(t)) {
        p.pack = true; p.everPack = true;
        note(p, `${t.name} è un lupo: il branco ti accoglie, da stanotte ti svegli con loro.`, g);
        log(s, `Lupo bastonato ${p.name} trova il lupo ${t.name} ed entra nel branco`);
      } else {
        note(p, `${t.name} non è un lupo.`, g);
        log(s, `Lupo bastonato ${p.name} prova ${t.name}: non è un lupo`);
      }
      break;
    default: break;
  }
}

function finalizeStep(s, st) {
  const g = s.game;
  const nd = g.nightData;
  nd.choices[st.key] = st.choices;
  if (st.key === 'lupi') {
    const votes = {};
    for (const id of st.actors) {
      const c = st.choices[id];
      if (!c || c.pass || isJailed(s, id)) continue;
      votes[c.target] = (votes[c.target] || 0) + 1;
    }
    const max = Math.max(0, ...Object.values(votes));
    const top = Object.keys(votes).filter((k) => votes[k] === max);
    nd.wolfTarget = top.length ? top[rint(s, 0, top.length - 1)] : null;
    if (nd.wolfTarget) log(s, `I lupi scelgono ${P(s, nd.wolfTarget).name}`);
    else log(s, 'I lupi non scelgono nessuno');
  }
  if (st.key === 'amanti') {
    const last = Object.values(st.choices).filter((c) => c.casa).pop();
    if (last) g.houses = last.casa;
    else if (st.real) g.houses = 'giulietta';
    if (st.real) log(s, `Giulietta e Romeo dormono a casa ${g.houses === 'romeo' ? 'di Romeo' : 'di Giulietta'}`);
  }
}

// prima scelta valida del passo; chi è in cella agisce "a vuoto" senza saperlo
function choiceOf(s, key) {
  const ch = s.game.nightData.choices[key] || {};
  for (const [id, c] of Object.entries(ch)) {
    if (!c || c.pass || isJailed(s, id)) continue;
    return { actor: P(s, id), ...c };
  }
  return null;
}

function resolveNight(s) {
  const g = s.game;
  const nd = g.nightData;
  const deaths = new Map(); // id -> causa
  const kill = (id, cause) => { if (!deaths.has(id)) deaths.set(id, cause); };
  const nonPackAlive = alive(s).filter((p) => !p.pack);

  const pros = choiceOf(s, 'prostituta');
  const prosOk = pros && !(nonPackAlive.length === 1 && nonPackAlive[0].id === pros.actor.id);
  const guard = choiceOf(s, 'guardia');
  const angel = choiceOf(s, 'angelo');
  const protectedByPros = (id) => prosOk && pros.target === id;

  // regola: la Prostituta che protegge un lupo muore; all'alba si annuncia "per cause ignote"
  if (pros && P(s, pros.target)?.pack) {
    kill(pros.actor.id, 'prostituta_lupo');
    log(s, `La Prostituta ${pros.actor.name} protegge un lupo e muore per cause ignote`);
  }
  if (guard) {
    const t = P(s, guard.target);
    if (t.pack) { kill(guard.actor.id, 'guardia_lupo'); log(s, `La Guardia ${guard.actor.name} protegge un lupo e muore`); }
  }
  if (angel) {
    const t = P(s, angel.target);
    if (t.pack) { kill(angel.actor.id, 'angelo_lupo'); log(s, `L'Angelo ${angel.actor.name} indica un lupo e viene ucciso`); }
  }

  // contagio dello zombie (prima di valutare l'attacco allo zombie)
  const zomb = choiceOf(s, 'zombie');
  if (zomb && !g.infected.includes(zomb.target)) { g.infected.push(zomb.target); log(s, `Lo Zombie ${zomb.actor.name} infetta ${P(s, zomb.target).name}`); }

  // attacco dei lupi
  const W = nd.wolfTarget ? P(s, nd.wolfTarget) : null;
  let zombieAttacked = false;
  if (W && W.alive) {
    const saved = (why) => log(s, `${W.name} si salva (${why})`);
    if (isJailed(s, W.id)) saved('è in cella');
    else if (protectedByPros(W.id)) saved('protetto dalla Prostituta');
    else if (guard && guard.target === W.id) saved('protetto dalla Guardia');
    else if (angel && angel.target === W.id && !deaths.has(angel.actor.id)) {
      kill(angel.actor.id, 'angelo'); log(s, `L'Angelo ${angel.actor.name} muore al posto di ${W.name}`);
    } else if (W.role === 'criceto' && !W.pack) {
      W.joinPending = true; saved('è il Criceto mannaro: entrerà nel branco');
      note(W, 'I lupi ti hanno attaccato, ma sei sopravvissuto: dalla prossima notte entri nel branco.', g);
    } else if (W.role === 'cappuccetto' && W.hits < 1) {
      W.hits += 1; saved('Cappuccetto Rosso, primo attacco');
    } else if (W.role === 'zombie') {
      zombieAttacked = true; // muore solo se stanotte completa il contagio
    } else if ((W.role === 'giulietta' || W.role === 'romeo') && bothLoversAlive(s)) {
      const host = g.houses; // casa in cui dormono
      if (W.role !== host) saved('dormiva fuori casa');
      else {
        kill(W.id, 'lupi');
        const other = alive(s).find((p) => p.role === (W.role === 'romeo' ? 'giulietta' : 'romeo'));
        kill(other.id, 'amanti');
        log(s, `${W.name} e ${other.name} muoiono insieme`);
      }
    } else {
      kill(W.id, 'lupi');
      if (W.role === 'demone' && g.night >= 4) { g.soloWins.push(W.id); log(s, `Il Demone ${W.name} si fa uccidere dai lupi e vince`); }
    }
  }

  // assassino e cacciatore
  for (const key of ['assassino', 'cacciatore']) {
    const c = choiceOf(s, key);
    if (!c) continue;
    const t = P(s, c.target);
    // "in caso di protezione (es. Prostituta) il giocatore sopravvive": vale anche la Guardia e la cella
    if (isJailed(s, t.id) || protectedByPros(t.id) || (guard && guard.target === t.id)) log(s, `${ROLES[key].name} ${c.actor.name} colpisce ${t.name}, che si salva`);
    else { kill(t.id, key); log(s, `${ROLES[key].name} ${c.actor.name} uccide ${t.name}`); }
  }

  // carceriere giustiziere
  if (nd.jailKill) {
    const car = Object.keys(nd.choices.carceriere || {})[0];
    if (car && P(s, car).alive) kill(nd.jailKill, 'carceriere');
  }

  // effetti per il giorno dopo
  const owl = choiceOf(s, 'gufo');
  const law = choiceOf(s, 'avvocato');
  const cen = choiceOf(s, 'censuratore');
  const scr = choiceOf(s, 'scrutatore');
  if (owl) log(s, `Il Gufo ${owl.actor.name} gufa ${P(s, owl.target).name}`);
  if (law) log(s, `L'Avvocato ${law.actor.name} difende ${P(s, law.target).name}`);
  if (cen) log(s, `Il Censuratore ${cen.actor.name} zittisce ${P(s, cen.target).name}`);
  if (scr) log(s, `Lo Scrutatore ${scr.actor.name} sceglie voti ${scr.segreto ? 'segreti' : 'palesi'}`);

  // applica le morti
  const died = [];
  for (const [id, cause] of deaths) {
    const p = P(s, id);
    if (!p.alive) continue;
    p.alive = false; p.deathCause = cause; p.deathNight = g.night;
    died.push(p);
  }

  // zombie: contagio completato?
  const z = alive(s).find((p) => p.role === 'zombie');
  if (z) {
    const others = alive(s).filter((p) => p.id !== z.id);
    const complete = others.length > 0 && others.every((p) => g.infected.includes(p.id));
    if (complete && zombieAttacked) {
      z.alive = false; z.deathCause = 'lupi'; z.deathNight = g.night; died.push(z);
      log(s, `Lo Zombie ${z.name} completa il contagio ma i lupi lo sbranano`);
    } else if (complete) {
      g.zombieWin = z.id;
    }
  }

  g.today = {
    owl: owl ? owl.target : null,
    lawyer: law && !deaths.has(law.actor.id) ? law.target : null,
    censured: cen && deaths.get(cen.actor.id) !== 'lupi' ? cen.target : null,
    secret: scr ? scr.segreto : !s.settings.votePublic,
  };
  cleanupAfterDeaths(s);
  return died;
}

function bothLoversAlive(s) {
  return aliveRole(s, 'giulietta').length === 1 && aliveRole(s, 'romeo').length === 1;
}

function cleanupAfterDeaths(s) {
  const g = s.game;
  const car = gamers(s).find((p) => p.role === 'carceriere');
  if (g.prisoner && (!P(s, g.prisoner)?.alive || !car || !car.alive)) g.prisoner = null;
  // criceto / lupo bastonato rimasti soli con i lupi senza essere entrati nel branco
  const np = alive(s).filter((p) => !p.pack);
  if (np.length > 0 && np.every((p) => (p.role === 'criceto' || p.role === 'bastonato') && !p.joinPending)) {
    for (const p of np) {
      p.alive = false; p.deathCause = 'solo_coi_lupi'; p.deathNight = g.night;
      log(s, `${p.name} resta solo con i lupi senza essere entrato nel branco e muore`);
    }
  }
}

function dawn(s) {
  const g = s.game;
  const died = resolveNight(s);
  if (died.length === 0) cue(s, 'alba_nessuno');
  else cue(s, died.length === 1 ? 'alba_morto' : 'alba_morti', { nomi: names(died), n_morti: String(died.length) });
  const result = checkWin(s);
  const unknown = died.filter((p) => p.deathCause === 'prostituta_lupo').map((p) => p.id);
  if (unknown.length) cue(s, 'cause_ignote');
  s.phase = { type: 'dawn', endsAt: narrative(s, T.dawn), died: died.map((p) => p.id), unknown, next: result ? 'end' : 'day' };
  if (result) g.result = result;
}

// ---------- giorno ----------
function startDay(s) {
  const g = s.game;
  g.day += 1;
  if (g.day > MAX_DAYS) return endGame(s, { winner: 'pareggio', reason: 'Troppi giorni' });
  if (!g.today) g.today = { owl: null, lawyer: null, censured: null, secret: !s.settings.votePublic };
  const c = g.today.censured && P(s, g.today.censured);
  if (c && c.alive) note(c, 'Oggi sei stato censurato: non puoi votare.', g);
  s.phase = { type: 'discussion', endsAt: s.now + s.settings.discussionSec * 1000, ready: {} };
  cue(s, 'dibattito');
}

function canVote(s, p) {
  return p.alive && !p.isMaster && s.game.today.censured !== p.id;
}

function startVote1(s) {
  const eligible = alive(s).filter((p) => canVote(s, p)).map((p) => p.id);
  s.phase = { type: 'vote1', endsAt: s.now + s.settings.voteSec * 1000, votes: {}, eligible, secret: s.game.today.secret };
  cue(s, 'voto1');
}

function actVote(s, p, target) {
  const ph = s.phase;
  if (ph.type !== 'vote1' && ph.type !== 'vote2') return { error: 'Non si vota ora' };
  if (!ph.eligible.includes(p.id)) return { error: 'Non puoi votare' };
  const valid = ph.type === 'vote1'
    ? alive(s).some((x) => x.id === target && x.id !== p.id)
    : ph.nominees.includes(target);
  if (!valid) return { error: 'Voto non valido' };
  ph.votes[p.id] = target;
  if (ph.eligible.every((id) => ph.votes[id])) { ph.endsAt = s.now; tick(s, s.now); }
  return { ok: true };
}

// ---------- ritiro di un giocatore ----------
function finishNow(s) {
  if (s.paused) { if (s.paused.left != null) s.paused.left = 0; return; }
  s.phase.endsAt = s.now;
  tick(s, s.now);
}

function retirePlayer(s, t) {
  const g = s.game;
  const ph = s.phase;
  t.alive = false; t.retired = true; t.deathCause = 'ritirato';
  if (ph.type === 'night' || ph.type === 'reveal') t.deathNight = g.night; else t.deathDay = g.day;
  log(s, `${t.name} lascia la partita (era ${ROLES[t.role].name})`, false);
  cleanupAfterDeaths(s);
  if (ph.type !== 'night') {
    // di notte la vittoria si controlla all'alba, per non interrompere i turni a metà
    const r = checkWin(s);
    if (r) return endGame(s, r);
  }
  switch (ph.type) {
    case 'reveal':
      if (alive(s).every((x) => ph.ready[x.id]) && !isMasterUmano(s)) finishNow(s);
      break;
    case 'night': {
      if (ph.stage !== 'act') break;
      const st = ph.steps[ph.idx];
      if (!st.actors.includes(t.id)) break;
      st.actors = st.actors.filter((id) => id !== t.id);
      delete st.choices[t.id];
      const done = st.key === 'lupi' ? st.actors.every((id) => st.choices[id]) && agreed(st) : st.actors.every((id) => st.choices[id]);
      if (done && !isMasterUmano(s)) finishNow(s);
      break;
    }
    case 'discussion': {
      const n = alive(s).filter((x) => ph.ready[x.id]).length;
      if (n > alive(s).length / 2) finishNow(s);
      break;
    }
    case 'vote1': case 'vote2':
      ph.eligible = ph.eligible.filter((id) => id !== t.id);
      delete ph.votes[t.id];
      if (ph.eligible.every((id) => ph.votes[id])) finishNow(s);
      break;
    case 'defense':
      if (ph.nominees.every((id) => ph.ready[id] || !P(s, id).alive)) finishNow(s);
      break;
    default: break;
  }
}

// ---------- videochiamata: chi parla e chi vede chi ----------
// Di giorno i vivi pubblicano le tracce "del giorno" (le vedono tutti). Di notte le webcam si accendono
// solo per i lupi, durante il loro turno: le tracce "di notte" (nomi segreti) le ricevono gli altri lupi
// e, se c'è, il master in persona, che di notte parla con la telecamera spenta.
// Il server autorizza le richieste di tracce notturne con questa stessa funzione.
const RTC_DAY = new Set(['reveal', 'dawn', 'discussion', 'vote1', 'defense', 'vote2', 'execution']);
export function rtcAccess(s, pid) {
  const out = { publishDay: false, dayVideo: true, publishNight: false, watchNight: false, nightPeers: [], showDay: true };
  const p = P(s, pid);
  const ph = s.phase;
  if (!p || !s.settings.video) return out;
  const wolvesTurn = () => {
    if (ph.type !== 'night' || ph.stage !== 'act') return null;
    const step = ph.steps[ph.idx];
    return step?.real && step.key === 'lupi' ? step : null;
  };
  if (p.isMaster) {
    out.publishDay = true; // il master in persona racconta anche di notte…
    if (ph.type === 'night') {
      out.dayVideo = false; // …ma solo con la voce: di notte le webcam accese sono quelle dei lupi
      out.showDay = false;
      const step = wolvesTurn();
      if (step) { out.watchNight = true; out.nightPeers = step.actors.filter((id) => P(s, id)?.alive); }
    }
    return out;
  }
  if (ph.type === 'lobby' || ph.type === 'end') { out.publishDay = true; return out; }
  if (RTC_DAY.has(ph.type)) { out.publishDay = !!p.alive; return out; }
  if (ph.type === 'night') {
    out.showDay = false;
    const step = wolvesTurn();
    if (step && p.alive && step.actors.includes(pid)) {
      const others = step.actors.filter((id) => id !== pid);
      const watched = s.players.some((x) => x.isMaster);
      if (others.length || watched) { out.publishNight = true; out.nightPeers = others; }
    }
  }
  return out;
}

// ---------- classifica della serata ----------
function recordStats(s, result) {
  if (result.winner === 'interrotta') return;
  s.stats = s.stats || {};
  const w = new Set(result.winners || []);
  for (const p of gamers(s)) {
    const r = (s.stats[p.id] = s.stats[p.id] || { name: p.name, games: 0, wins: 0, wolf: 0 });
    r.name = p.name;
    r.games += 1;
    if (w.has(p.id)) r.wins += 1;
    if (p.everPack) r.wolf += 1;
  }
  s.gamesPlayed = (s.gamesPlayed || 0) + 1;
}

function tally(votes) {
  const t = {};
  for (const v of Object.values(votes)) t[v] = (t[v] || 0) + 1;
  return t;
}

function finishVote1(s) {
  const g = s.game;
  const ph = s.phase;
  const raw = tally(ph.votes);
  const adj = { ...raw };
  if (g.today.lawyer && adj[g.today.lawyer]) adj[g.today.lawyer] = Math.max(0, adj[g.today.lawyer] - 1);
  const ranked = shuffle(s, alive(s).map((p) => p.id)).sort((a, b) => (adj[b] || 0) - (adj[a] || 0));
  const nominees = ranked.slice(0, 2);
  let owlNote = null;
  const owl = g.today.owl && P(s, g.today.owl);
  if (owl && owl.alive && !nominees.includes(owl.id) && nominees.length === 2) {
    owlNote = { in: owl.id, out: nominees[1] };
    nominees[1] = owl.id;
  }
  s.phase = {
    type: 'defense', endsAt: s.now + (T.sospetti + s.settings.defenseSec) * 1000, nominees, ready: {},
    vote1: { votes: ph.votes, tally: raw, secret: ph.secret }, owlNote,
  };
  if (owlNote) cue(s, 'gufo_rogo', { nome: P(s, owlNote.in).name, sostituito: P(s, owlNote.out).name });
  cue(s, 'sospettati', { nomi: names(nominees.map((id) => P(s, id))) });
}

function startVote2(s) {
  const prev = s.phase;
  let eligible = alive(s).filter((p) => canVote(s, p) && !prev.nominees.includes(p.id)).map((p) => p.id);
  if (eligible.length === 0) eligible = prev.nominees.filter((id) => canVote(s, P(s, id)));
  s.phase = {
    type: 'vote2', endsAt: s.now + s.settings.voteSec * 1000, votes: {}, eligible,
    nominees: prev.nominees, secret: s.game.today.secret, vote1: prev.vote1, owlNote: prev.owlNote,
  };
  cue(s, 'voto2');
}

function finishVote2(s) {
  const g = s.game;
  const ph = s.phase;
  // il voto del Sindaco vale doppio nel ballottaggio
  const t = {};
  for (const [voter, target] of Object.entries(ph.votes)) t[target] = (t[target] || 0) + (P(s, voter)?.role === 'sindaco' ? 2 : 1);
  const noms = ph.nominees.filter((id) => P(s, id)?.alive);
  if (noms.length === 0) {
    // i sospettati hanno lasciato la partita: nessun rogo oggi
    g.today = null;
    log(s, 'Nessuno sale sul rogo: i sospettati hanno lasciato la partita', false);
    const r0 = checkWin(s);
    if (r0) return endGame(s, r0);
    return startNight(s);
  }
  const max = Math.max(0, ...noms.map((id) => t[id] || 0));
  const top = noms.filter((id) => (t[id] || 0) === max);
  const elim = P(s, top[rint(s, 0, top.length - 1)]);
  elim.alive = false; elim.deathCause = 'rogo'; elim.deathDay = g.day;
  log(s, `${elim.name} (${ROLES[elim.role].name}) viene bruciato al rogo`, false);
  if (elim.role === 'matto' || elim.role === 'scemo') g.soloWins.push(elim.id);
  if (g.infected.includes(elim.id)) { /* resta nella lista, non conta più tra i vivi */ }
  cleanupAfterDeaths(s);
  g.today = null;
  const result = checkWin(s);
  if (result) g.result = result;
  s.phase = {
    type: 'execution', endsAt: narrative(s, T.execution), eliminated: elim.id, tie: top.length > 1,
    vote2: { votes: ph.votes, tally: t, secret: ph.secret }, nominees: ph.nominees, next: result ? 'end' : 'night',
  };
  cue(s, 'rogo', { nome: elim.name });
}

// ---------- vittoria ----------
function checkWin(s) {
  const g = s.game;
  if (g.zombieWin) return { winner: 'zombie' };
  const al = alive(s);
  const pack = al.filter((p) => p.pack);
  const nonPack = al.filter((p) => !p.pack);
  if (pack.length === 0) return { winner: 'villaggio' };
  if (nonPack.length === 0) return { winner: 'lupi' };
  if (nonPack.length === 1 && nonPack[0].role === 'cieco') return { winner: 'lupi', cieco: nonPack[0].id };
  if (s.settings.winRule === 'parita' && pack.length >= nonPack.length) return { winner: 'lupi' };
  return null;
}

function computeWinners(s, result) {
  const g = s.game;
  const ps = gamers(s);
  let w = [];
  if (result.winner === 'interrotta') return [];
  if (result.winner === 'villaggio') w = ps.filter((p) => ROLES[p.role].team === 'villaggio');
  else if (result.winner === 'lupi') w = ps.filter((p) => p.everPack || ['assassino', 'cacciatore', 'indemoniato'].includes(p.role));
  else if (result.winner === 'zombie') w = ps.filter((p) => p.id === g.zombieWin);
  const ids = new Set(w.map((p) => p.id));
  if (result.cieco) ids.add(result.cieco);
  for (const id of g.soloWins) ids.add(id);
  return [...ids];
}

function endGame(s, result) {
  const g = s.game;
  g.result = result;
  result.winners = computeWinners(s, result);
  s.paused = null;
  s.phase = { type: 'end', result };
  recordStats(s, result);
  const k = { villaggio: 'fine_villaggio', lupi: 'fine_lupi', zombie: 'fine_zombie', pareggio: 'fine_pareggio', interrotta: 'fine_interrotta' }[result.winner];
  cue(s, k);
}

// ---------- tempo ----------
export function nextDeadline(s) {
  return s.phase.endsAt ?? null;
}

export function tick(s, now) {
  s.now = now;
  let changed = false;
  for (let guard = 0; guard < 200; guard++) {
    const ph = s.phase;
    if (ph.endsAt == null || now < ph.endsAt) break;
    changed = true;
    advance(s);
  }
  return changed;
}

function advance(s) {
  const ph = s.phase;
  switch (ph.type) {
    case 'reveal': return startNight(s);
    case 'night': {
      if (ph.stage === 'act') return endStep(s);
      // intro o gap: passo successivo o alba
      ph.idx += 1;
      if (ph.idx >= ph.steps.length) return dawn(s);
      return beginStep(s);
    }
    case 'dawn':
      if (ph.next === 'end') return endGame(s, s.game.result);
      return startDay(s);
    case 'discussion': return startVote1(s);
    case 'vote1': return finishVote1(s);
    case 'defense': return startVote2(s);
    case 'vote2': return finishVote2(s);
    case 'execution':
      if (ph.next === 'end') return endGame(s, s.game.result);
      return startNight(s);
    default:
      ph.endsAt = null;
  }
}

// ---------- vista per giocatore (nessuna fuga di informazioni) ----------
export function viewFor(s, pid) {
  const me = P(s, pid);
  const g = s.game;
  const ph = s.phase;
  const master = !!(me && me.isMaster);
  const ended = ph.type === 'end';
  const seeAll = master || ended;

  const players = s.players.map((p) => {
    const o = { id: p.id, name: p.name, avatar: p.avatar, connected: p.connected, alive: p.alive, isHost: p.id === s.hostId, isMaster: p.isMaster };
    if (p.retired) o.retired = true;
    if (seeAll && p.role) {
      Object.assign(o, { role: p.role, origRole: p.origRole, pack: p.everPack, deathCause: p.deathCause });
    }
    return o;
  });

  const v = {
    code: s.code, now: s.now, you: pid, isHost: s.hostId === pid, isMaster: master,
    settings: s.settings, players, cues: s.cues.slice(-12),
    phase: { type: ph.type, endsAt: ph.endsAt ?? null },
    paused: !!s.paused,
  };
  if (me) v.pin = me.pin;
  if (s.settings.video) {
    if (me) v.rtc = rtcAccess(s, pid);
    // giocatori in videochiamata: solo un numero di versione, i dettagli della sessione restano al server
    v.rtcPeers = Object.fromEntries(Object.entries(s.rtcs || {}).filter(([id]) => P(s, id)).map(([id, r]) => [id, r.ver]));
  }
  const host = P(s, s.hostId);
  v.hostAway = !!(host && !host.connected);
  if (v.hostAway) v.hostOffSince = host.offSince ?? 0;
  if (s.stats && (ph.type === 'lobby' || ph.type === 'end')) {
    v.stats = Object.entries(s.stats).map(([id, r]) => ({ id, ...r })).sort((a, b) => b.wins - a.wins || a.games - b.games || a.name.localeCompare(b.name));
    v.gamesPlayed = s.gamesPlayed || 0;
  }

  if (ph.type === 'closed') return v;
  if (ph.type === 'lobby') {
    const n = s.players.length - (isMasterUmano(s) ? 1 : 0);
    v.deckPreview = n >= 1 ? deckSummary(composeDeck(Math.max(n, 1), { mode: s.settings.mode, lupi: s.settings.lupi, specials: s.settings.specials })) : {};
    return v;
  }

  v.night = g.night; v.day = g.day; v.deck = g.deck;
  if (me && me.role && !me.isMaster) {
    v.me = {
      role: me.role, origRole: me.origRole, alive: me.alive, pack: me.pack, notes: me.notes,
      deathCause: me.alive ? null : me.deathCause,
    };
    if (me.alive) {
      if (me.pack) v.me.allies = gamers(s).filter((p) => p.pack && p.id !== me.id).map((p) => p.id);
      if (me.role === 'duca' || me.role === 'duchessa') v.me.partner = gamers(s).find((p) => p.id !== me.id && (p.role === 'duca' || p.role === 'duchessa'))?.id;
      if (me.role === 'giulietta' || me.role === 'romeo') v.me.partner = gamers(s).find((p) => p.id !== me.id && (p.role === 'giulietta' || p.role === 'romeo'))?.id;
      if (me.role === 'carceriere' && g.prisoner) v.me.prisoner = g.prisoner;
      if (me.role === 'massone') v.me.masons = gamers(s).filter((p) => p.id !== me.id && p.role === 'massone').map((p) => p.id);
    }
  }

  const P2 = v.phase;
  switch (ph.type) {
    case 'reveal':
      P2.readyCount = Object.keys(ph.ready).length; P2.total = gamers(s).length;
      P2.iAmReady = !!ph.ready[pid];
      if (master) P2.readyIds = Object.keys(ph.ready);
      break;
    case 'night': {
      P2.stage = ph.stage;
      const st = ph.idx >= 0 ? ph.steps[ph.idx] : null;
      P2.step = st && ph.stage !== 'intro' ? { key: st.key, label: STEP_LABEL[st.key] } : null;
      P2.stepIndex = ph.idx; P2.stepCount = ph.steps.length;
      const iAct = !!(st && ph.stage === 'act' && me && me.alive && st.actors.includes(pid));
      if (iAct) P2.action = actionFor(s, me, st);
      // il timer del passo lo vedono solo chi agisce e il master: la durata dei passi "finti"
      // (ruoli morti o assenti) non deve trapelare
      if (ph.stage === 'act' && !iAct && !master) P2.endsAt = null;
      P2.hideLeft = ph.stage === 'act' && !iAct && !master;
      if (master && st) P2.masterStep = { key: st.key, real: st.real, actors: st.actors, choices: st.choices, done: stepDone(st) };
      if (master) {
        // il programma della notte: chi si sveglerà (i passi futuri con i vivi di adesso)
        P2.masterSteps = ph.steps.map((x, i) => {
          const actors = i <= ph.idx ? x.actors : stepActors(s, x.key).map((p) => p.id);
          return { key: x.key, label: STEP_LABEL[x.key], actors, real: i <= ph.idx ? x.real : actors.length > 0 };
        });
      }
      break;
    }
    case 'dawn':
      P2.died = ph.died;
      P2.unknown = ph.unknown || [];
      if (master) P2.next = ph.next;
      break;
    case 'discussion':
      P2.readyCount = alive(s).filter((p) => ph.ready[p.id]).length; P2.aliveCount = alive(s).length;
      P2.iAmReady = !!ph.ready[pid];
      P2.censured = g.today?.censured || null;
      if (master) P2.readyIds = alive(s).filter((p) => ph.ready[p.id]).map((p) => p.id);
      break;
    case 'vote1': case 'vote2':
      P2.eligible = ph.eligible; P2.votedCount = Object.keys(ph.votes).length;
      P2.myVote = ph.votes[pid] || null; P2.secret = ph.secret;
      P2.censured = g.today?.censured || null;
      if (ph.type === 'vote2') { P2.nominees = ph.nominees; P2.vote1 = pubVotes(ph.vote1); }
      if (master) P2.masterVotes = ph.votes;
      break;
    case 'defense':
      P2.nominees = ph.nominees; P2.vote1 = pubVotes(ph.vote1); P2.owlNote = ph.owlNote;
      P2.iAmReady = !!ph.ready[pid];
      if (master) { P2.readyIds = Object.keys(ph.ready); P2.vote1 = { tally: ph.vote1.tally, votes: ph.vote1.votes, secret: ph.vote1.secret }; }
      break;
    case 'execution':
      P2.eliminated = ph.eliminated; P2.tie = ph.tie; P2.nominees = ph.nominees; P2.vote2 = pubVotes(ph.vote2);
      if (master) { P2.next = ph.next; P2.vote2 = { tally: ph.vote2.tally, votes: ph.vote2.votes, secret: ph.vote2.secret }; }
      break;
    case 'end':
      P2.result = ph.result;
      v.log = s.log;
      break;
    default: break;
  }
  if (master) {
    v.log = s.log;
    v.masterInfo = g ? { prisoner: g.prisoner, infected: g.infected, houses: g.houses, today: g.today, soloWins: g.soloWins } : null;
  }
  if (s.paused) {
    // in pausa: il tempo rimasto si vede solo dove si vedrebbe il timer
    v.phase.pausedLeft = P2.hideLeft ? null : s.paused.left;
  }
  delete P2.hideLeft;
  return v;
}

function pubVotes(vt) {
  if (!vt) return null;
  return vt.secret ? { tally: vt.tally, secret: true } : { tally: vt.tally, votes: vt.votes, secret: false };
}

function actionFor(s, me, st) {
  const g = s.game;
  const a = { step: st.key, mine: st.choices[me.id] || null };
  switch (st.key) {
    case 'duchi': case 'massoni':
      a.kind = 'ack';
      a.see = st.actors.filter((id) => id !== me.id);
      break;
    case 'amanti':
      a.kind = 'casa';
      a.see = st.actors.filter((id) => id !== me.id);
      a.partnerChoice = st.choices[a.see[0]] || null;
      break;
    case 'scrutatore':
      a.kind = 'segreto';
      break;
    case 'carceriere':
      a.kind = 'carcere';
      a.prisoner = g.prisoner;
      a.targets = stepTargets(s, me, 'carceriere').filter((id) => id !== g.prisoner);
      break;
    case 'lupi':
      a.kind = 'target';
      a.targets = stepTargets(s, me, 'lupi');
      a.pack = st.actors;
      a.packChoices = Object.fromEntries(st.actors.map((id) => [id, st.choices[id] || null]));
      a.canChange = true;
      break;
    default:
      a.kind = 'target';
      a.targets = stepTargets(s, me, st.key);
      a.dead = st.key === 'medium';
  }
  return a;
}
