// Bottom sheets (dialogs): closing with an animation, tapping outside to close, and the
// swipe-down gesture, which the player uses too.

import { calm, writes } from './dom.js';
import { log } from '../log.js';

// After a touch, the button that opened a sheet should not be left with a
// focus ring once it closes; keyboard users keep their focus.
let byTouch = false;
document.addEventListener('pointerdown', () => { byTouch = true; }, true);
document.addEventListener('keydown', () => { byTouch = false; }, true);
// Where a sheet opens. A phone shows it as a bottom sheet; a layout that registers itself here (the
// desk, js/desk/panels.js) can show it its own way instead, and says so by returning true.
let presenter = null;
export function setPresenter(p) { presenter = p; }
export function openSheet(d) {
  if (presenter && presenter.open(d)) return;
  d.showModal();
}
export function closeSheet(d) {
  if (presenter && presenter.close(d)) return;
  if (!d.open || d.classList.contains('closing') || d.classList.contains('busy')) return;
  const finish = () => {
    d.classList.remove('closing', 'dragging'); d.close();
    d.style.transform = ''; d.style.transition = '';
    if (byTouch && document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  };
  if (calm.matches) { finish(); return; }
  d.classList.add('closing');
  setTimeout(finish, 200);
}
// The on-screen keyboard. iOS doesn't shrink the page for it: it slides the
// visible part of the page up instead, which leaves a sheet pinned to the
// bottom of the page hidden behind the keyboard, with its heading pushed up
// under the status bar. So while the keyboard is up, an open sheet is fitted
// to the part of the page that can be seen (window.visualViewport): its
// bottom sits on the keyboard and its top stays clear of the status bar.
const vv = window.visualViewport;
let fitted = null;
function fitSheet() {
  const d = document.querySelector('dialog[open]:not(.closing)');
  const page = document.documentElement.clientHeight;             // the whole page's height, keyboard or not
  // A keyboard, not just a toolbar, and only while a field that brings one up has the focus: coming
  // back to the app, iOS can report a short visible area for a moment with no keyboard at all, and a
  // sheet fitted to that stayed shifted up (an iPhone, 2026-12-11).
  const up = !!vv && !!d && writes(document.activeElement) && page - vv.height > 80;
  if (fitted && (fitted !== d || !up)) {
    for (const p of ['maxHeight', 'height', 'marginBottom', 'marginTop']) fitted.style[p] = '';
    fitted = null;
  }
  if (!up) return;
  const safeTop = parseFloat(getComputedStyle(document.body).paddingTop) - 14;   // body's padding is 14px + the status bar
  const room = vv.height - Math.max(safeTop, 0) - 8;
  const below = Math.max(0, page - (vv.offsetTop + vv.height));     // page hidden under the keyboard
  if (fitted !== d) log('keyboard: ' + (d.id || 'sheet') + ' fitted to ' + Math.round(room) + ' of ' + page + ' px');
  d.style.maxHeight = room + 'px';
  if (d.classList.contains('tall') || d.id === 'settingsDlg') d.style.height = room + 'px';
  if (d.id === 'settingsDlg') d.style.marginTop = (vv.offsetTop + vv.height - room) + 'px';
  else d.style.marginBottom = below + 'px';
  fitted = d;
  // …and the field being typed in stays in sight inside it.
  const f = document.activeElement;
  if (f && d.contains(f) && f.matches('input, textarea')) f.scrollIntoView({ block: 'nearest' });
}
if (vv) {
  let queued = false;
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; fitSheet(); }); } };
  vv.addEventListener('resize', later);
  vv.addEventListener('scroll', later);
  document.addEventListener('focusout', () => setTimeout(later, 50));   // the keyboard going away
  // Back on screen: fitted again (or let go) once iOS has settled, and a visible area that is still
  // short with no keyboard is noted, to tell what moved the page when it comes up shifted.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    setTimeout(() => {
      const short = document.documentElement.clientHeight - vv.height;
      if (short > 80 && !writes(document.activeElement)) log('back on screen with the visible area ' + Math.round(short) + ' px short, no keyboard (offset ' + Math.round(vv.offsetTop) + ', scrolled ' + Math.round(scrollY) + ')');
      later();
    }, 400);
  });
}

for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('close', () => { if (fitted === d) fitSheet(); });
  const locked = () => d.classList.contains('busy');   // the add-book sheet while a book is being copied in
  // Only the sheet's own cancel (Escape): a file picker inside it that is dismissed
  // sends a cancel too, which reaches the sheet and must leave it open.
  d.addEventListener('cancel', (e) => { if (e.target !== d) return; e.preventDefault(); if (!locked()) closeSheet(d); });
  d.addEventListener('click', (e) => {
    if (e.target !== d || locked()) return;
    const r = d.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeSheet(d);
  });
}

// A downward swipe on `target`, shared by the sheets and the player. Once the
// finger has moved `slop` pixels, mostly downward, the gesture is ours: start()
// runs, then move(dy) for each movement, then end(dy, speed, ended) on release,
// where speed is in pixels per millisecond and `ended` is false for a cancel.
// Upward or sideways movement is left to the page (scrolling, sliders).
export function swipeDown(target, { slop, canStart, start, move, end }) {
  let g = null;
  target.addEventListener('touchstart', (e) => {
    // Another finger landing mid-swipe ends the swipe as if cancelled, so it
    // always finishes (end is never skipped, which left a sheet half way).
    if (g && g.dragging) { const was = g; g = null; end(was.dy, 0, false); return; }
    g = null;
    if (e.touches.length !== 1 || !canStart(e)) return;
    g = { x: e.touches[0].clientX, y: e.touches[0].clientY, at: e.timeStamp, dy: 0, dragging: false };
  }, { passive: true });
  target.addEventListener('touchmove', (e) => {
    if (!g) return;
    const dx = e.touches[0].clientX - g.x, dy = e.touches[0].clientY - g.y;
    if (!g.dragging) {
      if (Math.abs(dx) < slop && Math.abs(dy) < slop) return;            // not moved enough to tell
      if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) { g = null; return; }   // upward or sideways: not ours
      g.dragging = true;
      start();
    }
    if (e.cancelable) e.preventDefault();
    g.dy = Math.max(0, dy);
    move(g.dy);
  }, { passive: false });
  const release = (e) => {
    const was = g;
    g = null;
    if (was && was.dragging) end(was.dy, was.dy / Math.max(1, e.timeStamp - was.at), e.type === 'touchend');
  };
  target.addEventListener('touchend', release);
  target.addEventListener('touchcancel', release);
}

// Swipe down to close a sheet. The sheet follows the finger; letting go past
// a third of the way, or with a quick flick, closes it, otherwise it springs
// back. A swipe starts from the sheet's header at any time, or from anywhere
// in the sheet once its content is scrolled to the top, so it never fights
// with scrolling a long list. Sliders and text fields are left alone.
for (const d of document.querySelectorAll('dialog.bottom, #settingsDlg')) {
  swipeDown(d, {
    slop: 8,
    canStart(e) {
      if (d.classList.contains('closing') || e.target.closest('input, select, textarea, .handle, .maptrack')) return false;
      const header = d.firstElementChild;
      const inHeader = (header && header.contains(e.target)) || e.touches[0].clientY - d.getBoundingClientRect().top < 48;
      return inHeader || d.scrollTop <= 0;
    },
    start() { d.style.transition = 'none'; d.classList.add('dragging'); },
    move(dy) { d.style.transform = 'translateY(' + dy + 'px)'; },
    end(dy, speed, ended) {
      const far = dy > Math.min(140, d.offsetHeight / 3);
      if (ended && (far || (speed > 0.5 && dy > 30))) { closeSheet(d); return; }
      d.style.transition = 'transform 0.2s';
      d.style.transform = '';
      setTimeout(() => { d.style.transition = ''; d.classList.remove('dragging'); }, 220);
    },
  });
}
