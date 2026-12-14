// Carte dei personaggi: cornice pastello + piccola illustrazione originale per ruolo.

import { ROLES } from './engine/roles.js';

export const TEAM_COLORS = {
  villaggio: { bg: '#E3F4EA', ink: '#2F5E4A', accent: '#8FCFAE', label: 'Villaggio' },
  lupi: { bg: '#FBE3E6', ink: '#7A2F3E', accent: '#EFA3AF', label: 'Lupi' },
  solo: { bg: '#F1E8FB', ink: '#4F3A78', accent: '#BFA6E8', label: 'Per conto proprio' },
};

const S = 'stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"';
const F = (c) => `fill="${c}"`;

// illustrazioni 100x100, tratto in currentColor, riempimenti pastello
const ART = {
  lupo: `<path ${F('#F6C9CF')} ${S} d="M22 30 L32 10 L42 28 L58 28 L68 10 L78 30 L80 58 Q50 92 20 58 Z"/><circle cx="38" cy="48" r="4" fill="currentColor"/><circle cx="62" cy="48" r="4" fill="currentColor"/><path ${S} d="M44 66 L50 72 L56 66"/><path ${S} d="M50 60 L50 66"/>`,
  bastonato: `<path ${F('#F6C9CF')} ${S} d="M22 30 L32 10 L42 28 L58 28 L68 10 L78 30 L80 58 Q50 92 20 58 Z"/><path ${S} d="M33 48 l8 0"/><circle cx="62" cy="48" r="4" fill="currentColor"/><rect x="58" y="16" width="22" height="9" rx="3" transform="rotate(25 69 20)" ${F('#FFF')} ${S}/><path ${S} d="M44 68 Q50 64 56 68"/>`,
  veggente: `<path ${F('#E2D6FA')} ${S} d="M12 50 Q50 14 88 50 Q50 86 12 50 Z"/><circle cx="50" cy="50" r="14" ${F('#BFA6E8')} ${S}/><circle cx="50" cy="50" r="5" fill="currentColor"/><path ${S} d="M50 16 v-8 M28 24 l-5 -6 M72 24 l5 -6"/>`,
  medium: `<rect x="40" y="44" width="20" height="40" rx="4" ${F('#FFF4D6')} ${S}/><path ${F('#FFD68A')} ${S} d="M50 40 Q38 28 50 12 Q62 28 50 40 Z"/><path ${S} d="M30 88 h40"/><path ${S} d="M22 30 q6 -6 0 -12 M78 30 q-6 -6 0 -12" opacity=".6"/>`,
  prostituta: `<path ${F('#F7B2C0')} ${S} d="M50 30 Q38 18 30 30 Q26 42 50 56 Q74 42 70 30 Q62 18 50 30 Z"/><path ${S} d="M50 56 v30"/><path ${F('#BFE8D5')} ${S} d="M50 72 q-14 -4 -18 -14 q12 0 18 10"/>`,
  guardia: `<path ${F('#CFE6F8')} ${S} d="M50 10 L82 22 L80 50 Q76 76 50 90 Q24 76 20 50 L18 22 Z"/><path ${S} d="M50 26 V76 M32 44 H68"/>`,
  gufo: `<path ${F('#E8D9C4')} ${S} d="M24 30 L34 18 L42 28 Q50 24 58 28 L66 18 L76 30 Q84 70 50 88 Q16 70 24 30 Z"/><circle cx="38" cy="44" r="9" ${F('#FFF')} ${S}/><circle cx="62" cy="44" r="9" ${F('#FFF')} ${S}/><circle cx="38" cy="44" r="3" fill="currentColor"/><circle cx="62" cy="44" r="3" fill="currentColor"/><path ${F('#FFD68A')} ${S} d="M46 56 L50 64 L54 56 Z"/>`,
  criceto: `<ellipse cx="50" cy="58" rx="30" ry="26" ${F('#FFE1C2')} ${S}/><circle cx="30" cy="34" r="8" ${F('#F7B2C0')} ${S}/><circle cx="70" cy="34" r="8" ${F('#F7B2C0')} ${S}/><circle cx="40" cy="52" r="3" fill="currentColor"/><circle cx="60" cy="52" r="3" fill="currentColor"/><path ${S} d="M46 62 Q50 66 54 62"/><path ${S} d="M44 70 L44 76 M56 70 L56 76"/>`,
  copiatore: `<ellipse cx="50" cy="46" rx="24" ry="32" ${F('#E1F0FA')} ${S}/><path ${S} d="M50 78 V92 M38 92 H62"/><path ${S} d="M38 34 L48 50 M44 30 L58 54" opacity=".6"/>`,
  matto: `<path ${F('#FCEBA8')} ${S} d="M20 62 L30 22 L50 48 L70 22 L80 62 Z"/><circle cx="30" cy="20" r="5" ${F('#F7B2C0')} ${S}/><circle cx="70" cy="20" r="5" ${F('#BFE8D5')} ${S}/><path ${S} d="M20 62 Q50 76 80 62"/><path ${S} d="M36 80 Q50 90 64 80"/>`,
  scemo: `<circle cx="50" cy="54" r="28" ${F('#FCEBA8')} ${S}/><path ${S} d="M36 46 l6 0 M58 46 l6 0"/><path ${S} d="M36 64 Q50 76 64 64"/><path ${F('#BFE8D5')} ${S} d="M30 30 L50 8 L70 30 Z"/>`,
  avvocato: `<path ${S} d="M50 14 V86 M30 86 H70 M20 30 H80"/><path ${F('#FCEBA8')} ${S} d="M20 30 L10 56 H30 Z"/><path ${F('#FCEBA8')} ${S} d="M80 30 L70 56 H90 Z"/><circle cx="50" cy="14" r="4" fill="currentColor"/>`,
  demone: `<path ${F('#E2D6FA')} ${S} d="M26 40 Q50 20 74 40 Q82 74 50 86 Q18 74 26 40 Z"/><path ${F('#F7B2C0')} ${S} d="M30 38 L22 12 L42 30 M70 38 L78 12 L58 30"/><path ${S} d="M38 54 l8 4 M62 54 l-8 4"/><path ${S} d="M40 70 Q50 64 60 70"/>`,
  zombie: `<path ${F('#CFEBD9')} ${S} d="M30 90 V50 Q30 40 38 40 V24 Q38 18 43 18 Q48 18 48 24 V38 V16 Q48 10 53 10 Q58 10 58 16 V38 V22 Q58 16 63 16 Q68 16 68 22 V54 Q72 60 70 90"/><path ${S} d="M40 66 l6 6 M54 60 l6 6" opacity=".6"/>`,
  angelo: `<ellipse cx="50" cy="16" rx="16" ry="5" ${F('#FFF4D6')} ${S}/><circle cx="50" cy="40" r="12" ${F('#FFE1C2')} ${S}/><path ${F('#FFFFFF')} ${S} d="M38 56 Q14 44 12 70 Q30 64 40 72 M62 56 Q86 44 88 70 Q70 64 60 72"/><path ${F('#E1F0FA')} ${S} d="M38 54 L32 88 H68 L62 54 Z"/>`,
  cappuccetto: `<path ${F('#F4A3AE')} ${S} d="M50 10 Q84 18 82 62 L74 90 H26 L18 62 Q16 18 50 10 Z"/><circle cx="50" cy="50" r="17" ${F('#FFE1C2')} ${S}/><circle cx="44" cy="48" r="2.5" fill="currentColor"/><circle cx="56" cy="48" r="2.5" fill="currentColor"/><path ${S} d="M45 56 Q50 60 55 56"/>`,
  censuratore: `<circle cx="50" cy="50" r="34" ${F('#FBE3E6')} ${S}/><path ${S} d="M34 50 H66"/><path ${S} d="M32 40 L68 62" opacity=".7"/>`,
  cieco: `<path ${S} d="M14 48 Q50 74 86 48"/><path ${S} d="M26 58 l-6 8 M40 64 l-3 9 M60 64 l3 9 M74 58 l6 8"/><path ${F('#E1F0FA')} ${S} d="M30 86 L70 26" /><circle cx="70" cy="26" r="4" fill="currentColor"/>`,
  duca: `<path ${F('#FCEBA8')} ${S} d="M16 70 L20 30 L36 50 L50 22 L64 50 L80 30 L84 70 Z"/><path ${S} d="M16 82 H84"/><circle cx="50" cy="22" r="4" fill="currentColor"/>`,
  duchessa: `<path ${F('#F7D1E0')} ${S} d="M18 70 L24 36 L38 52 L50 30 L62 52 L76 36 L82 70 Z"/><path ${S} d="M18 82 H82"/><circle cx="24" cy="36" r="4" ${F('#FFF')} ${S}/><circle cx="76" cy="36" r="4" ${F('#FFF')} ${S}/><circle cx="50" cy="30" r="4" ${F('#FFF')} ${S}/>`,
  carceriere: `<circle cx="34" cy="38" r="18" ${F('#FCEBA8')} ${S}/><circle cx="34" cy="38" r="6" ${F('#FFF')} ${S}/><path ${S} d="M48 50 L82 84 M66 68 L74 60 M74 76 L82 68"/>`,
  giulietta: `<path ${F('#F7B2C0')} ${S} d="M50 84 Q14 58 18 36 Q22 18 40 22 Q48 24 50 34 Q52 24 60 22 Q78 18 82 36 Q86 58 50 84 Z"/><path ${S} d="M36 36 Q40 30 46 34" opacity=".6"/>`,
  romeo: `<path ${F('#CFE6F8')} ${S} d="M50 84 Q14 58 18 36 Q22 18 40 22 Q48 24 50 34 Q52 24 60 22 Q78 18 82 36 Q86 58 50 84 Z"/><path ${S} d="M30 70 L70 30 M62 30 H70 V38"/>`,
  scrutatore: `<rect x="20" y="40" width="60" height="44" rx="6" ${F('#E1F0FA')} ${S}/><path ${S} d="M36 40 H64"/><rect x="38" y="14" width="24" height="30" rx="3" ${F('#FFF')} ${S}/><path ${S} d="M44 28 l5 5 l8 -10"/>`,
  assassino: `<path ${F('#E8E4F2')} ${S} d="M50 8 L58 58 H42 Z"/><path ${S} d="M32 58 H68"/><rect x="45" y="58" width="10" height="26" rx="3" ${F('#D8C3A5')} ${S}/>`,
  cacciatore: `<path ${S} d="M20 80 L80 20"/><path ${F('#F7B2C0')} ${S} d="M80 20 L64 22 L78 36 Z"/><path ${S} d="M20 80 l-4 -10 M20 80 l10 4 M28 72 l-4 -10 M28 72 l10 4"/><path ${S} d="M30 18 Q14 50 30 82" />`,
  contadino: `<path ${S} d="M50 90 V30"/><path ${F('#FCEBA8')} ${S} d="M50 30 Q42 22 50 10 Q58 22 50 30 Z"/><path ${F('#FCEBA8')} ${S} d="M50 46 Q38 44 36 32 Q48 34 50 46 Z M50 46 Q62 44 64 32 Q52 34 50 46 Z"/><path ${F('#FCEBA8')} ${S} d="M50 62 Q38 60 36 48 Q48 50 50 62 Z M50 62 Q62 60 64 48 Q52 50 50 62 Z"/>`,
};

export function roleTeam(role) {
  return ROLES[role]?.team || 'villaggio';
}

export function roleArt(role, size = 100) {
  const c = TEAM_COLORS[roleTeam(role)];
  return `<svg viewBox="0 0 100 100" width="${size}" height="${size}" style="color:${c.ink}" aria-hidden="true">${ART[role] || ART.contadino}</svg>`;
}

export function cardFront(role) {
  const r = ROLES[role];
  const c = TEAM_COLORS[roleTeam(role)];
  return `<div class="card-face front" style="--cbg:${c.bg};--cink:${c.ink};--cacc:${c.accent}">
    <div class="card-team">${c.label}</div>
    <div class="card-art">${roleArt(role, 120)}</div>
    <div class="card-name">${r.name}</div>
    <div class="card-desc">${r.desc}</div>
  </div>`;
}

export function cardBack() {
  return `<div class="card-face back">
    <svg viewBox="0 0 100 140" class="card-back-art" aria-hidden="true">
      <rect x="6" y="6" width="88" height="128" rx="10" fill="none" stroke="#B8A6DC" stroke-width="2" stroke-dasharray="2 4"/>
      <circle cx="50" cy="58" r="22" fill="#FFF4D6"/><circle cx="60" cy="52" r="19" fill="#CDB9F0"/>
      <path d="M16 112 L30 88 L38 100 L50 80 L62 98 L72 86 L84 112 Z" fill="#BFE0D0"/>
      <circle cx="24" cy="30" r="1.6" fill="#FFF4D6"/><circle cx="78" cy="24" r="1.2" fill="#FFF4D6"/><circle cx="82" cy="70" r="1.4" fill="#FFF4D6"/>
    </svg>
    <div class="card-back-hint">Tieni premuto per vedere</div>
  </div>`;
}
