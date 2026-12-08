// The text beside the player, on a wide screen (a trial): the passage being read, its sentence lit,
// kept in step with the audio by listening every so often, with a record of how far off it was.

import { anchorList, listenAt, pace, textAt, timeAt } from './figures.js';
import { detail } from './log.js';
import { chapterAt, cur, seek } from './player.js';
import { save, settings } from './state.js';
import { paintTrim, pinIcon, startTrim, trim, trimEditor } from './trim.js';
import { quoteRange } from './quotes.js';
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
  if (!on || !cur.text || editing()) return;
  const sig = marksSig();
  if (sig !== drawnMarks) { drawnMarks = sig; shown = null; }   // a bookmark added, trimmed or arrived: draw the passage again
  render();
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
      s.node.addEventListener('click', () => playFrom(s.a));
      sents.push(s); para.append(s.node);
    }
    if (para.childNodes.length) frag.append(para);
    p = e + 1;
  }
  box.replaceChildren(frag);
  shown = { a, z, sents, now: -1 };
  markQuotes();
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
  // Back to where it's reading: an arrow up or down to it
  const back = $('followBack'), node = shown.sents[shown.now] && shown.sents[shown.now].node;
  back.hidden = !handScrolled();
  if (!back.hidden && node) back.classList.toggle('up', node.offsetTop < $('followText').scrollTop);
}
// A wheel or a drag in the text stops it scrolling by itself for a while; Back brings it back.
let handAt = 0;
const handScrolled = () => Date.now() - handAt < 8000;
for (const type of ['wheel', 'touchmove']) $('followText').addEventListener(type, () => { handAt = Date.now(); }, { passive: true });
// Scrolling the quotes beside the text (desk/layout.js) scrolls the text, as one.
export function scrollText(dy) { handAt = Date.now(); $('followText').scrollTop += dy; }
$('followBack').addEventListener('click', () => { handAt = 0; if (shown) shown.now = -1; render(); });

// ---------- the quotes in it ----------
// Each bookmark's quote in the passage (one's own and, in a shared book, the others') is lit, by the
// CSS Custom Highlight API where there is one, and marked at its start (with the bookmark) and end.
// Where each starts is kept for the desk's margin (desk/layout.js), which puts its card beside it.
let spots = [], drawnMarks = '';   // spots: { m, own, s, top } in the passage, top in the text's own scrolled coordinates
export const quoteSpots = () => spots;
export const passageRange = () => (shown ? [shown.a, shown.z] : null);
export function quoteMarks() {
  if (!cur) return [];
  const list = cur.book.marks.filter((m) => m.status === 'done' && m.loc).map((m) => ({ m, own: true }));
  for (const s of cur.shared || []) for (const m of s.marks || []) if (m.status === 'done' && m.loc) list.push({ m, own: false, s });
  return list;
}
const marksSig = () => quoteMarks().map(({ m }) => m.id + ':' + (m.trim || '') + ':' + (m.pin || '') + ':' + (m.edited || '') + ':' + (m.before || '').length + ':' + (m.after || '').length).join('|');
// The text node and offset for character p of the book, in the passage.
function charAt(p) {
  const S = shown.sents;
  let lo = 0, hi = S.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (S[mid].a <= p) lo = mid; else hi = mid - 1; }
  const node = S[lo].node.lastChild;
  return { node, offset: Math.max(0, Math.min(node.length, p - S[lo].a)) };
}
function markQuotes() {
  const box = $('followText');
  box.querySelectorAll('.qmark').forEach((n) => n.remove());
  spots = [];
  if (!shown || !shown.sents.length) return;
  const base = box.getBoundingClientRect(), st = box.scrollTop, first = shown.sents[0].a, last = shown.sents[shown.sents.length - 1].b, ranges = [];
  const place = (cls, x, y, h) => { const n = el('span', 'qmark ' + cls); n.style.transform = 'translate(' + (x - base.left) + 'px, ' + (y - base.top + st) + 'px)'; n.style.height = h + 'px'; box.append(n); return n; };
  for (const x of quoteMarks()) {
    const r = quoteRange(x.m, cur.text);
    if (!r || r[1] <= first || r[0] >= last) continue;
    const a = charAt(Math.max(r[0], first)), b = charAt(Math.min(r[1], last)), range = document.createRange();
    try { range.setStart(a.node, a.offset); range.setEnd(b.node, b.offset); } catch (e) { continue; }
    const rects = [...range.getClientRects()].filter((q) => q.width > 0);
    if (!rects.length) continue;
    ranges.push(range);
    const top = rects[0], end = rects[rects.length - 1];
    const start = place('start' + (x.own ? '' : ' theirs'), top.left, top.top, top.height);
    start.dataset.id = x.m.id;
    if (r[0] >= first) start.append(pinIcon());
    if (r[1] <= last) place('end' + (x.own ? '' : ' theirs'), end.right, end.top, end.height);
    spots.push({ ...x, top: top.top - base.top + st });
  }
  if (window.CSS && CSS.highlights && window.Highlight) CSS.highlights.set('quotes', new Highlight(...ranges));
  document.dispatchEvent(new CustomEvent('followquotes'));
}
window.addEventListener('resize', () => { if (shown && following() && !editing()) markQuotes(); });

// ---------- editing a quote in it ----------
// The desk's Edit on a quote's card trims it here, in the text, with the same editor as the
// Bookmarks sheet and a few more sentences around it; Save or Cancel brings the reading back.
const followHost = {
  redraw: () => {
    if (trim && trim.host === followHost) { $('followText').replaceChildren(trimEditor()); paintTrim(); return; }
    document.documentElement.classList.remove('editing');
    shown = null; drawnMarks = ''; handAt = 0;
    if (following() && cur.text) render();
  },
  ease: (id, change) => change(),
  frame: () => $('followText').getBoundingClientRect(),
  scroll: (dy) => { $('followText').scrollTop += dy; },
  context: [4, 4],
};
const editing = () => !!(trim && trim.host === followHost);
export function editInText(m) {
  if (!cur || !cur.text) return;
  document.documentElement.classList.add('editing');
  if (window.CSS && CSS.highlights) CSS.highlights.delete('quotes');   // the reading's marks go while the editor is there
  startTrim(m, cur.text, followHost);
  if (!editing()) { document.documentElement.classList.remove('editing'); return; }
  const box = $('followText'), firstIn = box.querySelector('.w.in');
  if (firstIn) box.scrollTop += firstIn.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight * 0.3;
  paintTrim();
}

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
