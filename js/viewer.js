// Showing a picture, table or scanned page.

import { figureWhere, jumpToFigure } from './figures.js';
import { cur } from './player.js';
import { pageLabel } from './quotes.js';
import { browsePdf, pageOf } from './sources/pdf.js';
import { stored } from './storage.js';
import { entryAt, locate, pageNumber, tokenize } from './text/book.js';
import { $, el, toast } from './ui/dom.js';
import { closeSheet } from './ui/sheets.js';

let viewUrl = null;
let pager = null;
function releaseFigure() {
  if (viewUrl) { URL.revokeObjectURL(viewUrl); viewUrl = null; }
}
function stopPaging() {
  if (pager) pager.close();
  pager = null;
  $('viewBody').removeAttribute('aria-busy');
}
function showViewer(title, node, figure) {
  stopPaging();
  releaseFigure();
  $('viewTitle').textContent = title;
  $('viewBody').replaceChildren(node);
  // For a figure from the book text: jump the audio to it, or see it on the scanned page.
  const bar = $('viewTools');
  bar.textContent = '';
  bar.classList.remove('pager');
  if (figure != null) {
    const w = figureWhere(figure), go = el('button', 'small', '▶ ' + w.at + ' (' + w.from + ')');   // where it is, and how far from here
    go.setAttribute('aria-label', 'Go to this in the audio, at ' + w.at + ' (' + w.from + ')'); go.title = 'Go to this in the audio';
    go.addEventListener('click', () => jumpToFigure(figure));
    bar.append(go);
    if (cur.pageSrc && cur.book.hasPagePdf) {
      const scan = el('button', 'small', 'Scanned page');
      scan.addEventListener('click', () => {
        if ($('viewBody').hasAttribute('aria-busy')) return;
        const f = cur.meta.figures[figure], t = cur.text.text;
        const i = pageOf(cur.pageSrc.index, t.slice(Math.max(0, f.at - 500), f.at), t.slice(f.at, f.at + 400));
        if (i == null) toast('Not found in the page scan', 'warn'); else showPdfPage(i);
      });
      bar.append(scan);
    }
  }
  $('viewStatus').textContent = '';
  if (!$('viewDlg').open) $('viewDlg').showModal();
  $('viewDlg').scrollTop = 0;
}
// A table from the book, as a table (here, and in the text beside the player, follow.js).
export function figureTable(f) {
  const table = el('table', 'figtable');
  f.rows.forEach((cells, r) => {
    const tr = el('tr');
    for (const c of cells) {
      const cell = el(r === 0 ? 'th' : 'td', '', c);
      if (cells.length === 1) cell.colSpan = 12;   // a note that runs across the table
      tr.append(cell);
    }
    table.append(tr);
  });
  const wrap = el('div', 'figscroll'); wrap.append(table);
  return wrap;
}
// A figure's name: its caption, or, where the book's caption only says what it is ("Images"), the
// caption line printed under it in the text (photo credits passed over), or else Picture 3.
const GENERIC = /^(images?|pictures?|photos?|photographs?|figures?|illustrations?|graphics?|plates?)\.?$/i;
const CREDIT = /^(photo(graph)?s?|image|picture|credit|source|courtesy|copyright|©)\b/i;
function captionNear(f) {
  if (!cur || !cur.text) return '';
  if (f.near === undefined) {
    const lines = cur.text.text.slice(f.at, f.at + 320).split('\n').map((l) => l.trim()).filter(Boolean);
    f.near = lines.find((l) => l.length >= 3 && l.length <= 140 && !CREDIT.test(l)) || '';   // kept on the figure for the sitting
  }
  return f.near;
}
export const figureName = (f, i) => (f.cap && !GENERIC.test(f.cap.trim()) ? f.cap : captionNear(f)) || (f.kind === 'table' ? 'Table' : 'Picture') + ' ' + (i + 1);
// The printed page a figure is on: from the EPUB's own list of pages, or found in the page scan (not
// when the scan was found not to match the text). Empty when it can't be said.
const pagesOf = new Map();
let pagesMeta = null, pagesScan = null;   // what they were worked out from: a new text or scan, worked out again
export function figurePage(i) {
  if (!cur || !cur.text) return '';
  if (pagesMeta !== cur.meta || pagesScan !== cur.pageSrc) { pagesOf.clear(); pagesMeta = cur.meta; pagesScan = cur.pageSrc; }
  if (pagesOf.has(i)) return pagesOf.get(i);
  const f = cur.meta.figures[i], listed = cur.meta.pages || [];
  let out = '';
  if (listed.length) {
    let last = null;
    for (const g of listed) { if (g.at <= f.at) last = g; else break; }
    out = last ? pageNumber(last.label) : '';
  } else if (cur.pageSrc && !(cur.book.scanMatch && cur.book.scanMatch.found < 4)) {
    const t = cur.text.text, p = pageOf(cur.pageSrc.index, t.slice(Math.max(0, f.at - 500), f.at), t.slice(f.at, f.at + 400));
    out = p == null ? '' : pageLabel(cur.book, cur.pageSrc, p);
  }
  pagesOf.set(i, out);
  return out;
}
export async function openFigure(i) {
  if (!cur) return;
  const f = cur.meta.figures[i];
  if (!f) return;
  if (f.kind === 'table') {
    showViewer(f.plain ? 'Table' : figureName(f, i), figureTable(f), i);
    return;
  }
  const file = await stored(cur.book.id, 'img-' + f.img);
  if (!file) { toast('Picture not on this device', 'warn'); return; }
  const img = el('img', 'figimg');
  img.alt = f.cap || '';
  showViewer(figureName(f, i), img, i);
  viewUrl = URL.createObjectURL(file);
  img.src = viewUrl;
}
// Keep the current image and its labels together until the next canvas is ready.
// Only one render at a time, even when several clicks arrive before it finishes.
export function showPages(first, total, draw, close = () => {}) {
  const mine = cur, dlg = $('viewDlg'), body = $('viewBody'), tools = $('viewTools');
  if (!dlg.open) showViewer('Opening PDF…', el('p', 'muted', 'Drawing the page…'));
  else stopPaging();
  const session = { close };
  pager = session;
  const active = () => pager === session && cur === mine && dlg.open && !dlg.classList.contains('closing');
  const prev = el('button', 'small', '‹ Previous'), next = el('button', 'small', 'Next ›'), where = el('span', 'muted');
  where.setAttribute('aria-live', 'polite');
  let shown = null, wanted = first, drawing = false;
  function target(n) {
    wanted = Math.max(1, Math.min(total, n));
    prev.disabled = wanted === 1;
    next.disabled = wanted === total;
  }
  async function turn(n) {
    target(n);
    if (drawing) return;
    drawing = true;
    body.setAttribute('aria-busy', 'true');
    while (active() && shown !== wanted) {
      const page = wanted;
      try {
        const result = await draw(page);
        if (!active() || wanted !== page) continue;
        if (shown == null) {
          tools.replaceChildren(prev, where, next);
          tools.classList.add('pager');
          releaseFigure();
        }
        $('viewTitle').textContent = result.title;
        where.textContent = result.where;
        $('viewStatus').textContent = '';
        body.replaceChildren(result.node);
        dlg.scrollTop = 0;
        shown = page;
      } catch (err) {
        if (!active() || wanted !== page) continue;
        if (shown != null) target(shown);
        else if (!tools.childElementCount) {
          $('viewTitle').textContent = 'PDF';
          body.replaceChildren();
        }
        $('viewStatus').textContent = 'Could not draw page ' + page + '. ' + (err.message || err);
        break;
      }
    }
    drawing = false;
    if (pager === session) body.removeAttribute('aria-busy');
  }
  prev.addEventListener('click', () => turn(wanted - 1));
  next.addEventListener('click', () => turn(wanted + 1));
  return turn(first);
}

// Different editions can break pages in different places. Match the text on
// this sheet to the book's page list, without assuming a constant offset.
function bookPages(mine, index) {
  if (!mine.text || !mine.meta.pages?.length || mine.book.scanMatch?.found < 4) return '';
  const { book, starts } = mine.pageSrc.index;
  const words = tokenize(book.text.slice(starts[index], starts[index + 1])).words;
  const match = locate(mine.text, words, 0);
  if (!match?.found || match.confidence < 0.5) return '';
  const label = (word) => pageNumber(entryAt(mine.meta.pages, mine.text.starts[word])?.label);
  const from = label(match.start), to = label(match.end - 1);
  if (!from || !to) return '';
  return from === to ? 'Book page ' + from : 'Book pages ' + from + '–' + to;
}

// Bookmarks store zero-based indexes. PDF.js and the viewer count from one.
export function showPdfPage(index) {
  const mine = cur, total = mine.pageSrc.index.starts.length;
  let doc = null, closed = false;
  return showPages(index + 1, total, async (n) => {
    if (!doc) {
      const file = await stored(mine.book.id, 'pagepdf');
      if (closed) return;
      if (!file) throw new Error('Page scan not on this device');
      doc = await browsePdf(file);
      if (closed) { doc.close(); return; }
    }
    const node = await doc.draw(n, 1400);
    node.className = 'figimg';
    const label = pageLabel(mine.book, mine.pageSrc, n - 1);
    const scan = label && label !== String(n) ? 'Scan page ' + label : '';
    const title = [bookPages(mine, n - 1), scan].filter(Boolean).join(' · ') || mine.book.pageSrcName;
    return { node, title, where: 'PDF page ' + n + ' of ' + total };
  }, () => { closed = true; if (doc) doc.close(); });
}
$('viewDlg').addEventListener('close', () => {
  if ($('viewDlg').open) return;
  stopPaging();
  releaseFigure();
  $('viewBody').replaceChildren();
  $('viewTools').replaceChildren();
});
$('viewClose').addEventListener('click', () => closeSheet($('viewDlg')));
