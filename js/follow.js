// The text beside the player, on a wide screen (a trial): the passage being read, its sentence lit,
// kept in step with the audio by listening every so often, with a record of how far off it was.

import { anchorList, listenAt, pace, textAt, timeAt } from './figures.js';
import { detail } from './log.js';
import { chapterAt, cur, seek } from './player.js';
import { save, settings } from './state.js';
import { pinIcon } from './trim.js';
import { keyOf } from './quotes.js';
import { $, audio, bookPaused, bookTime, el, fmt, setText } from './ui/dom.js';

// Where the reading is comes from the anchors (figures.js: every bookmark that found its quote,
// and the places heard for pictures), plus what this panel hears for itself: one place every
// EVERY seconds of listening, and one straight after a seek. Those are kept for this sitting only.
const EVERY = 20;
const wide = window.matchMedia('(min-width: 1000px)');   // wider than the library's wide (wall.js): the panel needs the room
let mine = null;              // the cur this belongs to
let heard = [];               // { t, at } heard here
let checks = [];              // { t, off, secs }: how far the guess was from what was then heard
let lastHeard = null, nextTry = 0, listening = false, soon = true;   // lastHeard: the book time last heard; nextTry: when to listen next

const places = () => anchorList().concat(heard).sort((x, y) => x.t - y.t);
function guess(t) {
  const list = places();
  if (list.length) return textAt(t, list);
  return cur.text.text.length * t / (cur.book.duration || 1);   // nothing known yet: a steady pace through the book
}

// ---------- showing it ----------
// On as soon as the player opens, for a book with text, though the text arrives a moment later: the
// panel holds the place meanwhile, so the cover doesn't show first and give way.
const hasText = () => !!(cur && (cur.text || cur.book.hasText));
export const following = () => !!(settings.follow && wide.matches && hasText() && !$('player').hidden);
function sync() {
  if (cur !== mine) { mine = cur; heard = []; checks = []; lastHeard = null; nextTry = 0; soon = true; shown = null; $('followText').textContent = ''; renderChecks(); }
  const can = hasText();
  if ($('followBtn').hidden === can) $('followBtn').hidden = !can;
  $('followBtn').setAttribute('aria-pressed', String(!!settings.follow));
  const on = following();
  document.documentElement.classList.toggle('follow', on);
  if (on && cur.text) render();
}
$('followBtn').addEventListener('click', () => {
  settings.follow = !settings.follow;
  save(true);
  soon = true;
  sync();
});
wide.addEventListener('change', sync);
audio.addEventListener('timeupdate', () => { sync(); if (following() && cur.text) maybeListen(); });
audio.addEventListener('seeked', () => { soon = true; nextTry = 0; });
setInterval(sync, 1000);   // the text arrives a moment after the book opens, and nothing ticks while paused
// …and at once when the player opens or closes, before it is drawn (a mutation is handled before the paint)
new MutationObserver(sync).observe($('player'), { attributes: true, attributeFilter: ['hidden'] });

// The passage on screen: whole paragraphs from about WINDOW_BACK characters before the reading to
// WINDOW_ON after, each sentence its own span. It is rebuilt only when the reading nears an end of it.
const WINDOW_BACK = 2500, WINDOW_ON = 4500;
let shown = null;             // { a, z, sents: [{ a, b, node }], now }
const SENTENCE = /[^.!?…]*(?:[.!?…]+["”’)\]]*(?:\d{1,3}(?=\s))?|$)\s*/g;
function build(at) {
  const text = cur.text.text, box = $('followText');
  const a = text.lastIndexOf('\n', Math.max(0, at - WINDOW_BACK)) + 1;
  let z = text.indexOf('\n', Math.min(text.length, at + WINDOW_ON));
  if (z < 0) z = text.length;
  const starts = cur.text.starts, pins = new Set();
  for (const m of cur.book.marks) if (m.loc && starts.length) pins.add(starts[Math.min(keyOf(m), starts.length - 1)]);
  const sents = [], frag = document.createDocumentFragment();
  let p = a;
  while (p < z) {
    let e = text.indexOf('\n', p);
    if (e < 0 || e > z) e = z;
    const para = el('p');
    SENTENCE.lastIndex = 0;
    const chunk = text.slice(p, e);
    for (let m; (m = SENTENCE.exec(chunk)) && m[0];) {
      const s = { a: p + m.index, b: p + m.index + m[0].length, node: el('span', 'sent', m[0]) };
      for (const x of pins) if (x >= s.a && x < s.b) { s.node.prepend(pinIcon()); s.node.classList.add('marked'); }
      s.node.addEventListener('click', () => playFrom(s.a));
      sents.push(s); para.append(s.node);
    }
    if (para.childNodes.length) frag.append(para);
    p = e + 1;
  }
  box.replaceChildren(frag);
  shown = { a, z, sents, now: -1 };
}
function render() {
  const t = bookTime(), at = guess(t);
  if (!shown || at < shown.a + 400 || at > shown.z - 800) build(at);
  let i = shown.sents.findIndex((s) => at < s.b);
  if (i < 0) i = shown.sents.length - 1;
  if (i !== shown.now) {
    shown.sents.forEach((s, k) => { s.node.classList.toggle('read', k < i); s.node.classList.toggle('now', k === i); });
    shown.now = i;
    if (!handScrolled()) {
      const box = $('followText'), node = shown.sents[i].node;
      box.scrollTo({ top: Math.max(0, node.offsetTop - box.clientHeight * 0.3), behavior: Math.abs(node.offsetTop - box.scrollTop) > box.clientHeight * 2 ? 'auto' : 'smooth' });
    }
  }
  const c = chapterAt(cur.book, t);
  setText($('followChapter'), c.count > 1 ? c.title : cur.book.title);
  // Until a place near here has been heard, the guess can be minutes out (front matter, a
  // narrator's introduction): the sentence is only outlined, and the heading says so.
  const near = places().some((p) => Math.abs(p.t - t) < 600), ago = lastHeard == null ? null : t - lastHeard;
  $('followText').classList.toggle('unsure', !near);
  setText($('followState'), listening ? 'Listening for the place…' : !near ? 'Finding the place…' : ago != null && ago >= 0 && ago < 120 ? 'Heard ' + Math.round(ago) + ' s ago' : 'Guessed from the pace');
  $('followBack').hidden = !handScrolled();
}
// A wheel or a drag in the text stops it scrolling by itself for a while; Back brings it back.
let handAt = 0;
const handScrolled = () => Date.now() - handAt < 8000;
for (const type of ['wheel', 'touchmove']) $('followText').addEventListener(type, () => { handAt = Date.now(); }, { passive: true });
$('followBack').addEventListener('click', () => { handAt = 0; if (shown) shown.now = -1; render(); });

// A tap on a sentence plays from there: the time is a guess from the places known, then listened for.
function playFrom(at) {
  const list = places(), t = list.length ? timeAt(at, list) : cur.book.duration * at / (cur.text.text.length || 1);   // nothing known yet: a steady pace
  seek(Math.max(0, t - 0.5));
  handAt = 0; soon = true; nextTry = 0;
  if (shown) shown.now = -1;
}

// ---------- keeping in step ----------
async function maybeListen() {
  const t = bookTime();
  if (listening || bookPaused() || document.visibilityState !== 'visible' || t < nextTry) return;
  const cold = soon;   // straight after opening or a seek, when there was little to go on
  listening = true;
  const book = cur, before = guess(t);
  const at = await listenAt(t);
  listening = false;
  if (cur !== book) return;
  // Not heard (busy with other listening, or music, credits, a narrator's introduction): while
  // the place is still unknown, try again in a few seconds; otherwise at the usual time.
  if (at == null) { nextTry = t + (cold ? 5 : EVERY); detail('follow: could not hear the place at ' + fmt(t)); return; }
  lastHeard = t; nextTry = t + EVERY; soon = false;
  const off = before - at, secs = off / pace(places(), t);
  heard.push({ t, at });
  checks.push({ t, off, secs, cold });
  if (checks.length > 40) checks.shift();
  detail('follow: heard ' + fmt(t) + ', the guess was ' + Math.abs(Math.round(off)) + ' characters ' + (off > 0 ? 'ahead' : 'behind') + ' (' + secs.toFixed(1) + ' s)');
  if (shown) shown.now = -1;
  renderChecks();
}
// How far off each guess was, as bars (taller is further off; ahead above the line, behind below),
// and the middle value of those made while listening on (not straight after a seek).
function renderChecks() {
  const box = $('followChecks');
  box.textContent = '';
  for (const c of checks) {
    const bar = el('i'), s = Math.max(-10, Math.min(10, c.secs));
    bar.style.setProperty('--h', (Math.abs(s) * 10).toFixed(0) + '%');
    bar.className = (s >= 0 ? 'ahead' : 'behind') + (Math.abs(c.secs) > 4 ? ' far' : '') + (c.cold ? ' cold' : '');
    bar.title = fmt(c.t) + ': ' + Math.abs(c.secs).toFixed(1) + ' s ' + (s >= 0 ? 'ahead' : 'behind') + (c.cold ? ', after a seek' : '');
    box.append(bar);
  }
  // Checks straight after a seek (hollow bars) show how far a cold guess is, and are left out of the middle value.
  const offs = checks.filter((c) => !c.cold).map((c) => Math.abs(c.secs)).sort((x, y) => x - y);
  setText($('followSum'), offs.length ? 'Typically ' + offs[offs.length >> 1].toFixed(1) + ' s off, over ' + offs.length + (offs.length === 1 ? ' check' : ' checks') : 'Each check: how far off the guess was');
}
