// Carta 3D con fronte e retro, da girare col dito come una carta vera.
// - Trascinamento lento: la carta ruota seguendo il dito (e si inclina un poco in verticale).
// - Swipe veloce: la carta si gira di scatto nella direzione dello swipe.
// - Tocco: gira la carta.
// - Rilascio a metà: la carta torna sulla faccia più vicina.
// - Si richiude da sola dopo AUTO_HIDE_MS a faccia in su, o se l'app va in background.

const AUTO_HIDE_MS = 8000;
const SWIPE_V = 0.55;      // gradi/ms oltre i quali il rilascio è uno swipe
const TAP_MS = 220;
const TAP_PX = 8;

export function createFlipCard({ front = '', back = '', onChange, autoHideMs = AUTO_HIDE_MS, startFaceUp = false } = {}) {
  const el = document.createElement('div');
  el.className = 'fc';
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  el.setAttribute('aria-label', 'La tua carta: trascina o tocca per girarla');
  el.innerHTML = `<div class="fc-inner"><div class="fc-face fc-back"></div><div class="fc-face fc-front"></div><div class="fc-shine"></div></div><div class="fc-shadow"></div>`;
  const inner = el.querySelector('.fc-inner');
  const shine = el.querySelector('.fc-shine');
  const shadow = el.querySelector('.fc-shadow');
  el.querySelector('.fc-back').innerHTML = back;
  el.querySelector('.fc-front').innerHTML = front;

  let angle = 0;          // 0 = retro, 180 = fronte
  let tilt = 0;
  let drag = null;        // { x, y, a0, t0, samples: [{t, a}] }
  let hideTimer = null;
  let faceUp = false;

  function draw(animMs = 0) {
    inner.style.transition = animMs ? `transform ${animMs}ms cubic-bezier(.2,.85,.25,1.08)` : 'none';
    shine.style.transition = animMs ? `opacity ${animMs}ms ease, background-position ${animMs}ms ease` : 'none';
    shadow.style.transition = animMs ? `transform ${animMs}ms ease, opacity ${animMs}ms ease` : 'none';
    inner.style.transform = `rotateX(${tilt}deg) rotateY(${angle}deg)`;
    const s = Math.abs(Math.sin((angle * Math.PI) / 180));
    shine.style.opacity = String(0.15 + s * 0.55);
    shine.style.backgroundPosition = `${50 + Math.sin((angle * Math.PI) / 180) * 60}% 50%`;
    shadow.style.transform = `scaleX(${0.55 + 0.45 * Math.abs(Math.cos((angle * Math.PI) / 180))})`;
    const up = Math.cos((angle * Math.PI) / 180) < 0;
    if (up !== faceUp) {
      faceUp = up;
      el.classList.toggle('up', up);
      if (navigator.vibrate) navigator.vibrate(8);
      onChange?.(up);
    }
  }

  function settle(target, ms) {
    angle = target;
    tilt = 0;
    draw(ms);
    // normalizza l'angolo a fine animazione per non accumulare giri
    setTimeout(() => {
      if (drag) return;
      const n = ((Math.round(angle / 180) % 2) + 2) % 2;
      angle = n * 180;
      draw(0);
    }, ms + 20);
    scheduleHide();
  }

  function scheduleHide() {
    clearTimeout(hideTimer);
    if (faceUp && autoHideMs > 0) hideTimer = setTimeout(() => api.hide(), autoHideMs);
  }

  function flip(dir = 1) {
    const k = Math.round(angle / 180);
    settle((k + dir) * 180, 650);
  }

  el.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture?.(e.pointerId);
    clearTimeout(hideTimer);
    const now = performance.now();
    drag = { x: e.clientX, y: e.clientY, a0: angle, t0: now, moved: false, samples: [{ t: now, a: angle }] };
    el.classList.add('dragging');
  });

  el.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (Math.abs(dx) > TAP_PX || Math.abs(dy) > TAP_PX) drag.moved = true;
    const w = el.getBoundingClientRect().width || 300;
    angle = drag.a0 + (dx / (w * 0.85)) * 180;
    tilt = Math.max(-14, Math.min(14, -dy * 0.06));
    const now = performance.now();
    drag.samples.push({ t: now, a: angle });
    if (drag.samples.length > 6) drag.samples.shift();
    draw(0);
  });

  const end = (e) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    el.classList.remove('dragging');
    const now = performance.now();
    if (!d.moved && now - d.t0 < TAP_MS) { flip(faceUp ? -1 : 1); return; }
    const first = d.samples[0];
    const v = (angle - first.a) / Math.max(1, now - first.t); // gradi/ms
    let target;
    if (Math.abs(v) > SWIPE_V) {
      target = (v > 0 ? Math.ceil(angle / 180 + 0.01) : Math.floor(angle / 180 - 0.01)) * 180;
    } else {
      target = Math.round(angle / 180) * 180;
    }
    const dist = Math.abs(target - angle);
    const ms = Math.max(220, Math.min(700, Math.abs(v) > SWIPE_V ? dist * 2.2 : dist * 4));
    settle(target, ms);
    void e;
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('lostpointercapture', end);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(faceUp ? -1 : 1); }
  });

  // la carta segreta si richiude se l'app va in background (non serve per la galleria)
  if (autoHideMs > 0) {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') api.hide(true); });
    window.addEventListener('blur', () => api.hide(true));
  }

  const api = {
    el,
    get faceUp() { return faceUp; },
    setFront(html) { el.querySelector('.fc-front').innerHTML = html; },
    setBack(html) { el.querySelector('.fc-back').innerHTML = html; },
    hide(instant = false) {
      clearTimeout(hideTimer);
      if (!faceUp && !instant) return;
      const k = Math.round(angle / 180);
      const target = (k % 2 === 0 ? k : k + (angle >= 0 ? 1 : -1)) * 180;
      if (instant) { angle = 0; tilt = 0; draw(0); } else settle(target, 600);
    },
    flip,
  };
  if (startFaceUp) angle = 180;
  draw(0);
  return api;
}
