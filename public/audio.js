// Audio del master: voce (browser o mp3 preregistrati) + ambienti e effetti generati con Web Audio.
// Nessun file audio obbligatorio: tutto è sintetizzato. Gli mp3 in /voice/ sono opzionali.

import { lineText, variantsFor } from './engine/voice.js';

const LS = (k, d) => { try { const v = localStorage.getItem('lupus:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const SS = (k, v) => { try { localStorage.setItem('lupus:' + k, JSON.stringify(v)); } catch { /* */ } };

export const prefs = {
  master: LS('audioMaster', null),   // questo dispositivo parla? null = decide l'host
  masterTv: LS('audioMasterTv', null), // lo schermo condiviso parla? null = sì
  voice: LS('voice', true),
  ambient: LS('ambient', true),
  fx: LS('fx', true),
  voiceMode: LS('voiceMode', null), // 'browser' | 'mp3' | null = automatico (mp3 se presenti)
  volume: LS('volume', 0.8),
};
// 'mp3' = voce registrata se disponibile per lo stile scelto, altrimenti voce del telefono
const missingStyles = new Set();
export async function detectVoiceMode() {
  if (!prefs.voiceMode) prefs.voiceMode = 'mp3';
  return prefs.voiceMode;
}

export function setPref(k, v) { prefs[k] = v; SS({ master: 'audioMaster', masterTv: 'audioMasterTv' }[k] || k, v); applyMix(); }

let ctx = null, master = null, ambBus = null, fxBus = null;
let current = null; // { kind, nodes, gain }
let unlocked = false;

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain(); master.connect(ctx.destination);
    ambBus = ctx.createGain(); ambBus.connect(master);
    fxBus = ctx.createGain(); fxBus.connect(master);
    applyMix();
  }
  if (ctx.state === 'suspended') ctx.resume();
  // sblocca la sintesi vocale su iOS con un enunciato vuoto
  try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch { /* */ }
  unlocked = true;
  return true;
}
export const isUnlocked = () => unlocked && ctx && ctx.state === 'running';

function applyMix() {
  if (!ctx) return;
  const t = ctx.currentTime;
  master.gain.setTargetAtTime(prefs.volume, t, 0.1);
  ambBus.gain.setTargetAtTime(prefs.ambient ? 0.55 : 0, t, 0.3);
  fxBus.gain.setTargetAtTime(prefs.fx ? 0.9 : 0, t, 0.05);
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
let queue = Promise.resolve();
let chosenVoice = null;

function pickVoice() {
  if (chosenVoice) return chosenVoice;
  const vs = (speechSynthesis.getVoices() || []).filter((v) => /^it/i.test(v.lang));
  if (!vs.length) return null;
  // preferenza: voci maschili/naturali italiane note
  const pref = [/diego/i, /cosimo/i, /luca/i, /giorgio/i, /neural|natural|online/i, /google/i, /male|uomo/i];
  for (const re of pref) { const v = vs.find((x) => re.test(x.name)); if (v) return (chosenVoice = v); }
  return (chosenVoice = vs[0]);
}
if (typeof speechSynthesis !== 'undefined') speechSynthesis.onvoiceschanged = () => { chosenVoice = null; };

function speakBrowser(text) {
  return new Promise((resolve) => {
    if (typeof speechSynthesis === 'undefined' || !text) return resolve();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'it-IT'; u.rate = 0.86; u.pitch = 0.72; u.volume = 1;
    const v = pickVoice(); if (v) u.voice = v;
    let done = false;
    const fin = () => { if (!done) { done = true; resolve(); } };
    u.onend = fin; u.onerror = fin;
    setTimeout(fin, 3000 + text.length * 110); // salvagente: alcuni browser non chiamano onend
    speechSynthesis.speak(u);
  });
}

function mp3File(key, variant, style) {
  const k = key.startsWith('step:') ? key.replace(/^step:(\w+):(\w+)$/, 'step_$1_$2') : key;
  return `/voice/${style}/${k}_${variant}.mp3`;
}

function playMp3(url) {
  return new Promise((resolve, reject) => {
    const a = new Audio(url);
    a.volume = prefs.volume;
    a.onended = resolve; a.onerror = reject;
    a.play().catch(reject);
  });
}

const HAS_NAMES = new Set(['alba_morti', 'alba_morto', 'sospettati', 'gufo_rogo', 'rogo']);

// mentre il master parla, la videochiamata abbassa i microfoni (così nessuno ci parla sopra)
export const speech = { active: false, onChange: null };
function setSpeaking(a) { if (speech.active !== a) { speech.active = a; try { speech.onChange?.(a); } catch { /* */ } } }

export function say(cueObj, style = 'classico') {
  if (!prefs.voice) return;
  queue = queue.then(async () => {
    setSpeaking(true);
    try { await speakCue(cueObj, style); } finally { setSpeaking(false); }
  }).catch(() => {});
}

async function speakCue(cueObj, style) {
  const { key, vars, variant } = cueObj;
  {
    if (prefs.voiceMode !== 'browser' && !missingStyles.has(style)) {
      const k = HAS_NAMES.has(key) ? `${key}_g` : key;
      const n = Math.max(1, variantsFor(k, style));
      try { await playMp3(mp3File(k, variant % n, style)); return; } catch {
        try { await playMp3(mp3File(k, 0, style)); return; } catch {
          // nessun mp3 per questo stile: da ora in poi voce del telefono
          if (key === 'notte' || key === 'benvenuto') missingStyles.add(style);
        }
      }
    }
    await speakBrowser(lineText(key, vars, variant, style));
  }
}

export function stopVoice() {
  try { speechSynthesis.cancel(); } catch { /* */ }
  queue = Promise.resolve();
}

export function testVoice(style = 'classico') {
  say({ key: 'notte', vars: {}, variant: Math.floor(Math.random() * 3) }, style);
}
