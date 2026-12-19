#!/usr/bin/env node
// Genera gli mp3 del master virtuale in public/voice/ a partire dal copione (public/engine/voice.js).
// Uso:
//   node scripts/genera-voce.mjs                 (chiede provider, chiave e voce)
//   PROVIDER=elevenlabs ELEVEN_API_KEY=... ELEVEN_VOICE_ID=... node scripts/genera-voce.mjs
//   PROVIDER=azure AZURE_KEY=... AZURE_REGION=westeurope AZURE_VOICE=it-IT-DiegoNeural node scripts/genera-voce.mjs
// Opzioni: --stile=classico|blackhumor|irriverente|horror (o env STILE), --force rigenera anche i file
// già presenti, --solo=chiave filtra per chiave (es. --solo=notte)

import { mkdir, writeFile, access } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout, env, argv, exit } from 'node:process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { allRecordableLines, stripTags, STYLE_KEYS } from '../public/engine/voice.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public', 'voice');
const force = argv.includes('--force');
const only = (argv.find((a) => a.startsWith('--solo=')) || '').slice(7);
const argStile = (argv.find((a) => a.startsWith('--stile=')) || '').slice(8);

// interattivo solo da terminale; su GitHub Actions legge tutto dalle variabili d'ambiente
const interactive = !!stdin.isTTY;
const rl = interactive ? createInterface({ input: stdin, output: stdout }) : null;
const ask = async (q, def) => (interactive ? (await rl.question(`${q}${def ? ` [${def}]` : ''}: `)).trim() || def || '' : def || '');

const stile = argStile || env.STILE || await ask(`Stile (${STYLE_KEYS.join(' / ')})`, 'classico');
if (!STYLE_KEYS.includes(stile)) { console.error(`Stile sconosciuto: ${stile}`); exit(1); }
let provider = env.PROVIDER || await ask('Provider (elevenlabs / azure)', 'elevenlabs');
provider = provider.toLowerCase();
let cfg = {};
if (provider === 'elevenlabs') {
  cfg.key = env.ELEVEN_API_KEY || await ask('Chiave API ElevenLabs');
  cfg.voice = env.ELEVEN_VOICE_ID || await ask('Voice ID (dalla Voice Library: scegli una voce italiana maschile, calda e profonda)');
  // eleven_v4 interpreta gli audio tag tra parentesi quadre ([whispers], [laughs]...)
  cfg.model = env.ELEVEN_MODEL || 'eleven_v4';
} else if (provider === 'azure') {
  cfg.key = env.AZURE_KEY || await ask('Chiave Azure Speech');
  cfg.region = env.AZURE_REGION || await ask('Regione', 'westeurope');
  cfg.voice = env.AZURE_VOICE || await ask('Voce', 'it-IT-DiegoNeural');
} else { console.error('Provider sconosciuto'); exit(1); }
rl?.close();
if (!cfg.key || !cfg.voice) { console.error('Chiave e voce sono obbligatorie'); exit(1); }

let useLang = true; // se il modello non accetta language_code, si riprova senza
async function tts(text) {
  if (provider === 'elevenlabs') {
    const r = await elevenCall(text);
    if (!r.ok) throw new Error(`ElevenLabs ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return Buffer.from(await r.arrayBuffer());
  }
  return azureCall(text);
}

async function elevenCall(text) {
  const r = await elevenFetch(text);
  if (r.status === 400 && useLang) {
    const msg = await r.clone().text();
    if (/language/i.test(msg)) { useLang = false; return elevenFetch(text); }
  }
  return r;
}

function elevenFetch(text) {
  {
    return fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(cfg.voice)}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': cfg.key, 'content-type': 'application/json', accept: 'audio/mpeg' },
      body: JSON.stringify({
        text, model_id: cfg.model, ...(useLang ? { language_code: 'it' } : {}),
        voice_settings: { stability: 0.5, similarity_boost: 0.8, use_speaker_boost: true },
      }),
    });
  }
}

async function azureCall(text) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // pause sui puntini di sospensione, tono più basso e lento
  const body = esc(stripTags(text)).replace(/\.\.\./g, '<break time="700ms"/>');
  const ssml = `<speak version="1.0" xml:lang="it-IT" xmlns="http://www.w3.org/2001/10/synthesis"><voice name="${cfg.voice}"><prosody rate="-14%" pitch="-10%">${body}</prosody></voice></speak>`;
  const r = await fetch(`https://${cfg.region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': cfg.key, 'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-48khz-96kbitrate-mono-mp3', 'User-Agent': 'lupus-in-fabula',
    },
    body: ssml,
  });
  if (!r.ok) throw new Error(`Azure ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return Buffer.from(await r.arrayBuffer());
}

// ---------- crediti ElevenLabs: si parte solo se bastano per tutto lo stile ----------
const forza = env.FORZA === '1' || env.FORZA === 'true' || argv.includes('--forza');
async function elevenCredits() {
  try {
    const r = await fetch('https://api.elevenlabs.io/v1/user/subscription', { headers: { 'xi-api-key': cfg.key } });
    if (!r.ok) return { error: `${r.status} ${(await r.text()).slice(0, 160)}` };
    const j = await r.json();
    return { used: j.character_count, limit: j.character_limit, reset: j.next_character_count_reset_unix };
  } catch (e) { return { error: e.message }; }
}
const fmtReset = (u) => (u ? new Date(u * 1000).toLocaleDateString('it-IT') : '?');

await mkdir(OUT, { recursive: true });
const lines = allRecordableLines(stile).filter((l) => !only || l.key === only || l.key.includes(only));
await mkdir(path.join(OUT, stile), { recursive: true });
const todo = [];
let skipped = 0;
for (const l of lines) {
  if (!force) { try { await access(path.join(OUT, l.file)); skipped++; continue; } catch { /* da generare */ } }
  todo.push(l);
}
const need = todo.reduce((n, l) => n + l.text.length, 0);
console.log(`Stile ${stile}: ${todo.length} frasi da generare (${skipped} già presenti), circa ${need} caratteri.`);

let credits = null;
if (provider === 'elevenlabs' && todo.length) {
  credits = await elevenCredits();
  if (credits.error) {
    console.error(`Non riesco a leggere il saldo dei crediti (${credits.error}).`);
    console.error('Probabilmente la chiave API non ha il permesso "User" in lettura.');
    if (!forza) { console.error('Mi fermo senza generare nulla. Rilancia con "forza" se sei sicuro che i crediti bastano.'); exit(2); }
  } else {
    const left = credits.limit - credits.used;
    console.log(`Crediti: ne restano ${left} su ${credits.limit} (rinnovo il ${fmtReset(credits.reset)}). Ne servono circa ${need}.`);
    if (left < need * 1.1 && !forza) {
      console.error(`CREDITI INSUFFICIENTI: servono circa ${Math.ceil(need * 1.1)} crediti (margine 10%), ne restano ${left}. Non genero nulla.`);
      exit(2);
    }
  }
}

let done = 0, failed = 0, stopped = false;
for (const l of todo) {
  const file = path.join(OUT, l.file);
  try {
    const buf = await tts(l.text);
    await writeFile(file, buf);
    done++;
    console.log(`✓ ${l.file}  "${l.text}"`);
    // dopo la prima frase si misura quanti crediti costa davvero un carattere con questo modello
    if (done === 1 && credits && !credits.error && !forza) {
      const c2 = await elevenCredits();
      if (!c2.error) {
        const rate = Math.max(1, (c2.used - credits.used) / Math.max(1, l.text.length));
        const rest = (need - l.text.length) * rate;
        const left2 = c2.limit - c2.used;
        if (rate > 1.05) console.log(`Questo modello costa circa ${rate.toFixed(2)} crediti per carattere.`);
        if (left2 < rest * 1.05) {
          console.error(`CREDITI INSUFFICIENTI: con questo modello servono circa ${Math.ceil(rest)} crediti, ne restano ${left2}. Mi fermo.`);
          stopped = true;
          break;
        }
      }
    }
  } catch (e) {
    failed++;
    console.error(`✗ ${l.file}: ${e.message}`);
    if (/ 40[123]:/.test(e.message)) {
      console.error(/paid_plan_required|402/.test(e.message)
        ? 'ElevenLabs: questa voce della libreria richiede un piano a pagamento (Starter). Mi fermo.'
        : /quota/i.test(e.message) ? 'ElevenLabs: crediti finiti. Mi fermo.' : 'Chiave non valida o senza permessi: mi fermo.');
      stopped = true;
      break;
    }
  }
  await new Promise((r) => setTimeout(r, 250));
}
console.log(`Fatto: ${done} generati, ${skipped} già presenti, ${failed} errori.`);
// uno stile a metà non si pubblica: meglio rilanciare quando i crediti bastano
if (stopped || (failed && !done)) exit(1);
// elenco degli stili registrati: l'app propone solo questi
if (!failed) {
  const { readFile } = await import('node:fs/promises');
  const manPath = path.join(OUT, 'voci.json');
  let man = { styles: {} };
  try { man = JSON.parse(await readFile(manPath, 'utf8')); } catch { /* nuovo */ }
  man.styles = man.styles || {};
  man.styles[stile] = lines.length;
  await writeFile(manPath, JSON.stringify(man, null, 2) + '\n');
  console.log(`Stile "${stile}" aggiunto a voice/voci.json`);
}
console.log('Poi pubblica: lo stile compare da solo tra le voci della stanza.');
