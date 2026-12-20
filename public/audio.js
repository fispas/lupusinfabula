// Audio del master: voce registrata (mp3 in /voice/<stile>/, suonati con Web Audio) + ambienti
// ed effetti sintetizzati. La voce del telefono resta solo come ultima risorsa (file irraggiungibili).

import { lineText, variantsFor, allRecordableLines } from './engine/voice.js';

const LS = (k, d) => { try { const v = localStorage.getItem('lupus:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const SS = (k, v) => { try { localStorage.setItem('lupus:' + k, JSON.stringify(v)); } catch { /* */ } };

export const prefs = {
  master: LS('audioMaster', null),   // questo dispositivo parla? null = decide l'host
  masterTv: LS('audioMasterTv', null), // lo schermo condiviso parla? null = sì
  voice: LS('voice', true),
  ambient: LS('ambient', true),
  fx: LS('fx', true),
  volume: LS('volume', 0.85),
};

export function setPref(k, v) { prefs[k] = v; SS({ master: 'audioMaster', masterTv: 'audioMasterTv' }[k] || k, v); applyMix(); }

let ctx = null, master = null, ambBus = null, fxBus = null, voiceBus = null;
let current = null; // { kind, nodes, gain }
let unlocked = false;
let silentLoop = null;
const listeners = new Set();
export const onAudioState = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const notify = () => listeners.forEach((fn) => { try { fn(); } catch { /* */ } });

// WAV muto di mezzo secondo: tenuto in loop su iOS fa suonare Web Audio anche col tasto silenzioso
function silentWav() {
  const n = 4000, b = new Uint8Array(44 + n), d = new DataView(b.buffer);
  const w = (o, str) => [...str].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); d.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt '); d.setUint32(16, 16, true);
  d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, 8000, true); d.setUint32(28, 8000, true);
  d.setUint16(32, 1, true); d.setUint16(34, 8, true); w(36, 'data'); d.setUint32(40, n, true); b.fill(128, 44);
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
}

// Sessione audio di iPhone (Safari 17+): "playback" fa sentire la voce anche col tasto silenzioso,
// ma non permette di usare il microfono. Durante la videochiamata serve "play-and-record".
let capturing = false;
let wantPlayback = false;
function sessionType(t) {
  try { if (navigator.audioSession && navigator.audioSession.type !== t) navigator.audioSession.type = t; } catch { /* */ }
}
export function setCapture(on) {
  capturing = !!on;
  sessionType(on ? 'play-and-record' : wantPlayback ? 'playback' : 'auto');
}

// va chiamata dentro un tocco: crea e sblocca il contesto audio (iOS e Chrome lo richiedono)
export function unlock({ session = false } = {}) {
  // solo per chi fa la voce; mai mentre il microfono è aperto per la videochiamata
  if (session) { wantPlayback = true; if (!capturing) sessionType('playback'); }
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC({ latencyHint: 'playback' });
    master = ctx.createGain(); master.connect(ctx.destination);
    ambBus = ctx.createGain(); ambBus.connect(master);
    fxBus = ctx.createGain(); fxBus.connect(master);
    voiceBus = ctx.createGain(); voiceBus.connect(master);
    ctx.onstatechange = notify;
    applyMix();
  }
  if (ctx.state !== 'running') ctx.resume().then(notify, () => {});
  // un buffer muto suonato dentro il tocco completa lo sblocco sui vecchi Safari
  try { const b = ctx.createBuffer(1, 1, 22050); const src = ctx.createBufferSource(); src.buffer = b; src.connect(ctx.destination); src.start(0); } catch { /* */ }
  if (session && !silentLoop && !navigator.audioSession && /iP(hone|ad|od)|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document) {
    try { silentLoop = new Audio(silentWav()); silentLoop.loop = true; silentLoop.volume = 0.01; silentLoop.play().catch(() => {}); } catch { /* */ }
  }
  unlocked = true;
  notify();
  return true;
}
export const isUnlocked = () => unlocked && !!ctx && ctx.state === 'running';

let ducked = false;
function applyMix() {
  if (!ctx) return;
  const t = ctx.currentTime;
  master.gain.setTargetAtTime(prefs.volume, t, 0.1);
  ambBus.gain.setTargetAtTime(prefs.ambient ? (ducked ? 0.16 : 0.55) : 0, t, 0.25);
  fxBus.gain.setTargetAtTime(prefs.fx ? 0.9 : 0, t, 0.05);
  voiceBus.gain.setTargetAtTime(1, t, 0.05);
}

// ---------- mattoni ----------
function noiseBuffer(sec = 2) {
  const b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate);
  const d = b.getChannelData(0);
  let last = 0;
  for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } // rumore marrone
  return b;
}
function whiteBuffer(sec = 1) {
  const b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

// ---------- ambienti ----------
function nightAmbience() {
  const out = ctx.createGain(); out.gain.value = 0; out.connect(ambBus);
  const nodes = [];
  // vento: rumore marrone filtrato con filtro che "respira"
  const wind = ctx.createBufferSource(); wind.buffer = noiseBuffer(4); wind.loop = true;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 420; bp.Q.value = 0.7;
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
  const lfoG = ctx.createGain(); lfoG.gain.value = 260; lfo.connect(lfoG).connect(bp.frequency);
  const wg = ctx.createGain(); wg.gain.value = 0.35;
  wind.connect(bp).connect(wg).connect(out);
  wind.start(); lfo.start(); nodes.push(wind, lfo);
  // grilli: brevi treni di impulsi acuti, ripetuti in modo irregolare
  let alive = true;
  const cricket = () => {
    if (!alive) return;
    const t = ctx.currentTime + 0.05;
    const o = ctx.createOscillator(); o.frequency.value = 4200 + Math.random() * 900;
    const g = ctx.createGain(); g.gain.value = 0;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (pan) pan.pan.value = Math.random() * 1.6 - 0.8;
    o.connect(g); (pan ? g.connect(pan).connect(out) : g.connect(out));
    const chirps = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < chirps; i++) {
      const s = t + i * 0.11;
      for (let k = 0; k < 4; k++) {
        g.gain.setValueAtTime(0.028, s + k * 0.018);
        g.gain.setValueAtTime(0, s + k * 0.018 + 0.009);
      }
    }
    o.start(t); o.stop(t + chirps * 0.11 + 0.1);
    setTimeout(cricket, 600 + Math.random() * 1800);
  };
  cricket();
  // gufo lontano ogni tanto
  const owl = () => {
    if (!alive) return;
    if (Math.random() < 0.6) hoot(out);
    setTimeout(owl, 14000 + Math.random() * 16000);
  };
  setTimeout(owl, 6000);
  return { out, stop: () => { alive = false; nodes.forEach((n) => { try { n.stop(); } catch { /* */ } }); } };
}

function hoot(dest) {
  const t = ctx.currentTime + 0.05;
  [0, 0.45, 0.62].forEach((d, i) => {
    const o = ctx.createOscillator(); o.type = 'sine';
    const f = i === 0 ? 420 : 380;
    o.frequency.setValueAtTime(f, t + d); o.frequency.linearRampToValueAtTime(f * 0.9, t + d + 0.3);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t + d);
    g.gain.linearRampToValueAtTime(0.05, t + d + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.35);
    o.connect(g).connect(dest); o.start(t + d); o.stop(t + d + 0.4);
  });
}

function dayAmbience() {
  const out = ctx.createGain(); out.gain.value = 0; out.connect(ambBus);
  let alive = true;
  // brezza leggera
  const air = ctx.createBufferSource(); air.buffer = noiseBuffer(4); air.loop = true;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
  const ag = ctx.createGain(); ag.gain.value = 0.06;
  air.connect(hp).connect(ag).connect(out); air.start();
  // uccellini: glissandi brevi
  const bird = () => {
    if (!alive) return;
    const t = ctx.currentTime + 0.05;
    const n = 2 + Math.floor(Math.random() * 5);
    const base = 2200 + Math.random() * 1800;
    for (let i = 0; i < n; i++) {
      const s = t + i * (0.09 + Math.random() * 0.06);
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(base * (0.9 + Math.random() * 0.3), s);
      o.frequency.exponentialRampToValueAtTime(base * (1.2 + Math.random() * 0.5), s + 0.06);
      const g = ctx.createGain(); g.gain.setValueAtTime(0, s);
      g.gain.linearRampToValueAtTime(0.03, s + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.08);
      o.connect(g).connect(out); o.start(s); o.stop(s + 0.1);
    }
    setTimeout(bird, 900 + Math.random() * 3500);
  };
  bird();
  return { out, stop: () => { alive = false; try { air.stop(); } catch { /* */ } } };
}

export function setAmbience(kind) {
  if (!ctx) return;
  if (current && current.kind === kind) return;
  const t = ctx.currentTime;
  if (current) {
    const old = current;
    old.out.gain.setTargetAtTime(0, t, 1.2);
    setTimeout(() => old.stop(), 5000);
  }
  current = null;
  if (kind === 'night') current = { kind, ...nightAmbience() };
  else if (kind === 'day') current = { kind, ...dayAmbience() };
  if (current) current.out.gain.setTargetAtTime(1, t, 1.5);
}

// ---------- effetti ----------
export function fx(name) {
  if (!ctx || !prefs.fx) return;
  const t = ctx.currentTime + 0.03;
  if (name === 'howl') {
    // ululato: sega filtrata con glissando e vibrato
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(260, t); o.frequency.linearRampToValueAtTime(520, t + 0.7);
    o.frequency.linearRampToValueAtTime(470, t + 2.2); o.frequency.linearRampToValueAtTime(300, t + 3.2);
    const vib = ctx.createOscillator(); vib.frequency.value = 5.5; const vg = ctx.createGain(); vg.gain.value = 9;
    vib.connect(vg).connect(o.frequency);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100; lp.Q.value = 4;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.09, t + 0.5); g.gain.setValueAtTime(0.09, t + 2.2); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.4);
    const dl = ctx.createDelay(); dl.delayTime.value = 0.28; const fb = ctx.createGain(); fb.gain.value = 0.35;
    o.connect(lp).connect(g); g.connect(fxBus); g.connect(dl); dl.connect(fb).connect(dl); dl.connect(fxBus);
    o.start(t); vib.start(t); o.stop(t + 3.5); vib.stop(t + 3.5);
  } else if (name === 'bell') {
    // campana: parziali inarmoniche con decadimento lungo
    [1, 2.0, 2.76, 5.4, 8.9].forEach((m, i) => {
      const o = ctx.createOscillator(); o.frequency.value = 220 * m;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.12 / (i + 1), t); g.gain.exponentialRampToValueAtTime(0.0001, t + 4 - i * 0.5);
      o.connect(g).connect(fxBus); o.start(t); o.stop(t + 4.2);
    });
  } else if (name === 'drum') {
    [0, 0.5].forEach((d) => {
      const o = ctx.createOscillator(); o.frequency.setValueAtTime(110, t + d); o.frequency.exponentialRampToValueAtTime(45, t + d + 0.4);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.4, t + d); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.5);
      o.connect(g).connect(fxBus); o.start(t + d); o.stop(t + d + 0.55);
    });
  } else if (name === 'fire') {
    // crepitio: rumore bianco a scatti
    const src = ctx.createBufferSource(); src.buffer = whiteBuffer(3);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2500; bp.Q.value = 0.8;
    const g = ctx.createGain(); g.gain.value = 0;
    for (let i = 0; i < 40; i++) { const s = t + Math.random() * 2.8; g.gain.setValueAtTime(0.25 * Math.random(), s); g.gain.setValueAtTime(0, s + 0.015); }
    const rumble = ctx.createBufferSource(); rumble.buffer = noiseBuffer(3);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 300;
    const rg = ctx.createGain(); rg.gain.setValueAtTime(0, t); rg.gain.linearRampToValueAtTime(0.25, t + 0.5); rg.gain.linearRampToValueAtTime(0, t + 3);
    src.connect(bp).connect(g).connect(fxBus); rumble.connect(lp).connect(rg).connect(fxBus);
    src.start(t); rumble.start(t); src.stop(t + 3); rumble.stop(t + 3);
  } else if (name === 'chime') {
    [880, 1320, 1760].forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const g = ctx.createGain(); const s = t + i * 0.12;
      g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(0.06, s + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, s + 1.2);
      o.connect(g).connect(fxBus); o.start(s); o.stop(s + 1.3);
    });
  } else if (name === 'tap') {
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 660;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(g).connect(fxBus); o.start(t); o.stop(t + 0.15);
  }
}

// ---------- voce ----------
// Stili registrati: li elenca voice/voci.json (lo aggiorna lo script che genera le voci).
let manifest = null;
export async function loadVoiceManifest() {
  if (manifest) return manifest;
  try {
    const r = await fetch('/voice/voci.json', { cache: 'no-cache' });
    manifest = r.ok ? await r.json() : { styles: { classico: 1 } };
  } catch { manifest = { styles: { classico: 1 } }; }
  return manifest;
}
export const recordedStyles = () => Object.keys(manifest?.styles || { classico: 1 });
const styleToPlay = (style) => (recordedStyles().includes(style) ? style : recordedStyles()[0] || 'classico');

function mp3File(key, variant, style) {
  const k = key.startsWith('step:') ? key.replace(/^step:(\w+):(\w+)$/, 'step_$1_$2') : key;
  return `/voice/${style}/${k}_${variant}.mp3`;
}

// i file compressi restano in memoria (6 MB circa per stile); i decodificati solo gli ultimi
const files = new Map();      // url -> Promise<ArrayBuffer>
const decoded = new Map();    // url -> AudioBuffer (LRU)
function getFile(url) {
  if (!files.has(url)) {
    const p = fetch(url).then((r) => { if (!r.ok) { const e = new Error(`HTTP ${r.status}`); e.status = r.status; throw e; } return r.arrayBuffer(); });
    p.catch(() => files.delete(url));
    files.set(url, p);
  }
  return files.get(url);
}
async function bufferFor(url) {
  if (decoded.has(url)) { const b = decoded.get(url); decoded.delete(url); decoded.set(url, b); return b; }
  const data = await getFile(url);
  const buf = await new Promise((res, rej) => ctx.decodeAudioData(data.slice(0), res, rej));
  decoded.set(url, buf);
  while (decoded.size > 12) decoded.delete(decoded.keys().next().value);
  return buf;
}

// precarica tutte le frasi di uno stile, poche alla volta, senza intralciare il gioco
let preloading = null;
export function preloadVoice(style = 'classico') {
  const stl = styleToPlay(style);
  if (preloading === stl) return;
  preloading = stl;
  const urls = allRecordableLines(stl).map((l) => `/voice/${l.file}`);
  let i = 0;
  const next = () => { if (preloading !== stl || i >= urls.length) return; getFile(urls[i++]).catch(() => {}).finally(next); };
  for (let k = 0; k < 3; k++) next();
}

let voiceSrc = null;
let voiceEl = null;
function playBuffer(buf) {
  return new Promise((resolve) => {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(voiceBus);
    voiceSrc = src;
    let done = false;
    const fin = () => { if (done) return; done = true; if (voiceSrc === src) voiceSrc = null; resolve(); };
    src.onended = fin;
    setTimeout(fin, buf.duration * 1000 + 1500); // salvagente
    src.start();
  });
}
// ripiego senza Web Audio sbloccato: un unico elemento audio riusato
function playElement(url) {
  return new Promise((resolve, reject) => {
    voiceEl = voiceEl || new Audio();
    voiceEl.src = url;
    voiceEl.volume = prefs.volume;
    voiceEl.onended = () => resolve();
    voiceEl.onerror = () => reject(new Error('audio'));
    voiceEl.play().catch(reject);
  });
}
async function playUrl(url) {
  if (isUnlocked()) return playBuffer(await bufferFor(url));
  return playElement(url);
}

const HAS_NAMES = new Set(['alba_morti', 'alba_morto', 'sospettati', 'gufo_rogo', 'rogo']);

// mentre il master parla, la videochiamata abbassa i microfoni (così nessuno ci parla sopra)
export const speech = { active: false, onChange: null };
function setSpeaking(a) {
  if (speech.active === a) return;
  speech.active = a;
  ducked = a; applyMix();
  try { speech.onChange?.(a); } catch { /* */ }
}

let queue = Promise.resolve();
let queueGen = 0;
export function say(cueObj, style = 'classico') {
  if (!prefs.voice) return;
  const gen = queueGen;
  queue = queue.then(async () => {
    if (gen !== queueGen) return; // la coda è stata svuotata
    // una frase arrivata in ritardo (telefono bloccato, rete lenta) non si legge più
    if (cueObj.at != null && cueObj.clockOffset != null && Date.now() + cueObj.clockOffset - cueObj.at > 25000) return;
    setSpeaking(true);
    try { await speakCue(cueObj, style); } finally { setSpeaking(false); }
  }).catch(() => {});
}

export let lastVoiceError = null;
async function speakCue(cueObj, style) {
  const { key, vars, variant } = cueObj;
  const stl = styleToPlay(style);
  const k = HAS_NAMES.has(key) ? `${key}_g` : key;
  const n = Math.max(1, variantsFor(k, stl));
  for (const v of [variant % n, 0]) {
    try { await playUrl(mp3File(k, v, stl)); lastVoiceError = null; notify(); return; } catch (e) { lastVoiceError = e; }
  }
  notify();
  // ultima risorsa: la voce del telefono, solo se i file non si raggiungono (non se manca il tocco che sblocca l'audio)
  if (lastVoiceError?.status !== 404 && lastVoiceError?.name !== 'NotAllowedError') await speakBrowser(lineText(key, vars, variant, style));
}

let chosenVoice = null;
function pickVoice() {
  if (chosenVoice) return chosenVoice;
  const vs = (speechSynthesis.getVoices() || []).filter((v) => /^it/i.test(v.lang));
  if (!vs.length) return null;
  const pref = [/diego/i, /cosimo/i, /luca/i, /giorgio/i, /neural|natural|online/i, /google/i, /male|uomo/i];
  for (const re of pref) { const v = vs.find((x) => re.test(x.name)); if (v) return (chosenVoice = v); }
  return (chosenVoice = vs[0]);
}
if (typeof speechSynthesis !== 'undefined') speechSynthesis.onvoiceschanged = () => { chosenVoice = null; };
function speakBrowser(text) {
  return new Promise((resolve) => {
    if (typeof speechSynthesis === 'undefined' || !text) return resolve();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'it-IT'; u.rate = 0.88; u.pitch = 0.8; u.volume = 1;
    const v = pickVoice(); if (v) u.voice = v;
    let done = false;
    const fin = () => { if (!done) { done = true; resolve(); } };
    u.onend = fin; u.onerror = fin;
    setTimeout(fin, 3000 + text.length * 110);
    speechSynthesis.speak(u);
  });
}

export function stopVoice() {
  queueGen++;
  queue = Promise.resolve();
  try { voiceSrc?.stop(); } catch { /* */ }
  voiceSrc = null;
  try { voiceEl?.pause(); } catch { /* */ }
  try { speechSynthesis.cancel(); } catch { /* */ }
  setSpeaking(false);
}

export function testVoice(style = 'classico') {
  stopVoice();
  say({ key: 'notte', vars: {}, variant: Math.floor(Math.random() * 3) }, style);
}
