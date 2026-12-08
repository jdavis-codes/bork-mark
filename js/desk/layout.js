// A wide screen's player, the listening desk: the contents on the left, the book's quotes on the right
// (all of them, in order, with a line where the reading is now), bookmarks marked on the timeline.
// The text in the middle is follow.js; the layout itself is CSS (html.desk in index.html).

import { coverUrl, hueOf } from '../library.js';
import { chapterAt, chapterOutline, cur, play, seek } from '../player.js';
import { splitAfter, splitBefore } from '../marks.js';
import { shareText } from '../quotes.js';
import { pinIcon } from '../trim.js';
import { openEdit } from '../wall.js';
import { $, audio, bookTime, calm, el, fmt, icon, setAttr, setText, toast } from '../ui/dom.js';

const wide = window.matchMedia('(min-width: 1000px) and (min-height: 560px)');
const GLYPH = {
  play: 'M7 5v14l11-7z',
  trim: 'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8.1 8.1L20 20M8.1 15.9L20 4',
  copy: 'M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
};
const chaptersOf = (b) => (b.chapters && b.chapters.length ? b.chapters : [{ start: 0, title: '' }]);

// ---------- on and off ----------
let mine = null, drawn = '';   // the cur drawn for, and what the quotes were drawn from (redrawn when it changes)
export const atDesk = () => !!(wide.matches && cur && !$('player').hidden);
function sync() {
  const on = atDesk();
  document.documentElement.classList.toggle('desk', on);
  if (!on) return;
  const bar = Math.round($('deskBar').getBoundingClientRect().height);   // the panels (panels.js) stop above it
  if (bar && document.documentElement.style.getPropertyValue('--deskbar') !== bar + 'px') document.documentElement.style.setProperty('--deskbar', bar + 'px');
  if (cur !== mine) { mine = cur; drawn = ''; chap = -1; nowAt = -1; drawBook(); }
  const sig = signature();
  if (sig !== drawn) { drawn = sig; drawContents(); drawQuotes(); chap = -1; nowAt = -1; }
  tick();
}
wide.addEventListener('change', sync);
audio.addEventListener('timeupdate', () => { if (atDesk()) tick(); else if (document.documentElement.classList.contains('desk')) sync(); });
setInterval(sync, 1000);   // bookmarks added or changed, the others' arriving
// Opening and closing the player: at once, before it is drawn (a mutation is handled before the paint),
// so the phone's layout never shows first.
new MutationObserver(sync).observe($('player'), { attributes: true, attributeFilter: ['hidden'] });

// Everything the quotes and the contents are drawn from: when this changes they are drawn again.
const allMarks = () => {
  const b = cur.book, list = b.marks.map((m) => ({ m, mine: true }));
  for (const s of cur.shared || []) for (const m of s.marks || []) list.push({ m, mine: false, who: m.who || (s.who && s.who.name) || 'Someone' });
  return list.sort((x, y) => x.m.t - y.m.t);
};
const signature = () => allMarks().map(({ m }) => [m.id, m.status, m.edited || 0, m.note ? m.note.length : 0, (m.before || '').length + (m.after || '').length].join(':')).join('|') + '#' + chaptersOf(cur.book).length;

// ---------- the book and its contents ----------
function drawBook() {
  const b = cur.book, img = $('deskCover');
  img.removeAttribute('src'); img.style.setProperty('--hue', hueOf(b));
  coverUrl(b).then((u) => { if (u && cur && cur.book === b) img.src = u; });
  setText($('deskTitle'), b.title || '');
  setText($('deskAuthor'), b.author || '');
}
$('deskNow').addEventListener('click', () => $('infoBtn').click());   // what is playing, in the bar: About this book
// Each chapter, with a bookmark for each of one's own bookmarks in it (three at most, then a number);
// the one being read is lit. A click plays from its start.
function drawContents() {
  const b = cur.book, ch = chaptersOf(b), places = ch.length > 1 ? chapterOutline(b) : [], ol = $('deskContents');
  ol.textContent = '';
  ch.forEach((c, i) => {
    const end = i + 1 < ch.length ? ch[i + 1].start : b.duration, n = b.marks.filter((m) => m.t >= c.start && m.t < end).length;
    const btn = el('button'), marks = el('span', 'marks');
    btn.type = 'button';
    for (let k = 0; k < Math.min(n, 3); k++) { const p = pinIcon(); p.removeAttribute('role'); p.removeAttribute('aria-label'); marks.append(p); }
    if (n > 3) marks.append(el('small', '', String(n)));
    btn.append(el('span', 'num', String(i + 1)), el('span', 'name', c.title || (ch.length > 1 ? 'Chapter ' + (i + 1) : b.title)), marks);
    btn.setAttribute('aria-label', (c.title || 'Chapter ' + (i + 1)) + ', ' + fmt(c.start) + (n ? ', ' + n + (n === 1 ? ' bookmark' : ' bookmarks') : ''));
    btn.addEventListener('click', () => seek(c.start));
    if (places[i] && places[i].missing) ol.append(el('li', 'part', places[i].parent));
    const li = el('li', places[i] && places[i].depth ? 'sub' : ''); li.append(btn); ol.append(li);
  });
}

// ---------- the quotes ----------
let cards = [];   // { t, node } in order
const now = el('div', 'desknow');
function drawQuotes() {
  const box = $('deskQuotes'), list = allMarks();
  box.textContent = ''; cards = [];
  setText($('deskCount'), list.length ? String(list.length) : '');
  if (!list.length) { box.append(el('p', 'muted small', 'Bookmarks you make show here, in the book’s order, beside the text they quote.')); return; }
  for (const x of list) { const node = card(x); cards.push({ t: x.m.t, node }); box.append(node); }
}
function card({ m, mine: own, who }) {
  const box = el('article', 'deskcard' + (own ? '' : ' theirs')), top = el('div', 'deskcardtop'), c = chapterAt(cur.book, m.t);
  const label = el('span');
  if (own) label.textContent = 'Your bookmark · ' + fmt(m.t);
  else label.append(el('span', 'who', who), document.createTextNode(' · ' + fmt(m.t)));
  label.title = c.count > 1 ? c.title : '';
  const go = el('button', 'deskplay');
  go.type = 'button'; go.setAttribute('aria-label', 'Play from just before ' + fmt(m.t)); go.append(icon(GLYPH.play));
  go.addEventListener('click', () => { delete m.fresh; seek(m.t - 30); play(); });
  top.append(label, go);
  box.append(top);
  if (m.status === 'done') {
    const q = el('p', 'quote clamped'), [lead, start] = splitBefore(m.before || ''), [end, rest] = splitAfter(m.after || '');
    q.append(document.createTextNode(lead), el('span', 'pinned', start), pinIcon(), el('span', 'pinned', end), document.createTextNode(rest));
    q.addEventListener('click', () => q.classList.toggle('clamped'));
    box.append(q);
  } else if (m.transcript) box.append(el('p', 'quote heard clamped', '“' + m.transcript + '”'));
  else box.append(el('p', 'muted small', m.status === 'pending' || m.status === 'working' ? 'Finding the quote…' : 'Not in the book text.'));
  if (m.note) box.append(el('p', 'marknote', m.note));
  const acts = el('div', 'acts');
  if (own && m.status === 'done' && cur.text && m.loc) {
    const cut = el('button'); cut.type = 'button'; cut.setAttribute('aria-label', 'Trim quote'); cut.title = 'Trim quote'; cut.append(icon(GLYPH.trim));
    cut.addEventListener('click', () => openEdit(cur.book, m, cur.text));
    acts.append(cut);
  }
  if (m.status === 'done' || m.transcript) {
    const copy = el('button'); copy.type = 'button'; copy.setAttribute('aria-label', 'Copy quote'); copy.title = 'Copy quote'; copy.append(icon(GLYPH.copy));
    copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(shareText(cur.book, m)); delete m.fresh; toast('Copied'); } catch (e) { toast('Copy failed', 'warn'); } });
    acts.append(copy);
  }
  if (acts.childNodes.length) box.append(acts);
  return box;
}
// A wheel or a drag in the quotes stops them following the reading for a while; Back to now brings it back.
let handAt = 0;
const handScrolled = () => Date.now() - handAt < 8000;
for (const type of ['wheel', 'touchmove']) $('deskQuotes').addEventListener(type, () => { handAt = Date.now(); }, { passive: true });
$('deskBack').addEventListener('click', () => { handAt = 0; nowAt = -1; tick(); });

// ---------- as the reading moves ----------
let chap = -1, nowAt = -1;   // the chapter lit, and where the now line was put (the index of the card after it)
// How far along the chapter is, for the timeline's line under the handle (see #deskTicks in index.html).
function fill() {
  const f = $('scrub').style.getPropertyValue('--f');
  if ($('deskTicks').style.getPropertyValue('--f') !== f) $('deskTicks').style.setProperty('--f', f);
}
document.addEventListener('input', (e) => { if (e.target.id === 'scrub' && atDesk()) fill(); });   // after dom.js has set the slider's own
function tick() {
  const b = cur.book, t = bookTime() || b.position || 0, c = chapterAt(b, t);
  fill();
  // the contents: the chapter being read lit, and kept in view
  if (c.i !== chap) {
    chap = c.i;
    const buttons = $('deskContents').querySelectorAll('button');
    buttons.forEach((x, i) => setAttr(x, 'aria-current', String(i === c.i)));
    if (buttons[c.i]) buttons[c.i].scrollIntoView({ block: 'nearest', behavior: calm.matches ? 'auto' : 'smooth' });
    drawTicks(c);
  }
  // the quotes: the now line between those passed and those to come, the nearest of each lit
  let i = cards.findIndex((x) => x.t > t);
  if (i < 0) i = cards.length;
  setText(now, 'Now · ' + fmt(t));
  if (i !== nowAt) {
    nowAt = i;
    const box = $('deskQuotes');
    if (cards.length) box.insertBefore(now, i < cards.length ? cards[i].node : null);
    cards.forEach((x, k) => {
      x.node.classList.toggle('past', k < i);
      x.node.classList.toggle('near', (k === i - 1 && t - x.t < 180) || (k === i && x.t - t < 180));
    });
    if (!handScrolled() && cards.length) box.scrollTo({ top: Math.max(0, now.offsetTop - box.clientHeight * 0.35), behavior: calm.matches ? 'auto' : 'smooth' });
  }
  $('deskBack').hidden = !handScrolled() || !cards.length;
}
// The bookmarks in the chapter being read, as ticks on its timeline: one's own in ink, the others' in theirs.
function drawTicks(c) {
  const box = $('deskTicks'), len = Math.max(1, c.end - c.start);
  box.textContent = '';
  for (const { m, mine: own } of allMarks()) {
    if (m.t < c.start || m.t >= c.end) continue;
    const i = el('i', own ? '' : 'theirs');
    i.style.setProperty('--x', ((m.t - c.start) / len).toFixed(4));
    box.append(i);
  }
}
