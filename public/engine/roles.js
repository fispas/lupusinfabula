// Ruoli di Lupus in Fabula (dal regolamento fornito).
// team: 'villaggio' | 'lupi' | 'solo'
// pack: true = fa parte del branco fin dall'inizio (si sveglia con i lupi)

export const ROLES = {
  contadino: {
    name: 'Contadino', team: 'villaggio',
    desc: 'Non ha poteri notturni. Di giorno ragiona, accusa e vota per scovare i lupi.',
  },
  veggente: {
    name: 'Veggente', team: 'villaggio',
    desc: 'Ogni notte indica un giocatore vivo e scopre se è un lupo.',
  },
  prostituta: {
    name: 'Prostituta', team: 'villaggio',
    desc: 'Ogni notte sceglie un giocatore (anche sé stessa): se i lupi lo attaccano, si salva. Se protegge un lupo muore per cause ignote. Se resta sola con i lupi la protezione decade.',
  },
  medium: {
    name: 'Medium', team: 'villaggio',
    desc: 'Dalla notte dopo la prima vittima, interroga un morto e scopre se era un lupo.',
  },
  lupo: {
    name: 'Lupo mannaro', team: 'lupi', pack: true,
    desc: 'Ogni notte, insieme al branco, sceglie in silenzio una vittima. Il branco vince eliminando tutti gli altri.',
  },
  assassino: {
    name: 'Assassino', team: 'lupi',
    desc: 'Non fa parte del branco. Ogni notte può uccidere un giocatore (si salva se protetto dalla Prostituta). Vince se vincono i lupi.',
  },
  cacciatore: {
    name: 'Cacciatore', team: 'lupi',
    desc: 'Non fa parte del branco. Ogni notte può sparare a un giocatore (si salva se protetto dalla Prostituta). Vince se vincono i lupi.',
  },
  guardia: {
    name: 'Guardia del corpo', team: 'villaggio',
    desc: 'Ogni notte protegge un giocatore (non sé stessa) dai lupi. Se protegge un lupo, muore.',
  },
  gufo: {
    name: 'Gufo', team: 'villaggio',
    desc: 'Ogni notte "gufa" un giocatore: il giorno dopo va al rogo al posto del secondo più votato.',
  },
  criceto: {
    name: 'Criceto mannaro', team: 'lupi',
    desc: 'Se i lupi lo attaccano non muore: dalla notte seguente entra nel branco. Se resta vivo solo con i lupi senza esserci entrato, muore e perde.',
  },
  copiatore: {
    name: 'Mitomane', team: 'solo',
    desc: 'Ogni notte, prima dei lupi, indica un giocatore: se è un lupo o il Veggente ne copia il ruolo per sempre. Se non copia nessuno, perde.',
  },
  matto: {
    name: 'Matto', team: 'solo',
    desc: 'Nessun potere notturno. Vince se riesce a farsi bruciare al rogo.',
  },
  avvocato: {
    name: 'Avvocato', team: 'villaggio',
    desc: 'Ogni notte sceglie un giocatore che nella prima votazione del giorno dopo avrà un voto in meno. Se muore nella notte, l\'effetto decade.',
  },
  bastonato: {
    name: 'Lupo bastonato', team: 'lupi',
    desc: 'Non conosce i lupi. Ogni notte, prima del branco, indica un giocatore: se è un lupo entra subito nel branco. Se resta vivo solo con i lupi senza esserci entrato, muore.',
  },
  demone: {
    name: 'Demone', team: 'solo',
    desc: 'Dalla quarta notte in poi vince se si fa uccidere dai lupi.',
  },
  zombie: {
    name: 'Zombie', team: 'solo',
    desc: 'Ogni notte infetta un giocatore. I lupi non possono ucciderlo, tranne la notte in cui completa il contagio. Vince se infetta tutti i vivi.',
  },
  scemo: {
    name: 'Scemo del villaggio', team: 'solo',
    desc: 'Nessun potere notturno. Vince se riesce a farsi bruciare al rogo.',
  },
  angelo: {
    name: 'Angelo custode', team: 'villaggio',
    desc: 'Ogni notte indica un giocatore: se i lupi lo scelgono, l\'Angelo muore al suo posto. Se indica un lupo, viene ucciso.',
  },
  cappuccetto: {
    name: 'Cappuccetto Rosso', team: 'villaggio',
    desc: 'I lupi devono sceglierla due volte per ucciderla. Al rogo muore subito.',
  },
  censuratore: {
    name: 'Censuratore', team: 'villaggio',
    desc: 'Ogni notte sceglie un giocatore che il giorno dopo non potrà votare. Se i lupi lo uccidono, la censura non vale.',
  },
  cieco: {
    name: 'Cieco', team: 'villaggio',
    desc: 'È un contadino, ma se resta l\'ultimo vivo insieme al branco vince anche lui.',
  },
  duca: {
    name: 'Duca', team: 'villaggio',
    desc: 'La prima notte si sveglia con la Duchessa: vi conoscete a vicenda.',
  },
  duchessa: {
    name: 'Duchessa', team: 'villaggio',
    desc: 'La prima notte si sveglia con il Duca: vi conoscete a vicenda.',
  },
  carceriere: {
    name: 'Carceriere', team: 'villaggio',
    desc: 'Dalla seconda notte imprigiona un giocatore a sua insaputa (non può agire né essere ucciso di notte). Le notti dopo può ucciderlo, liberarlo o sostituirlo.',
  },
  giulietta: {
    name: 'Giulietta', team: 'villaggio',
    desc: 'Conosce Romeo. Ogni notte decidete dove dormire: se i lupi attaccano chi è fuori casa vi salvate, se attaccano chi ospita morite entrambi.',
  },
  romeo: {
    name: 'Romeo', team: 'villaggio',
    desc: 'Conosce Giulietta. Ogni notte decidete dove dormire: se i lupi attaccano chi è fuori casa vi salvate, se attaccano chi ospita morite entrambi.',
  },
  indemoniato: {
    name: 'Indemoniato', team: 'lupi',
    desc: 'È umano ma sta con i lupi, senza sapere chi sono. Per Veggente e Medium non è un lupo. Vince se vincono i lupi.',
  },
  massone: {
    name: 'Massone', team: 'villaggio',
    desc: 'La prima notte i Massoni si svegliano insieme e si riconoscono. Sanno di potersi fidare l\'uno dell\'altro.',
  },
  sindaco: {
    name: 'Sindaco', team: 'villaggio',
    desc: 'Nella votazione finale (il ballottaggio tra i due sospettati) il suo voto vale doppio.',
  },
  scrutatore: {
    name: 'Scrutatore', team: 'villaggio',
    desc: 'Dalla seconda notte, una notte sì e una no, decide se le votazioni del giorno dopo saranno segrete.',
  },
};

// Ordine in cui le carte speciali entrano in partita al crescere dei giocatori.
// Le coppie entrano solo insieme.
export const SPECIAL_ORDER = [
  'guardia', 'gufo', 'matto', 'criceto', 'indemoniato', ['massone', 'massone'], 'cappuccetto', 'angelo', 'avvocato',
  ['giulietta', 'romeo'], 'sindaco', 'bastonato', 'censuratore', 'copiatore', 'carceriere',
  ['duca', 'duchessa'], 'assassino', 'scemo', 'cieco', 'demone', 'scrutatore',
  'zombie', 'cacciatore',
];

// Fase di test: minimo 2 giocatori (il regolamento ne prevede almeno 6-7). Per tornare al minimo ufficiale: 6.
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 30;

export function wolvesFor(n) {
  if (n < 6) return 1; // partite di prova
  if (n <= 9) return 2;
  if (n <= 14) return 3;
  if (n <= 20) return 4;
  if (n <= 25) return 5;
  return 6;
}

export function minFarmersFor(n) {
  if (n < 12) return 1;
  if (n < 24) return 2;
  return 3;
}

/**
 * Composizione del mazzo.
 * opts.mode: 'estesa' (default) | 'base' | 'personalizzata'
 * opts.lupi: numero lupi (personalizzata)
 * opts.specials: chiavi speciali da usare (personalizzata), in ordine di priorità
 */
export function composeDeck(n, opts = {}) {
  const mode = opts.mode || 'estesa';
  const lupi = mode === 'personalizzata' && Number.isInteger(opts.lupi)
    ? Math.max(1, Math.min(opts.lupi, Math.floor((n - 1) / 2)))
    : wolvesFor(n);
  const deck = [];
  for (let i = 0; i < lupi; i++) deck.push('lupo');
  for (const r of ['veggente', 'prostituta', 'medium']) if (deck.length < n) deck.push(r);

  if (mode !== 'base') {
    let order = SPECIAL_ORDER;
    if (mode === 'personalizzata' && Array.isArray(opts.specials)) {
      const wanted = new Set(opts.specials.filter((k) => ROLES[k] && !['lupo', 'veggente', 'prostituta', 'medium', 'contadino'].includes(k)));
      order = SPECIAL_ORDER.filter((e) => (Array.isArray(e) ? e.every((k) => wanted.has(k)) : wanted.has(e)));
    }
    const reserve = mode === 'personalizzata' ? 0 : minFarmersFor(n);
    let slots = n - deck.length - reserve;
    for (const entry of order) {
      const keys = Array.isArray(entry) ? entry : [entry];
      if (keys.length <= slots) {
        deck.push(...keys);
        slots -= keys.length;
      }
      if (slots <= 0) break;
    }
  }
  while (deck.length < n) deck.push('contadino');
  return deck.slice(0, n);
}

export function deckSummary(deck) {
  const counts = {};
  for (const r of deck) counts[r] = (counts[r] || 0) + 1;
  return counts;
}
