// The text beside the player, on a wide screen (a trial): the passage being read, its sentence lit,
// kept in step with the audio by listening every so often, with a record of how far off it was.

import { anchorList, listenAt, pace, textAt, timeAt } from './figures.js';
import { detail } from './log.js';
import { chapterAt, cur, seek } from './player.js';
import { settings } from './state.js';
import { paintTrim, startTrim, trim, trimEditor } from './trim.js';
import { keyOf, quoteRange } from './quotes.js';
import { createReader } from './desk/reader.js';
import { drawPassage, insertEditorFigures } from './desk/passage.js';
import { $, audio, bookPaused, bookTime, calm, el, fmt, setText } from './ui/dom.js';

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
export const following = () => !!(wide.matches && hasText() && !$('player').hidden);
function sync() {
  if (cur !== mine || (shown && (!cur.text || shown.text !== cur.text.text))) {
    mine = cur; heard = []; checks = []; lastHeard = null; nextTry = 0; soon = true;
    clearReader(); browsing = false; place = null; renderChecks();
  }
  const on = following();
  document.documentElement.classList.toggle('follow', on);
  if (!on || !cur.text || editing()) return;
  const sig = marksSig();
  if (!shown) {
    shown = createReader(box, cur.text.text, drawBlock);
    if (browsing && place) { shown.restore(place); markQuotes(); }
    else browsing = false;
  } else if (sig !== drawnMarks || shown.pages !== cur.pageSrc || shown.figures !== cur.meta.figures) {
    if (shown.scroll(true)) { shown.restore(place); markQuotes(); }
  }
  drawnMarks = sig;
  shown.pages = cur.pageSrc;
  shown.figures = cur.meta.figures;
  render();
}
wide.addEventListener('change', sync);
audio.addEventListener('timeupdate', () => { sync(); if (following() && cur.text) maybeListen(); });
audio.addEventListener('seeked', () => { soon = true; nextTry = 0; });
setInterval(sync, 1000);   // the text arrives a moment after the book opens, and nothing ticks while paused
// …and at once when the player opens or closes, before it is drawn (a mutation is handled before the paint)
new MutationObserver(sync).observe($('player'), { attributes: true, attributeFilter: ['hidden'] });

// Audio chooses a sentence. The viewport chooses which blocks of the book to keep drawn.
const box = $('followText');
const editorUrls = [];
let shown = null, browsing = false, current = null, place = null;
function clearReader() {
  if (shown) shown.dispose();
  for (const url of editorUrls.splice(0)) URL.revokeObjectURL(url);
  shown = current = null;
  spots = []; outside = {}; chapterTops = [];
  if (window.CSS && CSS.highlights) for (const name of painted) CSS.highlights.delete(name);
}
function drawBlock(block) {
  const keys = new Map();
  for (const x of quoteMarks()) {
    const k = cur.text.starts[Math.min(keyOf(x.m), cur.text.starts.length - 1)];
    if (k >= block.a && k < block.z && !keys.has(k)) keys.set(k, readerColor(x.s));
  }
  return drawPassage(block, keys, playFrom, pictureReady);
}
function pictureReady(open, img) {
  if (editing()) {
    const before = editTop();
    open.append(img);
    box.scrollTop += editTop() - before;
    paintTrim();
    document.dispatchEvent(new CustomEvent('followedit', { detail: trim.m }));
    return;
  }
  const top = open.getBoundingClientRect().top, view = box.getBoundingClientRect();
  const beforeReading = !browsing && current && top <= current.node.getBoundingClientRect().top;
  const end = box.scrollTop > 0 && box.scrollTop + box.clientHeight >= box.scrollHeight - 1;
  open.append(img);
  if (beforeReading) box.scrollTop = topOf(current.node) - box.clientHeight * 0.3;
  else if (end) box.scrollTop = box.scrollHeight;
  else if (top < view.top) box.scrollTop += open.offsetHeight;
  markQuotes();
}
function render() {
  const t = bookTime() || cur.book.position || 0, at = Math.max(0, Math.min(cur.text.text.length - 1, guess(t)));
  if (!browsing && shown.show(at)) markQuotes();
  shown.at = at;
  light();
  const c = chapterAt(cur.book, t);
  setText($('followChapter'), c.count > 1 ? c.title : cur.book.title);
  // Until a place near here has been heard, the guess can be minutes out (front matter, a
  // narrator's introduction): the sentence is only outlined, and the heading says so.
  const near = places().some((p) => Math.abs(p.t - t) < 600), ago = lastHeard == null ? null : t - lastHeard;
  $('followText').classList.toggle('unsure', !near);
  setText($('followState'), listening ? 'Listening for the place…' : !near ? 'Finding the place…' : ago != null && ago >= 0 && ago < 120 ? 'Heard ' + Math.round(ago) + ' s ago' : 'Guessed from the pace');
}
// Only the actual sentence gets the underline, even while browsing far from playback.
function light() {
  const { visible: sents, at } = shown;
  const here = at >= shown.a && at < shown.z;
  const now = here ? sents.find((s) => at < s.b) || sents.at(-1) : null;
  if (now !== current || shown.lit !== sents || shown.ahead !== (at < shown.a)) {
    for (const s of sents) {
      s.node.classList.toggle('read', s.b <= at && s !== now);
      s.node.classList.toggle('now', s === now);
    }
    if (!browsing && now && now !== current) {
      // Wait for the player to have a layout before recording the initial position.
      if (!now.node.getClientRects().length) return;
      const top = topOf(now.node);
      const instant = !shown.lit || calm.matches || Math.abs(top - box.scrollTop) > box.clientHeight * 2;
      box.scrollTo({ top: Math.max(0, top - box.clientHeight * 0.3), behavior: instant ? 'auto' : 'smooth' });
    }
    shown.lit = sents; shown.ahead = at < shown.a;
    current = now;
  }
  const back = $('followBack');
  if (!browsing) { back.hidden = true; return; }
  const rect = now && now.node.getBoundingClientRect(), view = box.getBoundingClientRect();
  back.hidden = !!(rect && rect.bottom > view.top && rect.top < view.bottom);
  if (!back.hidden) back.classList.toggle('up', rect ? rect.top < view.top : at < shown.a);
}
const topOf = (node) => (node.getClientRects()[0] || node.getBoundingClientRect()).top - box.getBoundingClientRect().top + box.scrollTop;

// Reading ahead never seeks or times out. Back, a sentence click or a player seek rejoins the audio.
const active = () => shown && cur === mine && following() && cur.text && !editing();
function browse() { if (active()) browsing = true; }
for (const type of ['wheel', 'touchmove']) box.addEventListener(type, browse, { passive: true });
box.addEventListener('pointerdown', (e) => { if (e.target === box) browse(); });
box.addEventListener('keydown', (e) => {
  if (editing() || e.target !== box || !['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' '].includes(e.key)) return;
  browse();
  // A browser's animated End can stop at the old estimate before the last block is measured.
  if (e.key === 'Home' || e.key === 'End') {
    e.preventDefault();
    box.scrollTop = e.key === 'Home' ? 0 : box.scrollHeight;
  }
});
box.addEventListener('scroll', () => {
  if (!active()) return;
  if (shown.scroll()) {
    // A scrollbar drag can land beyond the mounted text without a wheel or touch event.
    if (shown.at < shown.a || shown.at >= shown.z) browse();
    markQuotes();
  }
  light();
  if (browsing) place = shown.remember();
}, { passive: true });
export function scrollTextTo(top) { browse(); box.scrollTo({ top: Math.max(0, top), behavior: calm.matches ? 'auto' : 'smooth' }); }
function resume() {
  browsing = false; current = place = null;
  if (active()) render();
}
$('followBack').addEventListener('click', resume);
document.addEventListener('bookseek', resume);

// ---------- the quotes in it ----------
// Each bookmark's quote in the passage (one's own and, in a shared book, the others') is lit, by the
// CSS Custom Highlight API where there is one, and marked at its start (with the bookmark) and end.
// Where each starts is kept for the desk's margin (desk/layout.js), which puts its card beside it.
let spots = [], drawnMarks = '';   // spots: { m, own, s, top } in the passage, top in the text's own scrolled coordinates
export const quoteSpots = () => spots;
let outside = {};
export const outsideQuotes = () => outside;
export function quoteMarks() {
  if (!cur) return [];
  const list = cur.book.marks.filter((m) => m.status === 'done' && m.loc).map((m) => ({ m, own: true }));
  for (const s of cur.shared || []) for (const m of s.marks || []) if (m.status === 'done' && m.loc) list.push({ m, own: false, s });
  return list;
}
const marksSig = () => cur.book.pageFirst + '|' + quoteMarks().map(({ m }) => m.id + ':' + m.loc + ':' + (m.trim || '') + ':' + (m.pin || '') + ':' + (m.edited || '') + ':' + (m.before || '').length + ':' + (m.after || '').length).join('|');
// The text node and offset for character p of the book, in the passage.
// (a sentence's text can be in several pieces, around the bookmarks in it)
function charAt(p) {
  const S = shown.sents;
  let lo = 0, hi = S.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (S[mid].a <= p) lo = mid; else hi = mid - 1; }
  let left = Math.max(0, p - S[lo].a), node = null;
  for (const n of S[lo].node.childNodes) {
    if (n.nodeType !== 3) continue;
    node = n;
    if (left <= n.length) return { node, offset: left };
    left -= n.length;
  }
  return { node, offset: node ? node.length : 0 };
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
// Each colour is read once a drawing (markQuotes empties `read`, for a change of theme): putting the
// probe in the page and taking it out again would have the page laid out again for every quote.
const read = new Map();
function rgba(colour, alpha) {
  if (!read.has(colour)) {
    probe.style.color = colour; document.body.append(probe);
    read.set(colour, getComputedStyle(probe).color.match(/[\d.]+/g) || [0, 0, 0]);
    probe.remove();
  }
  const m = read.get(colour);
  return 'rgba(' + m[0] + ', ' + m[1] + ', ' + m[2] + ', ' + alpha + ')';
}
// (a new name's rule waits in `unpainted` until the quotes have all been measured: a rule added
// between two measurements would have the page's styles worked out again for the second)
const unpainted = [], LAYERS = 4;
function paintName(colour, layer, tone) {
  const fill = rgba(colour, tone ? 0.26 : 0.14), name = 'q' + fill.replace(/\D+/g, '-') + 'l' + layer;
  if (!painted.has(name)) { painted.add(name); unpainted.push('::highlight(' + name + ') { background-color: ' + fill + '; }'); }
  return name;
}
// the accent is another colour in the dark theme: paint the quotes again
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (active()) markQuotes(); });
let selected = null, pointed = null;   // the quote picked (a click on its card) and the one pointed at: its start and end are marked
export function selectQuote(id, hover, keep) {   // a click picks it, or lets it go if it was picked; keep: picks it either way
  if (hover) pointed = id; else { selected = keep || selected !== id ? id : null; pointed = null; }
  drawEnds();
}
export const selectedQuote = () => selected;
// The chapters starting in the passage, where they are in it (set with the quotes' places, markQuotes).
let chapterTops = [];
export const headSpots = () => chapterTops;
function markQuotes() {
  const box = $('followText');
  box.querySelectorAll('.qmark').forEach((n) => n.remove());
  spots = []; outside = {};
  read.clear();
  if (window.CSS && CSS.highlights) for (const name of painted) CSS.highlights.delete(name);
  chapterTops = [];
  if (!shown || !shown.sents.length) return;
  const base = box.getBoundingClientRect(), st = box.scrollTop, first = shown.sents[0].a, last = shown.sents[shown.sents.length - 1].b;
  const at = (rect) => ({ x: rect.left - base.left, right: rect.right - base.left, y: rect.top - base.top + st, h: rect.height });
  const layers = new Map(), toned = new Map();   // colour -> [ends of the quotes on each layer]; colour -> quotes so far
  const pins = new Map([...box.querySelectorAll('.textpin')].map((n) => [Number(n.dataset.at), n]));
  const groups = new Map();   // highlight name -> ranges
  // Count from the start of the book so a quote keeps its shade when a preceding block
  // leaves. Save the two neighbours here too, instead of searching the book on every scroll.
  const ordered = quoteMarks().map((x) => ({ x, r: quoteRange(x.m, cur.text) })).filter(({ r }) => r).sort((p, q) => p.r[0] - q.r[0]);
  for (const { x, r } of ordered) {
    if (r[0] >= last) { outside.next = x; break; }
    const colour = readerColor(x.s), tone = toned.get(colour) || 0;
    toned.set(colour, tone + 1);
    if (r[1] <= first) { outside.prev = x; continue; }
    const a = charAt(Math.max(r[0], first)), b = charAt(Math.min(r[1], last)), range = document.createRange();
    try { range.setStart(a.node, a.offset); range.setEnd(b.node, b.offset); } catch (e) { continue; }
    // its first and last letters' boxes, not every line's (a long quote has many, and measuring them
    // is most of the cost of drawing a passage with many quotes)
    const letter = (p) => { const k = charAt(p), lr = document.createRange(); lr.setStart(k.node, k.offset); lr.setEnd(k.node, Math.min(k.node.length, k.offset + 1)); return [...lr.getClientRects()].find((q) => q.width > 0); };
    let rects = [letter(Math.max(r[0], first)), letter(Math.min(r[1], last) - 1)];
    if (!rects[0] || !rects[1]) rects = [...range.getClientRects()].filter((q) => q.width > 0);
    if (!rects.length) continue;
    const ends = layers.get(colour) || [];
    // at most LAYERS deep: each layer of each colour is a rule in the page's style, which every element
    // pays for (hundreds, with many quotes overlapping, made every change to the page slow), and a
    // fifth overlap would hardly show deeper anyway; deeper ones share the layer that ends first
    let layer = ends.findIndex((e) => e <= r[0]);
    if (layer < 0 && ends.length < LAYERS) { layer = ends.length; ends.push(0); }
    if (layer < 0) layer = ends.indexOf(Math.min(...ends));
    ends[layer] = r[1]; layers.set(colour, ends);
    const name = paintName(colour, layer, tone % 2);
    groups.set(name, (groups.get(name) || []).concat(range));
    // its card is level with its bookmark (the word it was made at), or with its start when that is not in the passage
    const pin = pins.get(cur.text.starts[Math.min(keyOf(x.m), cur.text.starts.length - 1)]);
    const top = (pin && pin.getClientRects()[0] || rects[0]).top;
    spots.push({ ...x, colour, top: top - base.top + st, start: r[0] >= first ? at(rects[0]) : null, end: r[1] <= last ? at(rects[rects.length - 1]) : null });
  }
  // each page's rule and number, at the boundary above the line it starts on, from the top of the
  // paragraph (where they are placed from): half a line above the middle of the letter after its
  // mark, or, when the page starts with the paragraph, in the middle of the gap above it
  for (const n of box.querySelectorAll('.pgbreak')) {
    const para = n.closest('p');
    if (!para || !para.getClientRects().length) continue;
    const top = para.getBoundingClientRect().top;
    let y;
    if (n.classList.contains('atstart')) {
      // Duplicate captions and table rows stay in the text but have no layout box.
      // Measure the gap from the last visible sibling, never a hidden paragraph's zero rect.
      let above = para.previousElementSibling;
      while (above && !above.getClientRects().length) above = above.previousElementSibling;
      y = above ? (above.getBoundingClientRect().bottom - top) / 2 : -parseFloat(getComputedStyle(para).marginBottom) / 2;
    } else {
      const t = n.nextSibling;
      if (!t || t.nodeType !== 3 || !t.length) continue;
      const lr = document.createRange(); lr.setStart(t, 0); lr.setEnd(t, 1);
      const c = lr.getClientRects()[0];
      if (!c) continue;
      y = c.top + c.height / 2 - parseFloat(getComputedStyle(para).lineHeight) / 2 - top;
    }
    n.style.setProperty('--pgy', y.toFixed(1) + 'px');
  }
  chapterTops = [...box.querySelectorAll('p.head[data-toc]')].map((p) => ({ label: p.dataset.toc, top: p.getBoundingClientRect().top - base.top + st }));
  for (const rule of unpainted.splice(0)) paint.sheet.insertRule(rule);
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
new ResizeObserver(() => {
  if (!active()) return;
  if (browsing) shown.restore(place); else current = null;
  shown.scroll(); markQuotes(); render();
}).observe(box);

// ---------- editing a quote in it ----------
// The desk's Edit on a quote's card trims it here, in the text itself: the passage stays as it was
// read, the quote where it was on screen, and the trim editor's handles, taps, hover and moving the
// bookmark work on it. Its shortcuts, + and bar are not shown (the whole passage is there); Cancel
// and Save are on the quote's card (desk/layout.js), which a 'followedit' event tells to change.
const followHost = {
  redraw: () => {
    if (trim && trim.host === followHost) {
      // Moving the pin can bring more sentences into the editor. Keep the drop line
      // in view and restore the margin controls with the new editor's word count.
      const target = '.trimmer .w[data-a="' + trim.point + '"]';
      const was = box.querySelector(target)?.getBoundingClientRect().top;
      const editor = trimEditor();
      insertEditorFigures(editor.querySelector('.passage'), box, editorUrls, pictureReady);
      box.replaceChildren(editor);
      paintTrim();
      const word = box.querySelector(target);
      if (was != null && word) box.scrollTop += word.getBoundingClientRect().top - was;
      document.dispatchEvent(new CustomEvent('followedit', { detail: trim.m }));
      return;
    }
    document.documentElement.classList.remove('editing');
    clearReader();
    sync();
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
  if (browsing) place = shown.remember();
  document.documentElement.classList.add('editing');
  if (window.CSS && CSS.highlights) for (const name of painted) CSS.highlights.delete(name);   // the editor shows the quote its own way
  startTrim(m, cur.text, followHost);
  if (!editing()) { document.documentElement.classList.remove('editing'); return; }
  const firstIn = box.querySelector('.w.in');   // the quote where it was on screen
  if (firstIn) box.scrollTop += firstIn.getBoundingClientRect().top - box.getBoundingClientRect().top - was;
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
  soon = true; nextTry = 0;
}

// ---------- keeping in step ----------
async function maybeListen() {
  const t = bookTime();
  if (settings.followListen === false || listening || bookPaused() || document.visibilityState !== 'visible' || t < nextTry) return;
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
