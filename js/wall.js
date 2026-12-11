// The Quotes view of the library: every book's bookmarks on one wall, newest first, with the new
// ones (made since they were last looked over) gathered under New for going through at home.

import { coverUrl, hueOf } from './library.js';
import { chapterAt, cur, play, prepareBook, seek } from './player.js';
import { ORDERS, ORDER_NAMES, splitAfter, splitBefore } from './marks.js';
import { shareText } from './quotes.js';
import { openPlayer } from './screens.js';
import { save, settings, state } from './state.js';
import { trashMark } from './trash.js';
import { endTrim, paintTrim, pinIcon, startTrim, trim, trimEditor } from './trim.js';
import { bookTextFor, letTextGo } from './book-files.js';
import { $, calm, el, fmt, icon, toast } from './ui/dom.js';
import { showMenu } from './ui/menu.js';

// A bookmark is new from the moment it is made with the Bookmark button or the headphones
// (`fresh`, set in marks.js) until it is looked over here: played, copied, or ticked. Bookmarks
// made before this existed have no `fresh` and count as seen. It stays on this device: a shared
// book's file does not carry it.
export const isNew = (m) => !!m.fresh && !m.who;
export function markSeen(m) {
  if (!m.fresh) return;
  delete m.fresh;
  save(true);
}
export const newCount = () => state.books.reduce((n, b) => n + b.marks.filter(isNew).length, 0);

const GLYPH = {
  play: 'M7 5v14l11-7z',
  seen: 'M5 12.5l4.5 4.5L19 7.5',
  copy: 'M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3',
  trim: 'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8.1 8.1L20 20M8.1 15.9L20 4',
  share: 'M12 15V3M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7',
  note: 'M5 5h14v10h-8l-4 4v-4H5z',
};
const iconButton = (glyph, label, cls) => {
  const b = el('button', cls || '');
  b.type = 'button'; b.setAttribute('aria-label', label); b.title = label; b.append(icon(GLYPH[glyph]));
  return b;
};

// What the wall shows: `show` is new | all, `book` a book's id or '' for every book, `words` what
// is typed in its search field. The view itself (books | quotes) is kept in settings.libView.
const view = { show: 'new', book: '', words: '' };
let showChosen = false;   // New or All tapped: kept, whatever the count
const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const said = (m) => (m.status === 'done' ? (m.before || '') + (m.after || '') : m.transcript || '');

function entries() {
  const words = fold(view.words).split(/\s+/).filter(Boolean), out = [];
  for (const b of state.books) {
    if (view.book && b.id !== view.book) continue;
    for (const m of b.marks) {
      if (view.show === 'new' && !isNew(m)) continue;
      if (words.length) {
        const c = chapterAt(b, m.t), hay = fold([said(m), m.note, b.title, c.count > 1 ? c.title : ''].filter(Boolean).join(' '));
        if (!words.every((w) => hay.includes(w))) continue;
      }
      out.push({ b, m });
    }
  }
  // the order chosen with #wallSort, as the Bookmarks sheet's (ORDERS in marks.js); the book's order
  // is the library's order of books, then each book's own
  const order = wallOrder(), at = new Map(state.books.map((b, i) => [b.id, i]));
  const by = order === 'book' ? (x, y) => at.get(x.b.id) - at.get(y.b.id) || x.m.t - y.m.t : (x, y) => ORDERS[order](x.m, y.m);
  return out.sort(by);
}
const wallOrder = () => (ORDERS[settings.wallOrder] ? settings.wallOrder : 'new');
// The heading's height, for the filters pinned under it (.wallrow in index.html).
new ResizeObserver(([e]) => {
  const h = Math.round(e.target.getBoundingClientRect().height) + 'px';
  if (document.documentElement.style.getPropertyValue('--libhead') !== h) document.documentElement.style.setProperty('--libhead', h);
}).observe(document.querySelector('.libhead'));
const sortBtn = $('wallSort');   // kept: it is taken out with the filters and put back (renderFilters)
sortBtn.addEventListener('click', () => {
  const order = wallOrder();
  showMenu(sortBtn.getBoundingClientRect(), ORDER_NAMES.map(([key, label]) => ({ label, on: key === order, run: () => { settings.wallOrder = key; save(true); renderWall(); } })), { clear: wide.matches });
});

// ---------- the switch between Books and Quotes ----------
// On a wide screen there is no switch: the books are a shelf along the top and the quotes fill
// the page under it. On a phone the switch, in the heading, chooses one or the other. Wide starts
// at half a laptop's screen, so a window beside another is still wide; a phone on its side is not.
const wide = window.matchMedia('(min-width: 640px) and (min-height: 560px)');
const roomy = window.matchMedia('(min-width: 900px) and (min-height: 560px)');
wide.addEventListener('change', () => renderWall());
roomy.addEventListener('change', () => renderWall());
export const wallShown = () => settings.libView === 'quotes';
settings.libView = 'books';   // the app opens on the books; Quotes is chosen for the sitting
function setView(v) {
  settings.libView = v;
  save(true);
  renderWall();
}
$('libBooks').addEventListener('click', () => setView('books'));
$('libQuotes').addEventListener('click', () => setView('quotes'));

// On a wide screen the notice of work going on is a line in the heading, just after the search
// field (or after the name, when there is no field): its place is measured, as the name's width varies.
function placeBusy() {
  if (!wide.matches) return;
  const after = !$('libSearchSlot').hidden ? $('libSearchSlot') : document.querySelector('.libhead h1');
  const x = after.getBoundingClientRect().right;
  if (x) document.documentElement.style.setProperty('--busy-left', Math.round(x + 18) + 'px');
}
window.addEventListener('resize', placeBusy);

// ---------- drawing ----------
// The library calls this whenever it is drawn. With Quotes chosen on a phone, the book list and
// the add button give way to the wall. The New filter says how many are new.
export function renderWall() {
  const any = state.books.some((b) => b.marks.length), quotes = any && (wide.matches || wallShown()), n = newCount();
  $('libSwitch').hidden = !any || wide.matches;
  $('libBooks').setAttribute('aria-pressed', String(!quotes));
  $('libQuotes').setAttribute('aria-pressed', String(quotes));
  document.documentElement.classList.toggle('wall', quotes);
  $('books').hidden = quotes && !wide.matches; $('addZone').hidden = quotes && !wide.matches; $('wall').hidden = !quotes;
  // From 900 px the search field goes up into the heading; narrower (a phone, or a window half a
  // screen wide) it waits behind the round button at the start of the filters.
  const up = roomy.matches;
  if (up) $('wall').classList.remove('searching');
  if (up && $('wallSearch').parentNode !== $('libSearchSlot')) $('libSearchSlot').append($('wallSearch'));
  if (!up && $('wallSearch').parentNode === $('libSearchSlot')) $('wallSearchBtn').after($('wallSearch'));
  $('libSearchSlot').hidden = !(quotes && up);
  placeBusy();
  if (!trim || (trim.host !== wallHost && trim.host !== editHost)) letTextGo();
  if (!quotes) return;
  if (view.book && !state.books.some((b) => b.id === view.book)) view.book = '';
  // with nothing new, All, until New or All is chosen by hand
  if (!showChosen && view.show === 'new' && !n) view.show = 'all';
  renderFilters(n);
  sortBtn.classList.toggle('on', wallOrder() !== 'new');
  const list = $('wallList'), shown = entries();
  list.textContent = '';
  $('wallAllSeen').hidden = !(view.show === 'new' && shown.length > 1);
  if (!shown.length) {
    const p = el('p', 'muted wallempty');
    p.textContent = view.words.trim() ? 'No bookmarks contain “' + view.words.trim() + '”.'
      : view.show === 'new' ? 'All caught up. Bookmarks you make land here until you’ve played, copied or ticked them.'
        : 'No bookmarks yet.';
    list.style.height = '';
    list.append(p);
    return;
  }
  // A page of cards at first, and another each time the end comes near (more): a thousand
  // cards drawn at once took seconds. The same view drawn again (an edit, a note) keeps as many.
  const key = [view.show, view.book, view.words, wallOrder()].join('|');
  if (key !== viewKey) { viewKey = key; limit = PAGE; }
  pending = shown;
  for (const { b, m } of shown.slice(0, limit)) list.append(card(b, m));
  // trimming in a card (a phone): that card alone until Save or Cancel, brought up under the heading
  const editing = !!(trim && trim.host === wallHost), began = editing && !$('wall').classList.contains('editing');
  $('wall').classList.toggle('editing', editing);
  tile();
  if (began) { const c = list.querySelector('.wallcard.trimming'); if (c) c.scrollIntoView({ block: 'start' }); }
  soonMore();
  if (trim && trim.host === wallHost) paintTrim();   // the highlight and handles, once the card is laid out
}

const PAGE = 60;
let limit = PAGE, viewKey = '', pending = [];
function more() {
  if (limit >= pending.length || $('wall').hidden || $('wall').classList.contains('editing')) return;
  const list = $('wallList'), next = pending.slice(limit, limit + PAGE).map(({ b, m }) => card(b, m));
  limit += PAGE;
  list.append(...next);
  for (const c of next) sizer.observe(c);
  layout();
  soonMore();
}
// Another page when the end of the cards drawn (`drawnTo`, under the list's top) is within a screen
// and a half of the view. The list is kept as tall as all the cards will be, estimated (layout), so
// the page does not grow as pages are added: on an iPhone a page growing during a flick left the
// heading and the mini player out of place until it stopped.
let drawnTo = 0;
const nearEnd = () => $('wallList').getBoundingClientRect().top + drawnTo < innerHeight * 2.5;
function soonMore() { requestAnimationFrame(() => { if (nearEnd()) more(); }); }
window.addEventListener('scroll', () => { if (limit < pending.length && !$('wall').hidden && nearEnd()) more(); }, { passive: true });

// New and All, then a chip for each book that has bookmarks (with its count in the current one).
function renderFilters(n) {
  const row = $('wallFilters');
  let key = 0;
  row.textContent = '';
  const pill = (label, on, run) => {
    const p = el('button', 'wallpill', label);
    p.type = 'button'; p.setAttribute('aria-pressed', String(on));
    p.style.setProperty('--vt', 'wallpill-' + (key++));   // its name for closing the search (closeSearch, html.wallvt), and only then
    p.addEventListener('click', run);
    row.append(p);
    return p;
  };
  pill('New ' + n, view.show === 'new', () => { view.show = 'new'; showChosen = true; renderWall(); });
  pill('All', view.show === 'all', () => { view.show = 'all'; showChosen = true; renderWall(); });
  row.append(sortBtn);   // the order, beside which bookmarks
  row.append(el('span', 'wallsep'));
  for (const b of state.books) {
    const count = b.marks.filter((m) => view.show === 'all' || isNew(m)).length;
    if (!b.marks.length) continue;
    const p = pill('', view.book === b.id, () => { view.book = view.book === b.id ? '' : b.id; renderWall(); });
    p.classList.add('wallbook');
    p.append(thumb(b), el('span', 'wallbookname', b.title), el('span', 'muted', count ? String(count) : ''));
    p.setAttribute('aria-label', b.title + ', ' + count + (view.show === 'new' ? ' new' : '') + (count === 1 ? ' bookmark' : ' bookmarks'));
  }
}
function thumb(b) {
  const img = el('img', 'thumb');
  img.alt = ''; img.style.setProperty('--hue', hueOf(b));
  coverUrl(b).then((u) => { if (u) img.src = u; });
  return img;
}

// The quote, with the bookmark's place marked, or what was heard, or why there is neither yet.
const WAITING = { pending: 'Waiting to find the quote. Open the book to finish it.', working: 'Finding the quote…', error: 'Could not find the quote.' };
function quoteOf(m) {
  if (m.status === 'done') {
    const q = el('p', 'quote clamped'), [lead, start] = splitBefore(m.before || ''), [end, rest] = splitAfter(m.after || '');
    q.append(document.createTextNode(lead), el('span', 'pinned', start), pinIcon(), el('span', 'pinned', end), document.createTextNode(rest));
    return q;
  }
  if (m.transcript) return el('p', 'quote heard clamped', '“' + m.transcript + '”');
  return el('p', 'muted wallwait', WAITING[m.status] || 'Not in the book text.');
}

// The wall's tiling (#wallList in index.html), a masonry placed here: columns at least MIN wide,
// and each card, in the wall's order, set at the top of the column with the most room (position:
// absolute, at a left and top worked out here). An opened quote is two columns wide when there are
// two, and stays where it was: it widens into the column on its right, or on its left from the last
// column, and the cards there move round it. A ResizeObserver lays them out again whenever a card's
// height changes (opened, trimmed, a note added) or the list's width.
// (CSS columns rebalance on every change and cannot span two; a grid of small rows, each card
// spanning its height, worked but sizing its thousands of rows took a fifth of a second a time; grid's
// own masonry is not in iOS yet.)
const MIN = 324, GAP = 12;
const held = new Map();   // an opened quote's place: id → { col, y }
let placing = false, listWidth = 0;
function layout() {
  const list = $('wallList'), cards = [...list.querySelectorAll('.wallcard')];
  if (placing || $('wall').classList.contains('editing')) return;
  if (!cards.length) { list.style.height = ''; return; }
  placing = true;
  const W = list.clientWidth, cols = Math.max(1, Math.floor((W + GAP) / (MIN + GAP))), cw = (W - GAP * (cols - 1)) / cols;
  listWidth = W;
  list.style.setProperty('--cw', cw + 'px');
  // which are two columns wide, before any is measured, so each is measured at its own width
  for (const c of cards) {
    const wide = cols > 1 && opened.has(c.dataset.id) && !c.classList.contains('trimming');
    c.classList.toggle('wide', wide);
    if (!wide) { held.delete(c.dataset.id); continue; }
    if (!held.has(c.dataset.id)) held.set(c.dataset.id, { col: Math.min(+c.dataset.col || 0, cols - 2), y: +c.dataset.y || 0 });
    const h = held.get(c.dataset.id);
    h.col = Math.min(h.col, cols - 2);
  }
  // every card's height read in one go, before any is placed: a height read after a card has been
  // placed would have the page laid out again, once for each card
  const size = new Map(cards.map((c) => [c, c.offsetHeight + GAP]));
  // the opened ones keep their places; the others fill in round them, in order
  const taken = [], tops = new Array(cols).fill(0);
  for (const c of cards) {
    const h = held.get(c.dataset.id);
    if (h && c.classList.contains('wide')) taken.push({ c, col: h.col, w: 2, y: h.y, n: size.get(c) });
  }
  const clash = (col, y, n) => taken.find((t) => col >= t.col && col < t.col + t.w && y < t.y + t.n && t.y < y + n);
  let bottom = 0;
  const put = (c, col, y, n) => {
    c.dataset.col = col; c.dataset.y = y;
    const left = Math.round(col * (cw + GAP)) + 'px', top = Math.round(y) + 'px';
    if (c.style.left !== left) c.style.left = left;
    if (c.style.top !== top) c.style.top = top;
    bottom = Math.max(bottom, y + n);
  };
  for (const c of cards) {
    const t = taken.find((x) => x.c === c);
    if (t) { put(c, t.col, t.y, t.n); continue; }
    const n = size.get(c);
    let best = null;
    for (let col = 0; col < cols; col++) {
      let y = tops[col], hit;
      while ((hit = clash(col, y, n))) y = hit.y + hit.n;
      if (!best || y < best.y) best = { col, y };
    }
    put(c, best.col, best.y, n);
    tops[best.col] = best.y + n;
  }
  // as tall as the cards to come will make it too, at the cards' average height
  drawnTo = bottom;
  const left = Math.max(0, pending.length - cards.length);
  list.style.height = Math.max(0, bottom - GAP + (left ? Math.ceil(left / cols) * ([...size.values()].reduce((x, y) => x + y, 0) / cards.length) : 0)) + 'px';
  placing = false;
}
// (answered at the next frame: a change made in the observer's own turn, which resizes a card, is
// what WebKit reports as a ResizeObserver loop)
let queued = 0;
const relayout = () => { if (!queued) queued = requestAnimationFrame(() => { queued = 0; layout(); }); };
// a card's height, or the list's width (its height is set here, and is no reason to lay it out again)
const sizer = new ResizeObserver((seen) => { if (seen.some((e) => e.target !== $('wallList') || e.target.clientWidth !== listWidth)) relayout(); });
function tile() {
  sizer.disconnect();
  sizer.observe($('wallList'));
  for (const c of $('wallList').querySelectorAll('.wallcard')) sizer.observe(c);
  layout();
}

// A change to the wall's layout (a quote opened or closed, trimming begun or ended, a note) as a
// view transition. The cards in view are named for it by their bookmark, before and again after the
// change (which may draw them afresh), so each moves from where it was to where it is; the change is
// laid out inside it, so it is the new layout that is captured. `after` runs once it has finished.
// The heading, the filters and the mini player have names of their own (html.wallflip), so they stay
// over the cards as they move.
function flip(change, after) {
  const list = $('wallList'), name = (c) => 'wc-' + c.dataset.id.replace(/[^\w-]/g, '');
  const near = (c) => { const r = c.getBoundingClientRect(); return r.height > 0 && r.bottom > -200 && r.top < innerHeight + 200; };
  if (!document.startViewTransition || calm.matches) { change(); layout(); if (after) after(); return; }
  const before = new Set();
  for (const c of list.querySelectorAll('.wallcard')) if (near(c)) { before.add(c.dataset.id); c.style.viewTransitionName = name(c); }
  document.documentElement.classList.add('wallflip');
  document.startViewTransition(() => {
    change(); layout();
    for (const c of list.querySelectorAll('.wallcard')) if (before.has(c.dataset.id) || near(c)) c.style.viewTransitionName = name(c);
  }).finished.finally(() => {
    for (const c of list.querySelectorAll('.wallcard')) c.style.viewTransitionName = '';
    document.documentElement.classList.remove('wallflip');
    if (after) after();
  });
}

function card(b, m) {
  const c = chapterAt(b, m.t), box = el('article', 'wallcard' + (isNew(m) ? ' new' : ''));
  box.dataset.id = m.id;
  const top = el('div', 'walltop'), where = el('div', 'wallwhere'), name = el('b', '', b.title);
  const day = new Date(m.created).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  where.append(name, el('span', 'muted', [c.count > 1 ? c.title : '', day].filter(Boolean).join(' · ')));
  const playBtn = el('button', 'playpill');
  playBtn.type = 'button'; playBtn.setAttribute('aria-label', 'Play ' + b.title + ' from just before ' + fmt(m.t));
  playBtn.append(icon(GLYPH.play), document.createTextNode(fmt(m.t)));
  const img = thumb(b);
  playBtn.addEventListener('click', () => playFrom(b, m, img));
  top.append(img, where, playBtn);
  box.append(top);
  // Trimming: the same editor as in the Bookmarks sheet, in place of the quote.
  if (trim && trim.m === m && trim.host === wallHost) { box.classList.add('trimming'); box.append(trimEditor()); return box; }

  const quote = quoteOf(m);
  if (quote.classList.contains('clamped')) {
    if (opened.has(m.id)) quote.classList.remove('clamped');
    quote.setAttribute('role', 'button'); quote.tabIndex = 0;
    const label = () => quote.setAttribute('aria-label', (quote.classList.contains('clamped') ? 'Show all of' : 'Collapse') + ' this quote');
    const open = () => flip(() => {
      if (opened.delete(m.id)) {
        quote.classList.add('clamped');
        // closed after reading down it: back up to its top, under the pinned heading, or the page has
        // moved on to cards that came after it
        layout();
        const head = document.querySelector('.libhead').getBoundingClientRect().bottom, r = box.getBoundingClientRect();
        if (r.top < head) window.scrollBy(0, r.top - head - 12);
      } else { opened.add(m.id); quote.classList.remove('clamped'); }
      label();
    });
    label();
    quote.addEventListener('click', open);
    quote.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  }
  box.append(quote);
  const note = noteBox(b, m);
  if (note) box.append(note);

  const foot = el('div', 'wallfoot'), acts = el('div', 'acts');
  if (isNew(m)) {
    const tick = el('button', 'wallseen');
    tick.type = 'button'; tick.append(icon(GLYPH.seen), document.createTextNode('Seen'));
    tick.setAttribute('aria-label', 'Mark as seen');
    tick.addEventListener('click', () => settle(box, () => markSeen(m)));
    foot.append(tick);
  } else foot.append(el('span'));
  if (m.status === 'done' && b.hasText) {
    const cut = iconButton('trim', 'Trim quote');
    cut.addEventListener('click', () => trimFrom(b, m));
    acts.append(cut);
  }
  if (said(m)) {
    const add = iconButton('note', m.note ? 'Edit note' : 'Add a note');
    add.addEventListener('click', () => easeWall(m.id, () => { noting = noting === m.id ? null : m.id; renderWall(); focusNote(); }));
    acts.append(add);
  }
  if (said(m) && navigator.share) {   // the system share sheet: Are.na, Notes, Messages…
    const share = iconButton('share', 'Share quote');
    share.addEventListener('click', () => navigator.share({ text: shareText(b, m) }).catch((e) => { if (e.name !== 'AbortError') toast('Could not share', 'warn'); }));
    acts.append(share);
  }
  if (said(m)) {
    const copy = iconButton('copy', 'Copy quote');
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(shareText(b, m)); toast('Copied'); } catch (e) { toast('Copy failed', 'warn'); return; }
      if (isNew(m)) settle(box, () => markSeen(m));
    });
    acts.append(copy);
  }
  const remove = iconButton('trash', 'Delete bookmark');
  remove.addEventListener('click', () => settle(box, () => {
    endTrim(m); if (noting === m.id) noting = null;
    b.marks = b.marks.filter((x) => x !== m);
    trashMark(b, m);
    toast('Moved to Recently deleted');
  }, true));
  acts.append(remove);
  foot.append(acts);
  box.append(foot);
  return box;
}

// ---------- editing, as in the Bookmarks sheet ----------
const opened = new Set();   // quotes shown in full
// The book's text is read from the device (or is the open book's), then the quote is trimmed in
// its card here, with the Bookmarks sheet's editor.
async function trimFrom(b, m) {
  const text = await bookTextFor(b, !m.loc);
  if (!text) { toast(cur && cur.book === b ? 'Book text still loading' : 'Open this book once to trim its quotes', 'warn'); return; }
  noting = null;
  if (wide.matches) { openEdit(b, m, text); return; }
  document.documentElement.style.setProperty('--libfoot', ($('libFoot').hidden ? 0 : Math.round($('libFoot').getBoundingClientRect().height)) + 'px');
  startTrim(m, text, wallHost);
}
// How the editor redraws here: the whole wall, the card eased to its new height. While an edge is
// dragged near the top (under the heading) or the bottom (over the mini player), the page scrolls.
const wallHost = {
  redraw: () => renderWall(),
  ease: (id, change, done) => easeWall(id, change, done),
  frame: () => ({ top: document.querySelector('.libhead').getBoundingClientRect().bottom - 45, bottom: ($('libFoot').hidden ? window.innerHeight : $('libFoot').getBoundingClientRect().top) }),
  scroll: (dy) => window.scrollBy(0, dy),
};
const cardOf = (id) => Array.from(document.querySelectorAll('#wallList .wallcard')).find((n) => n.dataset.id === id);
// Runs `change` (which redraws) as the wall's other changes are made, a view transition (flip):
// trimming begun or ended, a note opened. After an edit (done), the card is brought into view under
// the heading, as part of the change, and lights up briefly once it has arrived.
function easeWall(id, change, done) {
  flip(() => {
    change();
    if (!done) return;
    const box = cardOf(id);
    if (!box) return;
    const head = document.querySelector('.libhead').getBoundingClientRect().bottom, r = box.getBoundingClientRect();
    if (r.top < head || r.top > window.innerHeight * 0.6) window.scrollBy(0, r.top - head - 12);
  }, () => {
    if (trim) paintTrim();
    const box = done && cardOf(id);
    if (!box) return;
    box.classList.add('flash');
    setTimeout(() => box.classList.remove('flash'), 1700);
  });
}
// ---- on a wide screen: in a dialog ----
// The same editor, in a dialog about a book's width over the wall. Saving or cancelling closes it,
// and the card it came from lights up.
const editHost = {
  redraw: () => {
    if (!trim) { closeEdit(); return; }
    $('editBody').replaceChildren(trimEditor());
    paintTrim();
  },
  ease: (id, change, done) => { change(); if (!trim) easeWall(id, () => {}, done); },
  frame: () => $('editBody').getBoundingClientRect(),
  scroll: (dy) => { $('editBody').scrollTop += dy; },
};
export function openEdit(b, m, text) {
  const c = chapterAt(b, m.t), img = $('editThumb');
  img.removeAttribute('src'); img.style.setProperty('--hue', hueOf(b));
  coverUrl(b).then((u) => { if (u) img.src = u; });
  $('editTitle').textContent = b.title;
  $('editWhere').textContent = [c.count > 1 ? c.title : '', fmt(m.t)].filter(Boolean).join(' · ');
  $('editBody').textContent = '';
  $('editDlg').showModal();
  startTrim(m, text, editHost);
  if (!trim) { $('editDlg').close(); return; }
  // The quote a third of the way down, with the text before it above.
  const body = $('editBody'), first = body.querySelector('.w.in');
  if (first) body.scrollTop += first.getBoundingClientRect().top - body.getBoundingClientRect().top - body.clientHeight * 0.3;
  paintTrim();
}
function closeEdit() {
  const d = $('editDlg');
  renderWall();
  if (!d.open || d.classList.contains('closing')) return;
  if (calm.matches) { d.close(); return; }
  d.classList.add('closing');
  setTimeout(() => { d.classList.remove('closing'); d.close(); }, 160);
}
// Escape, the close button or a click outside: as Cancel.
$('editDlg').addEventListener('close', () => { if (trim && trim.host === editHost) { endTrim(); renderWall(); } });
$('editClose').addEventListener('click', () => { endTrim(); closeEdit(); });
$('editDlg').addEventListener('click', (e) => { if (e.target === $('editDlg')) { endTrim(); closeEdit(); } });

// A note in one's own words, under the quote: tap it to edit, as in the Bookmarks sheet.
let noting = null;   // the id of the bookmark whose note is being written
function noteBox(b, m) {
  if (noting !== m.id) {
    if (!m.note) return null;
    const note = el('p', 'marknote', m.note);
    note.setAttribute('role', 'button'); note.tabIndex = 0; note.setAttribute('aria-label', 'Edit note: ' + m.note);
    const edit = () => easeWall(m.id, () => { endTrim(); noting = m.id; renderWall(); focusNote(); });
    note.addEventListener('click', edit);
    note.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); edit(); } });
    return note;
  }
  const box = el('div', 'noteedit'), field = el('textarea', 'textfield'), row = el('div', 'row'), keep = el('button', 'small primary', 'Save'), drop = el('button', 'small', 'Cancel');
  field.value = m.note || ''; field.rows = 3; field.placeholder = 'Your note'; field.setAttribute('aria-label', 'Note on this bookmark'); field.maxLength = 2000;
  const finish = (kept) => easeWall(m.id, () => {
    if (kept) { const text = field.value.trim(); if (text) m.note = text; else delete m.note; save(true); }
    noting = null; renderWall();
  });
  keep.type = drop.type = 'button';
  keep.addEventListener('click', () => finish(true)); drop.addEventListener('click', () => finish(false));
  field.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); } });
  row.append(keep, drop); box.append(field, row);
  return box;
}
function focusNote() {
  const field = document.querySelector('#wallList .noteedit textarea');
  if (field) { field.focus(); field.setSelectionRange(field.value.length, field.value.length); }
}

// Does `change`, then redraws. A card that leaves the list (seen, under New; or deleted) fades
// and folds away first.
function settle(box, change, gone) {
  change();
  const leaves = gone || view.show === 'new';
  if (!leaves || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { renderWall(); return; }
  box.classList.add('leaving');
  setTimeout(renderWall, 220);
}

// Opens the book (its cover growing from the card's) and plays from just before the bookmark.
async function playFrom(b, m, img) {
  markSeen(m);
  const show = await prepareBook(b.id);
  if (!show) return;
  openPlayer(show, img);
  if (cur && cur.book === b) { seek(m.t - 30); play(); }
}

$('wallSearch').addEventListener('input', (e) => { view.words = e.target.value; renderWall(); });
// On a phone: the round button opens the field beside the filters (the chosen ones first, in
// view). The field's own × empties it; left empty (a tap elsewhere), it closes. Escape closes it
// and forgets what was typed.
// The filters fade out at an end only while there is more of them beyond it.
function edgeFades() {
  const row = $('wallFilters'), more = row.scrollWidth - row.clientWidth - row.scrollLeft;
  row.style.setProperty('--fl', row.scrollLeft > 2 ? '22px' : '0px');
  row.style.setProperty('--fr', more > 2 ? '22px' : '0px');
}
$('wallFilters').addEventListener('scroll', edgeFades, { passive: true });
new ResizeObserver(edgeFades).observe($('wallFilters'));
new MutationObserver(edgeFades).observe($('wallFilters'), { childList: true });
$('wallSearchBtn').addEventListener('click', () => { $('wall').classList.add('searching'); $('wallFilters').scrollLeft = 0; $('wallSearch').focus(); });
function closeSearch() {
  if (!$('wall').classList.contains('searching')) return;
  const close = () => {
    $('wall').classList.remove('searching');
    if (!view.words) return;
    $('wallSearch').value = ''; view.words = ''; renderWall();
  };
  if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { close(); return; }
  const root = document.documentElement;
  root.classList.add('wallvt');
  document.startViewTransition(close).finished.finally(() => root.classList.remove('wallvt'));
}
$('wallSearch').addEventListener('blur', () => { if (!$('wallSearch').value && !roomy.matches) closeSearch(); });
$('wallSearch').addEventListener('keydown', (e) => { if (e.key === 'Escape' && !roomy.matches) closeSearch(); });
$('wall').append($('wallAllSeen'));   // floating, out of the pinned filters (index.html)
// …above the mini player, however tall it is (--libfoot, kept as it changes or goes)
const footSize = () => document.documentElement.style.setProperty('--libfoot', ($('libFoot').hidden ? 0 : Math.round($('libFoot').getBoundingClientRect().height)) + 'px');
new ResizeObserver(footSize).observe($('libFoot'));
$('wallAllSeen').addEventListener('click', () => {
  const shown = entries();
  for (const { m } of shown) delete m.fresh;
  save(true);
  renderWall();
  toast(shown.length + ' marked as seen');
});
