// The text beside the player, on a wide screen (a trial): the passage being read, its sentence lit,
// kept in step with the audio by listening every so often, with a record of how far off it was.

import { anchorList, listenAt, pace, textAt, timeAt } from './figures.js';
import { detail } from './log.js';
import { chapterAt, cur, seek } from './player.js';
import { save, settings } from './state.js';
import { paintTrim, pinIcon, startTrim, trim, trimEditor } from './trim.js';
import { keyOf, quoteRange } from './quotes.js';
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
// Each reader has a colour: one's own is the accent; the others' come from READERS, in the order
// their files arrived (desk/layout.js uses the same for their cards and their marks on the timeline).
const READERS = ['#d97706', '#2563eb', '#9333ea', '#db2777', '#0d9488', '#65a30d'];
export function readerColor(s) {
  if (!s) return 'var(--accent)';
  const i = (cur.shared || []).indexOf(s);
  return READERS[(i < 0 ? 0 : i) % READERS.length];
}
// The highlight's paint: a name per colour and layer, made as they are needed. Quotes of one colour
// that overlap go on separate layers, so where they overlap the colour deepens.
// Its colour is written out as rgba: Safari drops a highlight whose colour uses a CSS variable or
// color-mix(), so the accent (which changes with the theme) is read from the page first.
const painted = new Set(), paint = document.head.appendChild(document.createElement('style'));
const probe = document.createElement('i');
function rgba(colour, alpha) {
  probe.style.color = colour; document.body.append(probe);
  const m = getComputedStyle(probe).color.match(/[\d.]+/g) || [0, 0, 0];
  probe.remove();
  return 'rgba(' + m[0] + ', ' + m[1] + ', ' + m[2] + ', ' + alpha + ')';
}
function paintName(colour, layer) {
  const fill = rgba(colour, 0.16), name = 'q' + fill.replace(/\D+/g, '-') + 'l' + layer;
  if (!painted.has(name)) { painted.add(name); paint.sheet.insertRule('::highlight(' + name + ') { background-color: ' + fill + '; }'); }
  return name;
}
// the accent is another colour in the dark theme: paint the quotes again
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (shown && following() && !editing()) markQuotes(); });
let selected = null, pointed = null;   // the quote picked (a click on its card) and the one pointed at: its start and end are marked
export function selectQuote(id, hover, keep) {   // a click picks it, or lets it go if it was picked; keep: picks it either way
  if (hover) pointed = id; else { selected = keep || selected !== id ? id : null; pointed = null; }
  drawEnds();
}
export const selectedQuote = () => selected;
function markQuotes() {
  const box = $('followText');
  box.querySelectorAll('.qmark').forEach((n) => n.remove());
  spots = [];
  if (window.CSS && CSS.highlights) for (const name of painted) CSS.highlights.delete(name);
  if (!shown || !shown.sents.length) return;
  const base = box.getBoundingClientRect(), st = box.scrollTop, first = shown.sents[0].a, last = shown.sents[shown.sents.length - 1].b;
  const at = (rect) => ({ x: rect.left - base.left, right: rect.right - base.left, y: rect.top - base.top + st, h: rect.height });
  const layers = new Map();   // colour -> [ends of the quotes on each layer]
  const groups = new Map();   // highlight name -> ranges
  for (const x of quoteMarks()) {
    const r = quoteRange(x.m, cur.text);
    if (!r || r[1] <= first || r[0] >= last) continue;
    const a = charAt(Math.max(r[0], first)), b = charAt(Math.min(r[1], last)), range = document.createRange();
    try { range.setStart(a.node, a.offset); range.setEnd(b.node, b.offset); } catch (e) { continue; }
    const rects = [...range.getClientRects()].filter((q) => q.width > 0);
    if (!rects.length) continue;
    const colour = readerColor(x.s), ends = layers.get(colour) || [];
    let layer = ends.findIndex((e) => e <= r[0]);
    if (layer < 0) { layer = ends.length; ends.push(0); }
    ends[layer] = r[1]; layers.set(colour, ends);
    const name = paintName(colour, layer);
    groups.set(name, (groups.get(name) || []).concat(range));
    // the bookmark at the word it was made at (or moved to)
    const key = cur.text.starts[Math.min(keyOf(x.m), cur.text.starts.length - 1)];
    if (key >= first && key < last) {
      const k = charAt(key), kr = document.createRange();
      kr.setStart(k.node, k.offset); kr.setEnd(k.node, Math.min(k.node.length, k.offset + 1));
      const kq = kr.getClientRects()[0];
      if (kq) { const pin = el('span', 'qmark key'); pin.append(pinIcon()); pin.style.color = colour; pin.style.transform = 'translate(' + (kq.left - base.left) + 'px, ' + (kq.top - base.top + st) + 'px)'; pin.style.height = kq.height + 'px'; box.append(pin); }
    }
    spots.push({ ...x, colour, top: rects[0].top - base.top + st, start: r[0] >= first ? at(rects[0]) : null, end: r[1] <= last ? at(rects[rects.length - 1]) : null });
  }
  if (window.CSS && CSS.highlights && window.Highlight) for (const [name, ranges] of groups) CSS.highlights.set(name, new Highlight(...ranges));
  drawEnds();
  document.dispatchEvent(new CustomEvent('followquotes'));
}
// The start and end of the picked (or pointed at) quote, as marks at its edges.
function drawEnds() {
  const box = $('followText');
  box.querySelectorAll('.qmark.edge').forEach((n) => n.remove());
  const id = pointed || selected, x = spots.find((y) => y.m.id === id);
  if (!x) return;
  const edge = (cls, left, p) => { const n = el('span', 'qmark edge ' + cls); n.style.background = x.colour; n.style.transform = 'translate(' + left + 'px, ' + p.y + 'px)'; n.style.height = p.h + 'px'; box.append(n); };
  if (x.start) edge('start', x.start.x, x.start);
  if (x.end) edge('end', x.end.right, x.end);
}
window.addEventListener('resize', () => { if (shown && following() && !editing()) markQuotes(); });

// ---------- editing a quote in it ----------
// The desk's Edit on a quote's card trims it here, in the text itself: the passage stays as it was
// read, the quote where it was on screen, and the trim editor's handles, taps, hover and moving the
// bookmark work on it. Its shortcuts, + and bar are not shown (the whole passage is there); Cancel
// and Save are on the quote's card (desk/layout.js), which a 'followedit' event tells to change.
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
  context: [25, 40],   // sentences either side: about the passage the reading had on screen
};
const editing = () => !!(trim && trim.host === followHost);
export function editInText(m) {
  if (!cur || !cur.text) return;
  const box = $('followText'), spot = spots.find((x) => x.m.id === m.id), was = spot ? spot.top - box.scrollTop : box.clientHeight * 0.3;
  document.documentElement.classList.add('editing');
  if (window.CSS && CSS.highlights) for (const name of painted) CSS.highlights.delete(name);   // the editor shows the quote its own way
  startTrim(m, cur.text, followHost);
  if (!editing()) { document.documentElement.classList.remove('editing'); return; }
  const firstIn = box.querySelector('.w.in');   // the quote where it was on screen
  if (firstIn) box.scrollTop += firstIn.getBoundingClientRect().top - box.getBoundingClientRect().top - was;
  paintTrim();
  document.dispatchEvent(new CustomEvent('followedit', { detail: m }));
}
// Where the quote being edited starts, in the text's scrolled coordinates, for its card.
export function editTop() {
  const box = $('followText'), firstIn = box.querySelector('.trimmer .w.in');
  return firstIn ? firstIn.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop : 0;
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
