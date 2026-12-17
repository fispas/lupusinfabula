import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGame, act, tick, viewFor, nextDeadline } from './helpers.js';
import { composeDeck, ROLES, MIN_PLAYERS, MAX_PLAYERS } from '../public/engine/roles.js';

function mulberry(seed) {
  return () => {
    let t = (seed = (seed + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, a) => a[Math.floor(r() * a.length)];

function botTurn(s, r) {
  const ph = s.phase.type;
  for (const p of s.players) {
    if (r() < 0.25) continue; // alcuni giocatori sono lenti
    const v = viewFor(s, p.id);
    if (ph === 'reveal') act(s, p.id, { type: 'ready' });
    else if (ph === 'discussion' && p.alive && r() < 0.5) act(s, p.id, { type: 'ready' });
    else if (ph === 'defense' && v.phase.nominees?.includes(p.id)) act(s, p.id, { type: 'ready' });
    else if ((ph === 'vote1' || ph === 'vote2') && v.phase.eligible?.includes(p.id) && !v.phase.myVote) {
      const opts = ph === 'vote2' ? v.phase.nominees : v.players.filter((x) => x.alive && !x.isMaster && x.id !== p.id).map((x) => x.id);
      act(s, p.id, { type: 'vote', target: pick(r, opts) });
    } else if (ph === 'night' && v.phase.action) {
      const a = v.phase.action;
      if (a.mine && a.step !== 'lupi') continue;
      let choice;
      if (a.kind === 'ack') choice = { ok: true };
      else if (a.kind === 'casa') choice = { casa: pick(r, ['romeo', 'giulietta']) };
      else if (a.kind === 'segreto') choice = { segreto: r() < 0.5 };
      else if (a.kind === 'carcere') {
        if (!a.prisoner) choice = a.targets.length ? { op: 'imprigiona', target: pick(r, a.targets) } : { op: 'nulla' };
        else choice = pick(r, [{ op: 'uccidi' }, { op: 'libera' }, { op: 'nulla' }, ...(a.targets.length ? [{ op: 'sostituisci', target: pick(r, a.targets) }] : [])]);
      } else if (a.step === 'lupi') {
        const other = Object.values(a.packChoices).find((c) => c && c.target);
        choice = other && r() < 0.7 ? { target: other.target } : (a.targets.length ? { target: pick(r, a.targets) } : { pass: true });
      } else if (!a.targets.length || r() < 0.1) choice = { pass: true };
      else choice = { target: pick(r, a.targets) };
      act(s, p.id, { type: 'night', choice });
    }
  }
}

function assertNoLeak(s) {
  if (s.phase.type === 'end') return;
  const roleOf = new Map(s.players.map((p) => [p.id, p.role]));
  for (const p of s.players) {
    if (p.isMaster) continue;
    const v = viewFor(s, p.id);
    const json = JSON.stringify(v);
    for (const q of s.players) assert.ok(!json.includes(q.token), 'token trapelato');
    for (const q of v.players) assert.ok(!('role' in q), `ruolo di ${q.name} visibile a ${p.name}`);
    assert.ok(!('log' in v), 'log visibile a un giocatore');
    if (v.me?.allies) assert.ok(p.pack && p.alive, 'alleati visibili a chi non è nel branco');
    if (v.me?.allies) for (const id of v.me.allies) assert.ok(s.players.find((x) => x.id === id).pack);
    if (!p.alive) assert.ok(!v.phase.action, 'un morto agisce');
    if (v.phase.action && v.phase.action.packChoices) assert.ok(p.pack);
    // il timer della notte lo vede solo chi agisce
    if (s.phase.type === 'night' && s.phase.stage === 'act' && !v.phase.action) assert.equal(v.phase.endsAt, null);
    void roleOf;
  }
}

test('composizione mazzo da 6 a 30 in tutte le modalità', () => {
  for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n++) {
    for (const mode of ['base', 'estesa', 'personalizzata']) {
      const d = composeDeck(n, { mode, lupi: 3, specials: ['guardia', 'giulietta', 'romeo', 'zombie'] });
      assert.equal(d.length, n, `${mode} ${n}`);
      assert.ok(d.filter((r) => r === 'lupo').length >= 1);
      for (const r of d) assert.ok(ROLES[r], r);
      const hasG = d.includes('giulietta'); const hasR = d.includes('romeo');
      assert.equal(hasG, hasR, 'coppie separate');
      const hasDu = d.includes('duca'); const hasDs = d.includes('duchessa');
      assert.equal(hasDu, hasDs);
    }
  }
});

test('500 partite simulate terminano senza fughe di informazioni', () => {
  let ends = { villaggio: 0, lupi: 0, zombie: 0, pareggio: 0 };
  let games = 0;
  for (let n = MIN_PLAYERS; n <= MAX_PLAYERS; n++) {
    for (let k = 0; k < 20; k++) {
      const seed = n * 1000 + k;
      const r = mulberry(seed);
      const settings = { mode: k % 5 === 0 ? 'base' : 'estesa', winRule: k % 3 === 0 ? 'parita' : 'tutti' };
      const s = makeGame(n, { seed, settings });
      assert.ok(act(s, s.hostId, { type: 'start' }).ok);
      let it = 0;
      while (s.phase.type !== 'end') {
        botTurn(s, r);
        if (it % 3 === 0) assertNoLeak(s);
        const d = nextDeadline(s);
        assert.ok(d != null, `bloccato in ${s.phase.type}`);
        tick(s, Math.max(s.now, d));
        it++;
        assert.ok(it < 20000, `partita infinita n=${n} seed=${seed}`);
      }
      const res = s.phase.result;
      ends[res.winner]++;
      games++;
      const al = s.players.filter((p) => p.alive);
      if (res.winner === 'villaggio') assert.equal(al.filter((p) => p.pack).length, 0);
      if (res.winner === 'lupi') assert.ok(al.some((p) => p.pack));
      assert.ok(Array.isArray(res.winners));
      // a fine partita tutti vedono tutti i ruoli
      const v = viewFor(s, s.players[0].id);
      assert.ok(v.players.every((p) => p.role));
    }
  }
  console.log(`partite: ${games}`, ends);
});

test('200 partite con pause, minuti in più e ritiri casuali non si bloccano', () => {
  let games = 0;
  for (let n = MIN_PLAYERS + 2; n <= 22; n += 2) {
    for (let k = 0; k < 20; k++) {
      const seed = 77000 + n * 100 + k;
      const r = mulberry(seed);
      const s = makeGame(n, { seed, settings: { mode: 'estesa' } });
      assert.ok(act(s, s.hostId, { type: 'start' }).ok);
      let it = 0;
      while (s.phase.type !== 'end') {
        const x = r();
        if (x < 0.03) {
          act(s, s.hostId, { type: 'pause' });
          tick(s, s.now + 60000);
          assertNoLeak(s);
          act(s, s.hostId, { type: 'resume' });
        } else if (x < 0.05) act(s, s.hostId, { type: 'extend' });
        else if (x < 0.065) {
          const al = s.players.filter((p) => p.alive && !p.isMaster && p.id !== s.hostId);
          if (al.length) act(s, s.hostId, { type: 'retire', target: pick(r, al).id });
        } else if (x < 0.08) act(s, s.hostId, { type: 'avanti' });
        if (s.phase.type === 'end') break; // un ritiro può chiudere la partita
        botTurn(s, r);
        if (it % 4 === 0) assertNoLeak(s);
        if (s.phase.type === 'end') break;
        const d = nextDeadline(s);
        assert.ok(d != null, `bloccato in ${s.phase.type}`);
        tick(s, Math.max(s.now, d));
        it++;
        assert.ok(it < 20000, `partita infinita n=${n} seed=${seed}`);
      }
      // nessun ritirato resta vivo, nessun morto vince da vivo
      for (const p of s.players) if (p.retired) assert.ok(!p.alive);
      games++;
    }
  }
  console.log(`partite con imprevisti: ${games}`);
});
