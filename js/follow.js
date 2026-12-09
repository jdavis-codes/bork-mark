// The text beside the player, on a wide screen (a trial): the passage being read, its sentence lit,
// kept in step with the audio by listening every so often, with a record of how far off it was.

import { anchorList, listenAt, pace, textAt, timeAt } from './figures.js';
import { detail } from './log.js';
import { chapterAt, cur, seek } from './player.js';
import { settings } from './state.js';
import { paintTrim, startTrim, trim, trimEditor } from './trim.js';
import { keyOf, pageLabel, quoteRange } from './quotes.js';
import { pageOf } from './sources/pdf.js';
import { locate } from './text/book.js';
import { $, audio, bookPaused, bookTime, calm, el, fmt, setText } from './ui/dom.js';
import { stored } from './storage.js';
import { figureName, figureTable, openFigure } from './viewer.js';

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
  if (cur !== mine) { mine = cur; heard = []; checks = []; lastHeard = null; nextTry = 0; soon = true; shown = null; $('followText').textContent = ''; renderChecks(); }
  const on = following();
  document.documentElement.classList.toggle('follow', on);
  if (!on || !cur.text || editing()) return;
  const sig = marksSig();
  if (sig !== drawnMarks) { drawnMarks = sig; shown = null; }   // a bookmark added, trimmed or arrived: draw the passage again
  render();
}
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
  // the bookmarks in it, as part of the text: one before the word each was made at (or moved to), in its reader's colour
  const keys = new Map();
  for (const x of quoteMarks()) {
    const k = cur.text.starts[Math.min(keyOf(x.m), cur.text.starts.length - 1)];
    if (k >= a && k < z && !keys.has(k)) keys.set(k, readerColor(x.s));
  }
  const pages = pageBreaks(a, z);
  // Headings: the text is plain, but the contents say where each entry begins; the lines there that
  // are its name, or a number ("1", "Not Fade Away" for "1. Not Fade Away"), are its heading.
  const fold = (x) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const heads = (cur.meta && cur.meta.toc || []).filter((x) => x.at >= a - 200 && x.at < z).map((x) => ({ at: x.at, name: fold(x.label || ''), label: x.label || '' }));
  // the book's pictures and tables, each between the paragraphs where the book had it
  for (const u of figUrls.splice(0)) URL.revokeObjectURL(u);
  const figs = ((cur.meta && cur.meta.figures) || []).map((f, i) => ({ f, i })).filter(({ f }) => f.at >= a && f.at <= z);
  let nextFig = 0;
  const figsUpTo = (at) => { while (nextFig < figs.length && figs[nextFig].f.at <= at) { frag.append(figureNode(figs[nextFig].f, figs[nextFig].i)); nextFig++; } };
  let heading = null;
  let p = a;
  while (p < z) {
    figsUpTo(p);
    let e = text.indexOf('\n', p);
    if (e < 0 || e > z) e = z;
    const starts = heads.find((h) => Math.abs(h.at - p) < 3);
    heading = starts || heading;
    const line = fold(text.slice(p, e));
    const isHead = !!heading && e - p <= 90 && !!line && (/^(\d{1,3}|[ivxlc]+)$/.test(line) || heading.name.includes(line) || line.includes(heading.name));
    if (!isHead) heading = null;   // the heading is over at the first line that isn't part of it
    const para = el('p', isHead ? 'head' : '');
    // a line that only repeats a picture's caption or a table's cells (the book's text has them as
    // text too): the figure itself is shown, so the line is not (still there, for places in the text)
    if (!isHead && echoes(text.slice(p, e), figs, p)) para.classList.add('figecho');
    if (isHead && starts) para.dataset.toc = starts.label;   // where a chapter starts: its extras go beside it (desk/layout.js)
    SENTENCE.lastIndex = 0;
    const chunk = text.slice(p, e);
    for (let m; (m = SENTENCE.exec(chunk)) && m[0];) {
      const s = { a: p + m.index, b: p + m.index + m[0].length, node: el('span', 'sent') };
      let from = 0;
      const here = [...keys].filter(([k]) => k >= s.a && k < s.b).map(([k, colour]) => ({ k, colour }))
        .concat(pages.filter((g) => g.at >= s.a && g.at < s.b).map((g) => ({ k: g.at, page: g.label })))
        .sort((x, y) => x.k - y.k);
      for (const { k, colour, page } of here) {
        let mark;
        if (page) {   // a print page starts here: its number in the gutter, a hairline at the word (no text of its own, so places in the sentence don't move)
          mark = el('span', 'pgbreak');
          mark.dataset.page = page; mark.setAttribute('role', 'img'); mark.setAttribute('aria-label', 'page ' + page);
          if (k === p) mark.classList.add('atstart');   // its rule goes in the gap above the paragraph
        } else {   // spaces (text, so a quote's highlight covers it as it does the words) with the bookmark drawn on them
          mark = el('span', 'textpin', '\u2002\u2009');
          mark.style.color = colour; mark.setAttribute('role', 'img'); mark.setAttribute('aria-label', 'bookmarked here');
        }
        s.node.append(document.createTextNode(m[0].slice(from, k - s.a)), mark);
        from = k - s.a;
      }
      s.node.append(document.createTextNode(m[0].slice(from)));
      s.node.addEventListener('click', () => playFrom(s.a));
      sents.push(s); para.append(s.node);
    }
    if (para.childNodes.length) frag.append(para);
    p = e + 1;
  }
  figsUpTo(z);
  box.replaceChildren(frag);
  shown = { a, z, sents, now: -1 };
  markQuotes();
}
// A picture (read from the device as the passage is drawn) or a table, its name under it; a click
// opens it large (the viewer, a lightbox on a wide screen). A picture arriving moves the text under
// it, so the quotes beside the text are placed again.
// Where the print edition's pages start in the passage: from the EPUB's own list of pages, or
// else found from the page scan (each page's first words looked for in the book's text, once a
// book; the scan's words are machine-read, so a page that can't be placed has no mark).
let pagesFor = null, pageAt = new Map();
function pageBreaks(a, z) {
  const listed = (cur.meta && cur.meta.pages) || [];
  // (a page list's labels can be words: "page 60." is shown as 60)
  const bare = (l) => String(l).replace(/^\s*(?:page|p\.)\s*/i, '').replace(/[.\s]+$/, '');
  if (listed.length) return listed.filter((g) => g.at >= a && g.at < z && g.label).map((g) => ({ at: g.at, label: bare(g.label) }));
  const src = cur.pageSrc;
  if (!src || !src.index) return [];
  if (pagesFor !== cur.book.id) { pagesFor = cur.book.id; pageAt = new Map(); }
  const t = cur.text.text, first = pageOf(src.index, t.slice(Math.max(0, a - 500), a), t.slice(a, a + 400));
  const last = pageOf(src.index, t.slice(Math.max(0, z - 500), z), t.slice(z, z + 400));
  if (first == null || last == null) return [];
  const out = [], scan = src.index.book, wordAt = (c) => { let lo = 0, hi = scan.starts.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (scan.starts[mid] < c) lo = mid + 1; else hi = mid; } return lo; };
  for (let p = first + 1; p <= Math.min(last + 1, src.count - 1); p++) {
    if (!pageAt.has(p)) {
      const w = wordAt(src.index.starts[p]), words = scan.words.slice(Math.max(0, w - 30), w + 30);
      const loc = words.length >= 12 ? locate(cur.text, words, Math.min(30, w)) : null;
      pageAt.set(p, loc && loc.found ? cur.text.starts[Math.min(loc.split, cur.text.starts.length - 1)] : null);
    }
    const at = pageAt.get(p), label = pageLabel(cur.book, src, p);
    if (at != null && at >= a && at < z && label) out.push({ at, label });
  }
  return out;
}
let figUrls = [];
const squash = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
function echoes(line, figs, p) {
  const s = squash(line);
  if (s.length < 4) return false;
  const near = figs.filter(({ f }) => Math.abs(f.at - p) < 600).map(({ f, i }) => (f.cap || '') + figureName(f, i) + (f.rows ? f.rows.flat().join('') : '')).join('');   // the name shown under it too, when it came from the text
  return !!near && squash(near).includes(s);
}
function figureNode(f, i) {
  const fig = el('figure', 'textfig' + (f.kind === 'table' ? ' table' : ''));
  fig.contentEditable = 'false';
  const open = el('button', 'figopen');
  open.type = 'button'; open.setAttribute('aria-label', 'Open ' + figureName(f, i));
  open.addEventListener('click', () => openFigure(i));
  if (f.kind === 'table') open.append(figureTable(f));
  else {
    const book = cur.book.id;
    stored(book, 'img-' + f.img).then((file) => {
      if (!file || !cur || cur.book.id !== book || !fig.isConnected) return;
      const img = el('img'), url = URL.createObjectURL(file);
      figUrls.push(url);
      img.alt = f.cap || ''; img.decoding = 'async';
      img.addEventListener('load', () => { if (shown && fig.isConnected && !editing()) markQuotes(); }, { once: true });
      img.src = url;
      open.append(img);
    });
  }
  fig.append(open);
  if (f.cap || f.kind !== 'table') fig.append(el('figcaption', '', figureName(f, i)));
  return fig;
}
function render() {
  const t = bookTime(), at = guess(t);
  // (near an end it can move, that is: at the book's start or end it is as far as it goes, and is kept)
  if (!shown || (at < shown.a + 400 && shown.a > 0) || (at > shown.z - 800 && shown.z < cur.text.text.length)) build(at);
  let i = shown.sents.findIndex((s) => at < s.b);
  if (i < 0) i = shown.sents.length - 1;
  if (i !== shown.now) {
    shown.sents.forEach((s, k) => { s.node.classList.toggle('read', k < i); s.node.classList.toggle('now', k === i); });
    shown.now = i;
    if (!handScrolled()) {
      const box = $('followText'), top = topOf(shown.sents[i].node);
      box.scrollTo({ top: Math.max(0, top - box.clientHeight * 0.3), behavior: Math.abs(top - box.scrollTop) > box.clientHeight * 2 ? 'auto' : 'smooth' });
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
  // (not offered while that sentence is on screen: there is nowhere to go back to)
  const box = $('followText'), top = node ? topOf(node) : 0, seen = node && top + node.offsetHeight > box.scrollTop && top < box.scrollTop + box.clientHeight;
  back.hidden = !handScrolled() || !!seen;
  if (!back.hidden && node) back.classList.toggle('up', top < box.scrollTop);
}
// How far down the scrolled text a sentence starts. Measured, not offsetTop: paragraphs are
// positioned (for the page numbers), so offsetTop is only the place within its paragraph.
const topOf = (node) => { const box = $('followText'); return (node.getClientRects()[0] || node.getBoundingClientRect()).top - box.getBoundingClientRect().top + box.scrollTop; };
// A wheel or a drag in the text stops it scrolling by itself for a while; Back brings it back.
let handAt = 0;
const handScrolled = () => Date.now() - handAt < 8000;
for (const type of ['wheel', 'touchmove']) $('followText').addEventListener(type, () => { handAt = Date.now(); }, { passive: true });
// Scrolling the quotes beside the text (desk/layout.js) scrolls the text, as one.
export function scrollText(dy) { handAt = Date.now(); $('followText').scrollTop += dy; }
export function scrollTextTo(top) { handAt = Date.now(); $('followText').scrollTo({ top: Math.max(0, top), behavior: calm.matches ? 'auto' : 'smooth' }); }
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
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (shown && following() && !editing()) markQuotes(); });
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
  spots = [];
  read.clear();
  if (window.CSS && CSS.highlights) for (const name of painted) CSS.highlights.delete(name);
  chapterTops = [];
  if (!shown || !shown.sents.length) return;
  const base = box.getBoundingClientRect(), st = box.scrollTop, first = shown.sents[0].a, last = shown.sents[shown.sents.length - 1].b;
  const at = (rect) => ({ x: rect.left - base.left, right: rect.right - base.left, y: rect.top - base.top + st, h: rect.height });
  const layers = new Map(), toned = new Map();   // colour -> [ends of the quotes on each layer]; colour -> quotes so far
  const groups = new Map();   // highlight name -> ranges
  const inView = quoteMarks().map((x) => ({ x, r: quoteRange(x.m, cur.text) })).filter(({ r }) => r && r[1] > first && r[0] < last).sort((p, q) => p.r[0] - q.r[0]);
  for (const { x, r } of inView) {
    const a = charAt(Math.max(r[0], first)), b = charAt(Math.min(r[1], last)), range = document.createRange();
    try { range.setStart(a.node, a.offset); range.setEnd(b.node, b.offset); } catch (e) { continue; }
    // its first and last letters' boxes, not every line's (a long quote has many, and measuring them
    // is most of the cost of drawing a passage with many quotes)
    const letter = (p) => { const k = charAt(p), lr = document.createRange(); lr.setStart(k.node, k.offset); lr.setEnd(k.node, Math.min(k.node.length, k.offset + 1)); return [...lr.getClientRects()].find((q) => q.width > 0); };
    let rects = [letter(Math.max(r[0], first)), letter(Math.min(r[1], last) - 1)];
    if (!rects[0] || !rects[1]) rects = [...range.getClientRects()].filter((q) => q.width > 0);
    if (!rects.length) continue;
    const colour = readerColor(x.s), ends = layers.get(colour) || [];
    // at most LAYERS deep: each layer of each colour is a rule in the page's style, which every element
    // pays for (hundreds, with many quotes overlapping, made every change to the page slow), and a
    // fifth overlap would hardly show deeper anyway; deeper ones share the layer that ends first
    let layer = ends.findIndex((e) => e <= r[0]);
    if (layer < 0 && ends.length < LAYERS) { layer = ends.length; ends.push(0); }
    if (layer < 0) layer = ends.indexOf(Math.min(...ends));
    ends[layer] = r[1]; layers.set(colour, ends);
    // one reader's quotes alternate between two shades, in the order they come, so where one ends and
    // the next begins (quotes side by side) shows
    const tone = toned.get(colour) || 0; toned.set(colour, tone + 1);
    const name = paintName(colour, layer, tone % 2);
    groups.set(name, (groups.get(name) || []).concat(range));
    // its card is level with its bookmark (the word it was made at), or with its start when that is not in the passage
    let top = rects[0].top;
    const key = cur.text.starts[Math.min(keyOf(x.m), cur.text.starts.length - 1)];
    if (key >= first && key < last) {
      const k = charAt(key), kr = document.createRange();
      kr.setStart(k.node, k.offset); kr.setEnd(k.node, Math.min(k.node.length, k.offset + 1));
      const q = kr.getClientRects()[0];
      if (q) top = q.top;
    }
    spots.push({ ...x, colour, top: top - base.top + st, start: r[0] >= first ? at(rects[0]) : null, end: r[1] <= last ? at(rects[rects.length - 1]) : null });
  }
  // each page's rule and number, at the boundary above the line it starts on, from the top of the
  // paragraph (where they are placed from): half a line above the middle of the letter after its
  // mark, or, when the page starts with the paragraph, in the middle of the gap above it
  for (const n of box.querySelectorAll('.pgbreak')) {
    const t = n.nextSibling, para = n.closest('p');
    if (!t || t.nodeType !== 3 || !t.length || !para) continue;
    const lr = document.createRange(); lr.setStart(t, 0); lr.setEnd(t, 1);
    const c = lr.getClientRects()[0], cs = getComputedStyle(para);
    if (!c) continue;
    const top = para.getBoundingClientRect().top, above = para.previousElementSibling;
    const y = !n.classList.contains('atstart') ? c.top + c.height / 2 - parseFloat(cs.lineHeight) / 2 - top
      : above ? (above.getBoundingClientRect().bottom - top) / 2 : -parseFloat(cs.marginBottom) / 2;   // the gap's middle, whatever is above (a heading, a picture)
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
