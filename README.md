# Lupus in Fabula

Web app per giocare a Lupus in Fabula al tavolo, da 6 a 30 giocatori (in fase di prova ne bastano 2), ognuno col proprio telefono.
Nessuna registrazione: si crea una stanza, si condivide il link o il QR, ognuno scrive il proprio nome.

- **Master virtuale** con voce (del telefono o preregistrata), oppure **master umano** che vede tutto e fa avanzare le fasi.
- Notte, alba, dibattito, doppia votazione (sospettati e rogo), eliminazioni e vittoria gestiti dal server.
- Carte segrete in 3D: si girano col dito (lento o con uno swipe) e si richiudono da sole. Chi è morto resta all'oscuro.
- **Videochiamata integrata** (opzionale) per giocare a distanza: vedi sotto.
- **Notte anti-sbirciata** (opzionale): a ogni turno vibrano tutti i telefoni e tutti toccano un nome.
  Di default invece tocca il telefono solo chi è di turno.
- **Schermo condiviso**: una TV o un PC aperto su `/CODICE/tv` mostra fasi, timer, morti e votazioni (mai i ruoli) e fa da voce del master.
- L'host può **mettere in pausa**, dare **un minuto in più**, **saltare le attese** di giorno e **far uscire** chi lascia il tavolo.
- Chi cambia telefono rientra in partita con nome e **PIN** (lo trova sotto la propria carta).
- **Classifica della serata** tra una partita e l'altra, guida **Come si gioca** e galleria delle carte.
- Ambienti di notte e di giorno ed effetti speciali (ululato, campana, tamburo, fuoco) generati nel browser, disattivabili.
- Mazzo composto in automatico in base ai giocatori, oppure su misura.

## Struttura

```
public/            sito statico servito da Cloudflare
  engine/          motore di gioco (condiviso tra server e browser)
    roles.js       personaggi e composizione del mazzo
    game.js        macchina a stati, risoluzione della notte, votazioni, vittoria, viste per giocatore
    voice.js       copione del master
  app.js           interfaccia
  audio.js         voce, ambienti ed effetti
  cards.js         carte e illustrazioni
  flipcard.js      carta 3D da girare col dito
  rtc.js           videochiamata (Cloudflare Realtime SFU)
  carte/           carte (720x1080) e miniature in carte/mini
  voice/           (opzionale) mp3 generati con scripts/genera-voce.mjs
src/server/worker.js   Worker + Durable Object (una stanza = un oggetto, WebSocket, timer con alarm)
scripts/genera-voce.mjs   genera gli mp3 del master con ElevenLabs o Azure
test/              test delle regole, della gestione partita e centinaia di partite simulate
```

Lo stato della partita vive solo nel Durable Object: ai telefoni arriva la vista del singolo giocatore,
quindi nessuno può leggere i ruoli altrui dal traffico di rete.

## Messa online (gratis)

Serve un account Cloudflare (piano Workers Free, nessuna carta).

```bash
npm install
npx wrangler login
npm run deploy
```

Wrangler stampa l'indirizzo, tipo `https://lupusinfabula.<tuo-sottodominio>.workers.dev`.
Per un dominio tuo: Cloudflare → Workers → lupusinfabula → Settings → Domains & Routes.

In locale: `npm run dev` e apri `http://localhost:8787`. Test: `npm test`.

## Voce preregistrata (opzionale)

Quattro stili del master, scelti dall'host in lobby: **Classica**, **Black humor**, **Irriverente**, **Horror**
(copioni in `public/engine/voice-styles.js`). Ogni stile sono 105 frasi (4.700-6.900 caratteri, circa 23.500 in tutto)
e può avere una voce diversa. Gli mp3 vanno in `public/voice/<stile>/`; se uno stile non ha mp3, l'app usa la voce del telefono.
Le indicazioni tra parentesi quadre (`[whispers]`, `[chuckles]`...) sono audio tag del modello Eleven v4.

**Da GitHub, senza installare niente** (consigliato)
1. Crea la chiave del servizio scelto (vedi sotto).
2. Repo → Settings → Secrets and variables → Actions → New repository secret:
   - ElevenLabs: `ELEVEN_API_KEY` e `ELEVEN_VOICE_ID`
   - Azure: `AZURE_KEY`, `AZURE_REGION` (es. `westeurope`), `AZURE_VOICE` (es. `it-IT-DiegoNeural`)
3. Repo → Actions → "Genera voce del master" → Run workflow: scegli stile e servizio, e se vuoi una voce diversa
   per quello stile incolla il suo Voice ID nel campo apposito. Ripeti per ogni stile.
4. In pochi minuti gli mp3 finiscono in `public/voice/` e Cloudflare pubblica da solo.
   L'app li usa in automatico; si può tornare alla voce del telefono dal menu Audio.

**Dal PC**: `node scripts/genera-voce.mjs --stile=horror` (chiede servizio, chiave e voce), poi commit e push di `public/voice/`.

- ElevenLabs: piano gratuito (10.000 crediti al mese, uso non commerciale con attribuzione). Chiave in Developers → API keys;
  la voce si sceglie in Voices → Voice Library (filtro lingua italiana, maschile, calda) → "Add to my voices" → copia il Voice ID.
- Azure: risorsa "Speech" con piano gratuito F0 (500.000 caratteri al mese); chiave e regione in "Keys and Endpoint".

Le frasi con i nomi dei giocatori hanno una versione senza nomi (il nome compare a schermo).

Voce sintetizzata con ElevenLabs o Azure AI Speech (se generata).

## Come si gioca

1. Uno crea la stanza e fa scansionare il QR. Quel telefono è il **master audio**: mettetelo al centro del tavolo.
   Si può cambiare dal menu Audio di qualunque telefono. Se aprite `/CODICE/tv` su una TV o un PC,
   la voce esce da lì (basta toccare "attiva la voce" la prima volta).
2. L'host sceglie modalità, tipo di master e tempi, poi avvia.
3. Ognuno gira la propria carta col dito per guardarla. Sotto la carta c'è il PIN per rientrare da un altro telefono.
4. Di notte il master chiama i personaggi uno alla volta: chi è chiamato apre gli occhi e sceglie sul telefono.
   Con la "notte anti-sbirciata" invece vibrano tutti i telefoni e tutti toccano un nome.
   Ogni turno dura al massimo il tempo impostato (60 s di default) e si chiude appena chi agisce conferma.
5. All'alba si annunciano i morti. Poi dibattito, prima votazione (i due più votati vanno al rogo),
   difesa, seconda votazione (chi brucia). Le fasi avanzano quando tutti hanno votato o premuto "Pronto".
6. L'host ha sempre a portata di mano Pausa, +1 min, Avanti (di giorno, col master virtuale) e, nel menu ⋯,
   l'uscita di un giocatore, la fine anticipata della partita e la chiusura della stanza.
   Se l'host resta scollegato per più di 30 secondi, chiunque può prendere il suo posto.

## Videochiamata (per giocare a distanza)

Opzione della stanza "Videochiamata": ognuno gioca da casa con webcam e microfono, dentro l'app.
- Di giorno vi vedete e sentite tutti; chi muore guarda in silenzio.
- Di notte camere e microfoni si spengono. Chi agisce insieme nello stesso turno (branco, massoni,
  amanti, duchi) si vede e si sente solo tra sé, su tracce separate con nomi segreti.
- Mentre parla il master i microfoni si abbassano, e la voce del master esce da ogni telefono.
- Il server della stanza fa da intermediario con il SFU: i telefoni non conoscono mai sessioni e
  tracce degli altri, e le tracce notturne si ricevono solo se il gioco lo consente in quel momento.

Ognuno sistema le webcam come preferisce, e il telefono se lo ricorda:
- **Barra** (predefinita): medaglioni in fondo, sopra i pulsanti. Toccando una webcam si apre la finestra
  con quella persona in primo piano; ⤢ apre la finestra.
- **Finestra mobile**: si sposta trascinando la testata e si ridimensiona dall'angolo in basso a destra.
  Resta sotto i fogli del gioco (Partita, Carta, Diario), quindi "Chiudi la stanza" è sempre raggiungibile.
- **Tutto schermo** (⛶): webcam grandi con fase e timer in alto; "Torna al gioco" riporta alla barra.
- Nella finestra e a tutto schermo: tocca una webcam per metterla in primo piano (ritocca per toglierla),
  tienila premuta e trascinala per cambiarle posto, − e + cambiano le colonne, 👤 mostra o nasconde la tua.

Si appoggia a **Cloudflare Realtime SFU** (i primi 1.000 GB al mese sono gratuiti). Per attivarla:
1. Pannello Cloudflare → **Realtime** → **Serverless SFU** → crea un'app e salva **App ID** e **App Secret**
   (il secret si vede solo alla creazione).
2. **Workers & Pages** → `lupusinfabula` → **Settings** → **Variables and Secrets** → aggiungi due **Secret**:
   `REALTIME_APP_ID` e `REALTIME_APP_TOKEN` (quest'ultimo è l'App Secret).
3. Nella stanza compare l'opzione "Videochiamata". Con tanti giocatori il video si alleggerisce da solo;
   oltre 12-15 persone conviene una buona connessione.

## Carte

Ogni ruolo ha la sua carta in `public/carte/<ruolo>.webp` (720×1080, angoli trasparenti) e la miniatura
in `public/carte/mini/<ruolo>.webp` (240×360). Il Mitomane usa `mitomane.webp`. Per sostituire una carta
basta rimpiazzare i due file con lo stesso nome.

Tutti i 30 ruoli hanno la loro illustrazione definitiva. Se in futuro si aggiunge un ruolo con una carta
provvisoria, va inserito in `PROVISIONAL` in `public/cards.js`: in galleria comparirà l'etichetta "illustrazione provvisoria".

## Regole implementate

Basate sul regolamento di Lupus in Fabula fornito. Dove il regolamento non è preciso, la scelta fatta è indicata con ⚑.

**Composizione automatica (modalità Estesa)**: 2 lupi fino a 9 giocatori, 3 fino a 14, 4 fino a 20,
5 fino a 25, 6 oltre. Sempre Veggente, Prostituta e Medium. Poi entrano le figure speciali in quest'ordine,
lasciando almeno 1–3 Contadini: Guardia, Gufo, Matto, Criceto mannaro, Indemoniato, 2 Massoni, Cappuccetto Rosso, Angelo custode, Avvocato,
Giulietta e Romeo, Sindaco, Lupo bastonato, Censuratore, Mitomane (Copiatore), Carceriere, Duca e Duchessa, Assassino,
Scemo del villaggio, Cieco, Demone, Scrutatore, Zombie, Cacciatore. In modalità **Base** le speciali non ci sono,
in **Su misura** si scelgono a mano.

**Ordine della notte** ⚑ (il regolamento lascia libero l'ordine, con priorità per chi agisce prima dei lupi):
Duca e Duchessa e Massoni (solo la prima notte), Giulietta e Romeo, Mitomane, Lupo bastonato, Carceriere (dalla 2ª notte),
Lupi, Veggente, Medium (dopo la prima vittima), Prostituta, Guardia, Angelo custode, Assassino, Cacciatore, Gufo,
Avvocato, Censuratore, Zombie, Scrutatore (notti pari dalla 2ª).
I personaggi morti o fuori gioco vengono comunque chiamati, con una pausa di durata casuale, così il silenzio non tradisce nessuno.

**Vittoria**: il villaggio vince quando muore l'ultimo lupo. I lupi vincono quando restano solo loro
(regolamento), oppure, se impostato, quando pareggiano il numero degli altri.
Matto e Scemo del villaggio vincono se bruciati al rogo. Il Demone vince se ucciso dai lupi dalla 4ª notte.
Lo Zombie vince se infetta tutti i vivi e la partita finisce. Il Cieco vince con i lupi se resta l'ultimo vivo con il branco.
Chi vince con la propria squadra vince anche se è morto.

**Votazioni** ⚑: votano solo i vivi non censurati. Nella prima votazione i due più votati salgono al rogo
(l'Avvocato toglie un voto al suo protetto). Il gufato prende il posto del secondo.
Nella seconda votano i vivi non sospettati. **Parità: sorteggio.** Voti palesi di default; lo Scrutatore può renderli segreti.

**Ruoli aggiunti** (non presenti nel PDF): Indemoniato (sta con i lupi senza conoscerli, il Veggente lo vede umano),
Massoni (si riconoscono la prima notte), Sindaco (voto doppio nel ballottaggio).

**Regola della Prostituta**: se di notte protegge un lupo muore; all'alba la sua morte è annunciata "per cause ignote"
e solo il Medium, interrogandola, scopre che è morta per aver protetto un lupo.

**Gestione della partita** ⚑
- In pausa il tempo si ferma e nessuno può agire; alla ripresa il timer riparte da dove era.
- Chi esce dalla partita conta come morto (non dà vittorie a nessuno da vivo), la sua carta resta segreta fino alla fine
  e non blocca più turni notturni, votazioni e difese. Se escono entrambi i sospettati, quel giorno non brucia nessuno.
  Di notte l'eventuale vittoria si controlla all'alba, per non interrompere i turni.
- Il PIN di rientro è di 4 cifre: dopo 6 tentativi sbagliati il rientro con quel nome si blocca per 10 minuti.

**Interpretazioni** ⚑
- Prigioniero del Carceriere: non può essere ucciso di notte e la sua azione notturna non ha effetto, senza che lo sappia.
  Il Veggente in cella riceve "visione offuscata".
- Guardia, Angelo e Prostituta proteggono solo dall'attacco dei lupi. Assassino e Cacciatore vengono fermati
  dalle protezioni (Prostituta, Guardia) e dalla cella.
- Ordine delle protezioni sull'attacco dei lupi: cella, Prostituta, Guardia, Angelo (che muore al posto del protetto).
- Zombie: immune ai lupi, tranne la notte in cui completa il contagio (in quel caso muore).
- Giulietta e Romeo: se i lupi attaccano chi dorme fuori casa si salvano entrambi, se attaccano chi ospita muoiono entrambi.
- Il Medium dice se il morto *era* un lupo (conta anche chi è entrato nel branco).
- Il Criceto mannaro attaccato dai lupi entra nel branco la notte successiva.
  Copiatore e Lupo bastonato, se trovano un lupo, entrano nel branco subito.
- Scemo del villaggio: trattato come il Matto. La clausola "perde se eliminato per sua attività intenzionale"
  non è verificabile da un'app.

## Crediti

Font IM Fell English SC e Alegreya (SIL Open Font License), QR con qrcode-generator (MIT).
Illustrazioni delle carte originali. Lupus in Fabula / Lupus in Tabula è un marchio dei rispettivi proprietari:
questo progetto è per uso privato tra amici.
