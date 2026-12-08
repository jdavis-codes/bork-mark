// A wide screen's player, the listening desk: the contents on the left, the book's quotes on the right,
// bookmarks and pictures marked on the timeline. With the text showing (follow.js) the quotes are its
// margin: a card beside each quote in the passage, scrolling with it. Without, they are a list in the
// book's order with a line where the reading is now. The layout itself is CSS (html.desk in index.html).

import { coverUrl, hueOf } from '../library.js';
import { chapterAt, chapterOutline, cur, play, seek } from '../player.js';
import { avatar, splitAfter, splitBefore } from '../marks.js';
import { quoteRange, shareText } from '../quotes.js';
import { estimateTime } from '../figures.js';
import { editInText, editTop, passageRange, quoteMarks, quoteSpots, readerColor, scrollText, selectQuote, selectedQuote } from '../follow.js';
import { cancelTrim, pinIcon, saveTrim } from '../trim.js';
import { openEdit } from '../wall.js';
import { $, audio, bookTime, calm, el, fmt, icon, setAttr, setText, toast } from '../ui/dom.js';

const wide = window.matchMedia('(min-width: 1000px) and (min-height: 560px)');
const GLYPH = {
  play: 'M7 5v14l11-7z',
  trim: 'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8.1 8.1L20 20M8.1 15.9L20 4',
  copy: 'M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  picture: 'M4 5h16v14H4zM4 16l4.5-4.5 4 4 3-3L20 17',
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
  const sig = signature() + (inMargin() ? '#margin' : '#list');
  if (sig !== drawn) { drawn = sig; drawContents(); if (inMargin()) drawMargin(); else drawQuotes(); chap = -1; nowAt = -1; }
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
    btn.type = 'button'; marks.dataset.n = n;
    btn.append(el('span', 'num', String(i + 1)), el('span', 'name', c.title || (ch.length > 1 ? 'Chapter ' + (i + 1) : b.title)), marks);
    btn.setAttribute('aria-label', (c.title || 'Chapter ' + (i + 1)) + ', ' + fmt(c.start) + (n ? ', ' + n + (n === 1 ? ' bookmark' : ' bookmarks') : ''));
    btn.addEventListener('click', () => seek(c.start));
    if (places[i] && places[i].missing) ol.append(el('li', 'part', places[i].parent));
    const li = el('li', places[i] && places[i].depth ? 'sub' : ''); li.append(btn); ol.append(li);
  });
  fitMarks();
}
// A bookmark for each of a chapter's bookmarks, as many as fit between its name and the edge, the
// rest as +N. Again whenever the column changes width.
const PIN_W = 9;   // a bookmark and the gap after it
function fitMarks() {
  for (const btn of $('deskContents').querySelectorAll('button')) {
    const marks = btn.querySelector('.marks'), name = btn.querySelector('.name'), n = Number(marks.dataset.n);
    marks.replaceChildren();
    if (!n) continue;
    const pin = () => { const p = pinIcon(); p.removeAttribute('role'); p.removeAttribute('aria-label'); return p; };
    // the room after the name's own text (not after the space the grid gave it), less the padding and a gap
    const r = document.createRange();
    r.selectNodeContents(name);
    const room = btn.getBoundingClientRect().right - 8 - r.getBoundingClientRect().right - 10;
    let fit = Math.max(1, Math.floor(room / PIN_W));
    if (fit < n) fit = Math.max(1, Math.floor((room - 22) / PIN_W));   // leave room for +N
    for (let k = 0; k < Math.min(n, fit); k++) marks.append(pin());
    if (n > fit) marks.append(el('small', '', '+' + (n - fit)));
  }
}
new ResizeObserver(() => { if (atDesk()) fitMarks(); }).observe($('deskContents'));

// ---------- the quotes, as the text's margin ----------
// A card beside each quote in the passage, level with its start, pushed down where they would meet,
// and scrolled with the text (a wheel over them scrolls the text). Above and below, how many quotes
// are earlier and later in the book; a click goes to the nearest.
const inMargin = () => document.documentElement.classList.contains('follow');
document.addEventListener('followquotes', () => { if (atDesk() && inMargin()) drawMargin(); });
$('followText').addEventListener('scroll', () => { if (inMargin()) $('deskQuotes').scrollTop = $('followText').scrollTop; }, { passive: true });
$('deskQuotes').addEventListener('wheel', (e) => { if (!inMargin()) return; e.preventDefault(); scrollText(e.deltaY); }, { passive: false });
function drawMargin() {
  const box = $('deskQuotes'), text = $('followText'), inner = el('div', 'deskmargin');
  box.classList.add('margin');
  box.replaceChildren(inner);
  cards = [];
  const off = text.getBoundingClientRect().top - box.getBoundingClientRect().top;
  let floor = 0;
  for (const x of [...quoteSpots()].sort((a, b) => a.top - b.top)) {
    const c = callout(x), top = Math.max(x.top + off, floor);
    if (x.m.id === selectedQuote()) c.classList.add('picked');
    inner.append(c);
    c.style.top = top + 'px';
    floor = top + c.offsetHeight + 10;
  }
  inner.style.height = Math.max(text.scrollHeight, floor) + 'px';
  box.scrollTop = text.scrollTop;
  // the quotes outside the passage, as a way to them
  const range = passageRange(), outside = el('span', 'deskmore');
  if (range && cur.text) {
    const around = quoteMarks().map((x) => ({ x, r: quoteRange(x.m, cur.text) })).filter((y) => y.r);
    const before = around.filter((y) => y.r[1] <= range[0]).sort((a, b) => b.x.m.t - a.x.m.t), after = around.filter((y) => y.r[0] >= range[1]).sort((a, b) => a.x.m.t - b.x.m.t);
    const chip = (list, up) => {
      if (!list.length) return;
      const b = el('button', 'deskchip');
      b.type = 'button'; b.append(el('span', '', up ? '↑' : '↓'), document.createTextNode(' ' + list.length + (up ? ' earlier' : ' later')));
      b.setAttribute('aria-label', 'Go to the ' + (up ? 'previous' : 'next') + ' quote, of ' + list.length + (up ? ' earlier' : ' later'));
      b.addEventListener('click', () => seek(list[0].x.m.t - 3));
      outside.append(b);
    };
    chip(before, true); chip(after, false);
  }
  $('deskCount').replaceChildren(outside);
}
// While a quote is trimmed in the text (follow.js), its card alone, level with it, with the editor's
// count and Cancel and Save on its right.
document.addEventListener('followedit', (e) => {
  if (!atDesk()) return;
  const x = quoteMarks().find((y) => y.m.id === e.detail.id);
  if (!x) return;
  const box = $('deskQuotes'), text = $('followText'), inner = el('div', 'deskmargin'), card = callout(x, true);
  box.classList.add('margin');
  box.replaceChildren(inner);
  inner.append(card);
  card.style.top = (editTop() + text.getBoundingClientRect().top - box.getBoundingClientRect().top) + 'px';
  inner.style.height = Math.max(text.scrollHeight, card.offsetTop + card.offsetHeight) + 'px';
  box.scrollTop = text.scrollTop;
  $('deskCount').replaceChildren();
});
// A quote's card in the margin: who made it (a Google Drive mark in a shared book), when, their note,
// and play, edit (one's own, in the text itself) and copy.
function callout({ m, own, s }, editing) {
  const card = el('article', 'deskcard callout' + (own ? '' : ' theirs')), top = el('div', 'calltop');
  card.dataset.id = m.id;
  const who = own ? 'You' : m.who || (s && s.name) || 'Someone';
  if (own) { const p = el('span', 'callicon'); p.append(pinIcon()); top.append(p); } else { const a = avatar(s, who); a.style.setProperty('--who', readerColor(s)); top.append(a); }
  top.append(el('b', 'who', who));
  const d = new Date(m.created);
  top.append(el('span', 'when', d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) + ', ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })));
  card.append(top);
  if (m.note) card.append(el('p', 'callnote', m.note));
  if (editing) {
    card.classList.add('editing');
    const bar = el('div', 'calledit'), count = el('span', 'count'), cancel = el('button', 'small', 'Cancel'), keep = el('button', 'small primary', 'Save');
    cancel.type = keep.type = 'button';
    const show = () => { const c = $('trimCount'); count.textContent = c ? c.textContent : ''; };
    show();
    if ($('trimCount')) new MutationObserver(show).observe($('trimCount'), { childList: true, characterData: true, subtree: true });
    cancel.addEventListener('click', cancelTrim); keep.addEventListener('click', saveTrim);
    bar.append(count, el('span', 'grow'), cancel, keep);
    card.append(bar);
    return card;
  }
  const acts = el('div', 'callacts'), go = el('button', 'callplay');
  go.type = 'button'; go.setAttribute('aria-label', 'Play from just before ' + fmt(m.t)); go.append(icon(GLYPH.play), document.createTextNode(fmt(m.t)));
  go.addEventListener('click', () => { delete m.fresh; seek(m.t - 30); play(); });
  acts.append(go, el('span', 'grow'));
  const button = (glyph, label, run) => { const b = el('button'); b.type = 'button'; b.setAttribute('aria-label', label); b.title = label; b.append(icon(GLYPH[glyph])); b.addEventListener('click', run); acts.append(b); };
  if (own) button('edit', 'Edit the quote, in the text', () => editInText(m));
  button('copy', 'Copy quote', async () => { try { await navigator.clipboard.writeText(shareText(cur.book, m)); delete m.fresh; toast('Copied'); } catch (e) { toast('Copy failed', 'warn'); } });
  card.append(acts);
  // pointed at, its quote's start and end show in the text; a click keeps them showing
  card.addEventListener('mouseenter', () => selectQuote(m.id, true));
  card.addEventListener('mouseleave', () => selectQuote(null, true));
  card.addEventListener('click', (e) => { if (e.target.closest('button')) return; selectQuote(m.id); markPicked(); });
  return card;
}
function markPicked() { for (const c of $('deskQuotes').querySelectorAll('.callout')) c.classList.toggle('picked', c.dataset.id === selectedQuote()); }

// ---------- the quotes, as a list ----------
let cards = [];   // { t, node } in order
const now = el('div', 'desknow');
function drawQuotes() {
  const box = $('deskQuotes'), list = allMarks();
  box.classList.remove('margin');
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
  // the quotes (as a list): the now line between those passed and those to come, the nearest of each lit
  if (inMargin()) { $('deskBack').hidden = true; return; }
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
  if (!$('deskBack').hidden) $('deskBack').classList.toggle('up', now.offsetTop < $('deskQuotes').scrollTop);
}
// What is in the chapter being read, on its timeline: a bookmark for each bookmark (one's own in ink,
// the others' in theirs) and a picture for each picture or table, at the time it is guessed to be read.
function drawTicks(c) {
  const box = $('deskTicks'), len = Math.max(1, c.end - c.start);
  box.replaceChildren(el('i', 'dot'));   // the handle, drawn (see #deskTicks in index.html)
  // each a button under the line: a click goes to it
  const at = (cls, inner, t, label, run) => {
    const b = el('button', 'tick ' + cls);
    b.type = 'button'; b.setAttribute('aria-label', label); b.title = label; b.append(inner);
    b.style.setProperty('--x', ((t - c.start) / len).toFixed(4));
    b.addEventListener('click', run);
    box.append(b);
    return b;
  };
  if (cur.text && cur.meta && cur.meta.figures) cur.meta.figures.forEach((f) => {
    const t = estimateTime(f.at);
    if (t >= c.start && t < c.end) at('fig', icon(GLYPH.picture), t, (f.kind === 'table' ? 'Table' : 'Picture') + ', about ' + fmt(t), () => seek(t));
  });
  for (const { m, mine: own, who } of allMarks()) {
    if (m.t < c.start || m.t >= c.end) continue;
    const p = pinIcon(); p.removeAttribute('role'); p.removeAttribute('aria-label');
    const s = own ? null : (cur.shared || []).find((x) => (x.marks || []).includes(m));
    const b = at('bm', p, m.t, (own ? 'Your bookmark' : who + '’s bookmark') + ' at ' + fmt(m.t), () => { seek(m.t - 1); if (inMargin()) selectQuote(m.id, false, true); });
    b.style.color = readerColor(s);
  }
}
