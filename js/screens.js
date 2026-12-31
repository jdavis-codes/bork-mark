// Moving between the library and the player: the animated change of screen, the swipe
// down from the player, and the mini player.

import { renderLibrary } from './library.js';
import { log } from './log.js';
import { addMark } from './marks.js';
import { chapterAt, cur, pause, play } from './player.js';
import { settings } from './state.js';
import { $, bookPaused, bookTime, calm, fmt, setFill, setText, writes } from './ui/dom.js';
import { refitScrolls, setScroll } from './ui/marquee.js';
import { swipeDown } from './ui/sheets.js';

// Animates a change of screen. The browser takes a picture before and after
// `update` and blends them; elements that share a name in both pictures (the
// cover, the bottom bar) glide from their old place and size to the new one.
// `fromCover` is a library thumbnail to treat as the cover for this change.
// Heavy work started by a change of screen (opening a book: reading its
// text, its audio's index) waits until the animation has finished, so it
// doesn't make it stutter. afterMotion(fn) runs fn then, or straight away when
// nothing is animating.
let motion = Promise.resolve();
export const afterMotion = (fn) => motion.then(() => setTimeout(fn, 0));

// Opening the player: show() puts it up (see prepareBook), and it rises into
// place, from the bottom of the screen or, from the mini player, from there.
// `from` is the picture tapped (a library cover or the mini player's): the
// player's own cover starts exactly over it and flies into place, so it is the
// one image, already drawn, all the way. Only transforms move.
const RISE = 380, RISE_CURVE = 'cubic-bezier(0.2, 0.85, 0.25, 1)';
// On a wide screen (the desk) the library and the player are one frame, and one simply takes the other's place.
const desk = window.matchMedia('(min-width: 1000px) and (min-height: 560px)');
export function openPlayer(show, from) {
  if (calm.matches || desk.matches) { show(); return; }
  const player = $('player'), cover = $('cover'), under = [$('library'), $('libFoot')];
  const fromMini = from === $('miniCover');
  const start = fromMini ? $('mini').getBoundingClientRect().top : window.innerHeight;
  const a = from && !from.hidden ? from.getBoundingClientRect() : null;
  document.documentElement.classList.add('rising');   // before show(): notices then move with the player
  show();
  for (const n of under) n.hidden = false;   // the library stays in view behind the rising sheet
  const b = cover.getBoundingClientRect();     // where the cover ends up
  player.classList.add('rising');
  player.style.transition = 'none'; player.style.transform = 'translateY(' + start + 'px)';
  const flies = !!(a && a.width && b.width);
  if (flies) {
    cover.style.transition = 'none';
    cover.style.transform = 'translate(' + ((a.left + a.width / 2) - (b.left + b.width / 2)) + 'px, '
      + ((a.top + a.height / 2) - (b.top + b.height / 2) - start) + 'px) scale(' + (a.width / b.width) + ')';
    from.style.visibility = 'hidden';          // the player's cover is the one on its way
  }
  player.getBoundingClientRect();              // the start is in place before the transitions are set
  const t = 'transform ' + RISE + 'ms ' + RISE_CURVE;
  player.style.transition = t; player.style.transform = '';
  if (flies) { cover.style.transition = t; cover.style.transform = ''; }
  motion = new Promise((done) => setTimeout(() => {
    player.classList.remove('rising');
    document.documentElement.classList.remove('rising');
    player.style.transition = ''; cover.style.transition = ''; cover.style.transform = '';
    if (from) from.style.visibility = '';
    if (!player.hidden) for (const n of under) n.hidden = true;
    done();
  }, RISE + 30));
}

// The two screens. Going to the library leaves the book loaded and playing,
// with a mini player along the bottom.
export function showPlayer() {
  $('library').hidden = true; $('player').hidden = false;
  $('tabbar').hidden = false; $('libFoot').hidden = true;
  document.body.classList.add('has-bar'); document.documentElement.classList.add('has-bar');
  renderMini();
  window.scrollTo(0, 0);
  refitScrolls();
}
export function showLibrary() {
  $('player').hidden = true; $('library').hidden = false;
  $('tabbar').hidden = true; $('libFoot').hidden = false;
  document.body.classList.remove('has-bar'); document.documentElement.classList.remove('has-bar');
  renderLibrary(); renderMini();
  window.scrollTo(0, 0);
  refitScrolls();
}

// Swipe down on the player to return to the library: the big player turns
// into the mini player. All the motion is in the stylesheet (see "pulling the
// player down" there), worked out from one number, --p: 0 is the player, 1 the
// mini player. Here a drag only measures, once, where things are going, sets
// --p as the finger moves, and lets go to 0 or 1, which the stylesheet
// animates. The sheet's top reaching the mini player's top (p = 1) makes the
// change at once; let go past ARRIVE of the way, or flick, and it glides on;
// otherwise it springs back. Every way out ends in done(), so it can't stick.
{
  const root = document.documentElement, player = $('player'), under = [$('library'), $('libFoot')];
  const ARRIVE = 0.4, GLIDE_MS = 260;
  let end = 0, state = 'idle', popFrom = 0;   // state: idle | pulling | gliding
  const set = (p) => root.style.setProperty('--p', String(Math.max(0, Math.min(1, p))));

    // Where the cover and title go: how far each slides across, how much it
  // shrinks, and how far down it is from its place in the mini player (where
  // it stops while the sheet carries on).
  function measure() {
    const mini = $('mini'), cover = $('cover'), title = $('title'), miniCover = $('miniCover'), miniTitle = $('miniTitle');
    end = mini.hidden ? window.innerHeight * 0.75 : mini.getBoundingClientRect().top;
    const v = { '--end': end + 'px' };
    const a = cover.getBoundingClientRect(), b = miniCover.getBoundingClientRect();
    if (!miniCover.hidden && a.width && b.width) {
      v['--cover-x'] = (b.left + b.width / 2) - (a.left + a.width / 2) + 'px';
      v['--cover-floor'] = b.bottom - (a.top + a.height / 2) + 'px';   // from its middle down to where its bottom edge stops
      v['--cover-hh'] = a.height / 2 + 'px';
      v['--cover-top'] = (b.top - end) - (a.top + a.height / 2) + 'px';   // its top edge never above where it sits in the mini player
      v['--cover-s'] = String(b.width / a.width);
    }
    // The title's text, centred or not, travels to the mini title's text.
    const text = (n) => { const r = document.createRange(); r.selectNodeContents(n.querySelector('.mq') || n); return r.getBoundingClientRect(); };
    const ta = text(title), tb = text(miniTitle), box = title.getBoundingClientRect();
    if (ta.width && tb.width) {
      const s = parseFloat(getComputedStyle(miniTitle).fontSize) / parseFloat(getComputedStyle(title).fontSize), inset = ta.left - box.left;
      v['--title-x'] = (tb.left - ta.left) + 'px';
      v['--title-in'] = inset * (s - 1) + 'px';                 // what scaling from the line's left edge moves the text by
      v['--title-stick'] = (tb.top + tb.height / 2) - (ta.top + ta.height / 2) + 'px';
      v['--title-s'] = String(s);
    }
    // The play button: its icon travels to the mini player's play button.
    const pa = $('playBtn').querySelector('svg').getBoundingClientRect(), pb = $('miniPlay').querySelector('svg').getBoundingClientRect();
    if (pa.width && pb.width) {
      v['--play-x'] = (pb.left + pb.width / 2) - (pa.left + pa.width / 2) + 'px';
      v['--play-stick'] = (pb.top + pb.height / 2) - (pa.top + pa.height / 2) + 'px';
      v['--play-s'] = String(pb.width / pa.width);
    }
    // The bookmark button pops out from behind it once the change is made.
    popFrom = $('miniPlay').getBoundingClientRect().left - $('miniMark').getBoundingClientRect().left;
    for (const [k, x] of Object.entries(v)) player.style.setProperty(k, x);
  }
  function done(toLibrary) {
    root.classList.remove('pulling', 'gliding');
    root.style.removeProperty('--p');
    for (const k of ['--end', '--cover-x', '--cover-floor', '--cover-hh', '--cover-top', '--cover-s', '--title-x', '--title-in', '--title-stick', '--title-s', '--play-x', '--play-stick', '--play-s']) player.style.removeProperty(k);
    for (const n of [$('title'), $('miniTitle')]) n.classList.remove('still');
    state = 'idle';
    if (toLibrary) {
      showLibrary();
      if (!calm.matches && popFrom) {
        const mark = $('miniMark');
        mark.style.setProperty('--pop-x', popFrom + 'px');
        mark.classList.remove('pop'); void mark.offsetWidth;   // restart, if it's still popping from last time
        mark.classList.add('pop');
        mark.addEventListener('animationend', () => mark.classList.remove('pop'), { once: true });
      }
      return;
    }
    for (const n of under) n.hidden = true;   // still on the player: the library goes back out of sight
    renderMini();
  }
  function glide(to) {
    state = 'gliding';
    root.classList.add('gliding');
    // Have the transition in place before --p changes: WebKit, given both at
    // once, never starts it and the sheet stays where the finger left it.
    getComputedStyle(root).getPropertyValue('--p');
    set(to);
    setTimeout(() => done(to === 1), GLIDE_MS + 30);
  }
  function begin() {
      for (const n of under) n.hidden = false;   // the library, behind the player, to fade in
      renderLibrary(); renderMini();
      for (const n of [$('title'), $('miniTitle')]) n.classList.add('still');   // long titles hold still to be measured
      measure();
      set(0);
      root.classList.add('pulling');
      state = 'pulling';
  }
  // The back button: the same change as pulling all the way down.
  $('backBtn').addEventListener('click', () => {
    if (state !== 'idle') return;
    begin();
    if (calm.matches || desk.matches) done(true); else glide(1);
  });
  swipeDown(player, {
    slop: 10,
    canStart: (e) => state === 'idle' && window.scrollY <= 0 && !e.target.closest('input, select, textarea'),
    start: begin,
    move(dy) {
      if (state !== 'pulling') return;
      set(dy / end);
      if (dy >= end) { state = 'gliding'; done(true); }   // the sheet has reached the mini player
    },
    end(dy, speed, ended) {
      if (state !== 'pulling') return;
      if (calm.matches) { done(ended && dy > end * ARRIVE); return; }
      glide(ended && (dy > end * ARRIVE || (speed > 0.5 && dy > 40)) ? 1 : 0);
    },
  });
}

// ---------- mini player (library screen) ----------
export function renderMini() {
  const show = !!cur && !$('library').hidden;
  $('mini').hidden = !show;
  document.body.classList.toggle('has-mini', show);
  if (!show) return;
  const b = cur.book, t = bookTime() || b.position || 0, c = chapterAt(b, t);
  setScroll($('miniTitle'), b.title);
  setText($('miniTime'), fmt(t) + (c.count > 1 ? ' ·' : ''));   // the chapter keeps its own gap
  setScroll($('miniChap'), c.count > 1 ? c.title : '');
  // with no cover, the image has no src and shows Borky instead (see --nocover)
  if (cur.coverUrl && $('miniCover').getAttribute('src') !== cur.coverUrl) $('miniCover').src = cur.coverUrl;
  else if (!cur.coverUrl && $('miniCover').hasAttribute('src')) $('miniCover').removeAttribute('src');
  // the same stretch as the lock screen's bar (settings.lockBar): the chapter, or the whole book
  const s = miniSpan(b, t);
  setFill($('miniFill'), (t - s.start) / s.length);
}
// What the mini player's bar spans at the book's place `t`, as the lock screen's does (barSpan in player.js).
export function miniSpan(b, t) {
  const whole = b.duration || 1, c = chapterAt(b, Math.min(t, whole));
  return settings.lockBar === 'chapter' && c.count > 1 ? { start: c.start, length: Math.max(1, Math.min(c.end, whole) - c.start), chapter: c.i } : { start: 0, length: whole, chapter: -1 };
}
$('miniOpen').addEventListener('click', () => openPlayer(showPlayer, $('miniCover')));
$('miniMark').addEventListener('click', () => addMark());
$('miniPlay').addEventListener('click', () => {
  log('screen: ' + (bookPaused() ? 'play' : 'pause') + ' (mini player)');
  if (bookPaused()) play(); else pause();
});

// On a phone the mini player sits just above the keyboard, over what is being written: it is put
// away while a text field in the page has the keyboard (a note or the search in the library), and
// comes back when the field is left. Not on a wide screen, where it is the bar and nothing is covered.
document.addEventListener('focusin', (e) => { if (writes(e.target) && !e.target.closest('dialog')) document.documentElement.classList.add('typing'); });
document.addEventListener('focusout', () => setTimeout(() => { if (!writes(document.activeElement)) document.documentElement.classList.remove('typing'); }, 0));

// The library's foot (the mini player) is fixed to the bottom of the screen. iOS can go on reporting a
// visible area a keyboard's height short with no keyboard up (seen in the Home Screen app, 2026-12-11:
// "visible 509 at 335" on an 844 px screen, after the app came back on screen), and lays out what is
// fixed to the bottom against that, a third of the way up the page. Whenever it is out of place with no
// field to type in, it is moved back down by the difference (--fixdrop, used by the foot and the
// floating Mark these as seen), and back again once iOS has it right; the log says so once a sitting.
let footTold = false, footQueued = false;
function placeFoot() {
  footQueued = false;
  const foot = $('libFoot'), root = document.documentElement;
  if (foot.hidden) return;
  const was = parseFloat(root.style.getPropertyValue('--fixdrop')) || 0;
  const natural = foot.getBoundingClientRect().bottom - was;               // where it is laid out, without the fix
  const drop = writes(document.activeElement) ? 0 : Math.max(0, Math.round(innerHeight - natural));
  if (Math.abs(drop - was) < 2) return;
  root.style.setProperty('--fixdrop', drop + 'px');
  if (drop && !footTold) {
    footTold = true;
    const vv = window.visualViewport;
    log('library foot was ' + drop + ' px up from the bottom, moved back down (window ' + innerHeight + ', visible ' + (vv ? Math.round(vv.height) + ' at ' + Math.round(vv.offsetTop) : '?') + ', scrolled ' + Math.round(scrollY) + ')');
  }
}
const queueFoot = () => { if (!footQueued) { footQueued = true; requestAnimationFrame(placeFoot); } };
addEventListener('scroll', queueFoot, { passive: true });
addEventListener('resize', queueFoot);
if (window.visualViewport) { visualViewport.addEventListener('resize', queueFoot); visualViewport.addEventListener('scroll', queueFoot); }
document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(queueFoot, 400); });
document.addEventListener('focusout', () => setTimeout(queueFoot, 300));
