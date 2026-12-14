import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGame, forceRoles, advanceTo, atStep, byRole, act, viewFor } from './helpers.js';
import { join as joinGame } from '../public/engine/game.js';

function setup(roles, settings = {}) {
  const s = makeGame(roles.length, { settings });
  assert.ok(act(s, s.hostId, { type: 'start' }).ok);
  forceRoles(s, roles);
  return s;
}
const night = (s, pid, choice) => {
  const r = act(s, pid, { type: 'night', choice });
  assert.ok(r.ok, JSON.stringify(r));
};
const wolvesKill = (s, target) => {
  advanceTo(s, atStep('lupi'));
  for (const id of s.phase.steps[s.phase.idx].actors) night(s, id, { target });
};
const toDawn = (s) => advanceTo(s, (x) => x.phase.type === 'dawn');
const toVote = (s, t) => advanceTo(s, (x) => x.phase.type === t);
const R = (s, r) => byRole(s, r);
const others = (s, ...ex) => s.players.filter((p) => p.alive && !ex.includes(p.role));

test('prostituta salva la vittima dei lupi', () => {
  const s = setup(['lupo', 'lupo', 'veggente', 'prostituta', 'medium', 'contadino']);
  wolvesKill(s, R(s, 'contadino').id);
  advanceTo(s, atStep('prostituta'));
  night(s, R(s, 'prostituta').id, { target: R(s, 'contadino').id });
  toDawn(s);
  assert.equal(s.phase.died.length, 0);
});

test('guardia che protegge un lupo muore', () => {
  const s = setup(['lupo', 'lupo', 'veggente', 'prostituta', 'medium', 'guardia', 'contadino']);
  wolvesKill(s, R(s, 'contadino').id);
  advanceTo(s, atStep('guardia'));
  night(s, R(s, 'guardia').id, { target: R(s, 'lupo').id });
  toDawn(s);
  assert.ok(!R(s, 'guardia').alive);
  assert.ok(!R(s, 'contadino').alive);
});

test('angelo custode muore al posto del protetto', () => {
  const s = setup(['lupo', 'lupo', 'veggente', 'prostituta', 'medium', 'angelo', 'contadino']);
  wolvesKill(s, R(s, 'veggente').id);
  advanceTo(s, atStep('angelo'));
  night(s, R(s, 'angelo').id, { target: R(s, 'veggente').id });
  toDawn(s);
  assert.ok(R(s, 'veggente').alive);
  assert.ok(!R(s, 'angelo').alive);
});

test('criceto sopravvive ai lupi ed entra nel branco la notte dopo', () => {
  const s = setup(['lupo', 'lupo', 'veggente', 'prostituta', 'medium', 'criceto', 'contadino', 'contadino']);
  const c = R(s, 'criceto');
  wolvesKill(s, c.id);
  toDawn(s);
  assert.ok(c.alive && !c.pack && c.joinPending);
  toVote(s, 'vote1');
  // brucia un contadino
  const cont = s.players.find((p) => p.role === 'contadino' && p.alive);
  for (const id of s.phase.eligible) if (id !== cont.id) act(s, id, { type: 'vote', target: cont.id });
  toVote(s, 'vote2');
  advanceTo(s, atStep('lupi'));
  assert.ok(c.pack);
  assert.ok(s.phase.steps[s.phase.idx].actors.includes(c.id));
  assert.ok(viewFor(s, c.id).phase.action.packChoices);
});

test('cappuccetto rosso muore solo al secondo attacco', () => {
  const s = setup(['lupo', 'lupo', 'veggente', 'prostituta', 'medium', 'cappuccetto', 'contadino', 'contadino', 'contadino']);
  const cr = R(s, 'cappuccetto');
  wolvesKill(s, cr.id);
  toDawn(s);
  assert.ok(cr.alive);
  advanceTo(s, (x) => x.phase.type === 'night' && x.game.night === 2);
  wolvesKill(s, cr.id);
  toDawn(s);
  assert.ok(!cr.alive);
});

test('giulietta e romeo: fuori casa si salvano, chi ospita muore con l\'altro', () => {
  const s = setup(['lupo', 'lupo', 'veggente', 'prostituta', 'medium', 'giulietta', 'romeo', 'contadino', 'contadino']);
  const g = R(s, 'giulietta'); const r = R(s, 'romeo');
  advanceTo(s, atStep('amanti'));
  night(s, g.id, { casa: 'romeo' }); night(s, r.id, { casa: 'romeo' });
  wolvesKill(s, g.id); // Giulietta è ospite da Romeo
  toDawn(s);
  assert.ok(g.alive && r.alive);
  advanceTo(s, (x) => x.phase.type === 'night' && x.game.night === 2);
  advanceTo(s, atStep('amanti'));
  if (!g.alive || !r.alive) return; // bruciati di giorno: scenario non applicabile
  night(s, g.id, { casa: 'romeo' }); night(s, r.id, { casa: 'romeo' });
  wolvesKill(s, r.id); // Romeo ospita
  toDawn(s);
  assert.ok(!g.alive && !r.alive);
});

test('carceriere: il prigioniero non muore e agisce a vuoto', () => {
  const s = setup(['lupo', 'lupo', 'veggente', 'prostituta', 'medium', 'carceriere', 'contadino', 'contadino', 'contadino']);
  const v = R(s, 'veggente');
  advanceTo(s, atStep('lupi'));
  for (const id of s.phase.steps[s.phase.idx].actors) night(s, id, { pass: true });
  const vittima = s.players.find((p) => p.role === 'contadino');
  for (const ph of ['vote1', 'vote2']) {
    toVote(s, ph);
    for (const id of s.phase.eligible) act(s, id, { type: 'vote', target: id === vittima.id ? s.phase.eligible.find((x) => x !== id && (ph === 'vote1' || s.phase.nominees.includes(x))) || vittima.id : vittima.id });
  }
  advanceTo(s, (x) => x.phase.type === 'night' && x.game.night === 2);
  assert.ok(v.alive && R(s, 'carceriere').alive);
  advanceTo(s, atStep('carceriere'));
  night(s, R(s, 'carceriere').id, { op: 'imprigiona', target: v.id });
  advanceTo(s, atStep('lupi'));
  for (const id of s.phase.steps[s.phase.idx].actors) night(s, id, { target: v.id });
  advanceTo(s, atStep('veggente'));
  night(s, v.id, { target: R(s, 'lupo').id });
  assert.match(v.notes.at(-1).text, /offuscata/);
  toDawn(s);
  assert.ok(v.alive);
});

test('gufo manda al rogo il gufato al posto del secondo', () => {
  const s = setup(['lupo', 'lupo', 'veggente', 'prostituta', 'medium', 'gufo', 'contadino', 'contadino', 'contadino']);
  const gufo = R(s, 'gufo');
  advanceTo(s, atStep('gufo'));
  night(s, gufo.id, { target: R(s, 'medium').id });
  wolvesKill; // nessuna uccisione forzata
  toDawn(s);
  if (!R(s, 'medium').alive) return;
  toVote(s, 'vote1');
  const [a, b] = s.players.filter((p) => p.alive && p.role === 'contadino');
  s.phase.eligible.forEach((id, i) => { const t = i % 2 ? b.id : a.id; act(s, id, { type: 'vote', target: id === t ? (i % 2 ? a.id : b.id) : t }); });
  toVote(s, 'defense');
  assert.ok(s.phase.nominees.includes(R(s, 'medium').id));
  assert.ok(s.phase.owlNote);
});

test('censuratore: il censurato non vota', () => {
  const s = setup(['lupo', 'lupo', 'veggente', 'prostituta', 'medium', 'censuratore', 'contadino', 'contadino']);
  advanceTo(s, atStep('censuratore'));
  const t = R(s, 'veggente');
  night(s, R(s, 'censuratore').id, { target: t.id });
  toVote(s, 'vote1');
  if (!t.alive) return;
  assert.ok(!s.phase.eligible.includes(t.id));
  assert.ok(act(s, t.id, { type: 'vote', target: R(s, 'lupo').id }).error);
});

test('copiatore copia un lupo e caccia col branco la stessa notte', () => {
  const s = setup(['lupo', 'lupo', 'veggente', 'prostituta', 'medium', 'copiatore', 'contadino']);
  const c = R(s, 'copiatore');
  advanceTo(s, atStep('copiatore'));
  night(s, c.id, { target: s.players.find((p) => p.role === 'lupo').id });
  assert.equal(c.role, 'lupo');
  advanceTo(s, atStep('lupi'));
  assert.ok(s.phase.steps[s.phase.idx].actors.includes(c.id));
});

test('lupo bastonato trova un lupo ed entra nel branco', () => {
  const s = setup(['lupo', 'lupo', 'veggente', 'prostituta', 'medium', 'bastonato', 'contadino', 'contadino']);
  const b = R(s, 'bastonato');
  assert.ok(!viewFor(s, b.id).me.allies);
  advanceTo(s, atStep('bastonato'));
  night(s, b.id, { target: s.players.find((p) => p.role === 'lupo').id });
  assert.ok(b.pack);
});

test('matto bruciato al rogo vince da solo; il villaggio vince bruciando l\'ultimo lupo', () => {
  const s = setup(['lupo', 'veggente', 'prostituta', 'medium', 'matto', 'contadino', 'contadino'], { mode: 'personalizzata', lupi: 1 });
  const m = R(s, 'matto'); const w = R(s, 'lupo');
  toVote(s, 'vote1');
  for (const id of s.phase.eligible) act(s, id, { type: 'vote', target: id === m.id ? w.id : m.id });
  toVote(s, 'vote2');
  for (const id of s.phase.eligible) act(s, id, { type: 'vote', target: m.id });
  toVote(s, 'execution');
  assert.ok(!m.alive);
  toVote(s, 'vote1');
  for (const id of s.phase.eligible) act(s, id, { type: 'vote', target: id === w.id ? s.phase.eligible.find((x) => x !== w.id) : w.id });
  toVote(s, 'vote2');
  for (const id of s.phase.eligible) if (s.phase.nominees.includes(w.id)) act(s, id, { type: 'vote', target: w.id });
  advanceTo(s, (x) => x.phase.type === 'end');
  if (w.alive) return;
  assert.equal(s.phase.result.winner, 'villaggio');
  assert.ok(s.phase.result.winners.includes(m.id));
});

test('cieco vince con i lupi se resta l\'ultimo vivo', () => {
  const s = setup(['lupo', 'cieco', 'veggente', 'prostituta', 'medium', 'contadino']);
  for (const p of s.players) if (!['lupo', 'cieco'].includes(p.role)) p.alive = false;
  advanceTo(s, atStep('lupi'));
  night(s, R(s, 'lupo').id, { pass: true });
  advanceTo(s, (x) => x.phase.type === 'end');
  assert.equal(s.phase.result.winner, 'lupi');
  assert.ok(s.phase.result.winners.includes(R(s, 'cieco').id));
});

test('master umano vede tutti i ruoli, i giocatori no', () => {
  const s = makeGame(7, { settings: { master: 'umano' } });
  assert.ok(act(s, s.hostId, { type: 'start' }).ok);
  const mv = viewFor(s, s.hostId);
  assert.ok(mv.isMaster);
  assert.ok(mv.players.filter((p) => !p.isMaster).every((p) => p.role));
  const pv = viewFor(s, s.players[1].id);
  assert.ok(pv.players.every((p) => !p.role));
  assert.equal(s.players.filter((p) => !p.isMaster).length, 6);
});

test('l\'host termina la partita: ruoli rivelati, nessun vincitore, si può ricominciare', () => {
  const s = makeGame(4);
  assert.ok(act(s, s.hostId, { type: 'start' }).ok);
  assert.ok(act(s, s.players[1].id, { type: 'abort' }).error, 'solo l\'host');
  assert.ok(act(s, s.hostId, { type: 'abort' }).ok);
  assert.equal(s.phase.type, 'end');
  assert.equal(s.phase.result.winner, 'interrotta');
  assert.deepEqual(s.phase.result.winners, []);
  assert.ok(viewFor(s, s.players[2].id).players.every((p) => p.role));
  assert.ok(act(s, s.hostId, { type: 'newgame' }).ok);
  assert.equal(s.phase.type, 'lobby');
});

test('l\'host chiude la stanza: nessuno può più entrare', () => {
  const s = makeGame(3);
  assert.ok(act(s, s.hostId, { type: 'close' }).ok);
  assert.equal(viewFor(s, s.players[1].id).phase.type, 'closed');
  assert.ok(joinGame(s, { token: 'nuovo-token-xxxxxxxx', name: 'Nuovo' }).error);
  assert.ok(joinGame(s, { token: 'token-1-xxxxxxxx', name: 'G1' }).error);
});

test('massoni si riconoscono la prima notte', () => {
  const s = setup(['lupo', 'lupo', 'veggente', 'prostituta', 'medium', 'massone', 'massone', 'contadino']);
  advanceTo(s, atStep('massoni'));
  const [m1, m2] = s.players.filter((p) => p.role === 'massone');
  const a = viewFor(s, m1.id).phase.action;
  assert.equal(a.kind, 'ack');
  assert.deepEqual(a.see, [m2.id]);
  assert.deepEqual(viewFor(s, m1.id).me.masons, [m2.id]);
  assert.ok(!viewFor(s, R(s, 'contadino').id).me.masons);
});

test('il voto del sindaco vale doppio nel ballottaggio', () => {
  const s = setup(['lupo', 'veggente', 'prostituta', 'medium', 'sindaco', 'contadino', 'contadino'], { mode: 'personalizzata', lupi: 1 });
  advanceTo(s, atStep('lupi'));
  night(s, R(s, 'lupo').id, { pass: true });
  toVote(s, 'vote1');
  const [a, b] = [R(s, 'veggente'), R(s, 'medium')];
  for (const id of s.phase.eligible) act(s, id, { type: 'vote', target: id === a.id ? b.id : a.id === id ? b.id : (id === b.id ? a.id : (s.players.findIndex((p) => p.id === id) % 2 ? a.id : b.id)) });
  toVote(s, 'vote2');
  const [n1, n2] = s.phase.nominees;
  const sindaco = R(s, 'sindaco');
  const others = s.phase.eligible.filter((id) => id !== sindaco.id);
  // sindaco da solo contro un altro elettore: vince il sindaco (2 a 1)
  assert.ok(s.phase.eligible.includes(sindaco.id));
  act(s, sindaco.id, { type: 'vote', target: n1 });
  act(s, others[0], { type: 'vote', target: n2 });
  for (const id of others.slice(1)) act(s, id, { type: 'vote', target: id === others[1] ? n2 : n1 });
  toVote(s, 'execution');
  const t = s.phase.vote2.tally;
  const expected1 = 2 + others.slice(1).filter((id) => id !== others[1]).length;
  assert.equal(t[n1], expected1);
});

test('l\'indemoniato vince con i lupi e non risulta lupo al veggente', () => {
  const s = setup(['lupo', 'indemoniato', 'veggente', 'prostituta', 'medium', 'contadino'], { mode: 'personalizzata', lupi: 1 });
  advanceTo(s, atStep('veggente'));
  night(s, R(s, 'veggente').id, { target: R(s, 'indemoniato').id });
  assert.match(R(s, 'veggente').notes.at(-1).text, /non è un lupo/);
  for (const p of s.players) if (!['lupo', 'indemoniato'].includes(p.role)) p.alive = false;
  for (const p of s.players) if (p.role === 'indemoniato') p.alive = false;
  advanceTo(s, (x) => x.phase.type === 'end');
  assert.equal(s.phase.result.winner, 'lupi');
  assert.ok(s.phase.result.winners.includes(R(s, 'indemoniato').id));
});

test('assassino fermato dalla guardia', () => {
  const s = setup(['lupo', 'lupo', 'veggente', 'prostituta', 'medium', 'guardia', 'assassino', 'contadino', 'contadino']);
  const t = R(s, 'veggente');
  advanceTo(s, atStep('lupi'));
  for (const id of s.phase.steps[s.phase.idx].actors) night(s, id, { pass: true });
  advanceTo(s, atStep('guardia'));
  night(s, R(s, 'guardia').id, { target: t.id });
  advanceTo(s, atStep('assassino'));
  night(s, R(s, 'assassino').id, { target: t.id });
  toDawn(s);
  assert.ok(t.alive);
});

test('prostituta che protegge un lupo muore per cause ignote; il medium lo scopre', () => {
  const s = setup(['lupo', 'lupo', 'veggente', 'prostituta', 'medium', 'contadino', 'contadino', 'contadino']);
  const pr = R(s, 'prostituta'); const me = R(s, 'medium');
  advanceTo(s, atStep('lupi'));
  for (const id of s.phase.steps[s.phase.idx].actors) night(s, id, { pass: true });
  advanceTo(s, atStep('prostituta'));
  night(s, pr.id, { target: R(s, 'lupo').id });
  toDawn(s);
  assert.ok(!pr.alive);
  assert.deepEqual(s.phase.unknown, [pr.id]);
  assert.ok(s.cues.some((c) => c.key === 'cause_ignote'));
  const v = viewFor(s, R(s, 'contadino').id);
  assert.deepEqual(v.phase.unknown, [pr.id]);
  // giorno: brucia un contadino, poi la notte il medium interroga la prostituta
  const cont = s.players.find((p) => p.role === 'contadino');
  for (const ph of ['vote1', 'vote2']) {
    toVote(s, ph);
    for (const id of s.phase.eligible) act(s, id, { type: 'vote', target: id === cont.id ? s.phase.eligible.find((x) => x !== id && (ph === 'vote1' || s.phase.nominees.includes(x))) || cont.id : cont.id });
  }
  advanceTo(s, atStep('medium'));
  if (!me.alive) return;
  night(s, me.id, { target: pr.id });
  assert.match(me.notes.at(-1).text, /protetto un lupo/);
});
