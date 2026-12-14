import { createGame, join, act, tick, nextDeadline, viewFor } from '../public/engine/game.js';
import { ROLES } from '../public/engine/roles.js';

export function makeGame(n, { seed = 7, settings = {} } = {}) {
  const s = createGame({ code: 'TEST', seed, now: 0 });
  for (let i = 0; i < n; i++) join(s, { token: `token-${i}-xxxxxxxx`, name: `G${i}` }, 0);
  const host = s.hostId;
  if (Object.keys(settings).length) act(s, host, { type: 'settings', settings }, 0);
  return s;
}

// Forza i ruoli dopo lo start (per test di scenario)
export function forceRoles(s, roles) {
  const ps = s.players.filter((p) => !p.isMaster);
  roles.forEach((r, i) => {
    const p = ps[i];
    p.role = r; p.origRole = r; p.pack = !!ROLES[r].pack; p.everPack = p.pack;
  });
  s.game.deckRoles = [...new Set(roles)];
}

export function advanceTo(s, pred, maxSteps = 500) {
  for (let i = 0; i < maxSteps; i++) {
    if (pred(s)) return true;
    const d = nextDeadline(s);
    if (d == null) return pred(s);
    tick(s, Math.max(s.now, d));
  }
  return pred(s);
}

export const atStep = (key) => (s) => s.phase.type === 'night' && s.phase.stage === 'act' && s.phase.steps[s.phase.idx].key === key;
export const byRole = (s, r) => s.players.find((p) => p.role === r);
export const byName = (s, n) => s.players.find((p) => p.name === n);

export { act, tick, viewFor, nextDeadline };
