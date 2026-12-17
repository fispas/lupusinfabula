// Carta 3D con fronte e retro, da girare col dito come una carta vera.
// - Trascinamento lento: la carta ruota seguendo il dito (e si inclina un poco in verticale).
// - Swipe veloce: la carta si gira di scatto nella direzione dello swipe.
// - Tocco: gira la carta.
// - Rilascio a metà: la carta torna sulla faccia più vicina.
// - Si richiude da sola dopo AUTO_HIDE_MS a faccia in su, o se l'app va in background.
// L'animazione è in JavaScript (requestAnimationFrame) e la faccia visibile viene scelta a mano
// a 90°: non ci si affida a backface-visibility, che su alcuni browser (WebKit) mostra il retro
// anche quando la carta è girata.

const AUTO_HIDE_MS = 8000;
const SWIPE_V = 0.55;      // gradi/ms oltre i quali il rilascio è uno swipe
const TAP_MS = 220;
const TAP_PX = 8;
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// uscita morbida con un filo di rimbalzo, come una carta che si posa
const easeOutBack = (k) => { const c1 = 0.9, c3 = c1 + 1; return 1 + c3 * (k - 1) ** 3 + c1 * (k - 1) ** 2; };

export function createFlipCard({ front = '', back = '', onChange, autoHideMs = AUTO_HIDE_MS, startFaceUp = false } = {}) {
  const el = document.createElement('div');
  el.className = 'fc';
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  el.setAttribute('aria-label', 'Carta: trascina o tocca per girarla');
  el.innerHTML = `<div class="fc-inner"><div class="fc-face fc-back"></div><div class="fc-face fc-front"></div></div><div class="fc-shadow"></div>`;
  const inner = el.querySelector('.fc-inner');
  const faceBack = el.querySelector('.fc-back');
  const faceFront = el.querySelector('.fc-front');
  const shadow = el.querySelector('.fc-shadow');
  faceBack.innerHTML = back;
  faceFront.innerHTML = front;

  let angle = startFaceUp ? 180 : 0;   // 0 = retro, 180 = fronte
  let tilt = 0;
  let drag = null;        // { x, y, a0, t0, samples: [{t, a}] }
  let hideTimer = null;
  let faceUp = startFaceUp;
  let raf = 0;

  function draw() {
    const rad = (angle * Math.PI) / 180;
    inner.style.transform = `rotateX(${tilt.toFixed(2)}deg) rotateY(${angle.toFixed(2)}deg)`;
    const up = Math.cos(rad) < 0;
    // si mostra una sola faccia alla volta
    faceFront.style.visibility = up ? 'visible' : 'hidden';
    faceBack.style.visibility = up ? 'hidden' : 'visible';
    const s = Math.abs(Math.sin(rad));
    el.style.setProperty('--shine', (0.12 + s * 0.6).toFixed(3));
    el.style.setProperty('--shine-x', `${(50 + Math.sin(rad) * 60).toFixed(1)}%`);
    shadow.style.transform = `scaleX(${(0.55 + 0.45 * Math.abs(Math.cos(rad))).toFixed(3)})`;
    if (up !== faceUp) {
      faceUp = up;
      el.classList.toggle('up', up);
      if (navigator.vibrate) navigator.vibrate(8);
      onChange?.(up);
    }
  }

  function stopAnim() { if (raf) cancelAnimationFrame(raf); raf = 0; }

  function animateTo(target, ms) {
    stopAnim();
    if (reduced()) ms = Math.min(ms, 140);
    const from = angle, fromTilt = tilt, t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / Math.max(1, ms));
      const e = easeOutBack(k);
      angle = from + (target - from) * e;
      tilt = fromTilt * (1 - Math.min(1, k * 1.4));
      if (k < 1) { draw(); raf = requestAnimationFrame(step); return; }
      raf = 0;
      // a riposo l'angolo torna in [0, 360) per non accumulare giri
      angle = (((Math.round(target / 180) % 2) + 2) % 2) * 180;
      tilt = 0;
      draw();
      scheduleHide();
    };
    raf = requestAnimationFrame(step);
  }

  function scheduleHide() {
    clearTimeout(hideTimer);
    if (faceUp && autoHideMs > 0) hideTimer = setTimeout(() => api.hide(), autoHideMs);
  }

  function flip(dir = 1) {
    const k = Math.round(angle / 180);
    animateTo((k + dir) * 180, 650);
  }

  el.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture?.(e.pointerId);
    clearTimeout(hideTimer);
    stopAnim();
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
    draw();
  });

  const end = () => {
    if (!drag) return;
    const d = drag;
    drag = null;
    el.classList.remove('dragging');
    const now = performance.now();
    if (!d.moved && now - d.t0 < TAP_MS) { flip(faceUp ? -1 : 1); return; }
    const first = d.samples[0];
    const v = (angle - first.a) / Math.max(1, now - first.t); // gradi/ms
    let target;
    if (Math.abs(v) > SWIPE_V) target = (v > 0 ? Math.ceil(angle / 180 + 0.01) : Math.floor(angle / 180 - 0.01)) * 180;
    else target = Math.round(angle / 180) * 180;
    const dist = Math.abs(target - angle);
    const ms = Math.max(220, Math.min(700, Math.abs(v) > SWIPE_V ? dist * 2.2 : dist * 4));
    animateTo(target, ms);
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
    setFront(html) { faceFront.innerHTML = html; },
    setBack(html) { faceBack.innerHTML = html; },
    hide(instant = false) {
      clearTimeout(hideTimer);
      if (!faceUp && !instant) return;
      if (instant) { stopAnim(); drag = null; angle = 0; tilt = 0; draw(); return; }
      const k = Math.round(angle / 180);
      animateTo((k % 2 === 0 ? k : k + (angle >= 0 ? 1 : -1)) * 180, 600);
    },
    flip,
  };
  el.classList.toggle('up', faceUp);
  draw();
  return api;
}
