// Trimming a quote to the sentences wanted, inside its card: in the Bookmarks sheet, or in the
// library's Quotes view (wall.js), which hands over the book's text and its own way of redrawing.

import { easeCard, expanded, renderMarks } from './marks.js';
import { cur } from './player.js';
import { keyOf, placeQuote, requote } from './quotes.js';
import { save, settings } from './state.js';
import { quoteAt, sentencesIn } from './text/quote.js';
import { $, calm, el, icon, toast } from './ui/dom.js';

// The quote being trimmed is shown with some of the book either side. Its
// start and end are character positions: a handle follows the finger word by
// word, and on letting go the edge settles on the nearest sentence boundary
// (unless that is switched off in Settings). Tapping also moves an edge. The
// bookmark point itself always stays inside the quote.
export let trim = null;   // { m, text, host, from, to, sents, anchor, point, pointEnd, a, b, base: [a, b] }
// Stops trimming: any quote, or only bookmark m (when it is being deleted).
export function endTrim(m) { if (trim && (!m || trim.m === m)) trim = null; }
const wordStart = (text, i) => text.starts[Math.min(i, text.starts.length - 1)];
// Where the editor is: how to redraw its card (easing it to its new height), the area it scrolls
// in while an edge is dragged near the top or bottom, and how to scroll that. The Bookmarks sheet
// is the usual one.
export const sheetHost = {
  redraw: () => renderMarks(),
  ease: (id, change, settle) => easeCard(id, change, settle),
  frame: () => $('marksDlg').getBoundingClientRect(),
  scroll: (dy) => { $('marksDlg').scrollTop += dy; },
};
const bare = (str) => str.replace(/^…\s*/, '').replace(/\s*…$/, '');
// A small bookmark shape, drawn inline at the place the button was pressed.
export function pinIcon() {
  const pin = el('span', 'pin'), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '6 3 12 18'); svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M7 4h10v16l-5-4-5 4z');
  svg.append(path); pin.append(svg);
  pin.setAttribute('role', 'img'); pin.setAttribute('aria-label', 'bookmarked here');
  return pin;
}
export function startTrim(m, text = cur.text, host = sheetHost) {
  if (!m.loc && !placeQuote(m, text)) { toast('Quote not found in the text', 'warn'); return; }   // an older bookmark: find its quote first
  const at = wordStart(text, keyOf(m));
  const a = m.trim ? m.trim[0] : at - bare(m.before).length, b = m.trim ? m.trim[1] : at + bare(m.after).length;
  trim = { m, text, host, key: keyOf(m), more: host.context ? [...host.context] : [1, 1], a, b };   // context: sentences shown either side   // key: the word the mark is on, as it is being moved
  layoutTrim();
  host.ease(m.id, host.redraw);
  const card = document.querySelector('.trimming');
  if (card) card.scrollIntoView({ block: 'start', behavior: calm.matches ? 'auto' : 'smooth' });
}
// Works out the sentences in view, and the limits the two edges must respect. In view: the quote,
// and trim.more sentences of the book before and after it (one each to begin with; each + brings
// in MORE).
const MORE = 3, PARA_CAP = 20;
function layoutTrim() {
  const text = trim.text, t = text.text, at = wordStart(text, trim.key);
  trim.point = at;
  trim.pointEnd = at + ((/^\S+/.exec(t.slice(at, at + 80)) || [' '])[0].length);   // end of the word at the point
  // What the capture setting alone would give, for the "As captured" shortcut.
  const q = quoteAt(text, { start: trim.m.loc[0], split: trim.key, end: trim.m.loc[2] }, settings.capture);
  trim.base = [at - bare(q.before).length, at + bare(q.after).length];
  // The whole paragraphs around the quote, reaching further until they hold enough sentences either side.
  const lo = Math.min(trim.a, at), hi = Math.max(trim.b, trim.pointEnd);
  let all, i0, i1;
  for (let reach = 600; ; reach *= 2) {
    all = sentencesIn(t, Math.max(0, lo - reach), Math.min(t.length, hi + reach));
    for (i0 = 0; i0 < all.length - 1 && all[i0].b <= lo;) i0++;
    for (i1 = all.length - 1; i1 > i0 && all[i1].a >= hi;) i1--;
    const before = i0 >= trim.more[0] || lo - reach <= 0, after = all.length - 1 - i1 >= trim.more[1] || hi + reach >= t.length;
    if ((before && after) || reach > 1e6) break;
  }
  const S = trim.sents = all.slice(Math.max(0, i0 - trim.more[0]), i1 + 1 + trim.more[1]);
  trim.earlier = /\S/.test(t.slice(Math.max(0, S[0].a - 2000), S[0].a));
  const rest = /\S/g; rest.lastIndex = S[S.length - 1].b; trim.later = rest.test(t);
  trim.anchor = S.findIndex((x) => at < x.b);
  if (trim.anchor < 0) trim.anchor = S.length - 1;
  // The bookmarked sentence's whole paragraph, for the Paragraph shortcut, though only part of it may be in
  // view: at most PARA_CAP sentences either side of the bookmarked one. A real paragraph is far shorter (one
  // book's: 7 sentences in the middle, 19 at the 99th percentile, 26 at most); a text that lost its paragraph
  // breaks has whole chapters as one.
  const mine = all.filter((x) => x.p === S[trim.anchor].p), k = mine.findIndex((x) => x.a === S[trim.anchor].a);
  const para = mine.slice(Math.max(0, k - PARA_CAP), k + PARA_CAP + 1);
  trim.sentence = [S[trim.anchor].a, S[trim.anchor].b];
  trim.para = [para[0].a, para[para.length - 1].b];
  setTrim(trim.a, trim.b);
}
// The start can be anywhere up to the point, the end anywhere from the end of its word.
function clamp(a, b) {
  const S = trim.sents;
  return [Math.max(S[0].a, Math.min(a, trim.point)), Math.min(S[S.length - 1].b, Math.max(b, trim.pointEnd))];
}
function setTrim(a, b) { [trim.a, trim.b] = clamp(a, b); }
// A dialog can dock the controls outside the scrollable passage. Inline editors
// keep them in the card, where they stick to the edges as it scrolls.
export function trimEditor({ shortcuts, actions } = {}) {
  const S = trim.sents, text = trim.text.text, box = el('div', 'trimmer');
  const presets = el('div', 'presets'), group = el('div', 'seg');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Quote selection');
  presets.append(group);
  const preset = (label, id, range) => {
    const btn = el('button', '', label);
    btn.type = 'button'; btn.id = id;
    btn.addEventListener('click', () => {
      const [a, b] = range();
      // the capture may reach beyond the text on screen: bring that text in first
      if (a < S[0].a || b > S[S.length - 1].b) { trim.a = a; trim.b = b; layoutTrim(); trim.host.redraw(); return; }
      setTrim(a, b); paintTrim();
    });
    group.append(btn);
  };
  preset('Sentence', 'trimSentence', () => trim.sentence);
  preset('Paragraph', 'trimPara', () => trim.para);
  preset('As captured', 'trimBase', () => trim.base);
  if (shortcuts) shortcuts.replaceChildren(presets); else box.append(presets);

  const widen = (label, grow) => {
    const btn = el('button', 'more');
    btn.type = 'button'; btn.setAttribute('aria-label', label); btn.append(icon('M12 5v14M5 12h14'));
    btn.addEventListener('click', () => { grow(); layoutTrim(); trim.host.redraw(); });
    return btn;
  };
  if (trim.earlier) box.append(widen('Show earlier text', () => { trim.more[0] += MORE; }));
  // Every word is its own piece, so the highlight and the handles can follow a finger word by word.
  const passage = el('div', 'passage');
  let p = null, lastPara = -1, pinned = false;
  // The words and their character ranges are kept as numbers too, so redrawing
  // during a drag doesn't re-read hundreds of data attributes.
  const words = passage.words = [];
  S.forEach((x, i) => {
    if (x.p !== lastPara) { p = el('p'); passage.append(p); lastPara = x.p; }
    const sent = el('span', 'sent' + (i === trim.anchor ? ' anchor' : ''));
    sent.dataset.i = i;
    const body = text.slice(x.a, x.b), word = /\S+\s*/g;
    for (let m; (m = word.exec(body));) {
      const a = x.a + m.index, b = a + m[0].trimEnd().length, w = el('span', 'w', m[0]);
      w.dataset.a = a; w.dataset.b = b;
      words.push({ node: w, a, b });
      if (!pinned && a >= trim.point) {
        // The pin must wrap with its word, even when only the icon fits on this line.
        const pair = el('span', 'pinword');
        pair.append(keyPin(passage), w); sent.append(pair);
        pinned = true;
      } else sent.append(w);
    }
    p.append(sent, document.createTextNode(' '));
  });
  holdToDrag(passage);
  passage.addEventListener('click', (e) => {
    if (passage.dataset.justDragged) { delete passage.dataset.justDragged; return; }
    if (e.target.closest('.keypin, .figopen')) return;
    const w = e.target.closest('.w') || (passage.nearest && !e.target.closest('.handle') && passage.nearest(e));
    if (!w) return;
    tapWord(Number(w.dataset.a), Number(w.dataset.b), Number(w.closest('.sent').dataset.i));
    paintTrim();
    if (passage.preview) passage.preview(e);
  });
  if (mouse.matches) withMouse(passage);
  for (const edge of ['start', 'end']) {
    const h = el('span', 'handle ' + edge);
    h.setAttribute('role', 'slider'); h.tabIndex = 0;
    h.setAttribute('aria-label', edge === 'start' ? 'Start of quote' : 'End of quote');
    h.addEventListener('pointerdown', (e) => dragHandle(e, edge, h, passage));
    h.addEventListener('keydown', (e) => {   // arrow keys step an edge by a sentence, or by a word when not snapping
      const step = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : 0;
      if (!step) return;
      e.preventDefault(); stepEdge(edge, step, passage); paintTrim();
    });
    passage.append(h);
  }
  box.append(passage);
  if (trim.later) box.append(widen('Show later text', () => { trim.more[1] += MORE; }));

  const bar = el('div', 'trimbar'), count = el('span', 'count'), buttons = el('div', 'row');
  count.id = 'trimCount';
  count.append(el('span'), el('span', 'sep', ' · '), el('span'));
  const cancel = el('button', '', 'Cancel'), keep = el('button', 'primary', 'Save');
  cancel.addEventListener('click', cancelTrim);
  keep.addEventListener('click', saveTrim);
  buttons.append(cancel, keep); bar.append(count, buttons);
  if (actions) actions.replaceChildren(bar); else box.append(bar);
  return box;
}
// ---------- moving the mark ----------
// A bookmark pressed early or late marks the wrong sentence. Its mark (the bookmark shape in the
// text) can be dragged to another word, or moved word by word with the arrow keys; the quote then
// takes in that word if it was outside it. Where the bookmark was heard is kept as it was.
function keyPin(passage) {
  const pin = pinIcon();
  pin.classList.add('keypin');
  pin.setAttribute('role', 'slider'); pin.tabIndex = 0;
  pin.setAttribute('aria-label', 'Bookmark mark. Drag, or use the arrow keys, to move it to another word');
  pin.addEventListener('pointerdown', (e) => dragPin(e, pin, passage));
  pin.addEventListener('keydown', (e) => {
    const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = passage.words.findIndex((w) => w.a >= trim.point), next = passage.words[Math.max(0, Math.min(passage.words.length - 1, i + step))];
    if (next) { movePin(next); const again = document.querySelector('.trimmer .keypin'); if (again) again.focus(); }
  });
  return pin;
}
// The word whose index in the book text starts at character `a`.
function wordIndex(a) {
  const starts = trim.text.starts;
  let lo = 0, hi = starts.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (starts[mid] < a) lo = mid + 1; else hi = mid; }
  return lo;
}
// Puts the mark on word w ({ a, b, node }), widening the quote to take it in: to its whole sentence
// when the ends settle on sentences, or to the word itself.
function movePin(w) {
  const s = trim.sents.find((x) => w.a >= x.a && w.a < x.b);
  trim.key = wordIndex(w.a);
  if (w.a < trim.a) trim.a = settings.trimSnap && s ? s.a : w.a;
  if (w.b > trim.b) trim.b = settings.trimSnap && s ? s.b : w.b;
  layoutTrim();
  trim.host.redraw();
}
// The word spans include trailing whitespace. Use just their ink for the handles and pin.
function letters(w, range = document.createRange()) {
  const t = w.node.firstChild;
  range.setStart(t, 0); range.setEnd(t, w.b - w.a);
  return range.getClientRects();
}

// A pin goes in a gap between words. Measure the letters without their trailing
// spaces once per drag. All coordinates stay relative to the passage as it scrolls.
function pinLines(passage, pin) {
  const box = passage.getBoundingClientRect(), origin = pin.getBoundingClientRect();
  const lines = [], range = document.createRange(), marked = pin.nextElementSibling;
  let line, home, right;
  for (const word of passage.words) {
    const rects = letters(word, range), r = rects[0];
    if (!r) continue;
    const y = r.top + r.height / 2 - box.top;
    const first = !line || Math.abs(y - line.y) > r.height / 2;
    if (first) { line = { y, gaps: [] }; lines.push(line); }
    const own = word.node === marked;
    const x = own ? origin.left + origin.width / 2 : first ? r.left - 2 : (right + r.left) / 2;
    const gap = { word, x: x - box.left, line };
    line.gaps.push(gap);
    if (own) home = gap;
    right = rects[rects.length - 1].right;
  }
  return { lines, home };
}

// Hold the last stop until the pointer reaches the next gap, in either direction.
// Crossing a line starts fresh at its closest gap, with a small dead zone between lines.
function pinGap(lines, current, x, y) {
  const slack = 3;
  let line = current.line;
  for (const row of lines) {
    if (Math.abs(row.y - y) < Math.abs(line.y - y)) line = row;
    if (row.y >= y) break;
  }
  if (Math.abs(line.y - y) + 2 * slack < Math.abs(current.line.y - y)) {
    return line.gaps.reduce((a, b) => Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a);
  }
  // Only consider stops the pointer has reached, allowing a few pixels of tolerance.
  const left = Math.min(current.x, x - slack), right = Math.max(current.x, x + slack);
  let best = current;
  for (const gap of current.line.gaps) {
    if (gap.x >= left && gap.x <= right && Math.abs(gap.x - x) < Math.abs(best.x - x)) best = gap;
  }
  return best;
}

function dragPin(e, pin, passage) {
  if (e.button !== 0 || !e.isPrimary) return;
  e.preventDefault(); e.stopPropagation();
  const { lines, home } = pinLines(passage, pin);
  if (!home) return;
  pin.setPointerCapture(e.pointerId);
  const ghost = pinIcon();
  ghost.classList.add('pinghost');
  ghost.setAttribute('aria-hidden', 'true');
  passage.append(ghost); passage.classList.add('pinning'); document.documentElement.classList.add('grabbing');
  let target = home, frame = 0, latest = e;
  const place = (gap) => {
    // A wrap should never send the pin flying across the intervening text.
    ghost.classList.toggle('glide', gap.line === target.line);
    ghost.style.transform = 'translate(' + gap.x + 'px, ' + gap.line.y + 'px)';
    target = gap;
  };
  place(home);
  const follow = () => {
    frame = 0;
    const r = passage.getBoundingClientRect();
    const gap = pinGap(lines, target, latest.clientX - r.left, latest.clientY - r.top - (e.pointerType === 'touch' ? 28 : 0));
    if (gap !== target) place(gap);
  };
  const move = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    if (latest === e && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return;
    latest = ev;
    if (!frame) frame = requestAnimationFrame(follow);
  };
  const stop = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    pin.removeEventListener('pointermove', move); pin.removeEventListener('pointerup', stop);
    pin.removeEventListener('pointercancel', stop); pin.removeEventListener('lostpointercapture', stop);
    if (frame) cancelAnimationFrame(frame);
    if (ev.type === 'pointerup' && latest !== e) { latest = ev; follow(); }
    ghost.remove(); passage.classList.remove('pinning'); document.documentElement.classList.remove('grabbing');
    passage.dataset.justDragged = '1';   // the click that ends the drag is not a tap on a word
    setTimeout(() => { delete passage.dataset.justDragged; }, 400);
    if (ev.type === 'pointerup' && target !== home && trim && passage.isConnected) movePin(target.word);
  };
  pin.addEventListener('pointermove', move); pin.addEventListener('pointerup', stop);
  pin.addEventListener('pointercancel', stop); pin.addEventListener('lostpointercapture', stop);
}

// ---------- with a mouse ----------
// No hover on a phone, so this is for a mouse or trackpad only. The handles show as scissors
// when the pointer comes near an edge, and pointing at the text shows what a click there would
// do: the words it would add lightly marked, with a + where the quote would then begin or end;
// the words it would cut faded, with the scissors where it would be cut.
const mouse = window.matchMedia('(hover: hover) and (pointer: fine)');
const PLUS = 'M12 6v12M6 12h12', SCISSORS = 'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8.1 8.1L20 20M8.1 15.9L20 4';
function withMouse(passage) {
  passage.classList.add('mouse');
  const hint = el('span', 'trimhint');
  hint.setAttribute('aria-hidden', 'true');
  passage.append(hint);
  let shown = '', spots = null, wide = 0, tall = 0;
  // The word nearest the pointer, so there are no gaps: between lines, paragraphs and sentences
  // the pointer still points at a word, the one on the nearest line, nearest along it. Where the
  // words sit is measured once (relative to the passage, so scrolling doesn't change it).
  const measure = (box) => {
    wide = box.width; tall = box.height;
    spots = passage.words.map((x) => { const r = x.node.getBoundingClientRect(); return { x, l: r.left - box.left, r: r.right - box.left, t: r.top - box.top, b: r.bottom - box.top }; });
  };
  passage.nearest = (e) => {
    const box = passage.getBoundingClientRect();
    if (!spots || Math.abs(box.width - wide) > 0.5 || Math.abs(box.height - tall) > 0.5) measure(box);
    const px = e.clientX - box.left, py = e.clientY - box.top;
    let best = null, score = Infinity;
    for (const s of spots) {
      const dy = Math.max(0, s.t - py, py - s.b), dx = Math.max(0, s.l - px, px - s.r), v = dy * 10000 + dx;
      if (v < score) { score = v; best = s; if (!v) break; }
    }
    return best && best.x.node;
  };
  const clear = () => {
    for (const w of passage.words) if (w.node.classList.contains('add') || w.node.classList.contains('cut')) w.node.classList.remove('add', 'cut');
    hint.classList.remove('on'); shown = '';
  };
  const near = (e) => {
    for (const h of passage.querySelectorAll('.handle')) {
      const r = h.getBoundingClientRect(), dx = Math.max(0, Math.abs(e.clientX - (r.left + r.width / 2)) - 6), dy = Math.max(0, r.top - e.clientY, e.clientY - r.bottom);
      h.classList.toggle('near', Math.hypot(dx, dy) < 44);
    }
  };
  passage.preview = (e) => {
    if (passage.classList.contains('pinning')) return;
    if (!trim || passage.querySelector('.handle.dragging')) { clear(); return; }
    near(e);
    if (e.target.closest && e.target.closest('.handle, .keypin, .figopen')) { clear(); return; }
    const w = passage.nearest(e);
    if (!w) { clear(); return; }
    const [a, b] = tapped(Number(w.dataset.a), Number(w.dataset.b), Number(w.closest('.sent').dataset.i));
    const key = a + ' ' + b + ' ' + trim.a + ' ' + trim.b;
    if (key === shown) return;
    clear(); shown = key;
    if (a === trim.a && b === trim.b) return;
    let first = null, last = null, adds = false;
    for (const x of passage.words) {
      const now = x.a >= trim.a && x.b <= trim.b, then = x.a >= a && x.b <= b;
      if (now !== then) { x.node.classList.add(then ? 'add' : 'cut'); adds = adds || then; }
      if (then) { first = first || x; last = x; }
    }
    if (!first) return;
    // The mark sits at the edge that moves: before the new first word, or after the new last one.
    const atStart = a !== trim.a, x = atStart ? first : last, box = passage.getBoundingClientRect();
    const rects = letters(x), line = atStart ? rects[0] : rects[rects.length - 1];
    if (!line) return;
    hint.replaceChildren(icon(adds ? PLUS : SCISSORS));
    hint.classList.toggle('cutting', !adds);
    // like a handle's knob: above the line where the quote would start, below it where it would end
    hint.style.transform = 'translate(' + ((atStart ? line.left : line.right) - box.left) + 'px, ' + ((atStart ? line.top - 9 : line.bottom + 9) - box.top) + 'px)';
    hint.classList.add('on');
  };
  passage.addEventListener('mousemove', passage.preview);
  passage.addEventListener('mouseleave', () => { clear(); for (const h of passage.querySelectorAll('.handle')) h.classList.remove('near'); });
}

// The sentence boundaries an edge may rest on: starts up to the bookmarked
// sentence for the start, ends from it onward for the end.
const sentenceStops = (edge) => (edge === 'start' ? trim.sents.slice(0, trim.anchor + 1).map((x) => x.a) : trim.sents.slice(trim.anchor).map((x) => x.b));
const nearest = (stops, value) => stops.reduce((best, x) => (Math.abs(x - value) < Math.abs(best - value) ? x : best), stops[0]);
function snapEdge(edge) {
  if (edge === 'start') setTrim(nearest(sentenceStops('start'), trim.a), trim.b); else setTrim(trim.a, nearest(sentenceStops('end'), trim.b));
}
function stepEdge(edge, step, passage) {
  const stops = settings.trimSnap ? sentenceStops(edge) : passage.words.map((w) => (edge === 'start' ? w.a : w.b));
  const at = stops.indexOf(nearest(stops, edge === 'start' ? trim.a : trim.b));
  const next = stops[Math.max(0, Math.min(stops.length - 1, at + step))];
  if (edge === 'start') setTrim(next, trim.b); else setTrim(trim.a, next);
}
// A tap before the bookmark point moves the start, after it the end. A tap on
// the bookmarked sentence (or word) pulls the end in to it, and tapped again
// pulls the start in. tapped() is where the edges would then be (shown on hover
// with a mouse); tapWord() moves them there.
function tapped(a, b, sentence) {
  if (settings.trimSnap) {
    const S = trim.sents, here = S[trim.anchor];
    if (sentence < trim.anchor) return clamp(S[sentence].a, trim.b);
    if (sentence > trim.anchor) return clamp(trim.a, S[sentence].b);
    return trim.b > here.b ? clamp(trim.a, here.b) : clamp(here.a, trim.b);
  }
  if (a < trim.point) return clamp(a, trim.b);
  if (b > trim.pointEnd) return clamp(trim.a, b);
  return trim.b > trim.pointEnd ? clamp(trim.a, trim.pointEnd) : clamp(trim.point, trim.b);
}
function tapWord(a, b, sentence) { [trim.a, trim.b] = tapped(a, b, sentence); }
// Updates the highlight, handles, count and shortcuts without rebuilding the
// card, so a drag in progress is not interrupted.
export function paintTrim() {
  const passage = document.querySelector('.trimmer .passage');
  if (!trim || !passage) return;
  let first = null, last = null, words = 0;
  for (const w of passage.words) {
    const on = w.a >= trim.a && w.b <= trim.b;
    if (w.node.classList.contains('in') !== on) w.node.classList.toggle('in', on);
    if (on) { words++; first = first || w; last = w; }
  }
  if (first) {
    // measured on the letters alone, so the end handle sits right after the last one
    const box = passage.getBoundingClientRect();
    const head = letters(first)[0], tails = letters(last), tail = tails[tails.length - 1];
    const place = (h, x, rect) => {
      h.style.transform = 'translate(' + (x - box.left) + 'px, ' + (rect.top - box.top) + 'px)';
      if (h.style.height !== rect.height + 'px') h.style.height = rect.height + 'px';
    };
    if (head && tail) { place(passage.querySelector('.handle.start'), head.left, head); place(passage.querySelector('.handle.end'), tail.right, tail); }
  }
  const n = trim.sents.filter((x) => x.b > trim.a && x.a < trim.b).length;
  const count = $('trimCount');
  count.firstElementChild.textContent = n + (n === 1 ? ' sentence' : ' sentences');
  count.lastElementChild.textContent = words + (words === 1 ? ' word' : ' words');
  const is = (r) => trim.a === r[0] && trim.b === r[1];
  $('trimSentence').setAttribute('aria-pressed', String(is(trim.sentence)));
  $('trimPara').setAttribute('aria-pressed', String(is(trim.para) && !is(trim.sentence)));
  $('trimBase').setAttribute('aria-pressed', String(is(trim.base) && !is(trim.sentence) && !is(trim.para)));
}
window.addEventListener('resize', () => { if (trim) paintTrim(); });
// Moving an edge by dragging. Used by the handles, and by pressing and
// holding anywhere in the text. The edge follows the word under the finger;
// held near the top or bottom of the sheet the list keeps scrolling; on
// letting go the edge settles on a sentence boundary (if snapping is on).
// Finger movements are only noted as they arrive; the work happens once per
// frame, however often the screen reports touches (120 Hz screens send twice
// as many as there are frames to draw at 60).
function beginDrag(edge, passage, x, y, offsetY) {
  const host = trim.host;
  let at = { x, y }, moved = false, raf = 0, prev = 0;
  const follow = () => {
    const w = document.elementsFromPoint(at.x, at.y + offsetY).find((n) => n.classList && n.classList.contains('w') && passage.contains(n));
    if (!w) return;
    const a = trim.a, b = trim.b, box = w.getBoundingClientRect(), pastMiddle = at.x > box.left + box.width / 2;
    // the start goes before the word under the finger, or after it once past its middle; the end likewise
    if (edge === 'start') setTrim(pastMiddle ? Number(w.dataset.b) + 1 : Number(w.dataset.a), b);
    else setTrim(a, pastMiddle ? Number(w.dataset.b) : Number(w.dataset.a) - 1);
    if (trim.a !== a || trim.b !== b) paintTrim();
  };
  const tick = (now) => {
    // Near the top or bottom of the sheet (or page), the list creeps along (about 600 px a second).
    const frame = host.frame(), dt = prev ? Math.min(50, now - prev) : 16;
    prev = now;
    const dir = at.y < frame.top + 90 ? -1 : at.y > frame.bottom - 110 ? 1 : 0;
    if (dir) { host.scroll(dir * 0.6 * dt); moved = true; }
    if (moved) { moved = false; follow(); }
    raf = requestAnimationFrame(tick);
  };
  passage.querySelector('.handle.' + edge).classList.add('dragging');
  document.documentElement.classList.add('grabbing');   // the hand stays closed wherever the pointer goes
  follow();
  raf = requestAnimationFrame(tick);
  return {
    move(nx, ny) { at = { x: nx, y: ny }; moved = true; },
    end() {
      cancelAnimationFrame(raf);
      if (moved) follow();
      const handle = passage.querySelector('.handle.' + edge);
      if (handle) handle.classList.remove('dragging');
      document.documentElement.classList.remove('grabbing');
      if (settings.trimSnap && trim) { passage.classList.add('settling'); snapEdge(edge); paintTrim(); setTimeout(() => passage.classList.remove('settling'), 220); }
    },
  };
}
function dragHandle(e, edge, handle, passage) {
  e.preventDefault();
  handle.setPointerCapture(e.pointerId);
  const rect = handle.getBoundingClientRect();
  const drag = beginDrag(edge, passage, e.clientX, e.clientY, rect.top + rect.height / 2 - e.clientY);   // offset: finger to the middle of the line
  const move = (ev) => drag.move(ev.clientX, ev.clientY);
  const stop = () => {
    handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', stop); handle.removeEventListener('pointercancel', stop);
    drag.end();
  };
  handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', stop); handle.addEventListener('pointercancel', stop);
}
// Press and hold on the text to pick up the nearer edge from anywhere: the
// start if the finger is before the bookmark point, the end if after. A touch
// that moves straight away is a scroll and is left alone, so the two don't clash.
const HOLD_MS = 280;
function holdToDrag(passage) {
  let hold = null;
  const cancel = () => { if (hold) { clearTimeout(hold.timer); if (hold.drag) hold.drag.end(); hold = null; } };
  passage.addEventListener('touchstart', (e) => {
    cancel();
    const w = e.target.closest && e.target.closest('.w');
    if (!w || e.touches.length !== 1 || e.target.closest('.keypin')) return;
    const t = e.touches[0];
    hold = { x: t.clientX, y: t.clientY, drag: null };
    hold.timer = setTimeout(() => {
      if (!hold || !trim) return;
      const edge = Number(w.dataset.a) < trim.point ? 'start' : 'end';
      hold.drag = beginDrag(edge, passage, hold.x, hold.y, 0);
      passage.dataset.justDragged = '1';      // the tap that ends this press must not also count as a tap
    }, HOLD_MS);
  }, { passive: true });
  passage.addEventListener('touchmove', (e) => {
    if (!hold) return;
    const t = e.touches[0];
    if (hold.drag) { if (e.cancelable) e.preventDefault(); hold.drag.move(t.clientX, t.clientY); return; }
    if (Math.abs(t.clientX - hold.x) > 8 || Math.abs(t.clientY - hold.y) > 8) cancel();   // moved before the hold took: scrolling
    else { hold.x = t.clientX; hold.y = t.clientY; }
  }, { passive: false });
  passage.addEventListener('touchend', cancel);
  passage.addEventListener('touchcancel', cancel);
}
// Leaving the editor, as its Cancel and Save buttons do (the desk's card has its own: desk/layout.js).
export function cancelTrim() { if (!trim) return; const { m, host } = trim; host.ease(m.id, () => { trim = null; host.redraw(); }, true); }
export function saveTrim() {
  if (!trim) return;
  const { m, text, host } = trim;
  if (trim.key !== m.loc[1]) m.pin = trim.key; else delete m.pin;   // the mark, moved by hand or not
  // Back at what the capture setting gives: no need to remember a custom trim.
  if (trim.a === trim.base[0] && trim.b === trim.base[1]) delete m.trim; else m.trim = [trim.a, trim.b];
  host.ease(m.id, () => {
    trim = null;
    requote(m, text);
    expanded.add(m.id);
    save(true); host.redraw();
  }, true);
  toast('Quote trimmed');
}
$('marksDlg').addEventListener('close', () => { if (trim && trim.host === sheetHost) trim = null; });
