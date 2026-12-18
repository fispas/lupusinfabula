import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGame, forceRoles, advanceTo, atStep, byRole, act, tick, viewFor, nextDeadline } from './helpers.js';
import { join, setConnected } from '../public/engine/game.js';

function setup(roles, settings = {}) {
  const s = makeGame(roles.length, { settings });
  assert.ok(act(s, s.hostId, { type: 'start' }).ok);
  forceRoles(s, roles);
  return s;
}
const R = (s, r) => byRole(s, r);
const to = (s, t) => advanceTo(s, (x) => x.phase.type === t);
const ok = (r) => assert.ok(r.ok, JSON.stringify(r));
const BASE = ['lupo', 'veggente', 'prostituta', 'medium', 'contadino', 'contadino'];

test('pausa: il tempo si ferma, le azioni aspettano, alla ripresa riparte da dove era', () => {
  const s = setup(BASE);
  to(s, 'discussion');
  const left = s.phase.endsAt - s.now;
  ok(act(s, s.hostId, { type: 'pause' }));
  assert.equal(s.phase.endsAt, null);
  assert.equal(nextDeadline(s), null);
  tick(s, s.now + 3600 * 1000);
  assert.equal(s.phase.type, 'discussion');
  const p = s.players.find((x) => x.id !== s.hostId);
  assert.ok(act(s, p.id, { type: 'ready' }).error);
  const v = viewFor(s, p.id);
  assert.ok(v.paused);
  assert.equal(v.phase.pausedLeft, left);
  assert.ok(act(s, p.id, { type: 'resume' }).error, 'solo l\'host riprende');
  ok(act(s, s.hostId, { type: 'resume' }));
  assert.equal(s.phase.endsAt - s.now, left);
  assert.ok(!viewFor(s, p.id).paused);
});

test('pausa di notte: chi non agisce non vede quanto manca al turno', () => {
  const s = setup(BASE);
  advanceTo(s, atStep('veggente'));
  ok(act(s, s.hostId, { type: 'pause' }));
  const seer = R(s, 'veggente');
  const other = s.players.find((p) => p.role === 'contadino');
  assert.equal(viewFor(s, other.id).phase.pausedLeft, null);
  assert.ok(viewFor(s, seer.id).phase.pausedLeft > 0);
});

test('+1 minuto e "avanti" dell\'host col master virtuale', () => {
  const s = setup(BASE);
  to(s, 'discussion');
  const e0 = s.phase.endsAt;
  ok(act(s, s.hostId, { type: 'extend' }));
  assert.equal(s.phase.endsAt, e0 + 60000);
  const p = s.players.find((x) => x.id !== s.hostId);
  assert.ok(act(s, p.id, { type: 'avanti' }).error, 'solo l\'host salta');
  ok(act(s, s.hostId, { type: 'avanti' }));
  assert.equal(s.phase.type, 'vote1');
  assert.ok(act(s, s.hostId, { type: 'avanti' }).error, 'le votazioni non si saltano');
  advanceTo(s, (x) => x.phase.type === 'night' && x.phase.stage === 'act');
  assert.ok(act(s, s.hostId, { type: 'avanti' }).error, 'la notte non si salta');
});

test('ritiro: chi lascia non blocca la votazione', () => {
  const s = setup(BASE);
  to(s, 'vote1');
  // se ne va un votante che non è l'host e non è il lupo (la partita deve continuare)
  const gone = s.players.find((p) => p.alive && p.id !== s.hostId && !p.pack && s.phase.eligible.includes(p.id));
  for (const id of s.phase.eligible.filter((x) => x !== gone.id)) {
    const t = s.players.find((p) => p.alive && p.id !== id && p.id !== gone.id);
    ok(act(s, id, { type: 'vote', target: t.id }));
  }
  assert.equal(s.phase.type, 'vote1');
  ok(act(s, s.hostId, { type: 'retire', target: gone.id }));
  assert.ok(!gone.alive && gone.retired);
  assert.equal(s.phase.type, 'defense', 'la votazione si chiude senza aspettare chi è uscito');
});

test('ritiro del lupo: vince subito il villaggio', () => {
  const s = setup(BASE);
  to(s, 'discussion');
  const wolf = R(s, 'lupo');
  if (wolf.id === s.hostId) s.hostId = s.players.find((p) => p.id !== wolf.id).id;
  ok(act(s, s.hostId, { type: 'retire', target: wolf.id }));
  assert.equal(s.phase.type, 'end');
  assert.equal(s.phase.result.winner, 'villaggio');
  assert.ok(viewFor(s, s.hostId).players.find((p) => p.id === wolf.id).retired);
});

test('ritiro dei sospettati: nessun rogo, si va alla notte', () => {
  const s = setup(['lupo', 'lupo', 'veggente', 'prostituta', 'medium', 'contadino', 'contadino', 'contadino']);
  to(s, 'vote2');
  const host = s.players.find((p) => p.id === s.hostId);
  const noms = s.phase.nominees.slice();
  // l'host potrebbe essere tra i sospettati: in quel caso passa la mano
  if (noms.includes(host.id)) s.hostId = s.players.find((p) => !noms.includes(p.id)).id;
  for (const id of noms) ok(act(s, s.hostId, { type: 'retire', target: id }));
  if (s.phase.type === 'end') return; // ritirando due giocatori il gioco può finire
  tick(s, s.phase.endsAt);
  assert.equal(s.phase.type, 'night');
  assert.ok(noms.every((id) => !s.players.find((p) => p.id === id).alive));
});

test('ritiro di notte di chi sta agendo: il turno si chiude', () => {
  const s = setup(BASE);
  advanceTo(s, atStep('veggente'));
  const seer = R(s, 'veggente');
  if (seer.id === s.hostId) s.hostId = s.players.find((p) => p.id !== seer.id).id;
  const before = s.phase.idx;
  ok(act(s, s.hostId, { type: 'retire', target: seer.id }));
  assert.ok(s.phase.idx > before || s.phase.stage !== 'act', 'il turno del veggente è finito');
});

test('PIN: lo vede solo il proprietario e serve per rientrare da un altro telefono', () => {
  const s = setup(BASE);
  const me = s.players[2];
  const v = viewFor(s, me.id);
  assert.equal(v.pin, me.pin);
  assert.match(me.pin, /^\d{4}$/);
  for (const q of s.players) {
    const json = JSON.stringify(viewFor(s, q.id).players);
    assert.ok(!json.includes('"pin"'), 'pin nella lista giocatori');
    if (q.id !== me.id) assert.notEqual(viewFor(s, q.id).pin, me.pin === q.pin ? '__' : me.pin);
  }
  // nuovo telefono senza PIN: la partita è iniziata
  assert.ok(join(s, { token: 'nuovo-telefono-123456', name: me.name }).canRejoin);
  // PIN sbagliato
  const wrong = me.pin === '0000' ? '0001' : '0000';
  assert.ok(join(s, { token: 'nuovo-telefono-123456', name: me.name, pin: wrong }).error);
  // PIN giusto: il nuovo telefono prende il posto del vecchio
  const r = join(s, { token: 'nuovo-telefono-123456', name: me.name.toUpperCase(), pin: me.pin });
  assert.ok(r.ok && r.rebound && r.pid === me.id);
  assert.equal(me.token, 'nuovo-telefono-123456');
  assert.ok(join(s, { token: 'token-2-xxxxxxxx', name: me.name }).error, 'il vecchio telefono non entra più');
});

test('PIN: dopo troppi tentativi il rientro si blocca', () => {
  const s = setup(BASE);
  const me = s.players[3];
  const wrong = me.pin === '1234' ? '4321' : '1234';
  for (let i = 0; i < 6; i++) join(s, { token: `ladro-${i}-xxxxxxxx`, name: me.name, pin: wrong });
  const r = join(s, { token: 'ladro-z-xxxxxxxx', name: me.name, pin: me.pin });
  assert.ok(r.error && /tentativi/.test(r.error));
  const r2 = join(s, { token: 'ladro-z-xxxxxxxx', name: me.name, pin: me.pin }, s.now + 11 * 60 * 1000);
  assert.ok(r2.ok);
});

test('host disconnesso: dopo 30 secondi un altro può prendere il comando', () => {
  const s = makeGame(4);
  const other = s.players[1];
  assert.ok(act(s, other.id, { type: 'claimhost' }).error);
  setConnected(s, s.hostId, false, 1000);
  assert.ok(viewFor(s, other.id).hostAway);
  assert.ok(act(s, other.id, { type: 'claimhost' }, 5000).error);
  ok(act(s, other.id, { type: 'claimhost' }, 40000));
  assert.equal(s.hostId, other.id);
});

test('classifica della serata: conta le partite finite, non quelle interrotte', () => {
  const s = setup(BASE);
  to(s, 'discussion');
  const wolf = R(s, 'lupo');
  if (wolf.id === s.hostId) s.hostId = s.players.find((p) => p.id !== wolf.id).id;
  ok(act(s, s.hostId, { type: 'retire', target: wolf.id }));
  let v = viewFor(s, s.hostId);
  assert.equal(v.gamesPlayed, 1);
  const seer = v.stats.find((r) => r.id === R(s, 'veggente').id);
  assert.equal(seer.wins, 1);
  assert.equal(v.stats.find((r) => r.id === wolf.id).wins, 0);
  ok(act(s, s.hostId, { type: 'newgame' }));
  ok(act(s, s.hostId, { type: 'start' }));
  ok(act(s, s.hostId, { type: 'abort' }));
  v = viewFor(s, s.hostId);
  assert.equal(v.gamesPlayed, 1, 'la partita interrotta non conta');
  assert.ok(v.stats.length >= 6);
});

test('vista TV: nessun ruolo prima della fine, nessun PIN, timer notturni nascosti', () => {
  const s = setup(BASE);
  for (let i = 0; i < 400 && s.phase.type !== 'end'; i++) {
    const v = viewFor(s, null);
    const json = JSON.stringify(v);
    assert.ok(!('me' in v) && !('pin' in v));
    assert.ok(v.players.every((p) => !('role' in p)), 'ruoli visibili alla TV');
    assert.ok(!json.includes('token'));
    if (s.phase.type === 'night' && s.phase.stage === 'act') assert.equal(v.phase.endsAt, null);
    const d = nextDeadline(s);
    if (d == null) break;
    tick(s, d);
  }
  if (s.phase.type === 'end') assert.ok(viewFor(s, null).players.every((p) => p.role));
});

test('notte anti-sbirciata e videochiamata: impostazioni', () => {
  const s = makeGame(4);
  assert.equal(s.settings.antiPeek, false, 'di default toccano solo quelli di turno');
  assert.equal(s.settings.video, false);
  ok(act(s, s.hostId, { type: 'settings', settings: { antiPeek: true, video: true } }));
  assert.equal(s.settings.antiPeek, true);
  assert.equal(s.settings.video, true);
  assert.ok(viewFor(s, s.players[1].id).rtc.publishDay, 'in attesa si vedono tutti');
});

test('videochiamata: di notte vede solo chi agisce nello stesso turno', () => {
  const s = makeGame(8, { settings: { video: true } });
  assert.ok(act(s, s.hostId, { type: 'start' }).ok);
  forceRoles(s, ['lupo', 'lupo', 'veggente', 'prostituta', 'medium', 'contadino', 'contadino', 'contadino']);
  const wolves = s.players.filter((p) => p.role === 'lupo').map((p) => p.id);
  const seer = byRole(s, 'veggente');
  advanceTo(s, atStep('lupi'));
  for (const p of s.players) {
    const r = viewFor(s, p.id).rtc;
    assert.equal(r.publishDay, false, 'di notte le tracce del giorno tacciono');
    if (wolves.includes(p.id)) {
      assert.ok(r.publishNight);
      assert.deepEqual(r.nightPeers, wolves.filter((id) => id !== p.id));
    } else {
      assert.ok(!r.publishNight && r.nightPeers.length === 0, 'un non-lupo vede il branco');
      assert.equal(r.showDay, false);
    }
  }
  advanceTo(s, atStep('veggente'));
  assert.deepEqual(viewFor(s, seer.id).rtc.nightPeers, [], 'chi agisce da solo non vede nessuno');
  to(s, 'discussion');
  for (const p of s.players) assert.equal(viewFor(s, p.id).rtc.publishDay, p.alive, 'di giorno parlano solo i vivi');
});

test('videochiamata: sessioni e nomi delle tracce non arrivano mai ai telefoni', () => {
  const s = makeGame(6, { settings: { video: true } });
  s.rtcs = {};
  for (const p of s.players) s.rtcs[p.id] = { sid: `SEGRETO-SID-${p.id}`, names: { da: `SEGRETO-da-${p.id}`, na: `SEGRETO-na-${p.id}` }, ver: 1 };
  assert.ok(act(s, s.hostId, { type: 'start' }).ok);
  for (let i = 0; i < 300 && s.phase.type !== 'end'; i++) {
    for (const p of [...s.players, { id: null }]) {
      const v = viewFor(s, p.id);
      const json = JSON.stringify(v);
      assert.ok(!json.includes('SEGRETO'), 'dettagli della sessione nella vista');
      assert.deepEqual(Object.keys(v.rtcPeers).sort(), s.players.map((x) => x.id).sort());
      if (v.rtc && s.phase.type === 'night') {
        const step = s.phase.stage === 'act' ? s.phase.steps[s.phase.idx] : null;
        for (const id of v.rtc.nightPeers) assert.ok(step?.real && step.actors.includes(id) && step.actors.includes(p.id));
      }
    }
    const d = nextDeadline(s);
    if (d == null) break;
    tick(s, d);
  }
});
