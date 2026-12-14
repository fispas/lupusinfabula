// Stili del master virtuale. Ogni stile può ridefinire qualunque frase del copione classico
// (le chiavi mancanti usano la versione classica) e le frasi generiche di apertura/chiusura occhi.
// Le indicazioni tra [parentesi quadre] sono "audio tag" per ElevenLabs v4: la voce del browser le salta.

export const STYLES = {
  classico: {
    label: 'Classica',
    desc: 'Calda, bassa e rassicurante.',
    lines: {},
  },

  blackhumor: {
    label: 'Black humor',
    desc: 'Macabra e cinica: la morte non è mai stata così divertente.',
    open: ['{ruolo}... apri gli occhi. Fai in fretta, qui si muore.', '{ruolo}, svegliati. Hai un lavoro da fare, prima che qualcuno ti faccia la pelle.'],
    openPlural: ['{ruolo}... aprite gli occhi. Finché li avete.', '{ruolo}, svegliatevi. Godetevi la vista, potrebbe essere l\'ultima.'],
    close: ['{ruolo}, chiudi gli occhi. Riposa... finché puoi.', 'Grazie, {ruolo}. Torna a dormire, sperando di risvegliarti.'],
    closePlural: ['{ruolo}, chiudete gli occhi. Riposate in pace... per ora.', 'Grazie, {ruolo}. A nanna, e incrociate le dita.'],
    lines: {
      benvenuto: [
        'Benvenuti a Tabula, il villaggio con il cimitero più grande della regione. [chuckles] Guardate la vostra carta... potrebbe essere l\'ultima cosa che guardate.',
        'Benvenuti, abitanti di Tabula. Ognuno ha una carta segreta. Alcuni di voi stanotte moriranno, ma non prendetela sul personale.',
      ],
      notte: [
        'Cala la notte. Chiudete gli occhi... e fate pace con i vostri peccati.',
        'Il sole tramonta su Tabula. Dormite pure: qualcuno di voi lo farà per sempre.',
        'È notte. Chiudete gli occhi. Il becchino ha già preso le misure.',
      ],
      lupi_apri: [
        'Lupi... aprite gli occhi. La cena è servita: scegliete il piatto del giorno.',
        'Lupi, svegliatevi. Qualcuno stanotte farà da spuntino. [chuckles] Scegliete con gusto.',
      ],
      lupi_chiudi: ['Lupi, chiudete gli occhi. E pulitevi la bocca.', 'Il branco ha ordinato. Lupi, chiudete gli occhi.'],
      alba_nessuno: [
        'Il sole sorge. Aprite gli occhi. Stanotte nessuno è morto. [sighs] Il becchino è deluso.',
        'È l\'alba e siete ancora tutti vivi. Che noia. Riproveremo stanotte.',
      ],
      alba_morti: [
        'Il sole sorge su Tabula. Stanotte {n_morti} non si sono svegliati: {nomi}. Almeno adesso dormono tranquilli.',
        'È l\'alba. {nomi} ci hanno lasciato. Il lato positivo? Più spazio a tavola.',
      ],
      alba_morto: [
        'Il sole sorge. Stanotte {nomi} non si è svegliato. Pace all\'anima sua... e al suo posto libero sul divano.',
        'È l\'alba. {nomi} è morto. [chuckles] Chi si prende le sue scarpe?',
      ],
      alba_morti_g: [
        'Il sole sorge su Tabula. Stanotte qualcuno non si è svegliato. Più di uno, a dire il vero. Almeno adesso dormono tranquilli.',
        'È l\'alba, e il becchino stanotte ha fatto gli straordinari.',
      ],
      alba_morto_g: [
        'Il sole sorge. Uno di voi non si è svegliato. Pace all\'anima sua... e al suo posto libero sul divano.',
        'È l\'alba, e c\'è un posto vuoto a colazione. [chuckles] Chi si prende la sua brioche?',
      ],
      dibattito: ['Ora parlate. Accusatevi a vicenda: costa meno di un funerale.', 'Discutete pure. Tanto, uno di voi stasera finisce arrosto.'],
      voto1: ['Si vota. Scegliete chi bruciare: la legna è già pronta.', 'Ai voti. La democrazia è bella, soprattutto quando brucia qualcuno.'],
      sospettati: ['Al rogo salgono {nomi}. Ultime parole? Fatele brevi, il fuoco non aspetta.', 'I sospettati sono {nomi}. Parlate ora, dopo sarete cenere.'],
      sospettati_g: ['Ecco i due sospettati. Ultime parole? Fatele brevi, il fuoco non aspetta.', 'Due di voi salgono al rogo. Parlate ora, dopo sarete cenere.'],
      gufo_rogo: ['Il gufo ha parlato: {nome} sale al rogo al posto di {sostituito}. Che fortuna, eh?'],
      gufo_rogo_g: ['Il gufo ha parlato: qualcuno sale al rogo al posto del secondo. Che fortuna, eh?'],
      voto2: ['Ultima votazione. Chi va arrosto?', 'Votate. Il barbecue è acceso.'],
      rogo: ['{nome} brucia sul rogo. [chuckles] Finalmente un po\' di calore in questo villaggio.', 'Addio, {nome}. Ben cotto, come piace a noi.'],
      rogo_g: ['Il condannato brucia sul rogo. [chuckles] Finalmente un po\' di calore in questo villaggio.', 'Le fiamme si alzano. Ben cotto, come piace a noi.'],
      fine_villaggio: ['L\'ultimo lupo è morto. Il villaggio è salvo... per ora. Il becchino va in ferie.', 'Vince il villaggio. Contate i sopravvissuti: si fa in fretta.'],
      fine_lupi: ['I lupi hanno vinto. Tabula è vuota, ma i lupi sono sazi. Lieto fine, no?', 'Il branco ha divorato tutti. Fine della storia, e anche del villaggio.'],
      fine_zombie: ['Tutti infetti. Vince lo Zombie. Almeno nessuno è davvero morto... più o meno.'],
      fine_interrotta: ['La partita finisce qui. Peccato, il becchino aveva appena preso il ritmo.'],
      fine_pareggio: ['Nessuno vince, tutti perdono. Un po\' come la vita.'],
    },
  },

  irriverente: {
    label: 'Irriverente',
    desc: 'Vi prende in giro tutti, senza pietà.',
    open: ['{ruolo}, apri gli occhi. E cerca di non fare danni.', '{ruolo}, sveglia! Tocca a te. Concentrati, ce la puoi fare. Forse.'],
    openPlural: ['{ruolo}, aprite gli occhi. Senza fare casino.', '{ruolo}, sveglia! Tocca a voi. Cercate di non litigare.'],
    close: ['{ruolo}, chiudi gli occhi. Visto? Non era difficile.', 'Bravo, {ruolo}. Ora torna a dormire.'],
    closePlural: ['{ruolo}, chiudete gli occhi. Bravi, bravi.', 'Grazie, {ruolo}. A cuccia.'],
    lines: {
      benvenuto: [
        'Benvenuti a Tabula, il villaggio più tonto della regione. Guardate la vostra carta, e cercate di non fare la solita figuraccia.',
        'Ecco gli abitanti di Tabula. Che facce da colpevoli, tutti quanti. Guardate la carta, e non fate quelle espressioni.',
      ],
      notte: [
        'Notte. Chiudete gli occhi. Sì, anche tu che sbirci sempre.',
        'Cala la notte. Occhi chiusi, e niente risatine.',
        'È notte. Chiudete gli occhi. Tanto non avete capito niente lo stesso.',
      ],
      lupi_apri: [
        'Lupi, aprite gli occhi. Cercate di non guardarvi con quella faccia da colpevoli. Scegliete una vittima.',
        'Lupi, svegliatevi. Scegliete qualcuno da mangiare. Possibilmente non quello che parla di più... anzi, sì, proprio lui.',
      ],
      lupi_chiudi: ['Lupi, chiudete gli occhi. E domani fate finta di niente, se ci riuscite.', 'Fatto? Lupi, chiudete gli occhi. Bravi, anche oggi avete fatto i cattivi.'],
      alba_nessuno: ['Buongiorno. Stanotte nessuno è morto. Lupi, ma che fate, dormite?', 'È l\'alba. Tutti vivi. I lupi stanotte erano in pausa caffè.'],
      alba_morti: ['Buongiorno. Stanotte sono morti {nomi}. Nessuno se ne accorgerà, tranquilli.', 'È l\'alba. Abbiamo perso {nomi}. Il quoziente intellettivo del villaggio è appena salito.'],
      alba_morto: ['Buongiorno. Stanotte è morto {nomi}. Non lo diremo a nessuno, tanto non serviva.', 'È l\'alba. {nomi} ci ha lasciato. [sarcastic] Che perdita incolmabile.'],
      alba_morti_g: ['Buongiorno. Stanotte è morta un po\' di gente. Nessuno se ne accorgerà, tranquilli.', 'È l\'alba. Abbiamo perso qualcuno. Il quoziente intellettivo del villaggio è appena salito.'],
      alba_morto_g: ['Buongiorno. Stanotte qualcuno è morto. Non lo diremo a nessuno, tanto non serviva.', 'È l\'alba. Uno di voi ci ha lasciato. [sarcastic] Che perdita incolmabile.'],
      dibattito: ['Ora parlate. E per favore, non dite le solite stupidaggini.', 'Via al dibattito. Accusate pure a caso, tanto lo fate sempre.'],
      voto1: ['Votate. Coraggio, sbagliare è il vostro talento.', 'Ai voti. Scegliete chi bruciare, e sì, il vostro istinto è pessimo.'],
      sospettati: ['Al rogo vanno {nomi}. Difendetevi, se ne siete capaci.', 'I sospettati sono {nomi}. Che sorpresa, proprio le facce più sospette.'],
      sospettati_g: ['Ecco i due sospettati. Difendetevi, se ne siete capaci.', 'Due sospettati. Che sorpresa, proprio le facce più sospette.'],
      gufo_rogo: ['Il gufo ha deciso: {nome} va al rogo al posto di {sostituito}. Il gufo ha sempre ragione.'],
      gufo_rogo_g: ['Il gufo ha deciso: qualcuno va al rogo al posto del secondo. Il gufo ha sempre ragione.'],
      voto2: ['Ultima votazione. Provate a non sbagliare, almeno una volta.', 'Votate. Vediamo chi brucia questa volta.'],
      rogo: ['{nome} brucia sul rogo. [laughs] Era ora.', 'Addio {nome}. Nessuno sentirà la tua mancanza, ma fa niente.'],
      rogo_g: ['Il condannato brucia sul rogo. [laughs] Era ora.', 'Addio al condannato. Nessuno sentirà la sua mancanza.'],
      fine_villaggio: ['Il villaggio ha vinto. Incredibile, ce l\'avete fatta. Per sbaglio, ma ce l\'avete fatta.', 'Vince il villaggio. Non so come, ma bravi.'],
      fine_lupi: ['Vincono i lupi. Villaggio, siete stati imbarazzanti.', 'I lupi hanno vinto. Me l\'aspettavo, con un villaggio così.'],
      fine_zombie: ['Vince lo Zombie. Siete tutti infetti. Non che prima foste molto più vivi.'],
      fine_interrotta: ['Partita interrotta. Paura di perdere, eh?'],
      fine_pareggio: ['Pareggio. Nessuno vince. Siete tutti scarsi allo stesso modo.'],
    },
  },

  horror: {
    label: 'Horror',
    desc: 'Sussurri, nebbia e paura davanti al fuoco.',
    open: ['[whispers] {ruolo}... apri gli occhi.', '{ruolo}... [whispers] svegliati. È il tuo momento.'],
    openPlural: ['[whispers] {ruolo}... aprite gli occhi.', '{ruolo}... [whispers] svegliatevi. Tocca a voi.'],
    close: ['[whispers] {ruolo}, chiudi gli occhi.', '[whispers] Torna nel buio, {ruolo}. Chiudi gli occhi.'],
    closePlural: ['[whispers] {ruolo}, chiudete gli occhi.', '[whispers] Tornate nel buio, {ruolo}. Chiudete gli occhi.'],
    lines: {
      benvenuto: [
        '[whispers] Benvenuti a Tabula... dove la nebbia scende presto e la luna è sempre piena. Guardate la vostra carta... e non mostratela a nessuno.',
        'C\'è qualcosa nel bosco, stanotte. [whispers] Qualcosa che vi conosce. Guardate la vostra carta... in silenzio.',
      ],
      notte: [
        '[whispers] Cala la notte su Tabula... chiudete gli occhi... e non apriteli, qualunque cosa sentiate.',
        'La luna sale sopra il bosco. Un ululato, lontano. [whispers] Chiudete gli occhi.',
        'Le candele si spengono, una alla volta. [whispers] Chiudete gli occhi... e restate immobili.',
      ],
      lupi_apri: ['[whispers] Lupi... aprite gli occhi. La fame vi chiama. Scegliete la vostra preda.', 'Lupi... svegliatevi. [whispers] Sento il vostro respiro. Chi sarà, stanotte?'],
      lupi_chiudi: ['[whispers] Lupi... tornate nell\'ombra. Chiudete gli occhi.', 'La preda è stata scelta. [whispers] Lupi, chiudete gli occhi.'],
      alba_nessuno: ['Un\'alba grigia sorge su Tabula. Aprite gli occhi. [whispers] Stanotte la morte è passata... ma non si è fermata.', 'Il gallo canta. Siete tutti qui. [whispers] Per ora.'],
      alba_morti: ['Un\'alba rossa sorge su Tabula. Aprite gli occhi. Stanotte, {nomi}... non si sono più svegliati.', '[whispers] Nella nebbia del mattino, trovano i corpi di {nomi}.'],
      alba_morto: ['Un\'alba rossa sorge su Tabula. Aprite gli occhi. Stanotte {nomi} non si è più svegliato.', '[whispers] Nella nebbia del mattino, trovano il corpo di {nomi}.'],
      alba_morti_g: ['Un\'alba rossa sorge su Tabula. Aprite gli occhi. Stanotte... più di uno non si è svegliato.', '[whispers] Nella nebbia del mattino, il villaggio trova i corpi.'],
      alba_morto_g: ['Un\'alba rossa sorge su Tabula. Aprite gli occhi. Stanotte... qualcuno non si è svegliato.', '[whispers] Nella nebbia del mattino, il villaggio trova un corpo.'],
      dibattito: ['Parlate. [whispers] Ma ricordate: uno di voi sta mentendo... e vi sta guardando proprio ora.', 'Discutete. Il lupo è seduto al tavolo con voi. [whispers] Molto, molto vicino.'],
      voto1: ['È il momento di scegliere. [whispers] Indicate chi porterete al rogo.', 'Votate. Il fuoco attende.'],
      sospettati: ['Salgono al rogo {nomi}. [whispers] Parlate... finché avete voce.', 'Le catene si stringono attorno a {nomi}. Difendetevi.'],
      sospettati_g: ['Due di voi salgono al rogo. [whispers] Parlate... finché avete voce.', 'Le catene si stringono attorno ai sospettati. Difendetevi.'],
      gufo_rogo: ['Il gufo grida nella notte: {nome} prenderà il posto di {sostituito} sul rogo.'],
      gufo_rogo_g: ['Il gufo grida nella notte: qualcuno prenderà il posto del secondo sul rogo.'],
      voto2: ['L\'ultima scelta. [whispers] Chi brucerà?', 'Votate. Le fiamme hanno fame.'],
      rogo: ['Le fiamme avvolgono {nome}. [whispers] Il fumo sale nel cielo nero.', '{nome} brucia sul rogo. Le sue urla si perdono nel bosco.'],
      rogo_g: ['Le fiamme avvolgono il condannato. [whispers] Il fumo sale nel cielo nero.', 'Il condannato brucia sul rogo. Le sue urla si perdono nel bosco.'],
      fine_villaggio: ['L\'ultimo lupo cade. La nebbia si dirada su Tabula. [whispers] Il villaggio è salvo... per questa volta.', 'Il silenzio torna nel bosco. Vince il villaggio.'],
      fine_lupi: ['Tabula tace per sempre. [whispers] Solo gli ululati rompono il silenzio. Vincono i lupi.', 'Il villaggio è caduto. Le case sono vuote. Vincono i lupi.'],
      fine_zombie: ['Gli abitanti si rialzano, con gli occhi vuoti. [whispers] Vince lo Zombie.'],
      fine_interrotta: ['La storia si interrompe qui. [whispers] Ma il bosco non dimentica.'],
      fine_pareggio: ['Nessuno sopravvive alla notte senza fine. [whispers] Nessuno vince.'],
    },
  },
};

export const STYLE_KEYS = Object.keys(STYLES);
