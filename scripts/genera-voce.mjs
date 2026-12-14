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

await mkdir(OUT, { recursive: true });
const lines = allRecordableLines(stile).filter((l) => !only || l.key === only || l.key.includes(only));
await mkdir(path.join(OUT, stile), { recursive: true });
console.log(`Stile ${stile}: ${lines.length} frasi da generare in ${OUT}/${stile}`);
let done = 0, skipped = 0, failed = 0;
for (const l of lines) {
  const file = path.join(OUT, l.file);
  if (!force) { try { await access(file); skipped++; continue; } catch { /* da generare */ } }
  try {
    const buf = await tts(l.text);
    await writeFile(file, buf);
    done++;
    console.log(`✓ ${l.file}  "${l.text}"`);
  } catch (e) {
    failed++;
    console.error(`✗ ${l.file}: ${e.message}`);
    if (/ 40[123]:/.test(e.message)) {
      console.error(/paid_plan_required|402/.test(e.message)
        ? 'ElevenLabs: questa voce della libreria richiede un piano a pagamento (Starter). Mi fermo.'
        : 'Chiave non valida o senza permessi: mi fermo.');
      break;
    }
  }
  await new Promise((r) => setTimeout(r, 250));
}
console.log(`Fatto: ${done} generati, ${skipped} già presenti, ${failed} errori.`);
if (failed && !done) exit(1);
console.log('Poi: npm run deploy, e nel menu Audio del telefono master scegli "Registrata".');
