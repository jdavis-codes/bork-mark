// Extras: the PDF of figures, notes or worksheets that comes with an audiobook. Storing it, looking
// at a page, and the Figures sheet: the book's own figures or the extras, and for the extras
// either what was found in them chapter by chapter or every page.

import { clearFigures, renderFigGrid, renderFigList, renderFigTab } from './figures.js';
import { renderInfo } from './info.js';
import { crumb, detail, log } from './log.js';
import { chapterAt, cur } from './player.js';
import { outline, readExtras, sameChapter } from './sources/extras.js';
import { browsePdf } from './sources/pdf.js';
import { save } from './state.js';
import { store, stored } from './storage.js';
import { busy } from './ui/busy.js';
import { $, bookTime, el, toast } from './ui/dom.js';
import { closeSheet, openSheet } from './ui/sheets.js';
import { showViewer } from './viewer.js';

// Reads an extras PDF and keeps it, with the list of what was found in it.
export async function storeExtras(book, file, onProgress) {
  crumb('reading the extras');
  try {
    const info = await readExtras(file, onProgress);
    await store('write', book.id, 'extras', new Blob([JSON.stringify(info)], { type: 'application/json' }));
    await store('write', book.id, 'extraspdf', file);
    book.hasExtras = true; book.extrasName = file.name; book.extrasPages = info.count;
    detail('extras read: ' + info.count + ' pages, ' + info.entries.length + ' entries, chapters '
      + [...new Set(info.entries.map((e) => e.ch).filter((c) => c != null))].join(','));
    return info;
  } finally { crumb(null); }
}
// Takes the open book's extras away.
export async function removeExtras(mine) {
  const b = mine.book;
  await store('remove', b.id, 'extras');
  await store('remove', b.id, 'extraspdf');
  b.hasExtras = false; delete b.extrasName; delete b.extrasPages;
  if (b.links) delete b.links.extras;
  save(true);
  if (cur !== mine) return;
  delete mine.extras;
  renderFigTab(); renderInfo();
}
// Loads the open book's extras list once the player is up.
export async function loadExtras(mine) {
  const f = await stored(mine.book.id, 'extras');
  if (!f || cur !== mine) return;
  try { mine.extras = JSON.parse(await f.text()); } catch (e) { return; }
  renderFigTab();
  document.dispatchEvent(new CustomEvent('followquotes'));   // the text's margin, where the extras go too (desk/layout.js)
}

// The name of the audio chapter being listened to, when the audio has chapters.
function chapterNow() {
  const c = chapterAt(cur.book, bookTime() || cur.book.position || 0);
  return c.count > 1 ? c.title : '';
}
// Entries in the order of the PDF, gathered under the chapter, part or other
// division they belong to. Extras read before divisions had names carry only
// a chapter number.
const groupOf = (e) => (e.grp !== undefined ? e.grp : e.ch != null ? 'Chapter ' + e.ch : null);
function groups(entries) {
  const out = [];
  for (const e of entries) {
    const name = groupOf(e);
    let g = out[out.length - 1];
    if (!g || g.name !== name) { g = { name, head: null, rows: [], page: e.page }; out.push(g); }
    if (e.kind === 'chapter' && !g.head && !g.rows.length) g.head = e; else g.rows.push(e);
  }
  return out;
}

// While the sheet is open the PDF stays open, so pages draw quickly.
let pdf = null, opening = null, thumbs = null, urls = [], showing = 0;
// Which list the sheet shows. It opens on the extras when a book has them; list or grid is remembered per book.
let source = null, grid = { book: false, extras: false }, forBook = null;
function openPdfOnce() {
  if (pdf) return Promise.resolve(pdf);
  if (!opening) {
    const mine = cur;
    opening = stored(mine.book.id, 'extraspdf').then(async (f) => {
      if (!f) throw new Error('the extras PDF is not stored on this device');
      const doc = await browsePdf(f);
      if (cur !== mine || !(($('figsDlg').open) || $('viewDlg').open || marginWants)) { doc.close(); throw new Error('closed'); }
      pdf = doc;
      return doc;
    }).finally(() => { opening = null; });
  }
  return opening;
}
function closePdf() {
  if (pdf) pdf.close();
  pdf = null;
  if (thumbs) thumbs.disconnect();
  thumbs = null;
  if (rowThumbs) rowThumbs.disconnect();
  rowThumbs = null;
  for (const u of urls) URL.revokeObjectURL(u);
  urls = [];
  $('extrasGrid').textContent = ''; $('extrasList').textContent = '';
  clearFigures();
}

let rowThumbs = null;   // watches the list's rows, to draw each one's page as it comes near
function renderContents() {
  const box = $('extrasList'), now = chapterNow(), list = groups(cur.extras.entries);
  box.textContent = '';
  let current = null;
  if (rowThumbs) rowThumbs.disconnect();
  rowThumbs = new IntersectionObserver((seen) => {
    for (const s of seen) {
      if (!s.isIntersecting) continue;
      const small = s.target, mine = cur;
      rowThumbs.unobserve(small);
      pageThumb(Number(small.dataset.page)).then((url) => { if (!url || cur !== mine || !small.isConnected) return; const img = el('img'); img.alt = ''; img.src = url; small.append(img); });
    }
  }, { root: $('figsDlg'), rootMargin: '200px' });
  const full = (g) => (g.name || '') + (g.head && g.head.title ? ': ' + g.head.title : '');
  // Chapters inside a part are set in, under the part's name when the extras have no heading for it.
  const places = outline(list.map(full), cur.meta.toc, true);
  list.forEach((g, k) => {
    if (places[k].missing) { const part = el('section', 'exgroup partonly'), title = el('div', 'exhead'); title.append(el('span', '', places[k].parent)); part.append(title); box.append(part); }
    const section = el('section', places[k].depth ? 'exgroup sub' : 'exgroup'), head = el('button', 'exhead');
    const name = g.name || (k === 0 ? 'Before the chapters' : 'After the chapters');
    head.append(el('span', '', name + (g.head && g.head.title ? ' · ' + g.head.title : '')));
    if (!current && g.name && now && sameChapter(now, g.name + (g.head && g.head.title ? ': ' + g.head.title : ''))) { head.append(el('span', 'exnow', 'Listening')); section.classList.add('now'); current = current || section; }
    head.addEventListener('click', () => showPage(g.page));
    section.append(head);
    for (const e of g.rows) {
      // a small picture of its page (drawn when the row comes into view), its name, and the page
      const row = el('button', 'exrow'), text = el('span', 'figtext'), small = el('span', 'figthumb page');
      small.dataset.page = e.page; rowThumbs.observe(small);
      text.append(el('span', 'figcap', e.label), el('span', 'muted', e.title));
      row.append(small, text, el('span', 'expage', 'p. ' + e.page));
      row.addEventListener('click', () => showPage(e.page, e.label));
      section.append(row);
    }
    box.append(section);
  });
  return current;
}
// Small pictures of every page, drawn as they scroll into view, one at a time.
function renderGrid() {
  const grid = $('extrasGrid'), n = cur.extras.count;
  if (grid.childElementCount === n) return;
  grid.textContent = '';
  const queue = [];
  let busy = false;
  const next = async () => {
    if (busy) return;
    busy = true;
    while (queue.length) {
      const cell = queue.shift();
      try {
        const doc = await openPdfOnce(), canvas = await doc.draw(Number(cell.dataset.page), 300);
        const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.7));
        canvas.width = canvas.height = 0;   // hand the canvas's memory back at once
        if (!pdf || !blob) break;
        const img = el('img'); img.alt = '';
        const url = URL.createObjectURL(blob); urls.push(url); img.src = url;
        cell.firstElementChild.replaceChildren(img);
      } catch (e) { break; }
    }
    busy = false;
  };
  thumbs = new IntersectionObserver((seen) => {
    for (const s of seen) if (s.isIntersecting) { thumbs.unobserve(s.target); queue.push(s.target); }
    next();
  }, { root: $('figsDlg'), rootMargin: '300px' });
  for (let p = 1; p <= n; p++) {
    const cell = el('button', 'excell'), frame = el('span', 'exthumb');
    frame.style.aspectRatio = '1 / ' + (cur.extras.ratio || 1.4);
    cell.dataset.page = p; cell.setAttribute('aria-label', 'Page ' + p);
    cell.append(frame, el('span', 'muted', String(p)));
    cell.addEventListener('click', () => showPage(p));
    grid.append(cell); thumbs.observe(cell);
  }
}
// The switch chooses where the figures come from: the book's text or the
// extras. The grid button swaps the list by chapter for small pictures of
// everything. Extras in which nothing was found have only their pages.
function setView(from, asGrid) {
  const figs = cur.meta.figures.length, ex = cur.extras, found = ex ? ex.entries.length : 0;
  source = from === 'book' && figs ? 'book' : ex ? 'extras' : 'book';
  if (asGrid != null) grid[source] = asGrid;
  const book = source === 'book', tiles = book ? grid.book : grid.extras || !found;
  $('figsView').hidden = !(figs && ex);
  $('exBook').setAttribute('aria-pressed', String(book));
  $('exExtras').setAttribute('aria-pressed', String(!book));
  $('exGrid').hidden = !book && !found;
  $('exGrid').setAttribute('aria-pressed', String(tiles));
  $('exGrid').setAttribute('aria-label', tiles ? 'Show the list by chapter' : book ? 'Show every figure' : 'Show every page');
  $('figBook').hidden = !book; $('figList').hidden = tiles; $('figGrid').hidden = !tiles;
  $('extrasList').hidden = book || tiles; $('extrasGrid').hidden = book || !tiles;
  if (tiles) { if (book) renderFigGrid(); else renderGrid(); }
  $('figsDlg').scrollTop = 0;
}

// One page, large, with the entries on it named and buttons to the pages either side.
async function showPage(n, label) {
  const mine = cur, total = mine.extras.count;
  n = Math.max(1, Math.min(total, n));
  showing = n;
  const here = mine.extras.entries.filter((e) => e.page === n && e.kind !== 'chapter').map((e) => e.label);
  const prev = el('button', 'small', '‹ Previous'), next = el('button', 'small', 'Next ›'), where = el('span', 'muted', 'Page ' + n + ' of ' + total);
  prev.disabled = n === 1; next.disabled = n === total;
  prev.addEventListener('click', () => showPage(n - 1));
  next.addEventListener('click', () => showPage(n + 1));
  showViewer(label || here.join(', ') || 'Extras', el('p', 'muted', 'Drawing the page…'), null, [prev, where, next]);
  $('viewTools').classList.add('pager');
  try {
    const doc = await openPdfOnce();
    const canvas = await doc.draw(n, 1500);
    if (showing !== n || cur !== mine || !$('viewDlg').open) return;
    canvas.className = 'figimg';
    // Tap to enlarge a page too small to read, and again to fit it back.
    const frame = el('div', 'pagezoom');
    frame.append(canvas);
    frame.addEventListener('click', () => {
      const big = frame.classList.toggle('big');
      if (big) frame.scrollLeft = (frame.scrollWidth - frame.clientWidth) / 2;
    });
    $('viewBody').replaceChildren(frame);
  } catch (err) {
    if (showing === n && $('viewDlg').open) $('viewBody').replaceChildren(el('p', 'warn', 'Could not draw that page: ' + ((err && err.message) || err)));
  }
}

// Where each list should open: the figure coming up or the chapter being listened to.
let bookSpot = null, extrasSpot = null;
function goToSpot() {
  const tiles = source === 'book' ? grid.book : grid.extras, spot = source === 'book' ? bookSpot : extrasSpot;
  if (tiles || !spot) return;
  // Put it a third of the way down the part of the sheet below the heading,
  // which stays in place and would otherwise cover it. Done by hand because
  // scrollIntoView counts the covered strip as visible.
  const sheet = $('figsDlg'), head = sheet.querySelector('.markshead').getBoundingClientRect().bottom;
  const room = sheet.getBoundingClientRect().bottom - head;
  sheet.scrollTop += spot.getBoundingClientRect().top - head - Math.max(0, (room - spot.firstElementChild.getBoundingClientRect().height) / 3);
}
$('figsBtn').addEventListener('click', () => {
  if (!cur) return;
  if (forBook !== cur.book.id) { forBook = cur.book.id; grid = { book: false, extras: false }; }
  source = null;   // each time: the extras when there are any
  bookSpot = cur.meta.figures.length ? renderFigList() : null;
  extrasSpot = cur.extras ? renderContents() : null;
  setView(source);
  openSheet($('figsDlg'));
  $('figsDlg').scrollTop = 0;
  goToSpot();
  if (cur.extras) openPdfOnce().catch(() => {});
});
$('exBook').addEventListener('click', () => { setView('book'); goToSpot(); });
$('exExtras').addEventListener('click', () => { setView('extras'); goToSpot(); });
$('exGrid').addEventListener('click', () => { setView(source, !(source === 'book' ? grid.book : grid.extras)); goToSpot(); });
$('figsClose').addEventListener('click', () => closeSheet($('figsDlg')));
$('figsDlg').addEventListener('close', closePdf);
// Opened from the text's margin (a page, or the small pictures there), with the sheet closed: the
// PDF is let go when the page is closed too.
$('viewDlg').addEventListener('close', () => { if (!$('figsDlg').open && !marginWants && pdf) { pdf.close(); pdf = null; } });

// ---- in the margin of the text beside the player (desk/layout.js) ----
// What the extras have for a chapter of the book's contents (its name, as the contents give it): the
// page its part of the extras starts on and what was found there, or null.
export function extrasFor(label) {
  if (!cur || !cur.extras || !label) return null;
  const full = (g) => (g.name || '') + (g.head && g.head.title ? ': ' + g.head.title : '');
  const g = groups(cur.extras.entries).find((x) => x.name && (sameChapter(label, full(x)) || sameChapter(label, x.name)));
  return g ? { page: g.page, rows: g.rows, name: full(g) } : null;
}
export const showExtrasPage = (n, label) => showPage(n, label);
// A small picture of a page, kept for the book (they are few: one a chapter).
let marginWants = false, marginBook = null;
const smalls = new Map();
// (one at a time: each opens and lets go of the PDF in turn)
let drawing = Promise.resolve();
export function pageThumb(n) {
  const run = drawing.then(() => drawThumb(n));
  drawing = run.catch(() => {});
  return run;
}
async function drawThumb(n) {
  if (!cur || !cur.extras) return null;
  if (marginBook !== cur.book.id) { for (const u of smalls.values()) URL.revokeObjectURL(u); smalls.clear(); marginBook = cur.book.id; }
  if (smalls.has(n)) return smalls.get(n);
  marginWants = true;
  try {
    const doc = await openPdfOnce(), canvas = await doc.draw(n, 240);
    const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.72));
    canvas.width = canvas.height = 0;
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    smalls.set(n, url);
    return url;
  } catch (e) { return null; } finally {
    marginWants = false;
    if (!$('figsDlg').open && !$('viewDlg').open && pdf) { pdf.close(); pdf = null; }
  }
}
$('viewDlg').addEventListener('close', () => { showing = 0; $('viewTools').classList.remove('pager'); });

// Extras in place of the book's (from About this book, or the sharer's from a shared folder).
export async function useExtras(mine, f, say = () => {}) {
  say('Reading ' + f.name + '…');
  const info = await storeExtras(mine.book, f, (p) => say('Reading ' + f.name + '… ' + Math.round(p * 100) + '%'));
  save(true);
  if (cur !== mine) return info;
  mine.extras = info;
  renderFigTab(); renderInfo();
  document.dispatchEvent(new CustomEvent('followquotes'));   // into the text's margin too
  return info;
}
// Adding or replacing the extras from About this book.
$('extrasFile').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f || !cur) return;
  const mine = cur, say = (msg) => { if (cur === mine) $('textStatus').textContent = msg; }, done = busy('Adding extras');
  try {
    const info = await useExtras(mine, f, say);
    document.dispatchEvent(new CustomEvent('piecechanged', { detail: { book: mine.book, kind: 'extras' } }));   // a shared book's sharer sends it (shared.js)
    if (cur !== mine) return;
    toast('Extras added: ' + (info.entries.length ? info.entries.length + ' items' : info.count + ' pages'));
  } catch (err) {
    log('extras failed: ' + ((err && err.message) || err));
    if (cur === mine) { renderInfo(); toast('Extras not added: ' + ((err && err.message) || err), 'warn'); }
  } finally { done(); }
});
