// Copione del master virtuale. Ogni chiave ha 2-3 varianti.
// Le varianti "testo" possono contenere {segnaposto}: la voce del browser li legge,
// gli mp3 preregistrati usano la variante "generica" (senza nomi), il nome compare a schermo.

export const STEP_LABEL = {
  duchi: 'Duca e Duchessa',
  massoni: 'Massoni',
  amanti: 'Giulietta e Romeo',
  copiatore: 'Mitomane',
  bastonato: 'Lupo bastonato',
  carceriere: 'Carceriere',
  prostituta: 'Prostituta',
  guardia: 'Guardia',
  angelo: 'Angelo custode',
  lupi: 'Lupi',
  assassino: 'Assassino',
  cacciatore: 'Cacciatore',
  veggente: 'Veggente',
  medium: 'Medium',
  gufo: 'Gufo',
  avvocato: 'Avvocato',
  censuratore: 'Censuratore',
  zombie: 'Zombie',
  scrutatore: 'Scrutatore',
};

const OPEN_SINGLE = [
  '{ruolo}... apri gli occhi.',
  '{ruolo}... è il tuo momento. Apri gli occhi.',
];
const OPEN_PLURAL = [
  '{ruolo}... aprite gli occhi.',
  '{ruolo}... è il vostro momento. Aprite gli occhi.',
];
const CLOSE_SINGLE = [
  '{ruolo}, chiudi gli occhi.',
  'Grazie, {ruolo}. Chiudi gli occhi.',
];
const CLOSE_PLURAL = [
  '{ruolo}, chiudete gli occhi.',
  'Grazie, {ruolo}. Chiudete gli occhi.',
];

export const PLURAL_STEPS = new Set(['duchi', 'massoni', 'amanti', 'lupi']);

export const LINES = {
  benvenuto: [
    'Benvenuti a Tabula, piccolo villaggio ai margini del bosco. Guardate la vostra carta, in silenzio, e custoditela.',
    'Benvenuti, abitanti di Tabula. Ognuno di voi ha ricevuto una carta. Guardatela di nascosto, e non rivelatela a nessuno.',
  ],
  notte: [
    'Il sole tramonta su Tabula. Chiudete tutti gli occhi... e dormite.',
    'Cala la notte sul villaggio. Tutti, chiudete gli occhi.',
    'La luna sorge sopra il bosco. Chiudete gli occhi, abitanti di Tabula.',
  ],
  'lupi_apri': [
    'Lupi... aprite gli occhi. Riconoscetevi, e scegliete la vostra vittima.',
    'Lupi mannari, svegliatevi. Guardatevi in silenzio, e scegliete chi sbranare.',
  ],
  'lupi_chiudi': [
    'Lupi, chiudete gli occhi.',
    'Il branco ha scelto. Lupi, chiudete gli occhi.',
  ],
  alba_nessuno: [
    'Il sole sorge su Tabula. Aprite tutti gli occhi. Stanotte... nessuno è morto.',
    'È l\'alba. Aprite gli occhi: questa notte il villaggio è rimasto intatto.',
  ],
  alba_morti: [
    'Il sole sorge su Tabula. Aprite tutti gli occhi. Stanotte {n_morti} non si sono svegliati: {nomi}.',
    'È l\'alba, e il villaggio piange. Stanotte {n_morti} ci hanno lasciato: {nomi}.',
  ],
  alba_morto: [
    'Il sole sorge su Tabula. Aprite tutti gli occhi. Stanotte {nomi} non si è svegliato.',
    'È l\'alba, e il villaggio piange. Stanotte abbiamo perso {nomi}.',
  ],
  cause_ignote: [
    'Una di queste morti resta avvolta nel mistero. Cause ignote.',
    'Su una di queste morti nessuno sa dire nulla. Cause ignote.',
  ],
  dibattito: [
    'Ora parlate. Chi di voi nasconde il lupo?',
    'Discutete, abitanti di Tabula. Accusate, difendetevi, ragionate.',
  ],
  voto1: [
    'È il momento di votare. Indicate chi mandare al rogo.',
    'Basta parole. Votate chi sospettate.',
  ],
  sospettati: [
    'Al rogo salgono {nomi}. Avete pochi istanti per difendervi.',
    'I sospettati sono {nomi}. Parlate, ora o mai più.',
  ],
  gufo_rogo: [
    'Il gufo ha parlato: {nome} sale al rogo al posto di {sostituito}.',
  ],
  voto2: [
    'Ora votate chi dei due sarà bruciato.',
    'Ultima votazione. Scegliete chi bruciare.',
  ],
  rogo: [
    'Il villaggio ha deciso. {nome} viene bruciato al rogo.',
    'Le fiamme si alzano. {nome} lascia il villaggio per sempre.',
  ],
  // Versioni senza nomi per gli mp3 (il nome compare a schermo)
  alba_morti_g: [
    'Il sole sorge su Tabula. Aprite tutti gli occhi. Stanotte, alcuni di voi non si sono svegliati.',
    'È l\'alba, e il villaggio piange. Questa notte ci ha portato via più di un abitante.',
  ],
  alba_morto_g: [
    'Il sole sorge su Tabula. Aprite tutti gli occhi. Stanotte, uno di voi non si è svegliato.',
    'È l\'alba, e il villaggio piange. Questa notte abbiamo perso un abitante.',
  ],
  sospettati_g: [
    'Ecco i due sospettati. Avete pochi istanti per difendervi.',
    'Due di voi salgono al rogo. Parlate, ora o mai più.',
  ],
  gufo_rogo_g: [
    'Il gufo ha parlato: qualcuno sale al rogo al posto del secondo più votato.',
  ],
  rogo_g: [
    'Il villaggio ha deciso. Il condannato viene bruciato al rogo.',
    'Le fiamme si alzano. Il condannato lascia il villaggio per sempre.',
  ],
  fine_villaggio: [
    'L\'ultimo lupo è caduto. Il villaggio di Tabula è salvo!',
    'Tabula è libera dai lupi. Vincono gli abitanti del villaggio.',
  ],
  fine_lupi: [
    'Il branco ha divorato il villaggio. Vincono i lupi.',
    'Non resta più nessuno a difendere Tabula. I lupi hanno vinto.',
  ],
  fine_zombie: [
    'Tutto il villaggio è infetto. Vince lo Zombie.',
  ],
  fine_interrotta: [
    'La partita finisce qui. Il villaggio di Tabula torna a dormire tranquillo.',
  ],
  fine_pareggio: [
    'La notte non finisce mai, e nessuno prevale. La partita termina in parità.',
  ],
};

import { STYLES, STYLE_KEYS } from './voice-styles.js';
export { STYLES, STYLE_KEYS };

const styleOf = (style) => STYLES[style] || STYLES.classico;

// righe di una chiave nello stile scelto (con ripiego sul classico)
export function linesFor(key, style = 'classico') {
  const st = styleOf(style);
  return st.lines[key] || LINES[key] || null;
}

// toglie gli audio tag [..] di ElevenLabs (la voce del browser li leggerebbe ad alta voce)
export const stripTags = (t) => String(t).replace(/\[[^\]]*\]\s*/g, '').replace(/\s{2,}/g, ' ').trim();

export function stepLine(step, kind, variant = 0, style = 'classico') {
  const own = linesFor(`${step}_${kind}`, style);
  if (own) return own[variant % own.length];
  const st = styleOf(style);
  const plural = PLURAL_STEPS.has(step);
  const arr = kind === 'apri'
    ? (plural ? st.openPlural || OPEN_PLURAL : st.open || OPEN_SINGLE)
    : (plural ? st.closePlural || CLOSE_PLURAL : st.close || CLOSE_SINGLE);
  return arr[variant % arr.length].replaceAll('{ruolo}', STEP_LABEL[step] || step);
}

export function variantsFor(key, style = 'classico') {
  const m = key.match(/^step:(\w+):(apri|chiudi)$/);
  if (m) {
    const own = linesFor(`${m[1]}_${m[2]}`, style);
    if (own) return own.length;
    const st = styleOf(style);
    const plural = PLURAL_STEPS.has(m[1]);
    return (m[2] === 'apri' ? (plural ? st.openPlural || OPEN_PLURAL : st.open || OPEN_SINGLE) : (plural ? st.closePlural || CLOSE_PLURAL : st.close || CLOSE_SINGLE)).length;
  }
  return (linesFor(key, style) || []).length;
}

// testo da pronunciare (keepTags=true per ElevenLabs, false per la voce del browser)
export function lineText(key, vars = {}, variant = 0, style = 'classico', keepTags = false) {
  let t;
  const m = key.match(/^step:(\w+):(apri|chiudi)$/);
  if (m) t = stepLine(m[1], m[2], variant, style);
  else {
    const arr = linesFor(key, style);
    if (!arr) return '';
    t = arr[variant % arr.length];
  }
  t = t.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
  return keepTags ? t : stripTags(t);
}

// Elenco completo per generare gli mp3 di uno stile: [{file, key, variant, text}]
// I file vanno in /voice/<stile>/
export function allRecordableLines(style = 'classico') {
  const out = [];
  const keys = new Set([...Object.keys(LINES), ...Object.keys(styleOf(style).lines)]);
  for (const key of keys) {
    if (/_(apri|chiudi)$/.test(key)) continue;
    const arr = linesFor(key, style);
    arr.forEach((t, i) => {
      if (/\{/.test(t)) return; // con nomi: solo voce browser
      out.push({ file: `${style}/${key}_${i}.mp3`, key, variant: i, text: t });
    });
  }
  for (const step of Object.keys(STEP_LABEL)) {
    for (const kind of ['apri', 'chiudi']) {
      const n = variantsFor(`step:${step}:${kind}`, style);
      for (let i = 0; i < n; i++) {
        out.push({ file: `${style}/step_${step}_${kind}_${i}.mp3`, key: `step:${step}:${kind}`, variant: i, text: stepLine(step, kind, i, style) });
      }
    }
  }
  return out;
}
