// The Quotes view of the library: every book's bookmarks on one wall, newest first, with the new
// ones (made since they were last looked over) gathered under New for going through at home.

import { coverUrl, hueOf } from './library.js';
import { chapterAt, cur, play, prepareBook, seek } from './player.js';
import { splitAfter, splitBefore } from './marks.js';
import { shareText } from './quotes.js';
import { openPlayer } from './screens.js';
import { save, settings, state } from './state.js';
import { trashMark } from './trash.js';
import { pinIcon } from './trim.js';
import { $, el, fmt, icon, toast } from './ui/dom.js';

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
};
const iconButton = (glyph, label, cls) => {
  const b = el('button', cls || '');
  b.type = 'button'; b.setAttribute('aria-label', label); b.title = label; b.append(icon(GLYPH[glyph]));
  return b;
};

// What the wall shows: `show` is new | all, `book` a book's id or '' for every book, `words` what
// is typed in its search field. The view itself (books | quotes) is kept in settings.libView.
const view = { show: 'new', book: '', words: '' };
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
  return out.sort((x, y) => y.m.created - x.m.created);
}

// ---------- the switch between Books and Quotes ----------
// On a wide screen there is no switch: the books are a shelf along the top and the quotes fill
// the page under it. On a phone the switch, in the heading, chooses one or the other. Wide starts
// at half a laptop's screen, so a window beside another is still wide; a phone on its side is not.
const wide = window.matchMedia('(min-width: 640px) and (min-height: 560px)');
const roomy = window.matchMedia('(min-width: 900px) and (min-height: 560px)');
wide.addEventListener('change', () => renderWall());
roomy.addEventListener('change', () => renderWall());
export const wallShown = () => settings.libView === 'quotes';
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
  if (!quotes) return;
  if (view.book && !state.books.some((b) => b.id === view.book)) view.book = '';
  renderFilters(n);
  const list = $('wallList'), shown = entries();
  list.textContent = '';
  $('wallAllSeen').hidden = !(view.show === 'new' && shown.length > 1);
  if (!shown.length) {
    const p = el('p', 'muted wallempty');
    p.textContent = view.words.trim() ? 'No bookmarks contain “' + view.words.trim() + '”.'
      : view.show === 'new' ? 'All caught up. Bookmarks you make land here until you’ve played, copied or ticked them.'
        : 'No bookmarks yet.';
    list.append(p);
    return;
  }
  for (const { b, m } of shown) list.append(card(b, m));
}

// New and All, then a chip for each book that has bookmarks (with its count in the current one).
function renderFilters(n) {
  const row = $('wallFilters');
  let key = 0;
  row.textContent = '';
  const pill = (label, on, run) => {
    const p = el('button', 'wallpill', label);
    p.type = 'button'; p.setAttribute('aria-pressed', String(on));
    p.style.viewTransitionName = 'wallpill-' + (key++);   // for closing the search (closeSearch)
    p.addEventListener('click', run);
    row.append(p);
    return p;
  };
  pill('New' + (n ? ' ' + n : ''), view.show === 'new', () => { view.show = 'new'; renderWall(); });
  pill('All', view.show === 'all', () => { view.show = 'all'; renderWall(); });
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

  const quote = quoteOf(m);
  if (quote.classList.contains('clamped')) {
    quote.setAttribute('role', 'button'); quote.tabIndex = 0; quote.setAttribute('aria-label', 'Show all of this quote');
    const open = () => { quote.classList.toggle('clamped'); quote.setAttribute('aria-label', (quote.classList.contains('clamped') ? 'Show all of' : 'Collapse') + ' this quote'); };
    quote.addEventListener('click', open);
    quote.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  }
  box.append(quote);
  if (m.note) box.append(el('p', 'marknote', m.note));

  const foot = el('div', 'wallfoot'), acts = el('div', 'acts');
  if (isNew(m)) {
    const tick = el('button', 'wallseen');
    tick.type = 'button'; tick.append(icon(GLYPH.seen), document.createTextNode('Seen'));
    tick.setAttribute('aria-label', 'Mark as seen');
    tick.addEventListener('click', () => settle(box, () => markSeen(m)));
    foot.append(tick);
  } else foot.append(el('span'));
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
    b.marks = b.marks.filter((x) => x !== m);
    trashMark(b, m);
    toast('Moved to Recently deleted');
  }, true));
  acts.append(remove);
  foot.append(acts);
  box.append(foot);
  return box;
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
$('wallAllSeen').addEventListener('click', () => {
  const shown = entries();
  for (const { m } of shown) delete m.fresh;
  save(true);
  renderWall();
  toast(shown.length + ' marked as seen');
});
